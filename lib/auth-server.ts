import crypto from "crypto";
import { NextRequest } from "next/server";
import prisma from "./prisma";

export const SESSION_COOKIE_NAME = "vlu_user_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 ngày

const SESSION_SECRET =
  process.env.JWT_SECRET ||
  process.env.QR_JWT_SECRET ||
  "vlu_lab_session_hmac_secret_2026";

export interface AuthorizedUser {
  id: string;
  username: string;
  fullName: string;
  email: string;
  role: string;
}

export interface SessionTokenInput {
  id: string;
  username: string;
  email: string;
  role: string;
}

export interface SessionTokenPayload extends SessionTokenInput {
  iat: number;
  exp: number;
}

export function getSessionCookieOptions(maxAge: number = SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

/**
 * Tạo chuỗi token phiên đăng nhập ký bằng HMAC-SHA256 (<base64url(payload)>.<base64url(hmac)>)
 */
export function createSignedSessionToken(
  payload: SessionTokenInput,
  ttlSeconds: number = SESSION_TTL_SECONDS
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const safeTtl = Number.isFinite(ttlSeconds) ? Math.floor(ttlSeconds) : SESSION_TTL_SECONDS;
  const tokenPayload: SessionTokenPayload = {
    id: String(payload.id).trim(),
    username: String(payload.username).trim(),
    email: String(payload.email).trim().toLowerCase(),
    role: String(payload.role).trim(),
    iat: nowSec,
    exp: nowSec + safeTtl,
  };

  const payloadBase64 = Buffer.from(JSON.stringify(tokenPayload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payloadBase64)
    .digest("base64url");

  return `${payloadBase64}.${signature}`;
}

/**
 * Xác thực token phiên đăng nhập đã ký HMAC-SHA256 và kiểm tra hạn sử dụng.
 * Từ chối cookie JSON chưa ký kiểu cũ, payload bị sửa, chữ ký sai hoặc token đã hết hạn.
 */
export function verifySignedSessionToken(
  raw: string | null | undefined
):
  | { valid: true; payload: SessionTokenPayload }
  | { valid: false; error: string } {
  if (!raw || typeof raw !== "string") {
    return { valid: false, error: "Thiếu token phiên đăng nhập." };
  }

  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4096) {
    return { valid: false, error: "Token phiên đăng nhập không hợp lệ." };
  }

  const parts = trimmed.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, error: "Định dạng token phiên đăng nhập không hợp lệ." };
  }

  const [payloadBase64, signature] = parts;
  const expectedSignature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payloadBase64)
    .digest("base64url");

  // So sánh độ dài theo byte UTF-8 trước khi gọi timingSafeEqual để tránh RangeError
  const sigByteLength = Buffer.byteLength(signature, "utf8");
  const expectedByteLength = Buffer.byteLength(expectedSignature, "utf8");
  if (sigByteLength !== expectedByteLength) {
    return { valid: false, error: "Chữ ký phiên đăng nhập không hợp lệ." };
  }

  const isValidSig = crypto.timingSafeEqual(
    Buffer.from(signature, "utf8"),
    Buffer.from(expectedSignature, "utf8")
  );
  if (!isValidSig) {
    return { valid: false, error: "Chữ ký phiên đăng nhập không hợp lệ." };
  }

  let parsed: any;
  try {
    const jsonStr = Buffer.from(payloadBase64, "base64url").toString("utf8");
    parsed = JSON.parse(jsonStr);
  } catch {
    return { valid: false, error: "Dữ liệu phiên đăng nhập bị hỏng." };
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    typeof parsed.id !== "string" ||
    !parsed.id.trim() ||
    typeof parsed.username !== "string" ||
    !parsed.username.trim() ||
    typeof parsed.email !== "string" ||
    typeof parsed.role !== "string" ||
    typeof parsed.iat !== "number" ||
    !Number.isFinite(parsed.iat) ||
    typeof parsed.exp !== "number" ||
    !Number.isFinite(parsed.exp)
  ) {
    return { valid: false, error: "Dữ liệu phiên đăng nhập không đầy đủ." };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec >= parsed.exp) {
    return { valid: false, error: "Phiên đăng nhập đã hết hạn." };
  }

  return {
    valid: true,
    payload: {
      id: parsed.id.trim(),
      username: parsed.username.trim(),
      email: parsed.email.trim().toLowerCase(),
      role: parsed.role.trim(),
      iat: parsed.iat,
      exp: parsed.exp,
    },
  };
}

/**
 * Xác thực quyền Admin hoặc Giảng viên trên Backend API.
 * Chỉ chấp nhận cookie HttpOnly `vlu_user_session` đã được ký HMAC hợp lệ và đối chiếu trực tiếp với CSDL.
 */
export async function requireStaffAuth(req: NextRequest): Promise<
  | { authorized: true; user: AuthorizedUser }
  | { authorized: false; status: number; message: string }
> {
  try {
    const rawCookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const verified = verifySignedSessionToken(rawCookie);

    if (!verified.valid) {
      return {
        authorized: false,
        status: 401,
        message: "Chưa đăng nhập hoặc phiên đã hết hạn! Chỉ Admin hoặc Giảng viên mới có quyền thực hiện thao tác này.",
      };
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: verified.payload.id },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        role: true,
        isActive: true,
      },
    });

    if (!dbUser || !dbUser.isActive) {
      return {
        authorized: false,
        status: 403,
        message: "Tài khoản không tồn tại hoặc đã bị vô hiệu hóa!",
      };
    }

    if (dbUser.role !== "ADMIN" && dbUser.role !== "LECTURER") {
      return {
        authorized: false,
        status: 403,
        message: "Không đủ quyền! Chỉ Quản trị viên hoặc Giảng viên mới được phép thực hiện thao tác này.",
      };
    }

    return {
      authorized: true,
      user: {
        id: dbUser.id,
        username: dbUser.username,
        fullName: dbUser.fullName,
        email: dbUser.email,
        role: dbUser.role,
      },
    };
  } catch (error: any) {
    console.error("requireStaffAuth error:", error);
    return {
      authorized: false,
      status: 500,
      message: "Lỗi xác thực quyền truy cập. Vui lòng thử lại.",
    };
  }
}

export async function requireAdminAuth(req: NextRequest): Promise<
  | { authorized: true; user: AuthorizedUser }
  | { authorized: false; status: number; message: string }
> {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) return auth;
  if (auth.user.role !== "ADMIN") {
    return {
      authorized: false,
      status: 403,
      message: "Chỉ Quản trị viên (Admin) mới được phép sửa giờ ra.",
    };
  }
  return auth;
}
