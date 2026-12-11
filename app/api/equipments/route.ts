import { NextRequest, NextResponse } from "next/server";
import {
  handleEquipmentsGet,
  handleEquipmentsPost,
  handleEquipmentsPatch,
  handleEquipmentsDelete,
} from "@/lib/controllers/equipments.controller";
import { requireStaffAuth } from "@/lib/auth-server";

const ALLOWED_EQUIPMENT_STATUSES = new Set(["GOOD", "BROKEN", "REPAIRING"]);
const ALLOWED_EQUIPMENT_CATEGORIES = new Set(["PC", "MONITOR", "PROJECTOR", "AIR_CONDITIONER", "NETWORK", "PERIPHERAL"]);

async function requireAdmin(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }
  if (auth.user.role !== "ADMIN") {
    return NextResponse.json(
      { success: false, message: "Chỉ Quản trị viên (Admin) mới có quyền quản lý thiết bị." },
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
  return handleEquipmentsGet(req);
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const body = await req.clone().json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ success: false, message: "Dữ liệu gửi lên không hợp lệ!" }, { status: 400 });
  }

  const { equipmentBarcode, equipmentName, category = "PC", labId, specifications } = body;
  if (
    typeof equipmentBarcode !== "string" ||
    !equipmentBarcode.trim() ||
    equipmentBarcode.trim().length > 64 ||
    typeof equipmentName !== "string" ||
    !equipmentName.trim() ||
    equipmentName.trim().length > 150 ||
    typeof labId !== "string" ||
    !labId.trim() ||
    labId.trim().length > 100
  ) {
    return NextResponse.json(
      { success: false, message: "Vui lòng nhập đầy đủ Mã vạch, Tên máy và Phòng Lab hợp lệ!" },
      { status: 400 }
    );
  }
  if (typeof category !== "string" || !ALLOWED_EQUIPMENT_CATEGORIES.has(category)) {
    return NextResponse.json({ success: false, message: "Loại thiết bị không hợp lệ!" }, { status: 400 });
  }
  if (specifications !== undefined && specifications !== null && (typeof specifications !== "string" || specifications.length > 1000)) {
    return NextResponse.json({ success: false, message: "Thông số cấu hình vượt quá độ dài cho phép!" }, { status: 400 });
  }

  return handleEquipmentsPost(req);
}

export async function PATCH(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const body = await req.clone().json().catch(() => null);
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    typeof body.id !== "string" ||
    !body.id.trim() ||
    body.id.trim().length > 100 ||
    typeof body.status !== "string" ||
    !ALLOWED_EQUIPMENT_STATUSES.has(body.status)
  ) {
    return NextResponse.json({ success: false, message: "ID hoặc trạng thái thiết bị không hợp lệ!" }, { status: 400 });
  }

  return handleEquipmentsPatch(req);
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  return handleEquipmentsDelete(req);
}
