import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { recordAuditLog } from "@/lib/audit";
import { requireStaffAuth } from "@/lib/auth-server";

async function requireAdmin(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return {
      ok: false as const,
      response: NextResponse.json({ success: false, message: auth.message }, { status: auth.status }),
    };
  }
  if (auth.user.role !== "ADMIN") {
    return {
      ok: false as const,
      response: NextResponse.json(
        { success: false, message: "Chỉ Quản trị viên (Admin) mới có quyền quản lý tài khoản." },
        { status: 403 }
      ),
    };
  }
  return { ok: true as const, user: auth.user };
}

export async function handleUsersGet(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin.ok) return admin.response;

  try {
    const users = await prisma.user.findMany({
      where: {
        username: { not: "admin" },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
      },
    });

    return NextResponse.json({ success: true, users });
  } catch (error: any) {
    console.error("GET /api/users error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách người dùng. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}

export async function handleUsersPost(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin.ok) return admin.response;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, message: "Dữ liệu gửi lên không hợp lệ!" },
        { status: 400 }
      );
    }

    const { studentCode, fullName, email, phone = "", password = "" } = body;

    if (typeof studentCode !== "string" || typeof fullName !== "string" || typeof email !== "string") {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập đầy đủ tên đăng nhập/mã, họ và tên và email!" },
        { status: 400 }
      );
    }

    const cleanCode = studentCode.trim();
    const cleanFullName = fullName.trim();
    const cleanMail = email.trim().toLowerCase();
    const cleanPhone = typeof phone === "string" ? phone.trim() : "";

    if (!cleanCode || !cleanFullName || !cleanMail) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập đầy đủ tên đăng nhập/mã, họ và tên và email!" },
        { status: 400 }
      );
    }

    if (cleanCode.length < 2 || cleanCode.length > 32 || !/^[A-Za-z0-9._-]+$/.test(cleanCode)) {
      return NextResponse.json(
        { success: false, message: "Tên đăng nhập/mã phải dài 2–32 ký tự và không chứa ký tự đặc biệt!" },
        { status: 400 }
      );
    }
    if (cleanFullName.length < 2 || cleanFullName.length > 120) {
      return NextResponse.json(
        { success: false, message: "Họ và tên phải dài 2–120 ký tự!" },
        { status: 400 }
      );
    }
    if (cleanMail.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanMail)) {
      return NextResponse.json(
        { success: false, message: "Địa chỉ email không hợp lệ!" },
        { status: 400 }
      );
    }
    if (cleanPhone.length > 20) {
      return NextResponse.json(
        { success: false, message: "Số điện thoại vượt quá độ dài cho phép!" },
        { status: 400 }
      );
    }

    const safeRole = "LECTURER";
    const rawPassword = typeof password === "string" ? password.trim() : "";
    const userPassword = rawPassword.length > 0 ? rawPassword : "123456";
    if (userPassword.length < 6 || userPassword.length > 128) {
      return NextResponse.json(
        { success: false, message: "Mật khẩu phải có từ 6 đến 128 ký tự!" },
        { status: 400 }
      );
    }

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { username: cleanCode },
          { username: cleanCode.toLowerCase() },
          { email: cleanMail },
        ],
      },
    });

    if (existingUser) {
      return NextResponse.json(
        { success: false, message: "Tên đăng nhập hoặc Email này đã tồn tại trong hệ thống!" },
        { status: 400 }
      );
    }

    const user = await prisma.user.create({
      data: {
        username: cleanCode,
        fullName: cleanFullName,
        email: cleanMail,
        passwordHash: await hashPassword(userPassword),
        phone: cleanPhone || null,
        role: safeRole,
        isActive: true,
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
      },
    });

    await recordAuditLog({
      req,
      actor: admin.user,
      action: "USER_CREATE",
      target: `${user.fullName} (${user.username})`,
      detail: `Tạo tài khoản mới • Vai trò: ${user.role}`,
    });

    return NextResponse.json({ success: true, user });
  } catch (error: any) {
    if (error.code === "P2002") {
      return NextResponse.json(
        { success: false, message: "Tên đăng nhập hoặc Email này đã tồn tại trong hệ thống!" },
        { status: 400 }
      );
    }
    console.error("POST /api/users error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tạo tài khoản. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}

export async function handleUsersDelete(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin.ok) return admin.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = (searchParams.get("id") || "").trim();

    if (!id || id.length > 100) {
      return NextResponse.json({ success: false, message: "Thiếu ID người dùng!" }, { status: 400 });
    }

    const existingUser = await prisma.user.findUnique({ where: { id } });
    if (!existingUser) {
      return NextResponse.json({ success: false, message: "Không tìm thấy người dùng!" }, { status: 404 });
    }

    if (existingUser.username === "admin" || existingUser.id === admin.user.id) {
      return NextResponse.json(
        { success: false, message: "Không thể xóa tài khoản Quản trị viên gốc (admin)!" },
        { status: 403 }
      );
    }

    await prisma.user.delete({
      where: { id },
    });

    await recordAuditLog({
      req,
      actor: admin.user,
      action: "USER_DELETE",
      target: `${existingUser.fullName} (${existingUser.username})`,
      detail: `Xóa tài khoản (${existingUser.role})`,
    });

    return NextResponse.json({ success: true, message: "Đã xóa người dùng thành công!" });
  } catch (error: any) {
    console.error("DELETE /api/users error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể xóa người dùng. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}

export async function handleUsersPatch(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin.ok) return admin.response;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, message: "Thiếu ID hoặc trạng thái hợp lệ!" },
        { status: 400 }
      );
    }

    const id = typeof body.id === "string" ? body.id.trim() : "";
    const { isActive } = body;

    if (!id || id.length > 100 || typeof isActive !== "boolean") {
      return NextResponse.json(
        { success: false, message: "Thiếu ID hoặc trạng thái hợp lệ!" },
        { status: 400 }
      );
    }

    const existingUser = await prisma.user.findUnique({ where: { id } });
    if (!existingUser) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy người dùng!" },
        { status: 404 }
      );
    }

    if (existingUser.username === "admin" || (existingUser.id === admin.user.id && !isActive)) {
      return NextResponse.json(
        { success: false, message: "Không thể thay đổi trạng thái Quản trị viên gốc!" },
        { status: 403 }
      );
    }

    const isApproveFromPending = isActive && existingUser.role === "PENDING";
    const updateData: { isActive: boolean; role?: string } = { isActive };
    if (isApproveFromPending) {
      updateData.role = "LECTURER";
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
      },
    });

    const isUnlock = isActive && !isApproveFromPending;
    const auditDetail = isApproveFromPending
      ? "Duyệt kích hoạt tài khoản đăng ký mới"
      : isUnlock
      ? "Mở khóa tài khoản"
      : "Tạm khóa tài khoản";

    await recordAuditLog({
      req,
      actor: admin.user,
      action: isActive ? "USER_APPROVE" : "USER_DEACTIVATE",
      target: `${updatedUser.fullName} (${updatedUser.username})`,
      detail: auditDetail,
    });

    const successMessage = isApproveFromPending
      ? "Đã duyệt và kích hoạt tài khoản thành công!"
      : isUnlock
      ? "Đã mở khóa tài khoản thành công!"
      : "Đã tạm khóa tài khoản!";

    return NextResponse.json({
      success: true,
      message: successMessage,
      user: updatedUser,
    });
  } catch (error: any) {
    console.error("PATCH /api/users error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể cập nhật tài khoản. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}
