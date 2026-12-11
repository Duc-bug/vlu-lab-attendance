import { NextRequest, NextResponse } from "next/server";
import {
  handleIncidentsGet,
  handleIncidentsPatch,
  handleIncidentsDelete,
} from "@/lib/controllers/incidents.controller";
import { requireStaffAuth } from "@/lib/auth-server";

const ALLOWED_INCIDENT_STATUSES = new Set(["OPEN", "IN_PROGRESS", "RESOLVED"]);

export async function GET(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }
  return handleIncidentsGet(req);
}

export async function PATCH(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const body = await req.clone().json().catch(() => null);
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    typeof body.id !== "string" ||
    !body.id.trim() ||
    body.id.trim().length > 100 ||
    typeof body.incidentStatus !== "string" ||
    !ALLOWED_INCIDENT_STATUSES.has(body.incidentStatus)
  ) {
    return NextResponse.json({ success: false, message: "ID hoặc trạng thái sự cố không hợp lệ!" }, { status: 400 });
  }

  return handleIncidentsPatch(req);
}

export async function DELETE(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }
  return handleIncidentsDelete(req);
}
