import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireStaffAuth } from "@/lib/auth-server";
import { generatePersonalQrToken } from "@/lib/qr-security";
import { generateQrImageAssets, sendPersonalQrEmail } from "@/lib/mailer";
import { recordAuditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * GET /api/students/qr?studentId=...&ttlDays=0
 * Lấy ảnh QR PNG (dataUrl) + token cá nhân của 1 sinh viên (chỉ Admin/Giảng viên).
 */
export async function GET(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  try {
    const studentId = (req.nextUrl.searchParams.get("studentId") || "").trim();
    const rawTtl = Number(req.nextUrl.searchParams.get("ttlDays") || "0");
    const ttlDays = Number.isFinite(rawTtl) ? Math.min(3650, Math.max(0, Math.floor(rawTtl))) : 0;

    if (!studentId || studentId.length > 100) {
      return NextResponse.json({ success: false, message: "Thiếu studentId!" }, { status: 400 });
    }

    const student = await prisma.student.findUnique({ where: { id: studentId } });
    if (!student) {
      return NextResponse.json({ success: false, message: "Không tìm thấy sinh viên!" }, { status: 404 });
    }

    const { token, expiresAtSec } = generatePersonalQrToken(
      student.studentCode,
      student.qrVersion,
      ttlDays
    );
    const assets = await generateQrImageAssets(token);

    return NextResponse.json({
      success: true,
      qrToken: token,
      qrDataUrl: assets.dataUrl,
      qrVersion: student.qrVersion,
      qrSentAt: student.qrSentAt,
      expiresAtSec,
      student: {
        id: student.id,
        studentCode: student.studentCode,
        fullName: student.fullName,
        email: student.email,
        className: student.className,
        qrVersion: student.qrVersion,
        qrSentAt: student.qrSentAt,
      },
    });
  } catch (error: any) {
    console.error("QR GET error:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi tạo mã QR. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/students/qr
 * Body: { studentId, action: "SEND_EMAIL" | "REISSUE", ttlDays?: number, sendEmail?: boolean }
 * Chỉ Admin / Giảng viên mới có quyền gửi mail hoặc thu hồi & cấp lại mã QR mới.
 */
export async function POST(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ success: false, message: "Dữ liệu gửi lên không hợp lệ!" }, { status: 400 });
    }
    const studentId = typeof body?.studentId === "string" ? body.studentId.trim() : "";
    const action = typeof body?.action === "string" ? body.action.trim().toUpperCase() : "SEND_EMAIL";
    if (action !== "SEND_EMAIL" && action !== "REISSUE") {
      return NextResponse.json({ success: false, message: "Hành động không hợp lệ!" }, { status: 400 });
    }
    const rawTtl = Number(body?.ttlDays || 0);
    const ttlDays = Number.isFinite(rawTtl) ? Math.min(3650, Math.max(0, Math.floor(rawTtl))) : 0;
    const shouldSendEmail = action === "SEND_EMAIL" || Boolean(body?.sendEmail);

    if (!studentId || studentId.length > 100) {
      return NextResponse.json({ success: false, message: "Thiếu studentId!" }, { status: 400 });
    }

    let student = await prisma.student.findUnique({ where: { id: studentId } });
    if (!student) {
      return NextResponse.json({ success: false, message: "Không tìm thấy sinh viên!" }, { status: 404 });
    }

    if (action === "REISSUE") {
      student = await prisma.student.update({
        where: { id: studentId },
        data: {
          qrVersion: { increment: 1 },
          qrSentAt: null,
        },
      });
    }

    const { token, expiresAtSec } = generatePersonalQrToken(
      student.studentCode,
      student.qrVersion,
      ttlDays
    );
    const assets = await generateQrImageAssets(token);

    if (shouldSendEmail) {
      const emailResult = await sendPersonalQrEmail({
        to: student.email,
        fullName: student.fullName,
        studentCode: student.studentCode,
        className: student.className,
        qrToken: token,
        qrVersion: student.qrVersion,
        expiresAtSec,
        qrBase64Raw: assets.base64Raw,
      });

      if (emailResult.sent) {
        student = await prisma.student.update({
          where: { id: student.id },
          data: { qrSentAt: new Date() },
        });
      }

      await recordAuditLog({
        actor: auth.user,
        action: action === "REISSUE" ? "QR_REISSUE" : "QR_SEND_EMAIL",
        target: `${student.fullName} (${student.studentCode})`,
        detail:
          action === "REISSUE"
            ? `Thu hồi mã cũ & cấp mã mới (v${student.qrVersion})${emailResult.sent ? ", đã gửi email" : ""}`
            : emailResult.sent
              ? `Gửi thẻ QR qua email ${student.email}`
              : `Gửi email thất bại: ${emailResult.message}`,
      });

      return NextResponse.json({
        success: true,
        qrToken: token,
        qrDataUrl: assets.dataUrl,
        qrVersion: student.qrVersion,
        qrSentAt: student.qrSentAt,
        expiresAtSec,
        emailResult,
        message:
          action === "REISSUE"
            ? `Đã thu hồi mã cũ và cấp lại Thẻ QR mới (${emailResult.sent ? "đã gửi email" : emailResult.message})`
            : emailResult.message,
      });
    }

    await recordAuditLog({
      actor: auth.user,
      action: "QR_REISSUE",
      target: `${student.fullName} (${student.studentCode})`,
      detail: `Thu hồi mã cũ & cấp mã mới (v${student.qrVersion}), reset trạng thái gửi QR`,
    });

    return NextResponse.json({
      success: true,
      qrToken: token,
      qrDataUrl: assets.dataUrl,
      qrVersion: student.qrVersion,
      qrSentAt: student.qrSentAt,
      expiresAtSec,
      message: "Đã thu hồi mã cũ và cấp lại Thẻ QR mới!",
    });
  } catch (error: any) {
    console.error("QR POST error:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi xử lý Thẻ QR. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}
