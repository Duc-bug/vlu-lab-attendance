import prisma from "@/lib/prisma";
import { classifyOpenSession } from "@/lib/attendance-rules";

const MISSING_CHECKOUT = "MISSING_CHECKOUT";
export const SNAPSHOT_RETENTION_DAYS = 90;

/**
 * Xóa ảnh chụp webcam (Base64) của các bản ghi điểm danh
 * nhưng vẫn giữ nguyên thời gian check-in/check-out và tổng số giờ trực.
 * Nếu retentionDays <= 0 sẽ dọn toàn bộ ảnh chụp webcam hiện có.
 */
export async function purgeExpiredSnapshots(
  retentionDays: number = 0
): Promise<{ purgedCount: number; cutoffDate: Date | null }> {
  const hasCutoff = retentionDays > 0;
  const cutoffDate = hasCutoff
    ? new Date(Date.now() - Math.floor(retentionDays) * 24 * 60 * 60 * 1000)
    : null;

  const result = await prisma.attendanceLog.updateMany({
    where: {
      ...(cutoffDate ? { createdAt: { lt: cutoffDate } } : {}),
      OR: [
        { checkInSnapshot: { not: null } },
        { checkOutSnapshot: { not: null } },
      ],
    },
    data: {
      checkInSnapshot: null,
      checkOutSnapshot: null,
    },
  });

  return { purgedCount: result.count, cutoffDate };
}

export async function closeAsMissingCheckout(logId: string): Promise<boolean> {
  const result = await prisma.attendanceLog.updateMany({
    where: {
      id: logId,
      checkOutTime: null,
      attendanceStatus: { not: MISSING_CHECKOUT },
    },
    data: {
      attendanceStatus: MISSING_CHECKOUT,
      checkOutTime: null,
      totalHours: 0,
    },
  });

  return result.count > 0;
}

export async function closeStaleOpenSessions(now: Date): Promise<{
  closedCount: number;
  studentCodes: string[];
}> {
  const openLogs = await prisma.attendanceLog.findMany({
    where: {
      checkOutTime: null,
      attendanceStatus: { not: MISSING_CHECKOUT },
    },
    select: {
      id: true,
      checkInTime: true,
      scannedBarcode: true,
    },
  });

  const staleLogs = openLogs.filter(
    (log) =>
      log.checkInTime &&
      classifyOpenSession(log.checkInTime, now) !== "VALID"
  );
  const closedStudentCodes = new Set<string>();
  let closedCount = 0;

  for (const log of staleLogs) {
    try {
      if (await closeAsMissingCheckout(log.id)) {
        closedCount += 1;
        closedStudentCodes.add(log.scannedBarcode);
      }
    } catch (error) {
      console.error(`Không thể tự đóng lượt tồn đọng ${log.id}:`, error);
    }
  }

  return { closedCount, studentCodes: Array.from(closedStudentCodes) };
}
