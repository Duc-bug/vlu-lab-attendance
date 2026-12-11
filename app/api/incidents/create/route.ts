import { NextRequest, NextResponse } from "next/server";
import { handleIncidentsCreate } from "@/lib/controllers/incidentsCreate.controller";
import { requireStaffAuth } from "@/lib/auth-server";

const ALLOWED_SEVERITIES = new Set(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);

export async function POST(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const body = await req.clone().json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ success: false, message: "Dữ liệu gửi lên không hợp lệ!" }, { status: 400 });
  }

  const { equipmentId, title, description = "", severity = "MEDIUM" } = body;
  if (
    typeof equipmentId !== "string" ||
    !equipmentId.trim() ||
    equipmentId.trim().length > 100 ||
    typeof title !== "string" ||
    !title.trim() ||
    title.trim().length > 200
  ) {
    return NextResponse.json(
      { success: false, message: "Vui lòng cung cấp mã thiết bị và tiêu đề sự cố hợp lệ!" },
      { status: 400 }
    );
  }
  if (typeof description !== "string" || description.length > 2000) {
    return NextResponse.json({ success: false, message: "Mô tả sự cố tối đa 2000 ký tự!" }, { status: 400 });
  }
  if (typeof severity !== "string" || !ALLOWED_SEVERITIES.has(severity)) {
    return NextResponse.json({ success: false, message: "Mức độ nghiêm trọng không hợp lệ!" }, { status: 400 });
  }

  return handleIncidentsCreate(req);
}
