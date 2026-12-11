import { NextRequest, NextResponse } from "next/server";
import {
  handleSchedulesGet,
  handleSchedulesPost,
  handleSchedulesDelete,
} from "@/lib/controllers/schedules.controller";
import { requireStaffAuth } from "@/lib/auth-server";

async function requireAdmin(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }
  if (auth.user.role !== "ADMIN") {
    return NextResponse.json(
      { success: false, message: "Chỉ Quản trị viên (Admin) mới có quyền thay đổi lịch phân công." },
      { status: 403 }
    );
  }
  return null;
}

export async function GET(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }
  return handleSchedulesGet(req);
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const body = await req.clone().json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ success: false, message: "Dữ liệu gửi lên không hợp lệ!" }, { status: 400 });
  }

  const { userId, labId, shiftId, dutyDate, note } = body;
  if (
    typeof userId !== "string" ||
    !userId.trim() ||
    userId.trim().length > 100 ||
    typeof labId !== "string" ||
    !labId.trim() ||
    labId.trim().length > 100 ||
    typeof shiftId !== "string" ||
    !shiftId.trim() ||
    shiftId.trim().length > 100 ||
    typeof dutyDate !== "string" ||
    Number.isNaN(new Date(dutyDate).getTime())
  ) {
    return NextResponse.json({ success: false, message: "Thông tin lịch phân công không hợp lệ!" }, { status: 400 });
  }

  if (note !== undefined && note !== null && (typeof note !== "string" || note.length > 500)) {
    return NextResponse.json({ success: false, message: "Ghi chú tối đa 500 ký tự!" }, { status: 400 });
  }

  return handleSchedulesPost(req);
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  return handleSchedulesDelete(req);
}
