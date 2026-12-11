import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { recordAuditLog } from "@/lib/audit";
import { parseVluStudentInfo } from "@/lib/vlu-student-helper";
import { verifyPersonalQrToken } from "@/lib/qr-security";
import {
  classifyOpenSession,
  formatCooldownWait,
  formatLabTime,
  formatLabTimeAndDate,
  getCooldownRemainingSeconds,
  LAB_TIMEZONE,
  MIN_SECONDS_BEFORE_CHECKOUT,
  MIN_SECONDS_BEFORE_RECHECKIN,
} from "@/lib/attendance-rules";
import { requireStaffAuth } from "@/lib/auth-server";
const AttendanceStatus = {
  ON_TIME: "ON_TIME",
  LATE: "LATE",
  EARLY_LEAVE: "EARLY_LEAVE",
  MISSING_CHECKOUT: "MISSING_CHECKOUT",
} as const;

const ScanMethod = {
  USB_SCANNER: "USB_SCANNER",
  WEBCAM: "WEBCAM",
  DYNAMIC_QR: "DYNAMIC_QR",
} as const;

const ScheduleStatus = {
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  COMPLETED: "COMPLETED",
  ABSENT: "ABSENT",
} as const;

function checkScanCooldown(
  sinceDate: Date,
  now: Date,
  minimumSeconds: number,
  student: { fullName: string | null; studentCode: string },
  doneActionLabel: string,
  nextActionLabel: string,
  isEnglish: boolean
) {
  const remainingSec = getCooldownRemainingSeconds(sinceDate, now, minimumSeconds);
  if (remainingSec === 0) return null;
  const time = formatLabTime(sinceDate);
  const wait = formatCooldownWait(remainingSec, isEnglish ? "en" : "vi");
  const action = doneActionLabel === "Check-in"
    ? isEnglish ? "checked in" : "Check-in"
    : isEnglish ? "checked out" : "Check-out";
  const nextAction = isEnglish
    ? nextActionLabel === "Check-in lại" ? "checking in again" : "checking out"
    : nextActionLabel;
  return NextResponse.json({
    success: false,
    type: "COOLDOWN_WAIT",
    student: {
      fullName: student.fullName,
      studentCode: student.studentCode,
    },
    message: isEnglish
      ? `You just ${action} at ${time}. Please wait ${wait} before ${nextAction}.`
      : `Bạn vừa ${doneActionLabel} lúc ${time}! Vui lòng đợi ${wait} trước khi ${nextActionLabel}.`,
  });
}

