import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyQrSessionToken } from "@/lib/qr-security";
import { verifyVluLocation } from "@/lib/geo-security";
import { parseVluStudentInfo } from "@/lib/vlu-student-helper";
import { recordAuditLog } from "@/lib/audit";
import {
  classifyOpenSession,
  formatCooldownWait,
  formatLabTime,
  formatLabTimeAndDate,
  getCooldownRemainingSeconds,
  getLabStartOfDay,
  MIN_SECONDS_BEFORE_CHECKOUT,
  MIN_SECONDS_BEFORE_RECHECKIN,
} from "@/lib/attendance-rules";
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

export const dynamic = "force-dynamic";

async function closeAsMissingCheckout(logId: string) {
  await prisma.attendanceLog.update({
    where: { id: logId },
    data: {
      attendanceStatus: AttendanceStatus.MISSING_CHECKOUT,
      checkOutTime: null,
      totalHours: 0,
    },
  });
}

export async function handleQrVerify(req: NextRequest) {
  const isEnglish = req.headers.get("accept-language")?.toLowerCase().startsWith("en") ?? false;
  const localTime = (date: Date) => date.toLocaleTimeString(isEnglish ? "en-US" : "vi-VN");
  try {
    const body = await req.json();
    const { token, studentCode, fullName, className, phone, clientNote, latitude, longitude, deviceId } = body;

    if (!token || !studentCode) {
      return NextResponse.json(
        { success: false, message: isEnglish ? "QR token and ID code are required." : "Thiếu mã xác thực QR hoặc mã định danh!" },
        { status: 400 }
      );
    }

    // 1. Xác thực tính hợp lệ và thời hạn của Token mã QR
    const verification = verifyQrSessionToken(token);
    if (!verification.valid || !verification.payload) {
      return NextResponse.json(
        {
          success: false,
          code: "QR_EXPIRED_OR_INVALID",
          message: isEnglish ? "The QR code is invalid or has expired." : verification.error || "Mã QR không hợp lệ hoặc đã hết hạn!",
        },
        { status: 403 }
      );
    }

    // 2. Xác thực vị trí GPS trong khuôn viên trường Đại học Văn Lang (không lưu tọa độ vào DB)
    const gpsCheck = verifyVluLocation(latitude, longitude);
    if (!gpsCheck.isValid) {
      return NextResponse.json(
        {
          success: false,
          code: "GPS_OUT_OF_RANGE",
          distanceMeters: gpsCheck.distanceMeters,
          message: isEnglish
            ? gpsCheck.distanceMeters < 0
              ? "Please allow GPS location access on your phone to verify you are at Van Lang University."
              : `You are ${gpsCheck.formattedDistance} away from the campus (exceeds the allowed 300m radius). You must be at Van Lang University to check in.`
            : gpsCheck.error || "Vị trí GPS không nằm trong phạm vi trường Đại học Văn Lang!",
        },
        { status: 403 }
      );
    }

    // 3. Tra cứu sinh viên theo MSSV trong cơ sở dữ liệu
    const cleanStudentCode = studentCode.trim();
    const { labCode } = verification.payload;

    let student = await prisma.student.findFirst({
      where: { studentCode: cleanStudentCode },
    });

    if (!student) {
      const cleanFullName = typeof fullName === "string" ? fullName.trim() : "";
      const cleanClassName = typeof className === "string" ? className.trim() : "";
      const cleanPhone = typeof phone === "string" ? phone.replace(/[\s.-]/g, "").trim() : "";
      const vluInfo = parseVluStudentInfo(cleanStudentCode);

      if (!cleanFullName && !cleanClassName && !cleanPhone) {
        return NextResponse.json(
          {
            success: false,
            code: "STUDENT_NOT_FOUND",
            requiresRegistration: true,
            suggestedClass: vluInfo.suggestedClass || "",
            message: isEnglish
              ? `ID "${cleanStudentCode}" is not in the directory yet. Please enter your Full name, Class/Unit, and Phone number to submit for approval and check in.`
              : `Mã "${cleanStudentCode}" chưa có trong danh sách. Vui lòng nhập Họ tên, Lớp/Đơn vị và Số điện thoại để gửi duyệt hồ sơ và điểm danh.`,
          },
          { status: 404 }
        );
      }

      if (cleanFullName.length < 2 || cleanFullName.length > 100) {
        return NextResponse.json(
          {
            success: false,
            code: "INVALID_FULL_NAME",
            requiresRegistration: true,
            suggestedClass: vluInfo.suggestedClass || "",
            message: isEnglish
              ? "Please enter a valid full name (2–100 characters)."
              : "Vui lòng nhập Họ và tên hợp lệ (từ 2 đến 100 ký tự).",
          },
          { status: 400 }
        );
      }

      if (cleanClassName.length < 2 || cleanClassName.length > 60) {
        return NextResponse.json(
          {
            success: false,
            code: "INVALID_CLASS_NAME",
            requiresRegistration: true,
            suggestedClass: vluInfo.suggestedClass || "",
            message: isEnglish
              ? "Please enter your Class or Department/Unit (e.g. K29CNTT16, Guest)."
              : "Vui lòng nhập Lớp hoặc Đơn vị công tác (vd: K29CNTT16, Giảng viên, Khách).",
          },
          { status: 400 }
        );
      }

      if (!/^\+?\d{9,11}$/.test(cleanPhone)) {
        return NextResponse.json(
          {
            success: false,
            code: "INVALID_PHONE",
            requiresRegistration: true,
            suggestedClass: vluInfo.suggestedClass || "",
            message: isEnglish
              ? "Please enter a valid phone number (9–11 digits)."
              : "Vui lòng nhập Số điện thoại hợp lệ (9–11 chữ số).",
          },
          { status: 400 }
        );
      }

      // qrVersion = 0 đánh dấu hồ sơ tự đăng ký đang Chờ duyệt (chưa cấp thẻ QR cá nhân)
      student = await prisma.student.create({
        data: {
          studentCode: cleanStudentCode,
          fullName: cleanFullName,
          email: vluInfo.defaultEmail,
          className: cleanClassName,
          phone: cleanPhone,
          qrVersion: 0,
          isActive: true,
        },
      });

      await recordAuditLog({
        action: "STUDENT_CREATE",
        target: `${cleanFullName} (${cleanStudentCode})`,
        detail: `Tự đăng ký (Chờ duyệt) qua Trạm QR động • Lớp: ${cleanClassName} • SĐT: ${cleanPhone}`,
      });
    }

    if (!student.isActive) {
      return NextResponse.json(
        {
          success: false,
          code: "ACCOUNT_INACTIVE",
          message: isEnglish
            ? "This participant profile is currently locked."
            : "Hồ sơ người tham gia này đang bị khóa.",
        },
        { status: 403 }
      );
    }

    // 4. Ràng buộc 1 thiết bị chỉ điểm danh cho 1 người trong ngày (theo múi giờ Việt Nam UTC+7)
    const today = getLabStartOfDay();

    if (deviceId) {
      const deviceUsedLog = await prisma.dutySchedule.findFirst({
        where: {
          dutyDate: { gte: today },
          note: { contains: `[Device: ${deviceId}]` },
          studentId: { not: student.id }, // Đã từng dùng cho sinh viên khác
        },
        include: { student: true },
      });

      if (deviceUsedLog && deviceUsedLog.student) {
        return NextResponse.json(
          {
            success: false,
            code: "DEVICE_ALREADY_USED_FOR_ANOTHER_STUDENT",
            message: isEnglish
              ? `This device was already used by another person (${deviceUsedLog.student.fullName}, ID: ${deviceUsedLog.student.studentCode}) today. Each phone can be used for one person only.`
              : `Thiết bị này đã được sử dụng để điểm danh cho người khác (${deviceUsedLog.student.fullName} - Mã: ${deviceUsedLog.student.studentCode}) trong hôm nay. Mỗi điện thoại chỉ được dùng cho 1 người, không thể điểm danh hộ!`,
          },
          { status: 403 }
        );
      }
    }

    // 5. Lấy thông tin phòng Lab
    let targetLab = await prisma.labRoom.findFirst({
      where: {
        OR: [{ labCode }, { labCode: "LAB-CS3-G801" }],
      },
    });

    if (!targetLab) {
      targetLab = await prisma.labRoom.findFirst();
    }

    if (!targetLab) {
      return NextResponse.json(
        { success: false, message: isEnglish ? "No valid Lab room was found." : "Không tìm thấy phòng Lab hợp lệ trên hệ thống!" },
        { status: 404 }
      );
    }

    // Khung giờ mặc định
    let defaultShift = await prisma.shift.findFirst();
    if (!defaultShift) {
      defaultShift = await prisma.shift.create({
        data: {
          shiftName: "Ca Trực Lab Mặc Định",
          startTime: "07:30",
          endTime: "17:30",
        },
      });
    }

    const now = new Date();

    const clientIp =
      req.headers.get("x-forwarded-for")?.split(",")[0] ||
      req.headers.get("x-real-ip") ||
      "127.0.0.1";

    // 4. KIỂM TRA XEM SINH VIÊN ĐÃ CHECK-IN CHƯA (Lấy lượt điểm danh chưa check-out)
    const openLog = await prisma.attendanceLog.findFirst({
      where: {
        scannedBarcode: cleanStudentCode,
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

    // -------------------------------------------------------------------------
    // TRƯỜNG HỢP A: ĐÃ CHECK-IN TRƯỚC ĐÓ -> BÂY GIỜ THỰC HIỆN CHECK-OUT
    // -------------------------------------------------------------------------
    let previousSessionClosed: { logId: string; checkInTime: string } | null = null;
    if (openLog && openLog.checkInTime) {
      const checkInDate = new Date(openLog.checkInTime);
      const sessionState = classifyOpenSession(checkInDate, now);
      if (sessionState === "VALID") {
        const remainingSec = getCooldownRemainingSeconds(
          checkInDate,
          now,
          MIN_SECONDS_BEFORE_CHECKOUT
        );
        if (remainingSec > 0) {
          return NextResponse.json({
            success: false,
            type: "COOLDOWN_WAIT",
            student: {
              fullName: student.fullName,
              studentCode: student.studentCode,
            },
            message: isEnglish
              ? `You checked in at ${localTime(checkInDate)}. Wait ${remainingSec} seconds before checking out.`
              : `Bạn vừa Check-in lúc ${localTime(checkInDate)}! Vui lòng đợi ${formatCooldownWait(remainingSec)} trước khi Check-out.`,
          });
        }
      }

      if (sessionState !== "VALID") {
        await closeAsMissingCheckout(openLog.id);
        previousSessionClosed = {
          logId: openLog.id,
          checkInTime: checkInDate.toISOString(),
        };
      }

      if (sessionState === "VALID") {
        const diffMs = now.getTime() - checkInDate.getTime();

        // Tính chính xác thời gian có mặt
        const totalSeconds = Math.max(1, Math.floor(diffMs / 1000));
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;

        let durationText = isEnglish ? `${seconds} sec` : `${seconds} giây`;
        if (hours > 0) {
          durationText = isEnglish ? `${hours} hr ${minutes} min ${seconds} sec` : `${hours} giờ ${minutes} phút ${seconds} giây`;
        } else if (minutes > 0) {
          durationText = isEnglish ? `${minutes} min ${seconds} sec` : `${minutes} phút ${seconds} giây`;
        }

        const totalHours = Math.round((diffMs / 3600000) * 100) / 100;

        const checkoutStatus =
          openLog.attendanceStatus === AttendanceStatus.LATE
            ? AttendanceStatus.LATE
            : AttendanceStatus.ON_TIME;
        const updatedLog = await prisma.attendanceLog.update({
          where: { id: openLog.id },
          data: {
            checkOutTime: now,
            totalHours,
            attendanceStatus: checkoutStatus,
          },
        });

        await prisma.dutySchedule.update({
          where: { id: openLog.scheduleId },
          data: { scheduleStatus: ScheduleStatus.COMPLETED },
        });

        return NextResponse.json({
          success: true,
          action: "CHECK_OUT",
          status: checkoutStatus,
          message: isEnglish
            ? `Check-out successful at ${localTime(now)}. Total time: ${durationText}.`
            : `Check-out thành công lúc ${localTime(now)}! Tổng thời gian có mặt: ${durationText}.`,
          data: {
            logId: updatedLog.id,
            studentName: student.fullName,
            studentCode: student.studentCode,
            labName: targetLab.labName,
            checkInTime: checkInDate.toISOString(),
            checkOutTime: now.toISOString(),
            totalHours,
            durationText,
            scanMethod: "DYNAMIC_QR",
          },
        });
      }
    }

    // -------------------------------------------------------------------------
    // TRƯỜNG HỢP B: CHƯA CHECK-IN -> THỰC HIỆN CHECK-IN VÀO PHÒNG LAB
    // -------------------------------------------------------------------------
    const lastCompletedLog = await prisma.attendanceLog.findFirst({
      where: {
        scannedBarcode: cleanStudentCode,
        checkOutTime: { not: null },
      },
      orderBy: { checkOutTime: "desc" },
    });

    if (!previousSessionClosed && lastCompletedLog?.checkOutTime) {
      const lastCheckOut = new Date(lastCompletedLog.checkOutTime);
      const remainingSec = getCooldownRemainingSeconds(
        lastCheckOut,
        now,
        MIN_SECONDS_BEFORE_RECHECKIN
      );
      if (remainingSec > 0) {
        return NextResponse.json({
          success: false,
          type: "COOLDOWN_WAIT",
          student: {
            fullName: student.fullName,
            studentCode: student.studentCode,
          },
          message: isEnglish
            ? `You checked out at ${localTime(lastCheckOut)}. Wait ${remainingSec} seconds before checking in again.`
            : `Bạn vừa Check-out lúc ${localTime(lastCheckOut)}! Vui lòng đợi ${formatCooldownWait(remainingSec)} trước khi Check-in lại.`,
        });
      }
    }

    const deviceTag = deviceId ? `[Device: ${deviceId}]` : "";
    const fullNote = `Điểm danh QR di động ${deviceTag} ${clientNote ? `(${clientNote})` : ""}`.trim();

    const newSchedule = await prisma.dutySchedule.create({
      data: {
        studentId: student.id,
        labId: targetLab.id,
        shiftId: defaultShift.id,
        dutyDate: today,
        scheduleStatus: ScheduleStatus.APPROVED,
        note: fullNote,
      },
    });

    const newLog = await prisma.attendanceLog.create({
      data: {
        scheduleId: newSchedule.id,
        scannedBarcode: cleanStudentCode,
        checkInTime: now,
        scanMethod: ScanMethod.DYNAMIC_QR,
        attendanceStatus: AttendanceStatus.ON_TIME,
        clientIp,
      },
    });

    return NextResponse.json({
      success: true,
      action: "CHECK_IN",
      status: AttendanceStatus.ON_TIME,
      message: isEnglish
        ? previousSessionClosed
          ? `Check-in successful at ${localTime(now)}. Your previous check-in at ${formatLabTimeAndDate(new Date(previousSessionClosed.checkInTime))} had no check-out and was marked as missed. New check-in: ${formatLabTime(now)}.`
          : `Check-in successful at ${localTime(now)}. Have a productive shift!`
        : previousSessionClosed
          ? `Check-in thành công lúc ${localTime(now)}! Lượt vào lúc ${formatLabTimeAndDate(new Date(previousSessionClosed.checkInTime))} chưa check-out nên đã được đánh dấu 'Quên check-out'. Check-in mới lúc ${formatLabTime(now)}.`
          : `Check-in thành công lúc ${localTime(now)}! Chúc bạn ca trực hiệu quả.`,
      data: {
        logId: newLog.id,
        studentName: student.fullName,
        studentCode: student.studentCode,
        labName: targetLab.labName,
        checkInTime: now.toISOString(),
        checkOutTime: null,
        durationText: isEnglish ? "Just checked in" : "Vừa mới vào phòng Lab",
        scanMethod: "DYNAMIC_QR",
        ...(previousSessionClosed ? { previousSessionClosed } : {}),
      },
    });
  } catch (error: any) {
    console.error("Lỗi xác thực QR verify:", error);
    return NextResponse.json(
      { success: false, message: isEnglish ? "A server error occurred while processing attendance." : "Lỗi máy chủ khi xử lý điểm danh: " + error.message },
      { status: 500 }
    );
  }
}
