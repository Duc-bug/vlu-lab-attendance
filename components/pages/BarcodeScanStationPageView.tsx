"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { soundFX } from "@/lib/audio";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { getAssetPath } from "@/lib/asset-path";
import VluLogo from "@/components/VluLogo";
import {
  Camera,
  ShieldAlert,
  Zap,
  Clock,
  UserCheck,
  AlertTriangle,
  Laptop,
  CheckCircle2,
  XCircle,
  RefreshCw,
  History,
  Sparkles,
  LogIn,
  LogOut,
  Volume2,
  VolumeX,
  LayoutDashboard,
  Cpu,
  QrCode,
  Crosshair,
  ScanLine,
} from "lucide-react";

interface ScanResult {
  logId?: string;
  studentName: string;
  studentCode: string;
  labName: string;
  checkInTime: string;
  checkOutTime?: string | null;
  totalHours?: number;
  durationText?: string;
  scanMethod: string;
  snapshot?: string | null;
  action: "CHECK_IN" | "CHECK_OUT";
  message: string;
}

interface EquipmentData {
  id: string;
  equipmentBarcode: string;
  equipmentName: string;
  category: string;
  status: string;
  labName: string;
  building: string;
  specifications?: string;
  activeIncidents: any[];
}

function stopScannerInstance(scanner: any) {
  if (!scanner) return;

  try {
    const stopResult = scanner.stop?.();
    if (stopResult && typeof stopResult.catch === "function") {
      stopResult.catch(() => {}).finally(() => {
        try {
          scanner.clear?.();
        } catch {}
      });
    } else {
      scanner.clear?.();
    }
  } catch {
    try {
      scanner.clear?.();
    } catch {}
  }
}

function stopVideoStreams(container: HTMLElement | null, storedStream: MediaStream | null) {
  const streams = new Set<MediaStream>();
  if (storedStream) streams.add(storedStream);

  const videos = container?.querySelectorAll("video") || [];
  videos.forEach((video) => {
    if (typeof MediaStream !== "undefined" && video.srcObject instanceof MediaStream) {
      streams.add(video.srcObject);
    }
  });

  streams.forEach((stream) => {
    stream.getTracks().forEach((track) => {
      if (track.readyState !== "ended") track.stop();
    });
  });

  videos.forEach((video) => {
    try {
      video.pause();
      video.srcObject = null;
    } catch {}
  });
}

