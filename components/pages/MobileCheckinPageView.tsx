"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { soundFX } from "@/lib/audio";
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  MapPin,
  QrCode,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { getAssetPath } from "@/lib/asset-path";

function MobileCheckinContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const { user } = useAuth();
  const { lang } = useLanguage();

  const [studentCode, setStudentCode] = useState<string>("");
  const [fullName, setFullName] = useState<string>("");
  const [className, setClassName] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [needsRegistration, setNeedsRegistration] = useState<boolean>(false);
  const [rememberMe, setRememberMe] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitPhase, setSubmitPhase] = useState<"idle" | "gps" | "verify">("idle");
  const [result, setResult] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string>("");
  const lastCoordsRef = useRef<{ lat: number; lng: number; at: number } | null>(null);

  useEffect(() => {
    try {
      let devId = localStorage.getItem("vlu_device_id");
      if (!devId) {
        devId = "DEV-" + Math.random().toString(36).substring(2, 10).toUpperCase() + "-" + Date.now().toString(36).toUpperCase();
        localStorage.setItem("vlu_device_id", devId);
      }
      setDeviceId(devId);

      if (user?.studentCode) {
        setStudentCode(user.studentCode);
      } else {
        const savedCode = localStorage.getItem("vlu_saved_student_code");
        if (savedCode) setStudentCode(savedCode);
      }

      // Giữ nguyên màn hình xác nhận nếu người dùng reload lại trang sau khi đã điểm danh thành công
      if (token) {
        const savedResult = sessionStorage.getItem(`vlu_checkin_result_${token}`);
        if (savedResult) {
          setResult(JSON.parse(savedResult));
        }
      }
    } catch {}
  }, [user, token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = studentCode.trim();
    if (!cleanCode) {
      setErrorMsg(lang === "en" ? "Please enter your ID code." : "Vui lòng nhập mã định danh (MSSV / Mã CB / Mã khách).");
      return;
    }

    if (needsRegistration) {
      if (fullName.trim().length < 2) {
        setErrorMsg(
          lang === "en"
            ? "Please enter your full name to register for the first time."
            : "Vui lòng nhập Họ và tên đầy đủ."
        );
        return;
      }
      if (className.trim().length < 2) {
        setErrorMsg(
          lang === "en"
            ? "Please enter your Class or Department/Unit."
            : "Vui lòng nhập Lớp hoặc Đơn vị công tác (vd: K29CNTT16)."
        );
        return;
      }
      const digitsOnly = phone.replace(/[\s.-]/g, "").trim();
      if (!/^\+?\d{9,11}$/.test(digitsOnly)) {
        setErrorMsg(
          lang === "en"
            ? "Please enter a valid phone number (9–11 digits)."
            : "Vui lòng nhập Số điện thoại hợp lệ (9–11 chữ số)."
        );
        return;
      }
    }

    if (!token) {
      setErrorMsg(
        lang === "en"
          ? "Invalid QR session. Please scan the QR code on the Lab screen again."
          : "Không tìm thấy mã phiên QR hợp lệ. Vui lòng quét lại mã QR trên màn hình phòng Lab."
      );
      return;
    }

    if (typeof window !== "undefined" && !window.isSecureContext) {
      soundFX.playWarning();
      setErrorMsg(
        lang === "en"
          ? "Browser requires a secure HTTPS connection to access GPS. Please open the check-in link via HTTPS (https://) instead of HTTP."
          : "Trình duyệt yêu cầu kết nối bảo mật HTTPS để cấp quyền định vị GPS. Vui lòng truy cập qua đường dẫn HTTPS (https://) thay vì HTTP."
      );
      return;
    }

    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      soundFX.playWarning();
      setErrorMsg(
        lang === "en"
          ? "Your browser does not support GPS location. Please open the QR link with Chrome or Safari."
          : "Trình duyệt của bạn không hỗ trợ định vị GPS. Vui lòng mở liên kết QR bằng Chrome hoặc Safari."
      );
      return;
    }

    setIsSubmitting(true);
    setSubmitPhase("gps");
    setErrorMsg(null);
    setResult(null);

    if (rememberMe) {
      try {
        localStorage.setItem("vlu_saved_student_code", cleanCode);
      } catch {}
    }

    try {
      const cached = lastCoordsRef.current;
      let coords: { lat: number; lng: number };
      if (cached && Date.now() - cached.at < 60_000) {
        coords = { lat: cached.lat, lng: cached.lng };
      } else {
        const requestPosition = (options: PositionOptions) =>
          new Promise<{ lat: number; lng: number }>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(
              (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
              (err) => reject(err),
              options
            );
          });

        try {
          coords = await requestPosition({
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 0,
          });
        } catch (geoErr: any) {
          // Trong phòng Lab kín, GPS vệ tinh dễ yếu/timeout (code 2 hoặc 3) -> tự động fallback định vị mạng/Wi-Fi
          if (geoErr && (geoErr.code === 2 || geoErr.code === 3)) {
            coords = await requestPosition({
              enableHighAccuracy: false,
              timeout: 10000,
              maximumAge: 30000,
            });
          } else {
            throw geoErr;
          }
        }
        lastCoordsRef.current = { ...coords, at: Date.now() };
      }

      setSubmitPhase("verify");

      const res = await fetch(getAssetPath("/api/qr/verify"), {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept-Language": lang },
        body: JSON.stringify({
          token,
          studentCode: cleanCode,
          ...(needsRegistration
            ? {
                fullName: fullName.trim(),
                className: className.trim(),
                phone: phone.trim(),
              }
            : {}),
          deviceId,
          latitude: coords.lat,
          longitude: coords.lng,
          clientNote: "Mobile Browser Check-in",
        }),
      });

      const data = await res.json();
      if (!data.success) {
        soundFX.playWarning();
        if (data.requiresRegistration) {
          setNeedsRegistration(true);
          if (data.suggestedClass && !className) {
            setClassName(data.suggestedClass);
          }
        }
        setErrorMsg(data.message || (lang === "en" ? "Verification failed." : "Xác thực điểm danh thất bại."));
        return;
      }

      if (data.action === "CHECK_IN") soundFX.playCheckIn();
      else soundFX.playCheckOut();

      setNeedsRegistration(false);
      setFullName("");
      setClassName("");
      setPhone("");
      setResult(data);
      try {
        sessionStorage.setItem(`vlu_checkin_result_${token}`, JSON.stringify(data));
      } catch {}
    } catch (err: any) {
      soundFX.playWarning();
      if (err && typeof err.code === "number") {
        if (err.code === 1) {
          setErrorMsg(
            lang === "en"
              ? "GPS permission was denied. Please allow Location access in your browser settings (lock/AA icon in the address bar → Location → Allow) and phone Location Services, then try again."
              : "Bạn đã từ chối quyền định vị GPS. Vui lòng mở quyền Vị trí trong cài đặt trình duyệt (biểu tượng ổ khóa/AA trên thanh địa chỉ → Vị trí → Cho phép) và bật Dịch vụ định vị trên điện thoại rồi thử lại."
          );
        } else if (err.code === 2) {
          setErrorMsg(
            lang === "en"
              ? "GPS signal is weak or unavailable indoors. Please turn on Wi-Fi and Location Services, step closer to a window or hallway, and try again."
              : "Tín hiệu GPS yếu hoặc không xác định được trong phòng kín. Vui lòng bật Wi-Fi và Dịch vụ định vị trên điện thoại, di chuyển gần cửa sổ hoặc cửa ra vào phòng Lab rồi thử lại."
          );
        } else if (err.code === 3) {
          setErrorMsg(
            lang === "en"
              ? "GPS request timed out (weak indoor signal). Please turn on Wi-Fi & Location Services, move closer to a window or door, and tap confirm again."
              : "Hết thời gian lấy tín hiệu GPS (tín hiệu yếu trong phòng kín). Vui lòng bật Wi-Fi & Dịch vụ định vị, di chuyển gần cửa sổ hoặc cửa phòng Lab rồi bấm xác nhận lại."
          );
        } else {
          setErrorMsg(
            lang === "en"
              ? "Unable to determine your GPS location. Please enable Wi-Fi and Location Services, then try again."
              : "Không thể xác định tọa độ GPS hiện tại. Vui lòng bật Wi-Fi và Dịch vụ định vị rồi thử lại."
          );
        }
      } else {
        setErrorMsg(lang === "en" ? "Unable to connect to the server." : "Không thể kết nối đến máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setIsSubmitting(false);
      setSubmitPhase("idle");
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900 flex flex-col items-center justify-center px-4 py-6 font-sans overflow-x-hidden">
      <div className="w-full max-w-md space-y-4">
        {/* HEADER */}
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-red-700">
            {lang === "en" ? "Van Lang University • FIT" : "Khoa CNTT • Đại học Văn Lang"}
          </p>
          <h1 className="text-xl font-bold text-slate-900 mt-0.5">
            {lang === "en" ? "Lab Shift Check-in" : "Điểm danh trực phòng Lab"}
          </h1>
        </div>

        {/* CARD CHÍNH */}
        <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-xs">
          {!token && !result ? (
            <div className="py-6 text-center space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-700">
                <QrCode className="h-6 w-6" />
              </div>
              <p className="text-sm font-bold text-slate-900">
                {lang === "en" ? "Scan the Lab QR code to check in" : "Quét mã QR tại phòng Lab để điểm danh"}
              </p>
              <p className="text-xs text-slate-500">
                {lang === "en"
                  ? "Please use your phone camera to scan the dynamic QR code displayed on the Lab screen."
                  : "Vui lòng mở Camera điện thoại quét trực tiếp mã QR động đang hiển thị trên màn hình phòng Lab."}
              </p>
            </div>
          ) : result ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-sm">
                    {result.action === "CHECK_IN"
                      ? (lang === "en" ? "Check-in successful" : "Check-in thành công")
                      : (lang === "en" ? "Check-out successful" : "Check-out thành công")}
                  </div>
                  <p className="text-xs text-emerald-800 mt-0.5">{result.message}</p>
                </div>
              </div>

              <div className="rounded-xl border border-gray-200 divide-y divide-gray-100 text-xs">
                <div className="flex justify-between px-3.5 py-2.5">
                  <span className="text-slate-500">{lang === "en" ? "Full name" : "Họ và tên"}</span>
                  <span className="font-semibold text-slate-900">{result.data.studentName}</span>
                </div>
                <div className="flex justify-between px-3.5 py-2.5">
                  <span className="text-slate-500">{lang === "en" ? "ID Code" : "Mã định danh"}</span>
                  <span className="font-mono font-semibold text-slate-900">{result.data.studentCode}</span>
                </div>
                <div className="flex justify-between px-3.5 py-2.5">
                  <span className="text-slate-500">{lang === "en" ? "Check-in time" : "Giờ vào"}</span>
                  <span className="font-mono font-semibold text-emerald-700">
                    {new Date(result.data.checkInTime).toLocaleTimeString(lang === "en" ? "en-US" : "vi-VN")}
                  </span>
                </div>
                {result.data.checkOutTime && (
                  <div className="flex justify-between px-3.5 py-2.5">
                    <span className="text-slate-500">{lang === "en" ? "Check-out time" : "Giờ ra"}</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {new Date(result.data.checkOutTime).toLocaleTimeString(lang === "en" ? "en-US" : "vi-VN")}
                    </span>
                  </div>
                )}
                {result.data.durationText && (
                  <div className="flex justify-between px-3.5 py-2.5">
                    <span className="text-slate-500">{lang === "en" ? "Duration" : "Thời lượng"}</span>
                    <span className="font-semibold text-slate-900">{result.data.durationText}</span>
                  </div>
                )}
              </div>

              <p className="text-center text-xs text-slate-500 pt-1">
                {lang === "en"
                  ? "Attendance recorded. You can safely close this page."
                  : "Đã ghi nhận điểm danh thành công. Bạn có thể đóng trang này."}
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 text-xs flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  {lang === "en" ? "ID Code (Student / Staff ID) *" : "Mã định danh (MSSV / Mã CB / Mã thẻ) *"}
                </label>
                <input
                  type="text"
                  required
                  value={studentCode}
                  onChange={(e) => {
                    setStudentCode(e.target.value);
                    if (needsRegistration) {
                      setNeedsRegistration(false);
                      setFullName("");
                      setClassName("");
                      setPhone("");
                    }
                  }}
                  placeholder={lang === "en" ? "e.g. 2374802010001" : "Nhập mã định danh (VD: 2374802010001)"}
                  className="w-full bg-white border border-gray-300 focus:border-red-700 focus:ring-2 focus:ring-red-700/15 rounded-xl px-3.5 py-3 text-base font-mono font-semibold text-slate-900 placeholder:text-gray-400 placeholder:font-sans placeholder:font-normal outline-none transition"
                />
              </div>

              {needsRegistration && (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
                  <p className="text-[11px] font-medium text-amber-900">
                    {lang === "en"
                      ? "First-time participant: your profile will be sent to the Pending Approval list while today's check-in is still recorded."
                      : "Người tham gia mới: hồ sơ sẽ được gửi vào mục Chờ duyệt để Quản trị viên xác nhận, lượt điểm danh hôm nay vẫn được ghi nhận."}
                  </p>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      {lang === "en" ? "Full name *" : "Họ và tên *"}
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={lang === "en" ? "e.g. Nguyen Van A" : "Nhập họ và tên đầy đủ"}
                      className="w-full bg-white border border-gray-300 focus:border-red-700 focus:ring-2 focus:ring-red-700/15 rounded-xl px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-gray-400 outline-none transition"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      {lang === "en" ? "Class / Unit *" : "Lớp / Đơn vị *"}
                    </label>
                    <input
                      type="text"
                      required
                      value={className}
                      onChange={(e) => setClassName(e.target.value)}
                      placeholder={lang === "en" ? "Enter class (e.g. K29CNTT16) or pick below" : "Nhập lớp (VD: K29CNTT16) hoặc chọn nhanh bên dưới"}
                      className="w-full bg-white border border-gray-300 focus:border-red-700 focus:ring-2 focus:ring-red-700/15 rounded-xl px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-gray-400 outline-none transition"
                    />
                    <div className="flex flex-wrap gap-2 mt-2">
                      {(lang === "en" ? ["Lecturer", "Guest"] : ["Giảng viên", "Khách ngoài"]).map((preset) => {
                        const active = className.trim().toLowerCase() === preset.toLowerCase();
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setClassName(preset)}
                            className={`px-3 py-1 rounded-lg text-xs font-medium border transition cursor-pointer ${
                              active
                                ? "bg-red-700 text-white border-red-700"
                                : "bg-white text-slate-700 border-gray-300 hover:border-red-400 hover:text-red-700"
                            }`}
                          >
                            {preset}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      {lang === "en" ? "Phone number *" : "Số điện thoại *"}
                    </label>
                    <input
                      type="tel"
                      inputMode="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={lang === "en" ? "e.g. 0912345678" : "VD: 0912345678"}
                      className="w-full bg-white border border-gray-300 focus:border-red-700 focus:ring-2 focus:ring-red-700/15 rounded-xl px-3.5 py-2.5 text-base font-mono font-medium text-slate-900 placeholder:text-gray-400 placeholder:font-sans outline-none transition"
                    />
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-600 select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded accent-red-700 border-gray-300"
                />
                <span>{lang === "en" ? "Remember ID on this device" : "Ghi nhớ mã cho các lần điểm danh sau"}</span>
              </label>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3.5 rounded-xl bg-red-700 hover:bg-red-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <MapPin className="h-4 w-4" />
                )}
                <span>
                  {submitPhase === "gps"
                    ? (lang === "en" ? "Checking GPS location..." : "Đang xác thực vị trí GPS...")
                    : submitPhase === "verify"
                    ? (lang === "en" ? "Confirming..." : "Đang xác nhận...")
                    : (lang === "en" ? "Confirm attendance" : "Xác nhận điểm danh")}
                </span>
              </button>

              <p className="text-[11px] text-slate-400 text-center">
                {lang === "en"
                  ? "GPS is checked once within Van Lang University (300m) and is not stored."
                  : "Hệ thống sẽ yêu cầu quyền GPS để xác thực trong khuôn viên ĐH Văn Lang (300m) và không lưu tọa độ."}
              </p>
            </form>
          )}
        </div>

        <p className="text-center text-[11px] text-slate-400">
          {lang === "en"
            ? "Faculty of Information Technology • Van Lang University"
            : "Khoa Công nghệ Thông tin • Trường Đại học Văn Lang"}
        </p>
      </div>
    </div>
  );
}

export default function MobileCheckinPageView() {
  const { t } = useLanguage();
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center text-xs text-slate-500">
          {t.mobileCheckin.loading}
        </div>
      }
    >
      <MobileCheckinContent />
    </Suspense>
  );
}
