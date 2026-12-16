import { NextResponse } from "next/server";
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from "@/lib/auth-server";

export async function handleAuthLogout() {
  const response = NextResponse.json({ success: true, message: "Đăng xuất thành công!" });
  response.cookies.set(SESSION_COOKIE_NAME, "", getSessionCookieOptions(0));
  return response;
}
