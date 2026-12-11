"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { soundFX } from "@/lib/audio";
import {
  Clock,
  RefreshCw,
  Users,
  Camera,
  LayoutDashboard,
  LogIn,
  LogOut,
} from "lucide-react";
import VluLogo from "@/components/VluLogo";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { getAssetPath } from "@/lib/asset-path";

interface QrSessionData {
  token: string;
  checkInUrl: string;
  expiresAt: number;
  ttl: number;
  labName: string;
}

export default function QrStationPageView() {
  const { user, logout } = useAuth();
  const { lang, t } = useLanguage();
  const [qrSession, setQrSession] = useState<QrSessionData | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(30);
  const [totalTtl, setTotalTtl] = useState<number>(30);
  const [currentTime, setCurrentTime] = useState<string>("");
  const [currentDate, setCurrentDate] = useState<string>("");
  const [recentLogs, setRecentLogs] = useState<any[]>([]);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const lastLogIdRef = useRef<string | null>(null);
  const qrAbortRef = useRef<AbortController | null>(null);
  const qrInFlightRef = useRef<boolean>(false);
  const liveAbortRef = useRef<AbortController | null>(null);
  const liveInFlightRef = useRef<boolean>(false);
  const qrExpiresAtRef = useRef<number>(0);
  const totalTtlRef = useRef<number>(30);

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

    let timer: ReturnType<typeof setInterval> | null = null;
    const stopClock = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const startClock = () => {
      stopClock();
      updateTime();
      timer = setInterval(updateTime, 1000);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stopClock();
      } else {
        startClock();
      }
    };

    if (document.visibilityState !== "hidden") {
      startClock();
    } else {
      updateTime();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopClock();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [lang]);

  const fetchNewQrToken = useCallback(async (options?: { skipIfInFlight?: boolean }) => {
    if (options?.skipIfInFlight && qrInFlightRef.current) return;

    qrAbortRef.current?.abort();
    const controller = new AbortController();
    qrAbortRef.current = controller;
    qrInFlightRef.current = true;
    setIsRefreshing(true);

    try {
      const res = await fetch(getAssetPath("/api/qr/session?labCode=LAB-A518"), {
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (data.success) {
        const ttl = data.ttl || 20;
        totalTtlRef.current = ttl;
        qrExpiresAtRef.current = Date.now() + ttl * 1000;
        setQrSession(data);
        setTotalTtl(ttl);
        setSecondsLeft(ttl);
      }
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === "AbortError") return;
      console.error("Lỗi cấp phát QR session:", err);
      // Thử lại sau 5 giây nếu gặp lỗi mạng tạm thời
      qrExpiresAtRef.current = Date.now() + 5000;
    } finally {
      if (qrAbortRef.current === controller) {
        qrInFlightRef.current = false;
        setIsRefreshing(false);
      }
    }
  }, []);

  const fetchLiveLogs = useCallback(async (options?: { skipIfInFlight?: boolean }) => {
    if (options?.skipIfInFlight && liveInFlightRef.current) return;

    liveAbortRef.current?.abort();
    const controller = new AbortController();
    liveAbortRef.current = controller;
    liveInFlightRef.current = true;

    try {
      const res = await fetch(getAssetPath("/api/qr/live"), {
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (data.success && data.logs) {
        if (data.logs.length > 0) {
          const newest = data.logs[0];
          if (lastLogIdRef.current && lastLogIdRef.current !== newest.id) {
            if (newest.checkOutTime) soundFX.playCheckOut();
            else soundFX.playCheckIn();
          }
          lastLogIdRef.current = newest.id;
        }
        setRecentLogs(data.logs);
      }
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === "AbortError") return;
      console.error("Lỗi live feed:", err);
    } finally {
      if (liveAbortRef.current === controller) {
        liveInFlightRef.current = false;
      }
    }
  }, []);

  useEffect(() => {
    let countdownTimer: ReturnType<typeof setInterval> | null = null;
    let liveInterval: ReturnType<typeof setInterval> | null = null;

    const stopPolling = () => {
      if (countdownTimer !== null) {
        clearInterval(countdownTimer);
        countdownTimer = null;
      }
      if (liveInterval !== null) {
        clearInterval(liveInterval);
        liveInterval = null;
      }
    };

    const tickCountdown = () => {
      if (document.visibilityState === "hidden") return;
      if (!qrExpiresAtRef.current) return;

      const remaining = Math.ceil((qrExpiresAtRef.current - Date.now()) / 1000);
      if (remaining <= 0) {
        setSecondsLeft(0);
        fetchNewQrToken({ skipIfInFlight: true });
      } else {
        setSecondsLeft(Math.min(totalTtlRef.current, remaining));
      }
    };

    const startPolling = () => {
      stopPolling();
      countdownTimer = setInterval(tickCountdown, 1000);
      liveInterval = setInterval(() => {
        if (document.visibilityState === "hidden") return;
        fetchLiveLogs({ skipIfInFlight: true });
      }, 3500);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stopPolling();
        qrAbortRef.current?.abort();
        liveAbortRef.current?.abort();
      } else {
        fetchLiveLogs();
        const remainingMs = qrExpiresAtRef.current - Date.now();
        if (!qrExpiresAtRef.current || remainingMs <= 2000) {
          fetchNewQrToken();
        } else {
          setSecondsLeft(Math.min(totalTtlRef.current, Math.ceil(remainingMs / 1000)));
        }
        startPolling();
      }
    };

    if (document.visibilityState !== "hidden") {
      fetchNewQrToken();
      fetchLiveLogs();
      startPolling();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      qrAbortRef.current?.abort();
      qrAbortRef.current = null;
      qrInFlightRef.current = false;
      liveAbortRef.current?.abort();
      liveAbortRef.current = null;
      liveInFlightRef.current = false;
    };
  }, [fetchNewQrToken, fetchLiveLogs]);

  const formatDuration = (checkIn: string, checkOut?: string | null) => {
    if (!checkOut) {
      const m = Math.floor(Math.max(1, (Date.now() - new Date(checkIn).getTime()) / 1000) / 60);
      return m > 0
        ? (lang === "en" ? `${m} min` : `${m} phút`)
        : (lang === "en" ? "< 1 min" : "< 1 phút");
    }
    const totalSec = Math.max(1, Math.floor((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return lang === "en" ? `${h}h ${m}m` : `${h} giờ ${m} phút`;
    if (m > 0) return lang === "en" ? `${m}m ${s}s` : `${m} phút ${s} giây`;
    return lang === "en" ? `${s}s` : `${s} giây`;
  };

  const progressPct = Math.max(0, Math.min(100, (secondsLeft / totalTtl) * 100));

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900 font-sans flex flex-col">
      {/* TOP HEADER ĐỒNG BỘ TRẠM QUÉT CAMERA */}
      <header className="border-b border-rose-200/60 bg-gradient-to-r from-white via-amber-50/20 to-white backdrop-blur-md px-6 py-3 flex items-center justify-between sticky top-0 z-30 relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none bg-gradient-to-r from-transparent via-rose-100/30 to-transparent" />

        {/* GÓC TRÁI: LOGO VLU */}
        <div className="flex items-center gap-3 relative z-10">
          <VluLogo className="h-9 sm:h-10 w-auto object-contain" />
        </div>

        {/* CHÍNH GIỮA: CHIM LẠC VLU */}
        <div className="hidden lg:flex items-center justify-center absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[340px] sm:w-[380px] h-10 pointer-events-none select-none z-10">
          <div
            className="w-full h-full relative flex items-center justify-center overflow-hidden"
            style={{
              maskImage: "linear-gradient(to right, transparent 0%, black 18%, black 82%, transparent 100%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 0%, black 18%, black 82%, transparent 100%)",
            }}
          >
            <div
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(45deg, rgba(185,28,28,0.22) 0px, rgba(185,28,28,0.22) 10px, rgba(30,58,138,0.18) 10px, rgba(30,58,138,0.18) 20px, rgba(217,119,6,0.20) 20px, rgba(217,119,6,0.20) 30px)",
              }}
            />
            <div className="w-full flex items-center justify-center relative z-10 px-2">
              <div className="flex-1 h-[1px] bg-gradient-to-r from-transparent via-amber-400/60 to-amber-500" />
              <div className="relative mx-3.5 flex items-center justify-center flex-shrink-0">
                <div className="absolute w-12 h-12 bg-amber-300/25 rounded-full blur-md" />
                <img
                  src={getAssetPath("/images/chim-lac.png")}
                  alt=""
                  aria-hidden="true"
                  className="h-9 sm:h-10 w-auto object-contain opacity-95 contrast-110 drop-shadow-md relative z-10"
                />
              </div>
              <div className="flex-1 h-[1px] bg-gradient-to-l from-transparent via-amber-400/60 to-amber-500" />
            </div>
          </div>
        </div>

        {/* GÓC PHẢI: ĐỒNG HỒ + CHUYỂN TRẠM + QUẢN LÝ */}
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
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-slate-700 text-xs font-semibold transition"
            >
              <Camera className="h-3.5 w-3.5 text-red-700" />
              <span>{lang === "en" ? "Camera Station" : "Trạm quét Camera"}</span>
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
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer"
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

      <div className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6">
        {/* NỘI DUNG 2 CỘT */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* CỘT TRÁI: MÃ QR ĐỘNG */}
          <section className="lg:col-span-5 bg-white rounded-2xl border border-gray-200 p-6 flex flex-col items-center space-y-5">
            <div className="w-full flex items-center justify-between border-b border-gray-100 pb-3">
              <span className="text-sm font-bold text-slate-900">
                {lang === "en" ? "Scan with phone camera" : "Quét mã bằng điện thoại"}
              </span>
              <button
                type="button"
                onClick={() => fetchNewQrToken()}
                disabled={isRefreshing}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-xs font-medium text-slate-600 transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
                {lang === "en" ? "Refresh" : "Đổi mã"}
              </button>
            </div>

            <div className="qr-code-preserve p-4 bg-white rounded-2xl border border-gray-200">
              {qrSession?.checkInUrl ? (
                <QRCodeSVG
                  value={qrSession.checkInUrl}
                  size={250}
                  level="M"
                  includeMargin={false}
                  fgColor="#111827"
                  bgColor="#ffffff"
                />
              ) : (
                <div className="w-[250px] h-[250px] flex items-center justify-center text-xs text-slate-400">
                  {lang === "en" ? "Generating QR code..." : "Đang tạo mã QR..."}
                </div>
              )}
            </div>

            <div className="w-full space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  {lang === "en" ? "Auto-refreshes in" : "Tự động đổi mã sau"}
                </span>
                <span className="font-mono font-bold text-red-700">{secondsLeft}s</span>
              </div>
              <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-red-700 transition-all duration-1000 ease-linear"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-xs text-slate-500 text-center pt-1">
                {lang === "en"
                  ? "Open your phone camera, scan the code above, and enter your ID code."
                  : "Mở camera điện thoại quét mã trên màn hình và nhập mã định danh để check-in / check-out."}
              </p>
            </div>
          </section>

          {/* CỘT PHẢI: DANH SÁCH VỪA ĐIỂM DANH */}
          <section className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-red-700" />
                <h2 className="text-sm font-bold text-slate-900">
                  {lang === "en" ? "Today's check-in activity" : "Lượt điểm danh hôm nay"}
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                {lang === "en" ? `Total: ${recentLogs.length}` : `Tổng lượt: ${recentLogs.length}`}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-3 px-4">{lang === "en" ? "Participant" : "Người tham gia"}</th>
                    <th className="py-3 px-4 whitespace-nowrap">{lang === "en" ? "Check-in" : "Giờ vào"}</th>
                    <th className="py-3 px-4 whitespace-nowrap">{lang === "en" ? "Check-out" : "Giờ ra"}</th>
                    <th className="py-3 px-4 whitespace-nowrap">{lang === "en" ? "Duration" : "Thời lượng"}</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">{lang === "en" ? "Status" : "Trạng thái"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {recentLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        {lang === "en" ? "No attendance records yet today." : "Chưa có lượt điểm danh nào hôm nay."}
                      </td>
                    </tr>
                  ) : (
                    recentLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-gray-50/60 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{log.studentName}</div>
                        </td>
                        <td className="py-3 px-4 font-mono font-medium text-emerald-700 whitespace-nowrap">
                          {log.checkInTime
                            ? new Date(log.checkInTime).toLocaleTimeString(lang === "en" ? "en-US" : "vi-VN")
                            : "--"}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                          {log.checkOutTime
                            ? new Date(log.checkOutTime).toLocaleTimeString(lang === "en" ? "en-US" : "vi-VN")
                            : "--"}
                        </td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                          {log.checkInTime ? formatDuration(log.checkInTime, log.checkOutTime) : "--"}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {log.checkOutTime ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-slate-700">
                              {lang === "en" ? "Checked out" : "Đã check-out"}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {lang === "en" ? "Present" : "Đang có mặt"}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
