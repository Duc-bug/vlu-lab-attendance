import os from "os";
import { NextRequest, NextResponse } from "next/server";
import { generateQrSessionToken } from "@/lib/qr-security";

// Hàm lấy địa chỉ IP LAN thật (Wi-Fi / Ethernet) của máy tính, bỏ qua card ảo WSL/Docker/Hyper-V
function getLocalLanIp(): string | null {
  const interfaces = os.networkInterfaces();
  const virtualKeywords = ["warp", "virtual", "pseudo", "wsl", "vethernet", "docker", "hyper-v", "vmware", "vbox", "tailscale", "radmin", "loopback"];
  const realIps: string[] = [];
  const fallbackIps: string[] = [];

  for (const name of Object.keys(interfaces)) {
    const lower = name.toLowerCase();
    const isVirtual = virtualKeywords.some((k) => lower.includes(k));
    for (const iface of interfaces[name] || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        if (!isVirtual) {
          realIps.push(iface.address);
        } else {
          fallbackIps.push(iface.address);
        }
      }
    }
  }

  // Ưu tiên dải mạng Wi-Fi/LAN phổ biến 192.168.x.x hoặc 10.x.x.x
  const preferred = realIps.find((ip) => ip.startsWith("192.168.") || ip.startsWith("10."));
  return preferred || realIps[0] || fallbackIps[0] || null;
}

export async function handleQrSession(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const labCode = searchParams.get("labCode") || "LAB-A518";

    // Sinh token có thời hạn 60 giây (màn hình vẫn đổi mã mỗi 20s, đủ thời gian cho người lần đầu nhập tên + GPS)
    const { token, payload } = generateQrSessionToken(labCode, 60);

    // Xác định URL đầy đủ để điện thoại quét mã QR mở trực tiếp
    const reqUrl = new URL(req.url);
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "localhost:3000";
    const proto =
      req.headers.get("x-forwarded-proto") ||
      (reqUrl.protocol ? reqUrl.protocol.replace(":", "") : "http");
    const basePath = (process.env.BASE_PATH || "").replace(/\/$/, "");

    // Nếu đang chạy bằng localhost hoặc 127.0.0.1, tự động thay bằng IP mạng LAN thật của máy tính
    const envAppUrl = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
    let checkInUrl = "";

    if (envAppUrl) {
      checkInUrl = `${envAppUrl.replace(/\/$/, "")}/mobile-checkin?token=${token}&lab=${labCode}`;
    } else if (host.includes("localhost") || host.includes("127.0.0.1")) {
      const port = host.split(":")[1] || "3000";
      const lanIp = getLocalLanIp();
      const resolvedHost = lanIp ? `${lanIp}:${port}` : host;
      checkInUrl = `${proto}://${resolvedHost}${basePath}/mobile-checkin?token=${token}&lab=${labCode}`;
    } else {
      checkInUrl = `${proto}://${host}${basePath}/mobile-checkin?token=${token}&lab=${labCode}`;
    }

    return NextResponse.json({
      success: true,
      token,
      checkInUrl,
      sessionId: payload.sessionId,
      issuedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
      ttl: 20, // Chu kỳ đổi mã trên màn hình: 20 giây
      labCode,
      labName: "Khoa Công nghệ Thông tin - Đại học Văn Lang",
    });
  } catch (error: any) {
    console.error("Lỗi sinh QR Session:", error);
    return NextResponse.json(
      { success: false, message: "Không thể khởi tạo phiên mã QR: " + error.message },
      { status: 500 }
    );
  }
}