// API Xử lý Điểm danh Check-in / Check-out Tự do vào - ra phòng Lab
export async function handleAttendanceScan(req: NextRequest) {
  const isEnglish = req.headers.get("accept-language")?.toLowerCase().startsWith("en") ?? false;
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, message: isEnglish ? "Invalid request payload." : "Dữ liệu gửi lên không hợp lệ." },
        { status: 400 }
      );
    }

    const {
      barcode,
      scanMethod = "USB_SCANNER",
      snapshotBase64 = null,
      labId = null,
    } = body;

    if (!barcode || typeof barcode !== "string") {
      return NextResponse.json(
        { success: false, message: isEnglish ? "The barcode is missing or invalid." : "Dữ liệu barcode không hợp lệ hoặc bị trống." },
        { status: 400 }
      );
    }

    const cleanBarcode = barcode.trim();
    if (cleanBarcode.length < 2 || cleanBarcode.length > 256 || /[\x00-\x1F\x7F]/.test(cleanBarcode)) {
      return NextResponse.json(
        { success: false, message: isEnglish ? "The barcode is missing or invalid." : "Dữ liệu barcode không hợp lệ hoặc vượt quá độ dài cho phép." },
        { status: 400 }
      );
    }

    let safeSnapshot: string | null = null;
    if (snapshotBase64 !== null && snapshotBase64 !== undefined && snapshotBase64 !== "") {
      if (
        typeof snapshotBase64 !== "string" ||
        !snapshotBase64.startsWith("data:image/") ||
        snapshotBase64.length > 1_500_000
      ) {
        return NextResponse.json(
          { success: false, message: isEnglish ? "Invalid snapshot image data." : "Dữ liệu ảnh chụp không hợp lệ hoặc quá lớn." },
          { status: 400 }
        );
      }
      safeSnapshot = snapshotBase64;
    }

    const safeScanMethod = scanMethod === "WEBCAM" ? ScanMethod.WEBCAM : ScanMethod.USB_SCANNER;
    const safeLabId =
      typeof labId === "string" && labId.trim().length > 0 && labId.trim().length <= 64
        ? labId.trim()
        : null;

    const forwardedFor = req.headers.get("x-forwarded-for");
    const clientIp = forwardedFor ? forwardedFor.split(",")[0].trim() : "127.0.0.1";

    // =========================================================================
    // 1. Chặn mã vạch thiết bị phòng Lab (EQ-*) không thuộc phạm vi điểm danh
    // =========================================================================
    if (cleanBarcode.toUpperCase().startsWith("EQ-")) {
      return NextResponse.json({
        success: false,
        message: isEnglish ? "This station only scans user cards for Lab check-in and check-out." : "Trạm quét chỉ dùng để điểm danh vào/ra phòng Lab bằng thẻ người dùng.",
      });
    }

    // =========================================================================
    // 2. ĐIỂM DANH NGƯỜI VÀO - RA PHÒNG LAB (CHECK-IN / CHECK-OUT)
    // Hỗ trợ Thẻ SV/GV/Khách (Barcode/MSSV) VÀ Thẻ QR Cá Nhân có chữ ký HMAC (VLUQR:...)
    // =========================================================================
    const isPersonalQr = cleanBarcode.startsWith("VLUQR:");
    let resolvedBarcode = cleanBarcode;
    let student = null;

    if (isPersonalQr) {
      let qrCheck: ReturnType<typeof verifyPersonalQrToken>;
      try {
        qrCheck = verifyPersonalQrToken(cleanBarcode);
      } catch {
        qrCheck = { valid: false, error: "Invalid personal QR signature." };
      }
      if (!qrCheck.valid || !qrCheck.payload) {
        return NextResponse.json(
          {
            success: false,
            message: isEnglish
              ? "The personal QR code is invalid or has expired."
              : "Mã QR cá nhân không hợp lệ hoặc đã hết hạn.",
          },
          { status: 403 }
        );
      }

      student = await prisma.student.findUnique({
        where: { studentCode: qrCheck.payload.studentCode },
      });

      if (!student) {
        return NextResponse.json(
          { success: false, message: isEnglish ? "This QR code is not linked to a student in the system." : "Mã QR này không thuộc sinh viên nào trong hệ thống." },
          { status: 404 }
        );
      }
      if (!student.isActive) {
        return NextResponse.json(
          { success: false, message: isEnglish ? "This student account is inactive." : "Tài khoản sinh viên này đang bị khóa." },
          { status: 403 }
        );
      }
      if (student.qrVersion !== qrCheck.payload.qrVersion) {
        return NextResponse.json(
          {
            success: false,
            message: isEnglish ? "This QR code has been revoked. Please use the latest QR card issued to you." : "Mã QR này đã bị thu hồi. Vui lòng sử dụng thẻ QR mới nhất được cấp.",
          },
          { status: 403 }
        );
      }

      resolvedBarcode = student.studentCode;
    } else {
      if (cleanBarcode.length > 64) {
        return NextResponse.json(
          { success: false, message: isEnglish ? "The barcode is invalid." : "Mã vạch vượt quá độ dài cho phép." },
          { status: 400 }
        );
      }
      // Tìm hoặc tự động tạo hồ sơ Sinh viên nếu quét thẻ cứng MSSV lần đầu
      student = await prisma.student.findUnique({
        where: { studentCode: cleanBarcode },
      });

      if (!student) {
        // Tự động phân tích niên khóa K27 - K32 hoặc khách ngoài theo MSSV Văn Lang
        const vluInfo = parseVluStudentInfo(cleanBarcode);
        try {
          student = await prisma.student.create({
            data: {
              studentCode: cleanBarcode,
              fullName: vluInfo.defaultFullName,
              email: vluInfo.defaultEmail,
              className: vluInfo.suggestedClass,
              isActive: true,
            },
          });
        } catch (createErr: any) {
          if (createErr?.code === "P2002") {
            student = await prisma.student.findUnique({
              where: { studentCode: cleanBarcode },
            });
          } else {
            throw createErr;
          }
        }
      }

      if (!student) {
        return NextResponse.json(
          { success: false, message: isEnglish ? "Unable to resolve student profile." : "Không thể xác định hồ sơ sinh viên." },
          { status: 500 }
        );
      }

      if (!student.isActive) {
        return NextResponse.json(
          { success: false, message: isEnglish ? "This student account is inactive." : "Tài khoản sinh viên này đang bị khóa." },
          { status: 403 }
        );
      }
    }

    // Lấy thông tin phòng Lab thực tế
    let targetLab = safeLabId ? await prisma.labRoom.findUnique({ where: { id: safeLabId } }) : null;
    if (!targetLab) {
      targetLab = await prisma.labRoom.findFirst({
        where: { labCode: "LAB-CS3-G801" },
      });
      if (!targetLab) {
        targetLab = await prisma.labRoom.findFirst();
      }
    }

    if (!targetLab) {
      return NextResponse.json(
        {
          success: false,
          message: isEnglish
            ? "No valid Lab room was found in the system."
            : "Không tìm thấy phòng Lab hợp lệ trong hệ thống.",
        },
        { status: 404 }
      );
    }

    // Khung giờ mặc định
    let defaultShift = await prisma.shift.findFirst();
    if (!defaultShift) {
      defaultShift = await prisma.shift.create({
        data: {
          shiftName: "Thực hành phòng Lab",
          startTime: "07:00",
          endTime: "21:30",
          gracePeriodMinutes: 30,
        },
      });
    }

    const resolvedStudent = student;
    const resolvedLab = targetLab;
    const resolvedShift = defaultShift;
    const studentLockKey = `attendance:student:${resolvedStudent.id}`;

    // Tuần tự hóa thao tác Check-in / Check-out theo từng sinh viên để chống race condition khi 2 thiết bị quét đồng thời
    return await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${studentLockKey})::bigint)`;

        const now = new Date();
        const today = new Date(now);
        today.setHours(0, 0, 0, 0);

        // KIỂM TRA XEM SINH VIÊN ĐANG CÓ LƯỢT CHECK-IN CHƯA CHECK-OUT KHÔNG
        const openLog = await tx.attendanceLog.findFirst({
          where: {
            scannedBarcode: resolvedBarcode,
            checkOutTime: null,
            attendanceStatus: { not: AttendanceStatus.MISSING_CHECKOUT },
          },
          include: {
            dutySchedule: {
              include: { labRoom: true, student: true, shift: true },
            },
          },
          orderBy: { checkInTime: "desc" },
        });

        // ---------------------------------------------------------------------
        // TRƯỜNG HỢP A: ĐÃ CHECK-IN TRƯỚC ĐÓ -> BÂY GIỜ THỰC HIỆN CHECK-OUT
        // Sinh viên có thể Check-out bất kỳ lúc nào, ghi nhận thời gian chính xác!
        // ---------------------------------------------------------------------
        let previousSessionClosed: { logId: string; checkInTime: string } | null = null;
        if (openLog && openLog.checkInTime) {
          const checkInDate = new Date(openLog.checkInTime);
          const sessionState = classifyOpenSession(checkInDate, now);
          if (sessionState === "VALID") {
            const cooldownRes = checkScanCooldown(
              checkInDate,
              now,
              MIN_SECONDS_BEFORE_CHECKOUT,
              resolvedStudent,
              "Check-in",
              "Check-out",
              isEnglish
            );
            if (cooldownRes) return cooldownRes;
          } else {
            await tx.attendanceLog.updateMany({
              where: {
                id: openLog.id,
                checkOutTime: null,
                attendanceStatus: { not: AttendanceStatus.MISSING_CHECKOUT },
              },
              data: {
                attendanceStatus: AttendanceStatus.MISSING_CHECKOUT,
                checkOutTime: null,
                totalHours: 0,
              },
            });
            previousSessionClosed = {
              logId: openLog.id,
              checkInTime: checkInDate.toISOString(),
            };
          }

          if (sessionState === "VALID") {
            const diffMs = now.getTime() - checkInDate.getTime();

            // Tính chính xác Giờ - Phút - Giây có mặt tại phòng Lab
            const totalSeconds = Math.max(1, Math.floor(diffMs / 1000));
            const hours = Math.floor(totalSeconds / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const seconds = totalSeconds % 60;

            let durationText = "";
            if (hours > 0) {
              durationText = isEnglish ? `${hours} hr ${minutes} min ${seconds} sec` : `${hours} giờ ${minutes} phút ${seconds} giây`;
            } else if (minutes > 0) {
              durationText = isEnglish ? `${minutes} min ${seconds} sec` : `${minutes} phút ${seconds} giây`;
            } else {
              durationText = isEnglish ? `${seconds} sec` : `${seconds} giây`;
            }

            const totalHours = Math.round((diffMs / 3600000) * 100) / 100;

            const checkoutStatus =
              openLog.attendanceStatus === AttendanceStatus.LATE
                ? AttendanceStatus.LATE
                : AttendanceStatus.ON_TIME;
            const updatedLog = await tx.attendanceLog.update({
              where: { id: openLog.id },
              data: {
                checkOutTime: now,
                checkOutSnapshot: safeSnapshot || openLog.checkOutSnapshot,
                totalHours: totalHours,
                attendanceStatus: checkoutStatus,
              },
            });

            // Đánh dấu lịch trực hoàn thành
            await tx.dutySchedule.update({
              where: { id: openLog.scheduleId },
              data: { scheduleStatus: ScheduleStatus.COMPLETED },
            });

            return NextResponse.json({
              success: true,
              type: "STUDENT_ATTENDANCE",
              action: "CHECK_OUT",
              status: checkoutStatus,
              message: isEnglish
                ? `Checked out at ${formatLabTime(now)}. Total time present: ${durationText}.`
                : `Check-out thành công lúc ${formatLabTime(now)}! Tổng thời gian có mặt: ${durationText}.`,
              data: {
                logId: updatedLog.id,
                studentName: resolvedStudent.fullName || (isEnglish ? "Unnamed student" : "Chưa có tên"),
                studentCode: resolvedStudent.studentCode,
                labName: openLog.dutySchedule.labRoom.labName,
                shiftName: "Check-out phòng Lab",
                checkInTime: checkInDate.toISOString(),
                checkOutTime: now.toISOString(),
                totalHours: totalHours,
                durationText: durationText,
                attendanceStatus: checkoutStatus,
                scanMethod: safeScanMethod,
                snapshot: safeSnapshot || openLog.checkInSnapshot,
              },
            });
          }
        }

        // ---------------------------------------------------------------------
        // TRƯỜNG HỢP B: CHƯA CHECK-IN -> THỰC HIỆN CHECK-IN VÀO PHÒNG LAB
        // ---------------------------------------------------------------------
        const lastCompletedLog = await tx.attendanceLog.findFirst({
          where: {
            scannedBarcode: resolvedBarcode,
            checkOutTime: { not: null },
          },
          orderBy: { checkOutTime: "desc" },
        });

        if (!previousSessionClosed && lastCompletedLog?.checkOutTime) {
          const cooldownRes = checkScanCooldown(
            new Date(lastCompletedLog.checkOutTime),
            now,
            MIN_SECONDS_BEFORE_RECHECKIN,
            resolvedStudent,
            "Check-out",
            "Check-in lại",
            isEnglish
          );
          if (cooldownRes) return cooldownRes;
        }

        // Tạo bản ghi Schedule gắn với lượt điểm danh
        const newSchedule = await tx.dutySchedule.create({
          data: {
            studentId: resolvedStudent.id,
            labId: resolvedLab.id,
            shiftId: resolvedShift.id,
            dutyDate: today,
            scheduleStatus: ScheduleStatus.APPROVED,
            note: isPersonalQr ? "Điểm danh bằng Thẻ QR cá nhân" : "Điểm danh vào phòng Lab",
          },
        });

        const newLog = await tx.attendanceLog.create({
          data: {
            scheduleId: newSchedule.id,
            scannedBarcode: resolvedBarcode,
            checkInTime: now,
            scanMethod: safeScanMethod,
            checkInSnapshot: safeSnapshot,
            clientIp: clientIp,
            attendanceStatus: AttendanceStatus.ON_TIME,
          },
        });

        return NextResponse.json({
          success: true,
          type: "STUDENT_ATTENDANCE",
          action: "CHECK_IN",
          status: AttendanceStatus.ON_TIME,
          message: previousSessionClosed
            ? isEnglish
              ? `Checked in to the Lab at ${formatLabTime(now)}. The previous visit started at ${formatLabTimeAndDate(new Date(previousSessionClosed.checkInTime))} and was marked as a missed check-out. This check-in started at ${formatLabTime(now)}.`
              : `Check-in thành công vào phòng Lab lúc ${formatLabTime(now)}! Lượt vào lúc ${formatLabTimeAndDate(new Date(previousSessionClosed.checkInTime))} chưa check-out nên đã được đánh dấu "Quên check-out". Check-in mới lúc ${formatLabTime(now)}.`
            : isEnglish
              ? `Check-in recorded at ${formatLabTime(now)}.`
              : `Check-in thành công vào phòng Lab lúc ${formatLabTime(now)}!`,
          data: {
            logId: newLog.id,
            studentName: resolvedStudent.fullName,
            studentCode: resolvedStudent.studentCode,
            labName: resolvedLab.labName,
            shiftName: "Check-in phòng Lab",
            checkInTime: now.toISOString(),
            checkOutTime: null,
            totalHours: 0,
            attendanceStatus: AttendanceStatus.ON_TIME,
            scanMethod: safeScanMethod,
            snapshot: safeSnapshot,
            ...(previousSessionClosed ? { previousSessionClosed } : {}),
          },
        });
      },
      { maxWait: 5000, timeout: 15000 }
    );
  } catch (error: any) {
    console.error("API /api/attendance/scan Error:", error);
    return NextResponse.json(
      { success: false, message: isEnglish ? "Unable to process the scan. Please try again." : "Không thể xử lý lượt quét. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}

// GET: Lấy danh sách nhật ký quét gần đây trong ngày và danh sách phòng Lab
export async function GET(req: NextRequest) {
  try {
    const staffAuth = await requireStaffAuth(req);
    const canViewSnapshots = staffAuth.authorized;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [recentLogs, labRooms, activeShifts, activeAttendanceLogs] = await Promise.all([
      prisma.attendanceLog.findMany({
        where: {
          createdAt: { gte: today },
        },
        include: {
          dutySchedule: {
            include: {
              student: true,
              labRoom: true,
              shift: true,
            },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 25,
      }),
      prisma.labRoom.findMany({
        where: { status: "ACTIVE" },
        orderBy: { labCode: "asc" },
      }),
      prisma.shift.findMany({
        orderBy: { startTime: "asc" },
      }),
      prisma.attendanceLog.findMany({
        where: {
          checkInTime: { gte: today },
          checkOutTime: null,
          attendanceStatus: { not: AttendanceStatus.MISSING_CHECKOUT },
        },
        include: {
          dutySchedule: {
            include: {
              student: { select: { id: true, fullName: true, studentCode: true } },
              labRoom: { select: { labCode: true } },
            },
          },
        },
        orderBy: { checkInTime: "asc" },
      }),
    ]);

    const formattedLogs = recentLogs.map((log) => {
      let durationText = "--";
      if (log.checkInTime && log.checkOutTime) {
        const diffSeconds = Math.max(
          1,
          Math.floor((new Date(log.checkOutTime).getTime() - new Date(log.checkInTime).getTime()) / 1000)
        );
        const h = Math.floor(diffSeconds / 3600);
        const m = Math.floor((diffSeconds % 3600) / 60);
        const s = diffSeconds % 60;
        if (h > 0) durationText = `${h} giờ ${m} phút ${s} giây`;
        else if (m > 0) durationText = `${m} phút ${s} giây`;
        else durationText = `${s} giây`;
      } else if (log.checkInTime && !log.checkOutTime) {
        const diffSeconds = Math.max(
          1,
          Math.floor((new Date().getTime() - new Date(log.checkInTime).getTime()) / 1000)
        );
        const m = Math.floor(diffSeconds / 60);
        durationText = m > 0 ? `Đang có mặt (${m} phút)` : "Đang có mặt";
      }

      return {
        id: log.id,
        studentName: log.dutySchedule.student.fullName,
        studentCode: log.dutySchedule.student.studentCode,
        labCode: log.dutySchedule.labRoom.labCode,
        labName: log.dutySchedule.labRoom.labName,
        shiftName: log.dutySchedule.shift.shiftName,
        checkInTime: log.checkInTime,
        checkOutTime: log.checkOutTime,
        scanMethod: log.scanMethod,
        attendanceStatus: log.attendanceStatus,
        totalHours: log.totalHours,
        durationText,
        snapshot: canViewSnapshots ? (log.checkInSnapshot || log.checkOutSnapshot) : null,
      };
    });

    return NextResponse.json({
      success: true,
      logs: formattedLogs,
      activeStudents: activeAttendanceLogs.map((log) => ({
        id: log.id,
        studentId: log.dutySchedule.student.id,
        studentName: log.dutySchedule.student.fullName,
        studentCode: log.dutySchedule.student.studentCode,
        labCode: log.dutySchedule.labRoom.labCode,
        checkInTime: log.checkInTime,
        attendanceStatus: log.attendanceStatus,
      })),
      labs: labRooms,
      shifts: activeShifts,
    });
  } catch (error: any) {
    console.error("GET /api/attendance/scan Error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách điểm danh. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}

// Giảng viên / Quản lý Check-out thủ công nếu sinh viên quên quẹt thẻ lúc ra về
export async function handleManualCheckout(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  try {
    const body = await req.json().catch(() => null);
    const logId = typeof body?.logId === "string" ? body.logId.trim() : "";
    if (!logId || logId.length > 100) {
      return NextResponse.json({ success: false, message: "Thiếu logId!" }, { status: 400 });
    }

    const initialLog = await prisma.attendanceLog.findUnique({
      where: { id: logId },
      include: { dutySchedule: { include: { student: true } } },
    });

    if (!initialLog) {
      return NextResponse.json({ success: false, message: "Không tìm thấy lượt trực hoặc đã check-out rồi!" }, { status: 404 });
    }

    const studentLockKey = `attendance:student:${initialLog.dutySchedule.studentId}`;
    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${studentLockKey})::bigint)`;

        const log = await tx.attendanceLog.findUnique({
          where: { id: logId },
          include: { dutySchedule: { include: { student: true } } },
        });

        if (!log) {
          return {
            response: NextResponse.json(
              { success: false, message: "Không tìm thấy lượt trực hoặc đã check-out rồi!" },
              { status: 404 }
            ),
          };
        }

        const now = new Date();
        if (log.attendanceStatus === AttendanceStatus.MISSING_CHECKOUT) {
          return {
            response: NextResponse.json(
              {
                success: false,
                message: "Lượt này đã được đánh dấu Quên check-out, hãy dùng chức năng Sửa giờ ra",
              },
              { status: 409 }
            ),
          };
        }
        if (log.checkOutTime) {
          return {
            response: NextResponse.json(
              { success: false, message: "Không tìm thấy lượt trực hoặc đã check-out rồi!" },
              { status: 404 }
            ),
          };
        }

        const checkIn = new Date(log.checkInTime || now);
        if (!log.checkInTime || classifyOpenSession(checkIn, now) !== "VALID") {
          return {
            response: NextResponse.json(
              { success: false, message: "Chỉ có thể force-checkout lượt đang mở và còn hợp lệ." },
              { status: 409 }
            ),
          };
        }

        const diffMs = Math.max(1000, now.getTime() - checkIn.getTime());
        const totalHours = Math.round((diffMs / 3600000) * 100) / 100;

        await tx.attendanceLog.update({
          where: { id: logId },
          data: {
            checkOutTime: now,
            totalHours,
            attendanceStatus: AttendanceStatus.ON_TIME,
          },
        });

        await tx.dutySchedule.update({
          where: { id: log.scheduleId },
          data: { scheduleStatus: ScheduleStatus.COMPLETED },
        });

        return {
          completed: {
            now,
            student: log.dutySchedule.student,
          },
        };
      },
      { maxWait: 5000, timeout: 15000 }
    );

    if ("response" in result && result.response) {
      return result.response;
    }

    const { now, student } = result.completed!;
    await recordAuditLog({
      req,
      actor: auth.user,
      action: "FORCE_CHECKOUT",
      target: `${student.fullName || "Chưa có tên"} (${student.studentCode})`,
      detail: `Force-checkout lúc ${now.toLocaleString("vi-VN", { timeZone: LAB_TIMEZONE })}`,
    });

    return NextResponse.json({
      success: true,
      message: `Đã kết thúc lượt trực cho sinh viên ${student.fullName}!`,
    });
  } catch (error: any) {
    console.error("PATCH /api/attendance/scan Error:", error);
    return NextResponse.json({ success: false, message: "Không thể thực hiện check-out thủ công. Vui lòng thử lại." }, { status: 500 });
  }
}

