import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { recordAuditLog } from "@/lib/audit";
import {
  getLabDateKey,
  LAB_TIMEZONE,
  MAX_SESSION_HOURS,
  SHORT_VISIT_MINUTES,
} from "@/lib/attendance-rules";
import { closeStaleOpenSessions } from "@/lib/attendance-maintenance";
import { AuthorizedUser, requireStaffAuth } from "@/lib/auth-server";

const STALE_SWEEP_INTERVAL_MS = 60_000;
let lastStaleSweepAt = 0;
let inFlightStaleSweep: Promise<void> | null = null;

const WEEKDAY_VN_MAP: Record<string, string> = {
  Sun: "Chủ Nhật",
  Mon: "Thứ Hai",
  Tue: "Thứ Ba",
  Wed: "Thứ Tư",
  Thu: "Thứ Năm",
  Fri: "Thứ Sáu",
  Sat: "Thứ Bảy",
};

function getLabHourAndWeekday(date: Date): { hourFloat: number; dayName: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: LAB_TIMEZONE,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const hour = Number(values.hour || 0);
  const minute = Number(values.minute || 0);
  return {
    hourFloat: hour + minute / 60,
    dayName: WEEKDAY_VN_MAP[values.weekday] || "Chủ Nhật",
  };
}

async function runThrottledStaleSessionSweep() {
  const nowMs = Date.now();
  if (nowMs - lastStaleSweepAt < STALE_SWEEP_INTERVAL_MS) return;
  if (inFlightStaleSweep) return;

  lastStaleSweepAt = nowMs;
  inFlightStaleSweep = (async () => {
    try {
      const cleanupResult = await closeStaleOpenSessions(new Date());
      if (cleanupResult.closedCount > 0) {
        await recordAuditLog({
          action: "AUTO_CLOSE_SESSION",
          target: `Tự đóng ${cleanupResult.closedCount} lượt tồn đọng`,
          detail: `MSSV: ${cleanupResult.studentCodes.join(", ")}`,
        });
      }
    } catch (cleanupError) {
      console.error("Lỗi tự đóng lượt tồn đọng khi tải dashboard:", cleanupError);
    } finally {
      inFlightStaleSweep = null;
    }
  })();

  await inFlightStaleSweep;
}

function isValidSession(log: {
  checkInTime: Date | null;
  checkOutTime: Date | null;
  attendanceStatus: string;
}): boolean {
  if (
    !log.checkInTime ||
    !log.checkOutTime ||
    log.attendanceStatus === "MISSING_CHECKOUT"
  ) {
    return false;
  }

  const checkInTime = new Date(log.checkInTime);
  const checkOutTime = new Date(log.checkOutTime);
  const durationMs = checkOutTime.getTime() - checkInTime.getTime();

  return (
    durationMs >= 0 &&
    durationMs <= MAX_SESSION_HOURS * 60 * 60 * 1000 &&
    getLabDateKey(checkInTime) === getLabDateKey(checkOutTime)
  );
}

