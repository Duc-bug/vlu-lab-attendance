import { NextRequest, NextResponse } from "next/server";
import { requireStaffAuth } from "@/lib/auth-server";
import { purgeExpiredSnapshots } from "@/lib/attendance-maintenance";
import { recordAuditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffAuth(req);
    if (!auth.authorized) {
      const denied = auth as { authorized: false; status: number; message: string };
      return NextResponse.json(
        { success: false, message: denied.message },
        { status: denied.status }
      );
    }

    if (auth.user.role !== "ADMIN") {
      return NextResponse.json(
        {
          success: false,
          message: "Chỉ Quản trị viên (ADMIN) mới có quyền dọn dẹp ảnh chụp điểm danh cũ!",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawDays = Number(body?.retentionDays);
    const retentionDays =
      Number.isFinite(rawDays) && rawDays > 0 ? Math.min(3650, Math.floor(rawDays)) : 0;

    const { purgedCount, cutoffDate } = await purgeExpiredSnapshots(retentionDays);

    await recordAuditLog({
      req,
      actor: auth.user,
      action: "PURGE_SNAPSHOTS",
      target: `Dọn ${purgedCount} ảnh chụp webcam`,
      detail: cutoffDate
        ? `Xóa ảnh chụp webcam trước ngày ${cutoffDate.toISOString().slice(0, 10)}.`
        : "Xóa toàn bộ ảnh chụp webcam đã lưu (giữ nguyên dữ liệu giờ trực).",
    });

    return NextResponse.json({
      success: true,
      purgedCount,
      retentionDays,
      message:
        purgedCount > 0
          ? `Đã dọn ${purgedCount} ảnh chụp webcam (vẫn giữ nguyên dữ liệu giờ trực).`
          : "Không có ảnh chụp webcam nào cần dọn dẹp.",
    });
  } catch (error: any) {
    console.error("POST /api/attendance/purge-snapshots error:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi khi dọn ảnh điểm danh cũ." },
      { status: 500 }
    );
  }
}
