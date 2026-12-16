import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/password";
import {
  createSignedSessionToken,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
} from "@/lib/auth-server";

const LEGACY_SEED_HASH = "$2a$12$K8y4P9Q8y9qGg4.x0G2m4.bL2yB8x6fQ7cT2s7G5k3sP1u6t2A8Qy";

const LOGIN_RATE_WINDOW_MS = 5 * 60 * 1000; // 5 phút
const LOGIN_MAX_FAILED_ATTEMPTS = 10;

interface LoginRateEntry {
  count: number;
  resetAt: number;
}

const loginRateStore = new Map<string, LoginRateEntry>();

function pruneLoginRateStore(nowMs: number) {
  if (loginRateStore.size < 500) return;
  loginRateStore.forEach((entry, key) => {
    if (entry.resetAt <= nowMs) {
      loginRateStore.delete(key);
    }
  });
}

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  return realIp || "127.0.0.1";
}

function recordFailedAttempt(rateKey: string, nowMs: number) {
  pruneLoginRateStore(nowMs);
  const existing = loginRateStore.get(rateKey);
  if (!existing || existing.resetAt <= nowMs) {
    loginRateStore.set(rateKey, { count: 1, resetAt: nowMs + LOGIN_RATE_WINDOW_MS });
  } else {
    existing.count += 1;
  }
}

export async function handleAuthLogin(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập Email / MSSV và Mật khẩu!" },
        { status: 400 }
      );
    }

    const { identifier, password } = body;

    if (typeof identifier !== "string" || !identifier.trim() || typeof password !== "string" || !password) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập Email / MSSV và Mật khẩu!" },
        { status: 400 }
      );
    }
    if (identifier.length > 190 || password.length > 128) {
      return NextResponse.json({ success: false, message: "Thông tin đăng nhập vượt quá độ dài cho phép." }, { status: 400 });
    }

    const cleanId = identifier.trim();
    const nowMs = Date.now();
    const rateKey = `${getClientIp(req)}:${cleanId.toLowerCase()}`;
    const rateEntry = loginRateStore.get(rateKey);

    if (rateEntry && rateEntry.resetAt > nowMs && rateEntry.count >= LOGIN_MAX_FAILED_ATTEMPTS) {
      const retryAfterSec = Math.max(1, Math.ceil((rateEntry.resetAt - nowMs) / 1000));
      return NextResponse.json(
        {
          success: false,
          message: "Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau ít phút!",
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSec) },
        }
      );
    }

    // Tìm kiếm giảng viên / quản trị viên theo email hoặc username không phân biệt hoa/thường
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: cleanId, mode: "insensitive" } },
          { email: { equals: cleanId, mode: "insensitive" } },
        ],
      },
    });

    if (!user) {
      recordFailedAttempt(rateKey, nowMs);
      return NextResponse.json(
        { success: false, message: "Tài khoản Giảng viên / Quản trị viên không tồn tại trên hệ thống!" },
        { status: 404 }
      );
    }

    if (!user.isActive) {
      const isPending = user.role === "PENDING";
      return NextResponse.json(
        {
          success: false,
          message: isPending
            ? "Tài khoản của bạn đang chờ Quản trị viên (Admin) xét duyệt trước khi sử dụng. Vui lòng liên hệ Admin phòng Lab!"
            : "Tài khoản của bạn đã bị tạm khóa bởi Quản trị viên. Vui lòng liên hệ Ban quản lý phòng Lab!",
        },
        { status: 403 }
      );
    }

    // Chỉ hỗ trợ migrate hash cũ khi tài khoản vẫn còn dùng LEGACY_SEED_HASH
    const isLegacySeedLogin = user.passwordHash === LEGACY_SEED_HASH && password === "123456";
    const isValidPass = isLegacySeedLogin || (await verifyPassword(password, user.passwordHash));
    if (!isValidPass) {
      recordFailedAttempt(rateKey, nowMs);
      return NextResponse.json(
        { success: false, message: "Mật khẩu không chính xác!" },
        { status: 401 }
      );
    }

    loginRateStore.delete(rateKey);

    if (isLegacySeedLogin) {
      await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
    }

    const userData = {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      phone: user.phone,
    };

    const signedSessionToken = createSignedSessionToken({
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
    });

    const response = NextResponse.json({
      success: true,
      message: `Đăng nhập thành công với vai trò ${user.role}!`,
      user: userData,
    });

    // Thiết lập cookie HttpOnly đã ký HMAC-SHA256
    response.cookies.set(SESSION_COOKIE_NAME, signedSessionToken, getSessionCookieOptions());

    return response;
  } catch (error: any) {
    console.error("Lỗi đăng nhập:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi máy chủ khi đăng nhập. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}