function ScanStationContent() {
  const pathname = usePathname();
  const { user, role, logout } = useAuth();
  const { t, lang } = useLanguage();
  const [recentLogs, setRecentLogs] = useState<any[]>([]);
  const [lastResult, setLastResult] = useState<ScanResult | null>(null);
  const [showBigOverlay, setShowBigOverlay] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<string>("");
  const [currentDate, setCurrentDate] = useState<string>("");
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<{
    action: "CHECK_IN" | "CHECK_OUT";
    title: string;
    subtitle: string;
  } | null>(null);
  const [isSoundEnabled, setIsSoundEnabled] = useState<boolean>(true);
  const [scanSuccessFlash, setScanSuccessFlash] = useState<boolean>(false);
  const [cameraActive, setCameraActive] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const html5QrCodeRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const lastScannedTimeRef = useRef<{ [code: string]: number }>({});
  const stationAbortRef = useRef<AbortController | null>(null);
  const stationInFlightRef = useRef<boolean>(false);
  const langRef = useRef(lang);
  langRef.current = lang;

  // Tính định dạng thời gian rõ ràng (không dùng số thập phân giờ như 0.01 giờ)
  const formatFriendlyDuration = (checkIn: string, checkOut?: string | null) => {
    if (!checkOut) {
      const elapsedSec = Math.max(1, Math.floor((Date.now() - new Date(checkIn).getTime()) / 1000));
      const m = Math.floor(elapsedSec / 60);
      return m > 0
        ? `${t.scanStation.present} (${m} ${t.scanStation.units.minute})`
        : `${t.scanStation.present} (< 1 ${t.scanStation.units.minute})`;
    }
    const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
    const totalSec = Math.max(1, Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return `${h} ${t.scanStation.units.hour} ${m} ${t.scanStation.units.minute} ${s} ${t.scanStation.units.second}`;
    if (m > 0) return `${m} ${t.scanStation.units.minute} ${s} ${t.scanStation.units.second}`;
    return `${s} ${t.scanStation.units.second}`;
  };

  // 1. Đồng hồ thời gian thực
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString(lang === "en" ? "en-US" : "vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
      setCurrentDate(
        now.toLocaleDateString(lang === "en" ? "en-US" : "vi-VN", {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      );
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, [lang]);

  // 2. Tải danh sách Logs gần đây (tự động đồng bộ mỗi 5s khi tab đang hiển thị)
  const fetchStationData = useCallback(async (options?: { skipIfInFlight?: boolean }) => {
    if (options?.skipIfInFlight && stationInFlightRef.current) return;

    stationAbortRef.current?.abort();
    const controller = new AbortController();
    stationAbortRef.current = controller;
    stationInFlightRef.current = true;

    try {
      const res = await fetch(getAssetPath("/api/attendance/scan"), {
        credentials: "include",
        signal: controller.signal,
        headers: {
          ...(user?.id ? { "x-vlu-user-id": user.id } : {}),
          ...(user?.email ? { "x-vlu-user-email": user.email } : {}),
          ...(user?.username ? { "x-vlu-username": user.username } : {}),
        },
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (data.success) {
        setRecentLogs(data.logs || []);
      }
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === "AbortError") return;
      console.error("Lỗi nạp dữ liệu:", err);
    } finally {
      if (stationAbortRef.current === controller) {
        stationInFlightRef.current = false;
      }
    }
  }, [user?.id, user?.username, user?.email]);

  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const stopPolling = () => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startPolling = () => {
      stopPolling();
      intervalId = setInterval(() => {
        if (document.visibilityState === "hidden") return;
        fetchStationData({ skipIfInFlight: true });
      }, 5000);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stopPolling();
        stationAbortRef.current?.abort();
      } else {
        fetchStationData();
        startPolling();
      }
    };

    if (document.visibilityState !== "hidden") {
      fetchStationData();
      startPolling();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      stationAbortRef.current?.abort();
      stationAbortRef.current = null;
      stationInFlightRef.current = false;
    };
  }, [fetchStationData]);

  // 3. Chụp Snapshot khuôn mặt từ thẻ video của html5-qrcode
  const captureSnapshot = (): string | null => {
    const video = document.querySelector("#interactive-webcam-reader video") as HTMLVideoElement;
    const canvas = canvasRef.current;
    if (!video || !canvas) return null;

    if (video.videoWidth === 0 || video.videoHeight === 0) return null;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
    ctx.fillRect(0, canvas.height - 30, canvas.width, 30);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 13px sans-serif";
    ctx.fillText(
      `VLU LAB SECURE SNAPSHOT • ${new Date().toLocaleString(lang === "en" ? "en-US" : "vi-VN")}`,
      12,
      canvas.height - 10
    );

    return canvas.toDataURL("image/jpeg", 0.7);
  };

  // 4. Xử lý quét Barcode qua Backend
  const handleBarcodeProcess = async (barcode: string, scanMethod: "USB_SCANNER" | "WEBCAM") => {
    const cleanBarcode = barcode.trim();
    if (!cleanBarcode) return;

    // Chống quét trùng lặp trong 3.5 giây (đủ để hạ thẻ/QR ra khỏi ống kính camera mà không dội)
    const nowTime = Date.now();
    if (lastScannedTimeRef.current[cleanBarcode] && nowTime - lastScannedTimeRef.current[cleanBarcode] < 3500) {
      return;
    }
    lastScannedTimeRef.current[cleanBarcode] = nowTime;

    if (isProcessing) return;
    setIsProcessing(true);
    setErrorMessage(null);

    // Hiệu ứng viền xanh
    setScanSuccessFlash(true);
    setTimeout(() => setScanSuccessFlash(false), 900);

    const snapshot = captureSnapshot();

    try {
      const res = await fetch(getAssetPath("/api/attendance/scan"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({
          barcode: cleanBarcode,
          scanMethod,
          snapshotBase64: snapshot,
        }),
      });

      let data: any;
      try {
        data = await res.json();
      } catch {
        throw new Error(t.scanStation.invalidResponse);
      }

      if (!data.success) {
        if (isSoundEnabled) soundFX.playWarning();
        setErrorMessage(data.message);
        setSuccessBanner(null);
        setIsProcessing(false);
        return;
      }

      // ĐIỂM DANH SINH VIÊN (CHECK-IN HOẶC CHECK-OUT): PHÁT ÂM THANH HIỆU ỨNG TƯƠNG ỨNG
      if (isSoundEnabled) {
        if (data.action === "CHECK_IN") {
          soundFX.playCheckIn(); // Tiếng chime đón tiếp thăng hoa
        } else {
          soundFX.playCheckOut(); // Tiếng chime hoàn thành ấm áp
        }
      }
      setErrorMessage(null);

      const actionTitle = data.action === "CHECK_IN" ? t.scanStation.checkInSuccessTitle : t.scanStation.checkOutSuccessTitle;
      const studentName = data.data.studentName || t.scanStation.unnamedStudent;
      const actionSubtitle = data.action === "CHECK_IN"
        ? `${t.scanStation.student} ${studentName} (${data.data.studentCode}) • ${t.scanStation.checkInTime} ${new Date(data.data.checkInTime).toLocaleTimeString(lang === "en" ? "en-US" : "vi-VN")}`
        : `${t.scanStation.student} ${studentName} (${data.data.studentCode}) • ${t.scanStation.duration} ${formatFriendlyDuration(data.data.checkInTime, data.data.checkOutTime)}`;

      setSuccessBanner({
        action: data.action,
        title: actionTitle,
        subtitle: actionSubtitle,
      });

      // Tự động tắt banner thành công sau 8 giây
      setTimeout(() => {
        setSuccessBanner((prev) => (prev?.title === actionTitle ? null : prev));
      }, 8000);

      setLastResult({
        ...data.data,
        action: data.action,
        message: data.message,
      });

      // Hiển thị Card xác nhận lớn giữa màn hình trong 2.5 giây
      setShowBigOverlay(true);
      setTimeout(() => setShowBigOverlay(false), 2500);

      fetchStationData();
    } catch (err: any) {
      if (isSoundEnabled) soundFX.playWarning();
      setErrorMessage(err instanceof Error && err.message === t.scanStation.invalidResponse
        ? t.scanStation.invalidResponse
        : t.scanStation.connectionError);
      setSuccessBanner(null);
    } finally {
      setIsProcessing(false);
    }
  };

  // 5. Súng quét USB HID (Tự động bắt chuỗi súng quét barcode toàn màn hình)
  useBarcodeScanner({
    onScan: (barcode) => {
      handleBarcodeProcess(barcode, "USB_SCANNER");
    },
    minBarcodeLength: 4,
  });

  // 6. KHỞI CHẠY BỘ QUÉT CAMERA BẰNG HTML5-QRCODE KẾT HỢP AI YOLO VISION
  useEffect(() => {
    let isCancelled = false;
    let animFrameId: number | null = null;

    const releaseCamera = (scanner = html5QrCodeRef.current) => {
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      stopScannerInstance(scanner);
      stopVideoStreams(
        document.getElementById("interactive-webcam-reader"),
        mediaStreamRef.current
      );
      mediaStreamRef.current = null;
      if (html5QrCodeRef.current === scanner) html5QrCodeRef.current = null;
    };

    async function startCameraScanner() {
      const currentLang = langRef.current;
      try {
        if (typeof window !== "undefined" && !window.isSecureContext) {
          setErrorMessage(
            currentLang === "en"
              ? "Camera access requires a secure HTTPS connection (or localhost). Please open this page via HTTPS, or use a USB barcode scanner / Dynamic QR station."
              : "Trình duyệt yêu cầu kết nối bảo mật HTTPS (hoặc localhost) để bật Camera. Vui lòng truy cập qua HTTPS, hoặc dùng máy quét mã vạch USB / chuyển sang Trạm QR động."
          );
          setCameraActive(false);
          return;
        }

        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
          setErrorMessage(
            currentLang === "en"
              ? "This browser does not support Camera access. Please use Chrome, Edge, or Safari over HTTPS, or use a USB barcode scanner."
              : "Trình duyệt hiện tại không hỗ trợ truy cập Camera. Vui lòng mở bằng Chrome, Edge hoặc Safari qua HTTPS, hoặc dùng máy quét mã vạch USB."
          );
          setCameraActive(false);
          return;
        }

        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import("html5-qrcode");
        if (isCancelled) return;

        // Dừng và giải phóng scanner cũ nếu có
        if (html5QrCodeRef.current) {
          releaseCamera(html5QrCodeRef.current);
        }

        const container = document.getElementById("interactive-webcam-reader");
        if (!container || isCancelled) return;

        const html5QrCode = new Html5Qrcode("interactive-webcam-reader", {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
          verbose: false,
          experimentalFeatures: {
            useBarCodeDetectorIfSupported: true,
          },
        });

        html5QrCodeRef.current = html5QrCode;

        // Quét toàn màn hình Full-frame (không giới hạn qrbox nhỏ hẹp để quét ở mọi góc)
        await html5QrCode.start(
          { facingMode: "environment" },
          {
            fps: 30,
            aspectRatio: 1.333333,
            videoConstraints: {
              width: { ideal: 1280, min: 640 },
              height: { ideal: 720, min: 480 },
              facingMode: "environment",
              advanced: [{ focusMode: "continuous" }] as any,
            },
          },
          (decodedText) => {
            handleBarcodeProcess(decodedText, "WEBCAM");
          },
          () => {} // Bỏ qua frame trống
        );

        const video = container.querySelector("video");
        if (video?.srcObject instanceof MediaStream) {
          mediaStreamRef.current = video.srcObject;
        }

        // TỐI ƯU HÓA NHẬN DIỆN MÃ VẠCH QUA NATIVE GPU BARCODE DETECTOR
        let detectorInstance: any = null;
        if (typeof window !== "undefined" && "BarcodeDetector" in window) {
          try {
            detectorInstance = new (window as any).BarcodeDetector({
              formats: ["code_128", "code_39", "qr_code", "ean_13"],
            });
          } catch (e) {
            console.log("BarcodeDetector fallback:", e);
          }
        }

        const aiTrackingLoop = async () => {
          if (isCancelled) return;
          const videoEl = container.querySelector("video") as HTMLVideoElement | null;

          if (videoEl && videoEl.videoWidth > 0 && !videoEl.paused && detectorInstance) {
            try {
              const detected = await detectorInstance.detect(videoEl);
              if (detected && detected.length > 0) {
                const bc = detected[0];
                if (bc.rawValue) {
                  handleBarcodeProcess(bc.rawValue, "WEBCAM");
                }
              }
            } catch {}
          }

          if (!isCancelled) {
            animFrameId = requestAnimationFrame(aiTrackingLoop);
          }
        };

        animFrameId = requestAnimationFrame(aiTrackingLoop);

        if (isCancelled) {
          releaseCamera(html5QrCode);
          return;
        }
        setCameraActive(true);
        setErrorMessage(null);
      } catch (err) {
        if (!isCancelled) console.warn("Lỗi khởi động camera:", err);
        releaseCamera();
        if (!isCancelled) {
          setCameraActive(false);
          const errLang = langRef.current;
          const errName = typeof err === "object" && err !== null && "name" in err ? String((err as any).name) : "";
          const errText = `${errName} ${typeof err === "string" ? err : (err as any)?.message || ""}`.toLowerCase();

          if (errText.includes("notallowed") || errText.includes("permission") || errText.includes("denied")) {
            setErrorMessage(
              errLang === "en"
                ? "Camera permission was denied. Please click the camera/lock icon in the browser address bar to allow Camera access, then reload this page."
                : "Quyền truy cập Camera đã bị từ chối. Vui lòng bấm vào biểu tượng ổ khóa/Camera trên thanh địa chỉ trình duyệt để chọn Cho phép, sau đó tải lại trang."
            );
          } else if (errText.includes("notfound") || errText.includes("devicesnotfound") || errText.includes("no camera") || errText.includes("requested device not found")) {
            setErrorMessage(
              errLang === "en"
                ? "No camera was detected on this device. Please connect a webcam, or use a USB barcode scanner / Dynamic QR station."
                : "Không tìm thấy thiết bị Camera. Vui lòng kiểm tra kết nối webcam, hoặc dùng máy quét mã vạch USB / chuyển sang Trạm QR động."
            );
          } else if (errText.includes("notreadable") || errText.includes("trackstart") || errText.includes("in use") || errText.includes("could not start video source")) {
            setErrorMessage(
              errLang === "en"
                ? "Camera is currently in use by another app or tab. Please close other apps using the camera and reload the page."
                : "Camera đang được ứng dụng hoặc tab khác sử dụng. Vui lòng đóng các ứng dụng đang chiếm camera rồi tải lại trang."
            );
          } else {
            setErrorMessage(
              errLang === "en"
                ? "Unable to start Camera. Please check camera permissions and HTTPS connection, or use a USB barcode scanner / Dynamic QR station."
                : "Không thể khởi động Camera. Vui lòng kiểm tra quyền truy cập camera và kết nối HTTPS, hoặc dùng máy quét mã vạch USB / chuyển sang Trạm QR động."
            );
          }
        }
      }
    }

    startCameraScanner();

    return () => {
      isCancelled = true;
      releaseCamera();
    };
  }, []);

  return (
    <div suppressHydrationWarning className="min-h-screen bg-[#F8F9FA] text-slate-900 font-sans flex flex-col relative overflow-hidden">
      <canvas ref={canvasRef} className="hidden" />

      {/* HỌA TIẾT TRỐNG ĐỒNG ĐỒNG TÂM LỚN PHÍA SAU KHUNG CAMERA */}
      <img
        src={getAssetPath("/images/trong-dong.svg")}
        alt=""
        aria-hidden="true"
        className="fixed pointer-events-none select-none z-0 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[1250px] h-[1250px] max-w-none opacity-[0.11] mix-blend-multiply"
        style={{
          maskImage: "radial-gradient(circle, black 55%, transparent 85%)",
          WebkitMaskImage: "radial-gradient(circle, black 55%, transparent 85%)",
        }}
      />

      {/* TOP HEADER (MINIMALIST - CORAL RED PASTEL) */}
      <header className="border-b border-rose-200/60 bg-gradient-to-r from-white via-amber-50/20 to-white backdrop-blur-md px-6 py-3 flex items-center justify-between sticky top-0 z-30 relative overflow-hidden">
        {/* HIỆU ỨNG ÁNH SÁNG MỜ DƯỚI NỀN HEADER */}
        <div className="absolute inset-0 pointer-events-none bg-gradient-to-r from-transparent via-rose-100/30 to-transparent" />

        {/* GÓC TRÁI: LOGO KHIÊN ĐỎ VLU */}
        <div className="flex items-center gap-3 relative z-10">
          <VluLogo className="h-9 sm:h-10 w-auto object-contain" />
        </div>

        {/* CHÍNH GIỮA: CON CHIM LẠC VÀNG ĐỒNG TÂM TUYỆT ĐỐI (KHÔNG BỊ CHÈN ĐÈ LÊN ĐỒNG HỒ & LOGO) */}
        <div className="hidden lg:flex items-center justify-center absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[340px] sm:w-[380px] h-10 pointer-events-none select-none z-10">
          <div
            className="w-full h-full relative flex items-center justify-center overflow-hidden"
            style={{
              maskImage: "linear-gradient(to right, transparent 0%, black 18%, black 82%, transparent 100%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 0%, black 18%, black 82%, transparent 100%)",
            }}
          >
            {/* LỚP NỀN SỌC CHÉO PASTEL NHẬN DIỆN VLU */}
            <div
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(45deg, rgba(185,28,28,0.22) 0px, rgba(185,28,28,0.22) 10px, rgba(30,58,138,0.18) 10px, rgba(30,58,138,0.18) 20px, rgba(217,119,6,0.20) 20px, rgba(217,119,6,0.20) 30px)",
              }}
            />

            {/* ĐƯỜNG KẺ MẢNH CHUYỂN SẮC CÂN ĐỐI 2 BÊN */}
            <div className="w-full flex items-center justify-center relative z-10 px-2">
              {/* ĐƯỜNG CHỈ MẢNH TRÁI */}
              <div className="flex-1 h-[1px] bg-gradient-to-r from-transparent via-amber-400/60 to-amber-500" />

              {/* CON CHIM LẠC VÀNG NẰM CHÍNH TÂM TUYỆT ĐỐI */}
              <div className="relative mx-3.5 flex items-center justify-center flex-shrink-0">
                <div className="absolute w-12 h-12 bg-amber-300/25 rounded-full blur-md" />
                <img
                  src={getAssetPath("/images/chim-lac.png")}
                  alt=""
                  aria-hidden="true"
                  className="h-9 sm:h-10 w-auto object-contain opacity-95 contrast-110 drop-shadow-md relative z-10"
                />
              </div>

              {/* ĐƯỜNG CHỈ MẢNH PHẢI */}
              <div className="flex-1 h-[1px] bg-gradient-to-l from-transparent via-amber-400/60 to-amber-500" />
            </div>
          </div>
        </div>

        {/* BÊN PHẢI: ĐỒNG HỒ + NÚT QUẢN LÝ (TỐI GIẢN) */}
        <div className="flex items-center gap-3 sm:gap-4 relative z-10">
          <div className="text-right">
            <div className="text-xl font-mono font-bold tracking-wide text-gray-800 flex items-center gap-1.5 justify-end">
              <Clock className="h-4 w-4 text-gray-400" />
              {currentTime || "00:00:00"}
            </div>
            <div className="text-[11px] text-gray-400 capitalize">{currentDate}</div>
          </div>

          <div className="pl-3 border-l border-gray-100 flex items-center gap-2">
            <Link
              href="/qr-station"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-slate-700 text-xs font-semibold transition"
            >
              <QrCode className="h-3.5 w-3.5 text-red-700" />
              <span>{lang === "en" ? "Dynamic QR" : "Trạm QR động"}</span>
            </Link>
            {user ? (
              <>
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold shadow-sm shadow-rose-200 transition"
                >
                  <LayoutDashboard className="h-3.5 w-3.5" />
                  <span>{t.home.dashboardBtn}</span>
                </Link>
                <button
                  onClick={() => logout()}
                  title={t.home.logoutTitle}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold shadow-sm shadow-rose-200 transition"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{t.home.loginBtn}</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* SUCCESS & ERROR BANNERS */}
      {successBanner && (
        <div
          className={`border-y px-6 py-3 flex items-center justify-between text-sm transition animate-in fade-in slide-in-from-top-2 ${
            successBanner.action === "CHECK_IN"
              ? "bg-emerald-50 border-emerald-300 text-emerald-900 shadow-sm"
              : "bg-blue-50 border-blue-300 text-blue-900 shadow-sm"
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`p-1.5 rounded-full ${
                successBanner.action === "CHECK_IN" ? "bg-emerald-100 text-emerald-700" : "bg-blue-100 text-blue-700"
              }`}
            >
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <span className="font-bold tracking-wide">{successBanner.title}</span>
              <span className="mx-2 opacity-40">|</span>
              <span className="text-xs opacity-90">{successBanner.subtitle}</span>
            </div>
          </div>
          <button onClick={() => setSuccessBanner(null)} className="text-gray-400 hover:text-gray-700 transition">
            <XCircle className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="bg-amber-50 border-y border-amber-300 px-6 py-2.5 text-amber-900 flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button onClick={() => setErrorMessage(null)} className="text-amber-700 hover:text-amber-900">
            <XCircle className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* MAIN BODY: CHỈ CÓ KHUNG QUÉT BARCODE TẬP TRUNG */}
      <main className="flex-1 p-4 sm:p-8 flex items-center justify-center max-w-4xl mx-auto w-full">
        <section className="w-full flex flex-col items-center">
          <div className="relative z-10 w-full bg-white/90 backdrop-blur-sm rounded-3xl border border-gray-100/80 p-4 sm:p-7 shadow-xl space-y-4">
            {/* CAMERA FEED & SCAN BOX */}
            <div
              className={`relative rounded-2xl overflow-hidden border bg-black shadow-inner aspect-[4/3] sm:aspect-[16/10] flex flex-col items-center justify-center transition-all duration-300 ${
                scanSuccessFlash
                  ? "border-emerald-400 shadow-[0_0_35px_rgba(52,211,153,0.6)]"
                  : "border-gray-200"
              }`}
            >
              {/* CONTAINER DÀNH CHO HTML5-QRCODE ENGINE & BỘ LỌC KHỬ LÓA BẢO VỆ MÃ VẠCH */}
              <div
                id="interactive-webcam-reader"
                className="w-full h-full overflow-hidden [&_video]:w-full [&_video]:h-full [&_video]:object-cover [&_svg]:hidden"
                style={{
                  filter: "contrast(1.22) brightness(0.95)",
                }}
              />

              {/* GÓC NGẮM ĐỎ PASTEL & TIA LASER QUÉT MƯỢT MÀ */}
              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-6 sm:p-8">
                <div className="flex justify-between">
                  <div
                    className={`w-12 h-12 border-t-4 border-l-4 rounded-tl-xl transition-colors ${
                      scanSuccessFlash ? "border-emerald-400" : "border-rose-500"
                    }`}
                  />
                  <div
                    className={`w-12 h-12 border-t-4 border-r-4 rounded-tr-xl transition-colors ${
                      scanSuccessFlash ? "border-emerald-400" : "border-rose-500"
                    }`}
                  />
                </div>

                <div className="relative w-full h-24 flex items-center justify-center">
                  <div
                    className={`w-full h-0.5 shadow-[0_0_15px_2px_rgba(251,113,133,0.7)] animate-laser-sweep transition-colors ${
                      scanSuccessFlash ? "bg-emerald-400 shadow-[0_0_20px_4px_rgba(52,211,153,0.8)]" : "bg-rose-500"
                    }`}
                  />
                </div>

                <div className="flex justify-between">
                  <div
                    className={`w-12 h-12 border-b-4 border-l-4 rounded-bl-xl transition-colors ${
                      scanSuccessFlash ? "border-emerald-400" : "border-rose-500"
                    }`}
                  />
                  <div
                    className={`w-12 h-12 border-b-4 border-r-4 rounded-br-xl transition-colors ${
                      scanSuccessFlash ? "border-emerald-400" : "border-rose-500"
                    }`}
                  />
                </div>
              </div>

              {/* DUY NHẤT CHỮ: ● SẴN SÀNG */}
              <div className="absolute top-4 left-4 bg-black/60 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/10 flex items-center gap-2 text-xs font-semibold shadow-md z-20">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-emerald-400">{t.home.ready}</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* POP-UP OVERLAY KẾT QUẢ QUÉT TO RÕ GIỮA MÀN HÌNH (TỰ ẨN SAU 3.5 GIÂY) */}
      {showBigOverlay && lastResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in zoom-in-95 duration-150">
          <div className="bg-white rounded-3xl shadow-2xl border border-gray-100 p-7 max-w-sm w-full text-center space-y-4">
            <div className={`inline-flex p-4 rounded-2xl ${
              lastResult.action === "CHECK_IN" ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-500"
            }`}>
              {lastResult.action === "CHECK_IN" ? (
                <LogIn className="h-10 w-10" />
              ) : (
                <LogOut className="h-10 w-10" />
              )}
            </div>

            <div>
              <span className={`text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full ${
                lastResult.action === "CHECK_IN"
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-rose-50 text-rose-700 border border-rose-200"
              }`}>
                {lastResult.action === "CHECK_IN" ? t.scanStation.checkIn : t.scanStation.checkOut}
              </span>
              <h2 className="text-xl font-extrabold text-gray-900 mt-2.5">{lastResult.studentName || t.scanStation.unnamedStudent}</h2>
              <div className="text-xs font-mono text-gray-400 mt-0.5">{t.scanStation.studentId} {lastResult.studentCode}</div>
            </div>

            <div className="bg-gray-50 rounded-xl p-3.5 text-xs text-gray-700 font-medium">
              {lastResult.action === "CHECK_IN" ? (
                <div>{t.scanStation.checkInTime} <strong className="text-emerald-700 font-bold">{new Date(lastResult.checkInTime).toLocaleTimeString(lang === "en" ? "en-US" : "vi-VN")}</strong></div>
              ) : (
                <div>{t.scanStation.duration} <strong className="text-rose-600 font-bold">{formatFriendlyDuration(lastResult.checkInTime, lastResult.checkOutTime)}</strong></div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BarcodeScanStationPageView() {
  return <ScanStationContent />;
}
