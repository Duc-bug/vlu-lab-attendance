import { NextRequest, NextResponse } from "next/server";
import { handleQrSession } from "@/lib/controllers/qrSession.controller";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const labCode = req.nextUrl.searchParams.get("labCode");
  if (labCode !== null && labCode !== "" && !/^[A-Za-z0-9._-]{1,32}$/.test(labCode)) {
    return NextResponse.json(
      { success: false, message: "Mã phòng Lab không hợp lệ!" },
      { status: 400 }
    );
  }
  return handleQrSession(req);
}
