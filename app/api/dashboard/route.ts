import { NextRequest, NextResponse } from "next/server";
import { handleDashboardGet, handleManualAttendanceCreate } from "@/lib/controllers/dashboard.controller";
import { requireStaffAuth } from "@/lib/auth-server";

export async function GET(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }
  return handleDashboardGet(req, auth.user);
}

export async function POST(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const body = await req.clone().json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ success: false, message: "Dữ liệu gửi lên không hợp lệ!" }, { status: 400 });
  }

  const { studentCode, dutyDate, checkInTimeStr, checkOutTimeStr, note } = body;
  if (
    typeof studentCode !== "string" ||
    !studentCode.trim() ||
    studentCode.trim().length > 32 ||
    typeof dutyDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dutyDate.trim()) ||
    typeof checkInTimeStr !== "string" ||
    !/^\d{2}:\d{2}$/.test(checkInTimeStr.trim())
  ) {
    return NextResponse.json(
      { success: false, message: "Vui lòng nhập đầy đủ MSSV, ngày và giờ vào hợp lệ!" },
      { status: 400 }
    );
  }

  if (
    checkOutTimeStr !== undefined &&
    checkOutTimeStr !== null &&
    checkOutTimeStr !== "" &&
    (typeof checkOutTimeStr !== "string" || !/^\d{2}:\d{2}$/.test(checkOutTimeStr.trim()))
  ) {
    return NextResponse.json(
      { success: false, message: "Giờ ra không đúng định dạng HH:MM!" },
      { status: 400 }
    );
  }

  if (note !== undefined && note !== null && (typeof note !== "string" || note.length > 300)) {
    return NextResponse.json(
      { success: false, message: "Ghi chú tối đa 300 ký tự!" },
      { status: 400 }
    );
  }

  return handleManualAttendanceCreate(req, auth.user);
}
