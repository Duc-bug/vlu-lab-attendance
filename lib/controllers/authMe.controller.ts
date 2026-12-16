import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE_NAME, verifySignedSessionToken } from "@/lib/auth-server";

export async function handleAuthMe(req: NextRequest) {
  try {
    const rawCookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const verified = verifySignedSessionToken(rawCookie);

    if (!verified.valid) {
      return NextResponse.json({ success: false, user: null }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: verified.payload.id },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        role: true,
        phone: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return NextResponse.json({ success: false, user: null }, { status: 401 });
    }

    return NextResponse.json({ success: true, user });
  } catch {
    return NextResponse.json({ success: false, user: null }, { status: 401 });
  }
}