export async function handleDashboardGet(req: NextRequest, authorizedUser?: AuthorizedUser) {
  try {
    let canViewSnapshots = Boolean(authorizedUser);
    if (!authorizedUser) {
      const staffAuth = await requireStaffAuth(req);
      canViewSnapshots = staffAuth.authorized;
    }

    await runThrottledStaleSessionSweep();

    const [totalSchedules, attendanceLogs, students, openIncidentsCount] = await Promise.all([
      prisma.dutySchedule.count(),
      prisma.attendanceLog.findMany({
        include: {
          dutySchedule: {
            include: {
              student: true,
              labRoom: true,
              shift: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.student.findMany({
        select: {
          id: true,
          fullName: true,
          studentCode: true,
          className: true,
          phone: true,
          email: true,
          _count: {
            select: {
              dutySchedules: true,
            },
          },
        },
      }),
      prisma.equipmentIncident.count({
        where: { incidentStatus: { not: "RESOLVED" } },
      }),
    ]);

    // Thống kê tổng hợp
    const onTimeCount = attendanceLogs.filter((l) => l.attendanceStatus === "ON_TIME").length;
    const lateCount = attendanceLogs.filter((l) => l.attendanceStatus === "LATE").length;
    const validAttendanceLogs = attendanceLogs.filter(isValidSession);
    const totalHoursAll = validAttendanceLogs.reduce((acc, l) => acc + (l.totalHours || 0), 0);

    // Gom attendanceLogs theo studentId 1 lần (O(N)) thay vì query lồng dutySchedules lần 2
    const logsByStudentId = new Map<string, typeof attendanceLogs>();
    for (const log of attendanceLogs) {
      const studentId = log.dutySchedule?.studentId;
      if (!studentId) continue;
      const bucket = logsByStudentId.get(studentId);
      if (bucket) {
        bucket.push(log);
      } else {
        logsByStudentId.set(studentId, [log]);
      }
    }

    // Thống kê theo từng sinh viên: chi tiết Ca Sáng, Ca Chiều & chuyên cần (theo múi giờ Asia/Ho_Chi_Minh)
    const studentStats = students.map((sv) => {
      const logs = logsByStudentId.get(sv.id) || [];
      const validLogs = logs.filter(isValidSession);
      const totalHours = validLogs.reduce((acc, l) => acc + (l.totalHours || 0), 0);
      const onTime = logs.filter((l) => l.attendanceStatus === "ON_TIME").length;
      const late = logs.filter((l) => l.attendanceStatus === "LATE").length;
      const roundedHours = Math.round(totalHours * 10) / 10;

      // Phân loại ca Sáng (08:00 - 12:00) và ca Chiều (13:00 - 17:00) theo giờ Việt Nam
      let morningShifts = 0;
      let afternoonShifts = 0;

      logs.forEach((l) => {
        if (!l.checkInTime) return;
        const { hourFloat } = getLabHourAndWeekday(new Date(l.checkInTime));
        if (hourFloat < 12.5) {
          morningShifts += 1;
        } else {
          afternoonShifts += 1;
        }
      });

      // Tìm lượt trực gần nhất
      const sortedLogs = [...logs].sort(
        (a, b) => new Date(b.checkInTime || b.createdAt).getTime() - new Date(a.checkInTime || a.createdAt).getTime()
      );
      const lastLog = sortedLogs[0];
      const lastDutyDate = lastLog?.checkInTime
        ? new Date(lastLog.checkInTime).toLocaleDateString("vi-VN", { timeZone: LAB_TIMEZONE })
        : null;

      const completedCount = validLogs.length;

      return {
        id: sv.id,
        fullName: sv.fullName,
        studentCode: sv.studentCode,
        className: sv.className || "DTH-CNTT",
        phone: sv.phone || "",
        email: sv.email || "",
        profileStatus: (sv as any).profileStatus || "VERIFIED",
        source: (sv as any).source || "PRESET",
        morningShifts,
        afternoonShifts,
        totalShifts: sv._count.dutySchedules,
        completedShifts: completedCount,
        totalHours: roundedHours,
        onTime,
        late,
        lastDutyDate,
      };
    });

    // Phân bổ số người trực & số lượt theo ngày làm việc trong tuần (Thứ Hai -> Thứ Bảy; Chủ Nhật nghỉ)
    const weekdayAttendees: { [key: string]: Set<string> } = {
      "Thứ Hai": new Set(),
      "Thứ Ba": new Set(),
      "Thứ Tư": new Set(),
      "Thứ Năm": new Set(),
      "Thứ Sáu": new Set(),
      "Thứ Bảy": new Set(),
    };
    const weekdayShifts: { [key: string]: number } = {
      "Thứ Hai": 0,
      "Thứ Ba": 0,
      "Thứ Tư": 0,
      "Thứ Năm": 0,
      "Thứ Sáu": 0,
      "Thứ Bảy": 0,
    };
    const weekdayHours: { [key: string]: number } = {
      "Thứ Hai": 0,
      "Thứ Ba": 0,
      "Thứ Tư": 0,
      "Thứ Năm": 0,
      "Thứ Sáu": 0,
      "Thứ Bảy": 0,
    };

    // Phân bổ giờ theo ca làm việc chuẩn Xưởng thực tập (Ca Sáng: 08:00 - 12:00, Ca Chiều: 13:00 - 17:00) theo giờ Việt Nam
    let morningHours = 0;
    let afternoonHours = 0;

    attendanceLogs.forEach((l) => {
      if (!l.checkInTime) return;
      const { hourFloat, dayName } = getLabHourAndWeekday(new Date(l.checkInTime));
      const hrs = isValidSession(l) && l.totalHours > 0 ? l.totalHours : 0;
      const studentId = l.dutySchedule?.student?.id || l.dutySchedule?.student?.studentCode || "";

      if (weekdayAttendees[dayName] !== undefined) {
        if (studentId) weekdayAttendees[dayName].add(studentId);
        weekdayShifts[dayName] += 1;
        weekdayHours[dayName] += hrs;
      }

      if (hourFloat < 12) {
        morningHours += hrs;
      } else {
        afternoonHours += hrs;
      }
    });

    const weekdayData = Object.entries(weekdayAttendees).map(([day, studentSet]) => ({
      day,
      peopleCount: studentSet.size,
      shiftCount: weekdayShifts[day] || 0,
      hours: Math.round((weekdayHours[day] || 0) * 10) / 10,
    }));

    const shiftDistribution = [
      { shift: "Ca Sáng (08:00 - 12:00)", hours: Math.round(morningHours * 10) / 10 },
      { shift: "Ca Chiều (13:00 - 17:00)", hours: Math.round(afternoonHours * 10) / 10 },
    ];

    // Danh sách sinh viên đang có mặt trong phòng Lab (Live)
    const activeInLab = attendanceLogs
      .filter(
        (l) =>
          l.checkInTime &&
          !l.checkOutTime &&
          l.attendanceStatus !== "MISSING_CHECKOUT"
      )
      .map((l) => {
        const checkIn = new Date(l.checkInTime!);
        const elapsedSec = Math.max(1, Math.floor((Date.now() - checkIn.getTime()) / 1000));
        const h = Math.floor(elapsedSec / 3600);
        const m = Math.floor((elapsedSec % 3600) / 60);
        const duration = h > 0 ? `${h} giờ ${m} phút` : `${m} phút`;
        const isStale = h >= 4; // Cảnh báo nếu ở quá 4 tiếng (vượt khung ca làm việc VLU)

        return {
          id: l.id,
          studentName: l.dutySchedule.student.fullName,
          studentCode: l.dutySchedule.student.studentCode,
          labName: l.dutySchedule.labRoom.labName,
          checkInTime: l.checkInTime,
          snapshot: canViewSnapshots ? l.checkInSnapshot : null,
          scanMethod: l.scanMethod,
          duration,
          isStale,
        };
      });

    const completedLogs = validAttendanceLogs;
    const avgHours = completedLogs.length > 0
      ? Math.round((totalHoursAll / completedLogs.length) * 10) / 10
      : 0;
    const completionRate = attendanceLogs.length > 0
      ? Math.round((completedLogs.length / attendanceLogs.length) * 100)
      : 100;
    const staleCount = activeInLab.filter((s) => s.isStale).length;

    return NextResponse.json({
      success: true,
      stats: {
        totalSchedules,
        totalLogs: attendanceLogs.length,
        totalStudents: students.length,
        onTimeCount,
        lateCount,
        totalHours: Math.round(totalHoursAll * 10) / 10,
        missingCheckoutCount: attendanceLogs.filter(
          (l) => l.attendanceStatus === "MISSING_CHECKOUT"
        ).length,
        avgHours,
        completionRate,
        staleCount,
        openIncidents: openIncidentsCount,
        activeInLabCount: activeInLab.length,
      },
      shiftDistribution,
      weekdayData,
      activeInLab,
      studentStats,
      allLogs: attendanceLogs.map((l) => {
        let durationText = "--";
        if (l.checkInTime && l.checkOutTime) {
          const diffSeconds = Math.max(
            1,
            Math.floor((new Date(l.checkOutTime).getTime() - new Date(l.checkInTime).getTime()) / 1000)
          );
          const h = Math.floor(diffSeconds / 3600);
          const m = Math.floor((diffSeconds % 3600) / 60);
          const s = diffSeconds % 60;
          if (h > 0) durationText = `${h} giờ ${m} phút`;
          else if (m > 0) durationText = `${m} phút ${s} giây`;
          else durationText = `${s} giây`;
        }
        return {
          id: l.id,
          studentName: l.dutySchedule?.student?.fullName || "Chưa có tên",
          studentCode: l.dutySchedule?.student?.studentCode || "",
          className: l.dutySchedule?.student?.className || "",
          phone: l.dutySchedule?.student?.phone || "",
          email: l.dutySchedule?.student?.email || "",
          dutyDate: l.dutySchedule.dutyDate,
          shiftName: l.dutySchedule.shift.shiftName,
          labName: l.dutySchedule.labRoom.labName,
          checkInTime: l.checkInTime,
          checkOutTime: l.checkOutTime,
          attendanceStatus: l.attendanceStatus,
          totalHours: l.totalHours,
          isValidSession: isValidSession(l),
          isShortVisit: Boolean(
            l.checkInTime &&
            l.checkOutTime &&
            new Date(l.checkOutTime).getTime() - new Date(l.checkInTime).getTime() <
              SHORT_VISIT_MINUTES * 60 * 1000
          ),
          durationText: durationText,
          scanMethod: l.scanMethod,
          snapshot: canViewSnapshots ? (l.checkInSnapshot || l.checkOutSnapshot) : null,
          checkOutSnapshot: canViewSnapshots ? l.checkOutSnapshot : null,
        };
      }),
    });
  } catch (error: any) {
    console.error("GET /api/dashboard error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải dữ liệu bảng điều khiển. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}

// Giảng viên điểm danh bổ sung thủ công khi sinh viên quên thẻ
export async function handleManualAttendanceCreate(req: NextRequest, authorizedUser?: AuthorizedUser) {
  try {
    const body = await req.json();
    const { studentCode, dutyDate, checkInTimeStr, checkOutTimeStr, note } = body;

    if (!studentCode || !dutyDate || !checkInTimeStr) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập đầy đủ MSSV, ngày và giờ vào!" },
        { status: 400 }
      );
    }

    const student = await prisma.student.findUnique({
      where: { studentCode: studentCode.trim() },
    });

    if (!student) {
      return NextResponse.json(
        { success: false, message: `Không tìm thấy sinh viên có MSSV: ${studentCode}` },
        { status: 404 }
      );
    }

    let defaultLab = await prisma.labRoom.findFirst();
    let defaultShift = await prisma.shift.findFirst();

    if (!defaultLab || !defaultShift) {
      return NextResponse.json(
        { success: false, message: "Chưa cấu hình phòng lab hoặc ca trực!" },
        { status: 400 }
      );
    }

    const checkIn = new Date(`${dutyDate}T${checkInTimeStr}:00+07:00`);
    const parsedDutyDate = new Date(`${dutyDate}T00:00:00+07:00`);
    if (Number.isNaN(checkIn.getTime()) || Number.isNaN(parsedDutyDate.getTime())) {
      return NextResponse.json(
        { success: false, message: "Ngày hoặc giờ vào không hợp lệ!" },
        { status: 400 }
      );
    }

    let checkOut: Date | null = null;
    let totalHours = 0;

    if (checkOutTimeStr) {
      checkOut = new Date(`${dutyDate}T${checkOutTimeStr}:00+07:00`);
      if (Number.isNaN(checkOut.getTime())) {
        return NextResponse.json(
          { success: false, message: "Giờ ra không hợp lệ!" },
          { status: 400 }
        );
      }
      if (checkOut.getTime() <= checkIn.getTime()) {
        return NextResponse.json(
          { success: false, message: "Giờ ra phải sau giờ vào!" },
          { status: 400 }
        );
      }
      const diffMs = Math.max(1000, checkOut.getTime() - checkIn.getTime());
      totalHours = Math.round((diffMs / 3600000) * 100) / 100;
    }

    const schedule = await prisma.dutySchedule.create({
      data: {
        studentId: student.id,
        labId: defaultLab.id,
        shiftId: defaultShift.id,
        dutyDate: parsedDutyDate,
        scheduleStatus: checkOut ? "COMPLETED" : "APPROVED",
        note: note ? `[Bổ sung thủ công] ${note}` : "[Bổ sung thủ công]",
      },
    });

    const newLog = await prisma.attendanceLog.create({
      data: {
        scheduleId: schedule.id,
        scannedBarcode: student.studentCode,
        checkInTime: checkIn,
        checkOutTime: checkOut,
        totalHours,
        scanMethod: "USB_SCANNER",
        attendanceStatus: "ON_TIME",
      },
    });

    await recordAuditLog({
      req,
      actor: authorizedUser,
      action: "MANUAL_ATTENDANCE",
      target: `${student.fullName} (${student.studentCode})`,
      detail: `Ngày ${dutyDate} (${checkInTimeStr}${checkOutTimeStr ? ` - ${checkOutTimeStr}` : ""})${note ? ` • ${note}` : ""}`,
    });

    return NextResponse.json({
      success: true,
      message: `Đã ghi nhận điểm danh bổ sung cho sinh viên ${student.fullName}!`,
      logId: newLog.id,
    });
  } catch (error: any) {
    console.error("POST /api/dashboard error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể ghi nhận điểm danh bổ sung. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}

