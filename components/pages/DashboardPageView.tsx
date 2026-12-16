"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import * as XLSX from "xlsx";
import {
  FileSpreadsheet,
  Clock,
  UserCheck,
  Download,
  Search,
  Filter,
  RefreshCw,
  CheckCircle2,
  Printer,
  PlusCircle,
  X,
  Camera,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { useAuth } from "@/lib/auth-context";
import ProtectedRoute from "@/components/ProtectedRoute";
import { getAssetPath } from "@/lib/asset-path";
import { LAB_TIMEZONE, getLabDateKey } from "@/lib/attendance-rules";

function isCrossDayLog(log: any): boolean {
  if (!log?.checkInTime || !log?.checkOutTime) return false;
  return getLabDateKey(new Date(log.checkInTime)) !== getLabDateKey(new Date(log.checkOutTime));
}

function formatLabDate(value: string | Date): string {
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: LAB_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
  return `${values.day}/${values.month}/${values.year}`;
}

function formatLabTime(value: string | Date): string {
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: LAB_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
  return `${values.hour}:${values.minute}:${values.second}`;
}

function formatLabDateTime(value: string | Date): string {
  const date = new Date(value);
  return `${formatLabDate(date).slice(0, 5)} ${formatLabTime(date)}`;
}

function labDateTimeInputToIso(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) throw new Error("Giờ ra không đúng định dạng.");
  const [, year, month, day, hour, minute, second = "0"] = match;
  const wallClockAsUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  const zoneParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LAB_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(wallClockAsUtc));
  const zoneValues = Object.fromEntries(zoneParts.map(({ type, value: partValue }) => [type, partValue]));
  const zoneTimeAsUtc = Date.UTC(
    Number(zoneValues.year), Number(zoneValues.month) - 1, Number(zoneValues.day),
    Number(zoneValues.hour), Number(zoneValues.minute), Number(zoneValues.second)
  );
  return new Date(wallClockAsUtc - (zoneTimeAsUtc - wallClockAsUtc)).toISOString();
}

function getAdjustmentMax(checkInTime: string | Date): Date {
  const labDateKey = getLabDateKey(new Date(checkInTime));
  const endOfLabDay = new Date(labDateTimeInputToIso(`${labDateKey}T23:59:59`));
  return new Date(Math.min(Date.now(), endOfLabDay.getTime()));
}

function getLogStatusLabel(log: any, t: any): string {
  if (log?.attendanceStatus === "MISSING_CHECKOUT") return t.dashboard.missingCheckout;
  if (!log?.checkOutTime) return t.dashboard.inLab;
  if (log?.attendanceStatus === "ADJUSTED") return t.dashboard.adjusted;
  if (!log?.isValidSession) return t.dashboard.needsReview;
  return t.dashboard.completed;
}

function getLogDurationLabel(log: any, t: any, lang: "vi" | "en"): string {
  if (log?.isValidSession === false || !log?.checkInTime) return "—";
  const start = new Date(log.checkInTime).getTime();
  const end = log.checkOutTime ? new Date(log.checkOutTime).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "—";
  const totalSeconds = Math.floor((end - start) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours} ${t.dashboard.hoursUnit} ${minutes} ${t.dashboard.minutesUnit}`;
  if (minutes > 0) return `${minutes} ${t.dashboard.minutesUnit} ${seconds} ${t.dashboard.secondsUnit}`;
  return `${seconds} ${t.dashboard.secondsUnit}`;
}

function getLogCheckOutLabel(log: any): string {
  if (log?.attendanceStatus === "MISSING_CHECKOUT" || !log?.checkOutTime) return "—";
  return isCrossDayLog(log) ? formatLabDateTime(log.checkOutTime) : formatLabTime(log.checkOutTime);
}

function CheckOutTimeDisplay({ log }: { log: any }) {
  if (log?.attendanceStatus === "MISSING_CHECKOUT" || !log?.checkOutTime) return <span>—</span>;
  if (isCrossDayLog(log)) {
    return (
      <span className="inline-flex flex-col gap-0.5">
        <span className="font-sans text-[10px] font-medium text-amber-700">{formatLabDate(log.checkOutTime).slice(0, 5)}</span>
        <span>{formatLabTime(log.checkOutTime)}</span>
      </span>
    );
  }
  return <span>{formatLabTime(log.checkOutTime)}</span>;
}

function getLogDurationHint(log: any, t: any): string | undefined {
  if (log?.isValidSession) return undefined;
  if (log?.attendanceStatus === "MISSING_CHECKOUT") {
    return t.dashboard.missingCheckoutDurationHint;
  }
  if (!log?.checkOutTime) return t.dashboard.openSessionDurationHint;
  return t.dashboard.invalidSessionDurationHint;
}

function formatTotalHours(hours: number, t: any): string {
  const totalMinutes = Math.round(hours * 60);
  const wholeHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (wholeHours === 0) return `${minutes} ${t.dashboard.minutesUnit}`;
  if (minutes === 0) return `${wholeHours} ${t.dashboard.hoursUnit}`;
  return `${wholeHours} ${t.dashboard.hoursUnit} ${minutes} ${t.dashboard.minutesUnit}`;
}

function getStudentDisplayName(student: any, fallbackName?: string): string {
  const name = student?.fullName || fallbackName || "";
  const studentCode = String(student?.studentCode || "");
  return studentCode && name.includes(studentCode)
    ? name.replace(studentCode, "").replace(/\(\s*\)/g, "").replace(/\s{2,}/g, " ").trim()
    : name;
}

function hasIncompleteProfile(student: any): boolean {
  return (
    student?.profileStatus !== "VERIFIED" ||
    student?.source === "SCAN_AUTO" ||
    /^Sinh viên K\d+\b/i.test(String(student?.fullName || ""))
  );
}

function needsCheckoutCorrection(log: any): boolean {
  return (
    log?.attendanceStatus === "MISSING_CHECKOUT" ||
    Boolean(log?.checkOutTime && !log?.isValidSession)
  );
}

function getLocalDateKey(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getAttendanceDateKey(log: any): string {
  // Nhật ký cần lọc theo ngày quét thực tế; dutyDate có thể bị lệch ngày do UTC.
  return getLocalDateKey(log?.checkInTime || log?.dutyDate);
}

function LogStatusBadge({ log }: { log: any }) {
  const { t } = useLanguage();
  if (log?.attendanceStatus === "MISSING_CHECKOUT") {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
        {t.dashboard.missingCheckout}
      </span>
    );
  }
  if (!log?.checkOutTime) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
        {t.dashboard.inLab}
      </span>
    );
  }
  if (log?.attendanceStatus === "ADJUSTED" && log?.isValidSession) {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
        {t.dashboard.adjusted}
      </span>
    );
  }
  if (!log?.isValidSession) {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full border border-amber-200 bg-amber-50/70 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
        {t.dashboard.needsReview}
      </span>
    );
  }
  return (
    <span className="inline-flex whitespace-nowrap rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700">
      {t.dashboard.completed}
    </span>
  );
}

const DASHBOARD_PAGE_SIZE = 25;

function DashboardContent() {
  const { lang, t } = useLanguage();
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [datePreset, setDatePreset] = useState<"ALL" | "TODAY" | "7DAYS" | "MONTH">("TODAY");
  const [activeTab, setActiveTab] = useState<"logs" | "students">("logs");
  const [logsPage, setLogsPage] = useState(1);
  const [studentsPage, setStudentsPage] = useState(1);
  const [studentFilter, setStudentFilter] = useState<string | null>(null);
  const [expandedStudentCode, setExpandedStudentCode] = useState<string | null>(null);
  const [studentSort, setStudentSort] = useState<{ key: "recent" | "visits" | "hours"; direction: "asc" | "desc" }>({ key: "recent", direction: "desc" });
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Modal điểm danh thủ công
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualStudentCode, setManualStudentCode] = useState("");
  const [manualDate, setManualDate] = useState(new Date().toISOString().slice(0, 10));
  const [manualInTime, setManualInTime] = useState("08:00");
  const [manualOutTime, setManualOutTime] = useState("12:00");
  const [manualNote, setManualNote] = useState<string>(t.dashboard.forgotCardNote);
  const previousDefaultManualNote = useRef<string>(t.dashboard.forgotCardNote);
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [adjustmentLog, setAdjustmentLog] = useState<any | null>(null);
  const [adjustmentCheckOutTime, setAdjustmentCheckOutTime] = useState("");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const [adjustmentError, setAdjustmentError] = useState("");
  const [adjustmentSubmitting, setAdjustmentSubmitting] = useState(false);
  const adjustmentTimeInputRef = useRef<HTMLInputElement>(null);

  // Modal phóng to ảnh Snapshot
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  useEffect(() => {
    setManualNote((current) => current === previousDefaultManualNote.current ? t.dashboard.forgotCardNote : current);
    previousDefaultManualNote.current = t.dashboard.forgotCardNote;
  }, [t.dashboard.forgotCardNote]);

  const dashboardAbortRef = useRef<AbortController | null>(null);
  const dashboardInFlightRef = useRef(false);

  const loadDashboard = useCallback(async (options?: { skipIfInFlight?: boolean }) => {
    if (options?.skipIfInFlight && dashboardInFlightRef.current) return;

    dashboardAbortRef.current?.abort();
    const controller = new AbortController();
    dashboardAbortRef.current = controller;
    dashboardInFlightRef.current = true;

    try {
      const res = await fetch(getAssetPath("/api/dashboard"), {
        credentials: "include",
        signal: controller.signal,
        headers: { "Accept-Language": lang },
      });
      const json = await res.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!res.ok || !json?.success) throw new Error("Dashboard refresh failed");
      setData(json);
      setLoadError(false);
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === "AbortError") return;
      setLoadError(true);
    } finally {
      if (dashboardAbortRef.current === controller) {
        dashboardInFlightRef.current = false;
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
  }, [lang]);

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
      // Tự động làm mới dữ liệu mỗi 10 giây khi tab đang hiển thị
      intervalId = setInterval(() => {
        if (document.visibilityState === "hidden") return;
        loadDashboard({ skipIfInFlight: true });
      }, 10000);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stopPolling();
        dashboardAbortRef.current?.abort();
      } else {
        loadDashboard();
        startPolling();
      }
    };

    if (document.visibilityState !== "hidden") {
      loadDashboard();
      startPolling();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      dashboardAbortRef.current?.abort();
      dashboardAbortRef.current = null;
      dashboardInFlightRef.current = false;
    };
  }, [loadDashboard]);

  const handleForceCheckout = async (logId: string, studentName: string) => {
    if (!confirm(`${t.dashboard.checkoutConfirm} ${studentName}?`)) return;
    try {
      const res = await fetch(getAssetPath("/api/attendance/scan"), {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({ logId }),
      });
      const resData = await res.json().catch(() => null);
      if (res.ok && resData?.success) {
        setActionMessage(t.dashboard.checkoutSuccess);
        setTimeout(() => setActionMessage(null), 4000);
        loadDashboard();
      } else {
        alert(resData?.message || t.dashboard.requestError);
      }
    } catch (err: any) {
      alert(t.dashboard.connectionError);
    }
  };

  const handleManualAttendanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualStudentCode.trim() || !manualDate || !manualInTime) {
      alert(t.dashboard.requiredManualFields);
      return;
    }

    setManualSubmitting(true);
    try {
      const res = await fetch(getAssetPath("/api/dashboard"), {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({
          studentCode: manualStudentCode.trim(),
          dutyDate: manualDate,
          checkInTimeStr: manualInTime,
          checkOutTimeStr: manualOutTime || null,
          note: manualNote,
        }),
      });
      const resData = await res.json().catch(() => null);
      if (res.ok && resData?.success) {
        setActionMessage(t.dashboard.manualSuccess);
        setTimeout(() => setActionMessage(null), 4000);
        setShowManualModal(false);
        setManualStudentCode("");
        loadDashboard();
      } else {
        alert(resData?.message || t.dashboard.requestError);
      }
    } catch (err: any) {
      alert(t.dashboard.connectionError);
    } finally {
      setManualSubmitting(false);
    }
  };

  const openAdjustmentModal = (log: any) => {
    setAdjustmentLog(log);
    setAdjustmentCheckOutTime("");
    setAdjustmentReason("");
    setAdjustmentError("");
  };

  const openAdjustmentTimePicker = () => {
    const input = adjustmentTimeInputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!input) return;
    if (input.showPicker) input.showPicker();
    else {
      input.focus();
      input.click();
    }
  };

  const handleAttendanceAdjustmentSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!adjustmentLog) return;
    if (!adjustmentCheckOutTime) {
      setAdjustmentError(t.dashboard.adjustmentTimeRequired);
      return;
    }
    const reasonLength = adjustmentReason.trim().length;
    if (reasonLength < 5) {
      setAdjustmentError(t.dashboard.adjustmentReasonTooShort);
      return;
    }
    if (reasonLength > 300) {
      setAdjustmentError(t.dashboard.adjustmentReasonTooLong);
      return;
    }

    setAdjustmentSubmitting(true);
    setAdjustmentError("");
    try {
      const res = await fetch(getAssetPath(`/api/attendance/logs/${encodeURIComponent(adjustmentLog.id)}`), {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({
          checkOutTime: labDateTimeInputToIso(`${getLabDateKey(new Date(adjustmentLog.checkInTime))}T${adjustmentCheckOutTime}`),
          reason: adjustmentReason.trim(),
        }),
      });
      const response = await res.json().catch(() => null);
      if (!res.ok || !response?.success) {
        throw new Error(response?.message || t.dashboard.adjustmentFailed);
      }

      setAdjustmentLog(null);
      setActionMessage(t.dashboard.adjustmentSuccess);
      setTimeout(() => setActionMessage(null), 4000);
      await loadDashboard();
    } catch (error: any) {
      setAdjustmentError(error instanceof Error && error.message ? error.message : t.dashboard.adjustmentFailed);
    } finally {
      setAdjustmentSubmitting(false);
    }
  };

  // XUẤT FILE EXCEL (.xlsx) 2 SHEET: THỐNG KÊ TỔNG HỢP & NHẬT KÝ RA VÀO
  const handleExportExcel = () => {
    if (!data || !data.allLogs) return;
    const copy = t.dashboard.excel;

    // Helper phân loại đối tượng: Giảng viên, Khách vãng lai hoặc Sinh viên
    const getRoleCategory = (code: string = "", className: string = "") => {
      const c = (code || "").toUpperCase();
      const cls = (className || "").toUpperCase();
      if (c.startsWith("GV") || cls.includes("GIANGVIEN") || cls.includes("CANBO") || cls.includes("GIẢNG VIÊN")) return copy.roleLecturer;
      if (c.startsWith("KHACH") || cls.includes("KHACH") || cls.includes("VANGLAI") || cls.includes("KHÁCH")) return copy.roleGuest;
      return copy.roleStudent;
    };

    // Helper định dạng phương thức quét
    const formatMethod = (method?: string) => {
      switch (method) {
        case "DYNAMIC_QR":
          return copy.dynamicQr;
        case "WEBCAM":
          return copy.webcam;
        case "USB_SCANNER":
          return copy.usbScanner;
        case "MANUAL":
          return copy.manual;
        default:
          return method || copy.station;
      }
    };

    // Helper trạng thái lượt ra/vào
    const formatLogStatus = (log: any) => {
      if (log.attendanceStatus === "MISSING_CHECKOUT") return copy.missingCheckout;
      if (!log.checkOutTime) return copy.present;
      if (log.attendanceStatus === "LATE") return copy.late;
      if (log.attendanceStatus === "EARLY_LEAVE") return copy.earlyLeave;
      if (log.attendanceStatus === "ADJUSTED") return copy.adjusted;
      if (!log.isValidSession) return copy.needsReview;
      return copy.completed;
    };

    // SHEET 1: TỔNG HỢP THEO NGƯỜI (đúng theo bộ lọc hiện tại)
    const exportStudentStats = filteredStudentStats;
    const studentSummaryData = exportStudentStats.map((sv: any, idx: number) => {
      const roleCat = getRoleCategory(sv.studentCode, sv.className);
      const latestDate = sv.latestLog?.checkInTime || sv.latestLog?.dutyDate;
      return {
        [copy.columns.number]: idx + 1,
        [copy.columns.fullName]: sv.fullName || copy.unnamed,
        [copy.columns.identifier]: sv.studentCode,
        [copy.columns.category]: roleCat,
        [copy.columns.class]: sv.className || (roleCat === copy.roleLecturer ? copy.department : roleCat === copy.roleGuest ? copy.outsideGuest : copy.itClass),
        [copy.columns.phone]: sv.phone || "—",
        [copy.columns.email]: sv.email || "—",
        [copy.columns.totalVisits]: sv.totalShifts || 0,
        [copy.columns.completedVisits]: sv.completedShifts || 0,
        [copy.columns.totalHours]: Math.round((sv.totalHours || 0) * 10) / 10,
        [copy.columns.mostRecent]: latestDate ? formatLabDate(latestDate) : "—",
      };
    });

    const totalPeople = exportStudentStats.length;
    const totalShiftsCount = exportStudentStats.reduce((acc: number, s: any) => acc + (s.totalShifts || 0), 0);
    const totalCompletedCount = exportStudentStats.reduce((acc: number, s: any) => acc + (s.completedShifts || 0), 0);
    const totalHoursCount = Math.round(exportStudentStats.reduce((acc: number, s: any) => acc + (s.totalHours || 0), 0) * 10) / 10;

    studentSummaryData.push({
      [copy.columns.number]: "" as any,
      [copy.columns.fullName]: `${copy.total} (${totalPeople} ${copy.people})`,
      [copy.columns.identifier]: "",
      [copy.columns.category]: "",
      [copy.columns.class]: "",
      [copy.columns.phone]: "",
      [copy.columns.email]: "",
      [copy.columns.totalVisits]: totalShiftsCount,
      [copy.columns.completedVisits]: totalCompletedCount,
      [copy.columns.totalHours]: totalHoursCount,
      [copy.columns.mostRecent]: "",
    });

    // SHEET 2: NHẬT KÝ CHI TIẾT RA VÀO (đúng theo bộ lọc hiện tại)
    const detailedLogsData = filteredLogs.map((log: any, idx: number) => {
      const roleCat = getRoleCategory(log.studentCode, log.className);
      const isStillInLab = !log.checkOutTime && log.attendanceStatus !== "MISSING_CHECKOUT";
      return {
        [copy.columns.number]: idx + 1,
        [copy.columns.fullName]: log.studentName || copy.unnamed,
        [copy.columns.identifier]: log.studentCode,
        [copy.columns.category]: roleCat,
        [copy.columns.class]: log.className || (roleCat === copy.roleLecturer ? copy.department : roleCat === copy.roleGuest ? copy.outsideGuest : copy.itClass),
        [copy.columns.date]: formatLabDate(log.checkInTime || log.dutyDate),
        [copy.columns.checkIn]: log.checkInTime ? formatLabTime(log.checkInTime) : "—",
        [copy.columns.checkOut]: isStillInLab ? copy.inLab : getLogCheckOutLabel(log),
        [copy.columns.duration]: isStillInLab ? copy.inLabDuration : getLogDurationLabel(log, t, lang),
        [copy.columns.method]: formatMethod(log.scanMethod),
        [copy.columns.photo]: log.snapshot ? copy.hasPhoto : copy.noPhoto,
        [copy.columns.status]: formatLogStatus(log),
      };
    });

    const workbook = XLSX.utils.book_new();

    const wsSummary = XLSX.utils.json_to_sheet(studentSummaryData);
    wsSummary["!cols"] = [
      { wch: 6 },  // STT
      { wch: 28 }, // Họ và tên
      { wch: 22 }, // Mã định danh / MSSV
      { wch: 16 }, // Đối tượng
      { wch: 20 }, // Lớp / Đơn vị
      { wch: 16 }, // Số điện thoại
      { wch: 30 }, // Email
      { wch: 14 }, // Tổng số lượt
      { wch: 16 }, // Lượt hoàn thành
      { wch: 22 }, // Tổng thời lượng (giờ)
      { wch: 20 }, // Lần có mặt gần nhất
    ];
    XLSX.utils.book_append_sheet(workbook, wsSummary, copy.summarySheet);

    const wsDetails = XLSX.utils.json_to_sheet(detailedLogsData);
    wsDetails["!cols"] = [
      { wch: 6 },  // STT
      { wch: 28 }, // Họ và tên
      { wch: 22 }, // Mã định danh / MSSV
      { wch: 16 }, // Đối tượng
      { wch: 20 }, // Lớp / Đơn vị
      { wch: 14 }, // Ngày
      { wch: 14 }, // Giờ vào
      { wch: 14 }, // Giờ ra
      { wch: 20 }, // Thời lượng
      { wch: 26 }, // Phương thức quét
      { wch: 14 }, // Ảnh webcam
      { wch: 24 }, // Trạng thái
    ];
    XLSX.utils.book_append_sheet(workbook, wsDetails, copy.logSheet);

    const presetTag =
      activeTab === "students" || datePreset === "ALL"
        ? "TatCa"
        : datePreset === "TODAY"
          ? "HomNay"
          : datePreset === "7DAYS"
            ? "7Ngay"
            : "ThangNay";

    XLSX.writeFile(
      workbook,
      `VLU_DiemDanh_PhongLab_${presetTag}_${getLocalDateKey(new Date())}.xlsx`
    );
  };

  // IN BÁO CÁO A4
  const handlePrintReport = () => {
    window.print();
  };

  // Lọc nhật ký theo Preset thời gian
  const filteredLogs = useMemo(() => {
    if (!data?.allLogs) return [];
    const now = new Date();
    const todayStr = getLocalDateKey(now);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
    const currentMonth = todayStr.slice(0, 7);

    return data.allLogs.filter((log: any) => {
      // 2. Preset thời gian
      const attendanceDate = log.checkInTime || log.dutyDate;
      const logDate = attendanceDate ? new Date(attendanceDate) : null;
      const logDateStr = getAttendanceDateKey(log);

      if (activeTab === "logs") {
        if (datePreset === "TODAY" && logDateStr !== todayStr) return false;
        if (datePreset === "7DAYS" && (!logDate || logDate < sevenDaysAgo)) return false;
        if (datePreset === "MONTH" && !logDateStr.startsWith(currentMonth)) return false;
      }

      // Các bộ lọc trạng thái và sinh viên chỉ áp dụng trong tab Nhật ký.
      if (activeTab === "logs") {
        if (statusFilter === "IN_LAB" && log.checkOutTime) return false;
        if (statusFilter === "CHECKED_OUT" && !log.checkOutTime) return false;
        if (statusFilter === "MISSING_CHECKOUT" && log.attendanceStatus !== "MISSING_CHECKOUT") return false;
        if (studentFilter && log.studentCode !== studentFilter) return false;
      }

      // 4. Tìm kiếm từ khóa
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const matches =
          (log.studentName || "").toLowerCase().includes(term) ||
          String(log.studentCode || "").toLowerCase().includes(term) ||
          String(log.labName || "").toLowerCase().includes(term);
        if (!matches) return false;
      }

      return true;
    });
  }, [data, datePreset, statusFilter, searchTerm, studentFilter, activeTab]);

  // Lượt quét thẻ mới nhất
  const latestLog = useMemo(() => {
    if (!data?.allLogs || data.allLogs.length === 0) return null;
    return data.allLogs[0];
  }, [data]);

  // Danh sách các lượt quét trong ngày hôm nay
  const todayLogs = useMemo(() => {
    if (!data?.allLogs) return [];
    const todayStr = getLocalDateKey(new Date());
    return data.allLogs.filter((log: any) => {
      return getAttendanceDateKey(log) === todayStr;
    });
  }, [data]);

  const todayStudentCount = useMemo(
    () => new Set(todayLogs.map((log: any) => log.studentCode).filter(Boolean)).size,
    [todayLogs]
  );

  const filteredStudentStats = useMemo(() => {
    const studentsByCode = new Map<string, any>();
    const studentByCode = new Map<string, any>(
      (data?.studentStats || []).map((student: any) => [String(student.studentCode), student])
    );

    filteredLogs.forEach((log: any) => {
      const studentCode = String(log.studentCode || "");
      if (!studentCode) return;
      const summary = studentsByCode.get(studentCode) || {
        id: studentByCode.get(studentCode)?.id || studentCode,
        studentCode,
        logs: [],
      };
      summary.logs.push(log);
      studentsByCode.set(studentCode, summary);
    });

    const activeStudentCodes = new Set(
      (data?.activeInLab || []).map((student: any) => String(student.studentCode))
    );

    const rows = Array.from(studentsByCode.values()).map((summary: any) => {
      const student = studentByCode.get(summary.studentCode) || {};
      const sortedLogs = [...summary.logs].sort(
        (a: any, b: any) => new Date(b.checkInTime || b.dutyDate).getTime() - new Date(a.checkInTime || a.dutyDate).getTime()
      );
      const latestLog = sortedLogs[0];
      return {
        ...summary,
        logs: sortedLogs,
        fullName: getStudentDisplayName(student, latestLog?.studentName),
        className: student.className || "DTH-CNTT",
        phone: student.phone || latestLog?.phone || "",
        email: student.email || latestLog?.email || "",
        profileStatus: student.profileStatus,
        source: student.source,
        totalShifts: summary.logs.length,
        completedShifts: summary.logs.filter((log: any) => log.isValidSession).length,
        totalHours: summary.logs.reduce((total: number, log: any) =>
          total + (log.isValidSession ? Number(log.totalHours) || 0 : 0), 0),
        checkoutCorrectionCount: summary.logs.filter(needsCheckoutCorrection).length,
        latestLog,
        isInLab: activeStudentCodes.has(summary.studentCode),
      };
    });

    return rows.sort((a: any, b: any) => {
      let difference = 0;
      if (studentSort.key === "visits") difference = a.totalShifts - b.totalShifts;
      else if (studentSort.key === "hours") difference = a.totalHours - b.totalHours;
      else difference = new Date(a.latestLog?.checkInTime || a.latestLog?.dutyDate || 0).getTime() - new Date(b.latestLog?.checkInTime || b.latestLog?.dutyDate || 0).getTime();
      return studentSort.direction === "desc" ? -difference : difference;
    });
  }, [data, filteredLogs, studentSort]);

  useEffect(() => {
    setLogsPage(1);
  }, [datePreset, statusFilter, searchTerm, studentFilter, activeTab]);

  useEffect(() => {
    setStudentsPage(1);
  }, [searchTerm, studentSort, activeTab, datePreset]);

  const totalLogsPages = Math.max(1, Math.ceil(filteredLogs.length / DASHBOARD_PAGE_SIZE));
  const safeLogsPage = Math.min(logsPage, totalLogsPages);
  const paginatedLogs = useMemo(() => {
    const start = (safeLogsPage - 1) * DASHBOARD_PAGE_SIZE;
    return filteredLogs.slice(start, start + DASHBOARD_PAGE_SIZE);
  }, [filteredLogs, safeLogsPage]);

  const totalStudentsPages = Math.max(1, Math.ceil(filteredStudentStats.length / DASHBOARD_PAGE_SIZE));
  const safeStudentsPage = Math.min(studentsPage, totalStudentsPages);
  const paginatedStudentStats = useMemo(() => {
    const start = (safeStudentsPage - 1) * DASHBOARD_PAGE_SIZE;
    return filteredStudentStats.slice(start, start + DASHBOARD_PAGE_SIZE);
  }, [filteredStudentStats, safeStudentsPage]);

  const isLabOpen = (() => {
    const now = new Date();
    const day = now.getDay();
    const time = now.getHours() * 60 + now.getMinutes();
    return day >= 1 && day <= 6 && ((time >= 8 * 60 && time < 12 * 60) || (time >= 13 * 60 && time < 17 * 60));
  })();

  const adjustmentLabDate = adjustmentLog?.checkInTime
    ? getLabDateKey(new Date(adjustmentLog.checkInTime))
    : "";
  const adjustmentMinTime = adjustmentLog?.checkInTime
    ? formatLabTime(new Date(Math.ceil(new Date(adjustmentLog.checkInTime).getTime() / 1000) * 1000))
    : undefined;
  const adjustmentMaxTime = adjustmentLog?.checkInTime
    ? formatLabTime(getAdjustmentMax(adjustmentLog.checkInTime))
    : undefined;

  const changeStudentSort = (key: "visits" | "hours") => {
    setStudentSort((current) => ({
      key,
      direction: current.key === key && current.direction === "desc" ? "asc" : "desc",
    }));
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-gray-900 font-sans p-4 sm:p-6 print:min-h-0 print:bg-white print:p-0">
      <div className="max-w-7xl mx-auto space-y-6 print:space-y-4">

        {/* HEADER BẢNG QUẢN LÝ (Ẩn khi in ấn) */}
        <header className="print:hidden flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-5">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <FileSpreadsheet className="h-6 w-6 text-rose-500" />
                {t.dashboard.title}
              </h1>
              <p className="text-xs text-gray-500">
                {t.dashboard.subtitle}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-gray-700">
                  <Clock className="h-3.5 w-3.5 text-gray-500" />
                  <span>{t.dashboard.openHoursLabel} {t.dashboard.openDays} · {t.dashboard.morningEvening}</span>
                </span>
                <span className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold " + (isLabOpen ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-700")}>
                  <span className={"h-2 w-2 rounded-full " + (isLabOpen ? "bg-emerald-500" : "bg-gray-500")} />
                  {isLabOpen ? t.dashboard.openNow : t.dashboard.closedNow}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowManualModal(true)}
              className="px-3.5 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
            >
              <PlusCircle className="h-4 w-4" />
              <span>{t.dashboard.manualBtn}</span>
            </button>

            <button
              onClick={handlePrintReport}
              className="px-3 py-2 bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
              title={t.dashboard.reportTitle}
            >
              <Printer className="h-4 w-4 text-gray-500" />
              <span>{t.dashboard.printBtn}</span>
            </button>

            <button
              onClick={handleExportExcel}
              className="px-3 py-2 bg-white border border-gray-200 hover:bg-gray-100 text-emerald-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
            >
              <Download className="h-4 w-4 text-emerald-600" />
              <span>{t.dashboard.exportBtn}</span>
            </button>

            <button
              onClick={() => loadDashboard()}
              className="p-2 bg-white border border-gray-200 hover:bg-gray-100 text-gray-600 rounded-xl text-xs transition"
              title={t.dashboard.refreshTitle}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin text-rose-500" : ""}`} />
            </button>
          </div>
        </header>

        {/* TIÊU ĐỀ KHI IN ẤN CHUẨN VLU (Chỉ hiện khi in) */}
        <div className="hidden print:block text-center border-b pb-4 mb-4">
          <div className="text-sm font-bold uppercase">
            {lang === "en"
              ? "Van Lang University • Faculty of Information Technology"
              : "Trường Đại Học Văn Lang • Khoa Công Nghệ Thông Tin"}
          </div>
          <h2 className="text-xl font-bold uppercase mt-1">{t.dashboard.printTitle}</h2>
          <div className="text-xs text-gray-500 mt-1">{t.dashboard.reportDate} {new Date().toLocaleDateString(lang === "vi" ? "vi-VN" : "en-US")}</div>
        </div>

        {/* THÔNG BÁO HÀNH ĐỘNG */}
        {actionMessage && (
          <div className="print:hidden rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-900 flex items-center gap-2 shadow-xs animate-in fade-in">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{actionMessage}</span>
          </div>
        )}

        {/* KPI SUMMARY */}
        <section aria-label={t.dashboard.summaryTitle} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-4 print:gap-2">
          {[
            { label: t.dashboard.presentCount, value: data?.activeInLab?.length || 0, tone: "text-emerald-700", live: true, today: false },
            { label: t.dashboard.todayLogsCount, value: todayLogs.length, tone: "text-gray-900", live: false, today: true },
            { label: t.dashboard.todayStudentsCount, value: todayStudentCount, tone: "text-gray-900", live: false, today: true },
            { label: t.dashboard.needsAttention, value: data?.stats?.missingCheckoutCount || 0, tone: (data?.stats?.missingCheckoutCount || 0) > 0 ? "text-amber-700" : "text-gray-700", live: false, today: false },
          ].map((kpi) => {
            const content = <>
              <div className="flex items-center gap-2 text-xs font-semibold text-gray-600">
                {kpi.live && <span className="h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-emerald-100" />}
                <span>{kpi.label}</span>
                {kpi.today && <span className="text-gray-500">· {t.dashboard.todayLabel}</span>}
              </div>
              {loading && !data ? (
                <div className="mt-2 h-7 w-16 animate-pulse rounded bg-gray-100" />
              ) : (
                <div className={"mt-1 font-mono text-2xl font-bold " + kpi.tone}>{kpi.value}</div>
              )}
            </>;
            const className = "rounded-xl border border-gray-200 bg-white p-4 text-left shadow-xs print:p-2.5 print:shadow-none print:break-inside-avoid";
            if (kpi.label === t.dashboard.needsAttention) {
              return <button key={kpi.label} type="button" className={className} onClick={() => {
                setStatusFilter("MISSING_CHECKOUT");
                setDatePreset("ALL");
                setStudentFilter(null);
                setSearchTerm("");
                setActiveTab("logs");
              }}>{content}</button>;
            }
            return <div key={kpi.label} className={className}>{content}</div>;
          })}
        </section>

        {loadError && (
          <div role="status" className="print:hidden rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 flex flex-wrap items-center justify-between gap-2">
            <span>{t.dashboard.loadError}</span>
            <button
              type="button"
              onClick={() => loadDashboard()}
              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100 transition cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>{lang === "en" ? "Retry" : "Thử lại"}</span>
            </button>
          </div>
        )}

        {/* LIVE ATTENDANCE AND LATEST SCAN */}
        <section className="print:hidden grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-2xl border border-gray-200 bg-white p-4 shadow-xs sm:p-5">
            {!data && loading ? (
              <div className="space-y-3">
                <div className="h-4 w-48 animate-pulse rounded bg-gray-100" />
                <div className="h-20 animate-pulse rounded-xl bg-gray-50" />
              </div>
            ) : (data?.activeInLab?.length || 0) === 0 ? (
              <div className="flex min-h-8 items-center gap-2 text-sm text-gray-600">
                <UserCheck className="h-4 w-4 shrink-0 text-gray-500" />
                <span>{t.dashboard.liveEmpty}</span>
              </div>
            ) : (
              <>
                <div className="mb-3 flex items-center gap-2 border-b border-gray-100 pb-3">
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  </span>
                  <h2 className="text-sm font-bold text-gray-900">{t.dashboard.liveTitle}</h2>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data.activeInLab.map((sv: any) => (
                    <div
                      key={sv.id}
                      className={"flex items-center gap-3 rounded-xl border p-3.5 transition " + (sv.isStale ? "border-amber-300 bg-amber-50/50" : "border-emerald-200 bg-emerald-50/30")}
                    >
                      {sv.snapshot ? (
                        <button onClick={() => setPreviewImage(sv.snapshot)} className="relative shrink-0 group" title={t.dashboard.previewPhoto}>
                          <img src={sv.snapshot} alt={t.dashboard.checkInPhoto} loading="lazy" decoding="async" className="h-11 w-11 rounded-lg border border-emerald-300 object-cover transition group-hover:opacity-80" />
                          <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/40 text-xs text-white opacity-0 group-hover:opacity-100">{t.dashboard.viewPhoto}</span>
                        </button>
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-100 text-xs font-bold text-emerald-700">
                          {(sv.studentName || "?").slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold text-gray-900">{sv.studentName || t.dashboard.unnamedStudent}</div>
                        <div className="font-mono text-xs text-gray-600">{sv.studentCode}</div>
                        <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-emerald-800">
                          <Clock className="h-3.5 w-3.5" />
                          <span>{t.dashboard.checkInTime}: {new Date(sv.checkInTime).toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit" })} · {getLogDurationLabel(sv, t, lang)}</span>
                        </div>
                        {sv.isStale && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                              {t.dashboard.liveStale}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleForceCheckout(sv.id, sv.studentName || sv.studentCode)}
                              className="rounded-md border border-amber-300 bg-white px-2 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                            >
                              {t.dashboard.forceCheckout}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-gray-200 bg-white p-4 shadow-xs sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-gray-100 pb-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-gray-800">
                <UserCheck className="h-4 w-4 text-rose-500" />
                {t.dashboard.latestTitle}
              </h2>
              {latestLog && (
                <span className={"inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold " + (latestLog.checkOutTime ? "border-gray-200 bg-gray-100 text-gray-700" : "border-emerald-200 bg-emerald-50 text-emerald-700")}>
                  {latestLog.checkOutTime ? t.dashboard.latestCheckedOut : t.dashboard.latestCheckedIn}
                </span>
              )}
            </div>

            {!data && loading ? (
              <div className="flex gap-4">
                <div className="h-24 w-24 animate-pulse rounded-xl bg-gray-100" />
                <div className="flex-1 space-y-3 py-2">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-gray-100" />
                  <div className="h-4 w-1/2 animate-pulse rounded bg-gray-100" />
                </div>
              </div>
            ) : latestLog ? (
              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
                  {latestLog.snapshot ? (
                    <button type="button" onClick={() => setPreviewImage(latestLog.snapshot)} className="h-full w-full" title={t.dashboard.viewPhoto}>
                      <img src={latestLog.snapshot} alt={t.dashboard.scanPhoto} className="h-full w-full object-cover" />
                    </button>
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center text-gray-500">
                      <Camera className="mb-1 h-6 w-6" />
                      <span className="text-xs">{t.dashboard.noPhoto}</span>
                    </div>
                  )}
                </div>
                <div className="w-full min-w-0 flex-1 space-y-2 text-xs">
                  <div>
                    <h3 className="truncate text-sm font-bold text-gray-900">{latestLog.studentName || t.dashboard.unnamedStudent}</h3>
                    <div className="mt-0.5 font-mono text-gray-600">{t.dashboard.studentCodeLabel}: <span className="font-bold text-gray-800">{latestLog.studentCode}</span></div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-gray-100 bg-gray-50 p-2">
                      <span className="block text-xs text-gray-600">{t.dashboard.checkInTime}</span>
                      <span className="font-mono text-sm font-bold text-emerald-700">
                        {latestLog.checkInTime ? new Date(latestLog.checkInTime).toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US") : "--:--"}
                      </span>
                    </div>
                    <div className="rounded-lg border border-gray-100 bg-gray-50 p-2">
                      <span className="block text-xs text-gray-600">{t.dashboard.checkOutTime}</span>
                      <span className="font-mono text-sm font-bold text-gray-700">
                        {latestLog.checkOutTime ? new Date(latestLog.checkOutTime).toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US") : "--:--"}
                      </span>
                    </div>
                  </div>
                  {latestLog.durationText && latestLog.durationText !== "--" && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50 p-2 text-xs text-gray-700">
                      <span>{t.dashboard.duration}:</span>
                      <span className="font-mono font-bold">{getLogDurationLabel(latestLog, t, lang)}</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex min-h-24 items-center justify-center text-sm text-gray-600">{t.dashboard.latestEmpty}</div>
            )}
          </div>
        </section>
        {/* SINGLE HISTORY CARD */}
        <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-xs sm:p-5 print:border-0 print:p-0 print:shadow-none print:break-inside-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
              <Clock className="h-4 w-4 text-rose-500" />
              {t.dashboard.historyTitle}
            </h2>
            <div className="print:hidden inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "logs"}
                onClick={() => setActiveTab("logs")}
                className={"rounded-md px-3 py-1.5 text-xs font-semibold transition " + (activeTab === "logs" ? "bg-white text-gray-900 shadow-2xs" : "text-gray-600 hover:text-gray-900")}
              >
                {t.dashboard.historyLogsTab}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "students"}
                onClick={() => setActiveTab("students")}
                className={"rounded-md px-3 py-1.5 text-xs font-semibold transition " + (activeTab === "students" ? "bg-white text-gray-900 shadow-2xs" : "text-gray-600 hover:text-gray-900")}
              >
                {t.dashboard.historyStudentsTab}
              </button>
            </div>
          </div>

          <div className="print:hidden space-y-3 py-3">
            <div className="flex flex-wrap items-center gap-2">
              {activeTab === "logs" && (
                <div className="inline-flex max-w-full flex-wrap rounded-lg border border-gray-200 bg-gray-50 p-1 text-xs">
                  <button type="button" onClick={() => setDatePreset("TODAY")} className={"rounded-md px-2.5 py-1.5 transition " + (datePreset === "TODAY" ? "bg-white font-semibold text-gray-900 shadow-2xs" : "text-gray-600 hover:text-gray-900")}>{t.dashboard.today}</button>
                  <button type="button" onClick={() => setDatePreset("7DAYS")} className={"rounded-md px-2.5 py-1.5 transition " + (datePreset === "7DAYS" ? "bg-white font-semibold text-gray-900 shadow-2xs" : "text-gray-600 hover:text-gray-900")}>{t.dashboard.days7}</button>
                  <button type="button" onClick={() => setDatePreset("MONTH")} className={"rounded-md px-2.5 py-1.5 transition " + (datePreset === "MONTH" ? "bg-white font-semibold text-gray-900 shadow-2xs" : "text-gray-600 hover:text-gray-900")}>{t.dashboard.month}</button>
                  <button type="button" onClick={() => setDatePreset("ALL")} className={"rounded-md px-2.5 py-1.5 transition " + (datePreset === "ALL" ? "bg-white font-semibold text-gray-900 shadow-2xs" : "text-gray-600 hover:text-gray-900")}>{t.dashboard.all}</button>
                </div>
              )}

              <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-500" />
                <input
                  type="search"
                  placeholder={t.dashboard.searchPlaceholder}
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  className="h-9 w-full rounded-lg border border-gray-200 bg-gray-50 pl-9 pr-3 text-xs text-gray-800 placeholder-gray-500 focus:border-rose-400 focus:outline-none"
                />
              </div>

              {activeTab === "logs" && (
                <div className="relative">
                  <Filter className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-500" />
                  <select
                    aria-label={t.dashboard.allStatuses}
                    value={statusFilter}
                    onChange={(event) => setStatusFilter(event.target.value)}
                    className="h-9 min-w-40 appearance-none rounded-lg border border-gray-200 bg-gray-50 pl-9 pr-8 text-xs text-gray-800 focus:border-rose-400 focus:outline-none"
                  >
                    <option value="ALL">{t.dashboard.allStatuses}</option>
                    <option value="IN_LAB">{t.dashboard.inLab}</option>
                    <option value="CHECKED_OUT">{t.dashboard.completed}</option>
                    <option value="MISSING_CHECKOUT">{t.dashboard.missingCheckout}</option>
                  </select>
                </div>
              )}
            </div>

            {activeTab === "logs" && studentFilter && (
              <div className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-gray-800">
                <span>{t.dashboard.selectedStudentFilter}: <strong>{getStudentDisplayName(data?.studentStats?.find((student: any) => student.studentCode === studentFilter), data?.allLogs?.find((log: any) => log.studentCode === studentFilter)?.studentName)} ({studentFilter})</strong></span>
                <button type="button" onClick={() => setStudentFilter(null)} className="font-semibold text-rose-700 underline underline-offset-2">
                  {t.dashboard.clearStudentFilter}
                </button>
                <button type="button" onClick={() => {
                  setExpandedStudentCode(studentFilter);
                  setStudentFilter(null);
                  setActiveTab("students");
                }} className="font-semibold text-rose-700 underline underline-offset-2">
                  {t.dashboard.backToSummary}
                </button>
              </div>
            )}
          </div>

          <div className={activeTab === "logs" ? "print:hidden" : "hidden print:hidden"}>
            {loading && !data ? (
              <div className="space-y-2 py-4">
                <div className="h-10 animate-pulse rounded-lg bg-gray-100" />
                <div className="h-10 animate-pulse rounded-lg bg-gray-50" />
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-gray-100">
                <table className="w-full min-w-[760px] text-left text-xs text-gray-700">
                  <thead className="border-b border-gray-200 bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                    <tr>
                      <th className="px-3 py-3">{t.dashboard.rowNumber}</th>
                      <th className="px-3 py-3">{t.dashboard.studentNameColumn}</th>
                      <th className="px-3 py-3">{t.dashboard.photoColumn}</th>
                      <th className="px-3 py-3">{t.dashboard.dateColumn}</th>
                      <th className="px-3 py-3">{t.dashboard.checkInTime}</th>
                      <th className="px-3 py-3">{t.dashboard.checkOutTime}</th>
                      <th className="px-3 py-3">{t.dashboard.duration}</th>
                      <th className="w-36 whitespace-nowrap px-3 py-3 text-center">{t.dashboard.statusColumn}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {paginatedLogs.length > 0 ? paginatedLogs.map((log: any, index: number) => (
                      <tr key={log.id} className="hover:bg-gray-50/80">
                        <td className="px-3 py-3 text-gray-600">{(safeLogsPage - 1) * DASHBOARD_PAGE_SIZE + index + 1}</td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-gray-900">{log.studentName || t.dashboard.unnamedStudent}</div>
                          <div className="font-mono text-xs text-gray-600">{log.studentCode}</div>
                        </td>
                        <td className="px-3 py-3">
                          {log.snapshot ? (
                            <button type="button" onClick={() => setPreviewImage(log.snapshot)} className="group block" title={t.dashboard.viewPhoto}>
                              <img src={log.snapshot} alt={t.dashboard.scanPhoto} loading="lazy" decoding="async" className="h-10 w-10 rounded-lg border border-gray-200 object-cover transition group-hover:scale-105" />
                            </button>
                          ) : <span className="text-xs text-gray-500">—</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-gray-700">{formatLabDate(log.checkInTime || log.dutyDate)}</td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono font-semibold text-emerald-700">{log.checkInTime ? formatLabTime(log.checkInTime) : "—"}</td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono font-semibold text-gray-700"><CheckOutTimeDisplay log={log} /></td>
                        <td title={getLogDurationHint(log, t)} className="whitespace-nowrap px-3 py-3 font-medium text-gray-800">{getLogDurationLabel(log, t, lang)}</td>
                        <td className="w-36 whitespace-nowrap px-3 py-3 text-center">
                          <div className="inline-flex flex-col items-center gap-2">
                            <LogStatusBadge log={log} />
                            {isAdmin && log.checkInTime && (log.attendanceStatus === "MISSING_CHECKOUT" || (log.checkOutTime && !log.isValidSession)) && (
                              <button type="button" onClick={() => openAdjustmentModal(log)} className="whitespace-nowrap rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-100 hover:text-rose-900">
                                {t.dashboard.adjustCheckout}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )) : (
                      <tr><td colSpan={8} className="px-3 py-10 text-center text-sm text-gray-600">{t.dashboard.noFilteredLogs}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
              <p>
                {totalLogsPages > 1 ? (
                  <>
                    {t.dashboard.showing}{" "}
                    <strong>
                      {(safeLogsPage - 1) * DASHBOARD_PAGE_SIZE + 1}–{Math.min(safeLogsPage * DASHBOARD_PAGE_SIZE, filteredLogs.length)}
                    </strong>{" "}
                    / <strong>{filteredLogs.length}</strong>{" "}
                    {filteredLogs.length !== (data?.allLogs?.length || 0) && (
                      <>
                        ({lang === "en" ? "total" : "tổng"} <strong>{data?.allLogs?.length || 0}</strong> {t.dashboard.logCountUnit})
                      </>
                    )}
                    {filteredLogs.length === (data?.allLogs?.length || 0) && t.dashboard.logCountUnit}
                  </>
                ) : (
                  <>
                    {t.dashboard.showing} <strong>{filteredLogs.length}</strong> {t.dashboard.ofTotal}{" "}
                    <strong>{data?.allLogs?.length || 0}</strong> {t.dashboard.logCountUnit}
                  </>
                )}
              </p>
              {totalLogsPages > 1 && (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLogsPage((p) => Math.max(1, p - 1))}
                    disabled={safeLogsPage <= 1}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>{lang === "en" ? "Prev" : "Trước"}</span>
                  </button>
                  <span className="px-2 font-mono font-semibold text-gray-800">
                    {safeLogsPage} / {totalLogsPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLogsPage((p) => Math.min(totalLogsPages, p + 1))}
                    disabled={safeLogsPage >= totalLogsPages}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                  >
                    <span>{lang === "en" ? "Next" : "Sau"}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className={activeTab === "students" ? "print:hidden" : "hidden print:hidden"}>
            {loading && !data ? (
              <div className="space-y-2 py-4">
                <div className="h-10 animate-pulse rounded-lg bg-gray-100" />
                <div className="h-10 animate-pulse rounded-lg bg-gray-50" />
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-gray-100">
                <table className="w-full min-w-[980px] text-left text-xs text-gray-700">
                  <thead className="border-b border-gray-200 bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                    <tr>
                      <th className="px-3 py-3">{t.dashboard.rowNumber}</th>
                      <th className="px-3 py-3">{t.dashboard.studentNameColumn}</th>
                      <th className="px-3 py-3">{t.dashboard.classColumn}</th>
                      <th className="whitespace-nowrap px-3 py-3 text-center">
                        <button type="button" onClick={() => changeStudentSort("visits")} className="font-semibold hover:text-gray-900">
                          {t.dashboard.visitsInPeriod} <span aria-hidden="true">{studentSort.key === "visits" ? (studentSort.direction === "desc" ? "↓" : "↑") : "↕"}</span>
                        </button>
                      </th>
                      <th className="whitespace-nowrap px-3 py-3 text-center">
                        <button type="button" onClick={() => changeStudentSort("hours")} className="font-semibold hover:text-gray-900">
                          {t.dashboard.validHours} <span aria-hidden="true">{studentSort.key === "hours" ? (studentSort.direction === "desc" ? "↓" : "↑") : "↕"}</span>
                        </button>
                      </th>
                      <th className="whitespace-nowrap px-3 py-3">{t.dashboard.latestCheckIn}</th>
                      <th className="whitespace-nowrap px-3 py-3 text-center">{t.dashboard.currentStatus}</th>
                      <th className="whitespace-nowrap px-3 py-3 text-center">{t.dashboard.missingCheckout}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {paginatedStudentStats.length > 0 ? paginatedStudentStats.map((student: any, index: number) => (
                      <React.Fragment key={student.studentCode}>
                        <tr className="hover:bg-gray-50/80">
                          <td className="px-3 py-3 text-gray-600">{(safeStudentsPage - 1) * DASHBOARD_PAGE_SIZE + index + 1}</td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                aria-expanded={expandedStudentCode === student.studentCode}
                                aria-label={expandedStudentCode === student.studentCode ? t.dashboard.collapseStudentDetails : t.dashboard.expandStudentDetails}
                                onClick={() => setExpandedStudentCode(expandedStudentCode === student.studentCode ? null : student.studentCode)}
                                className="rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                              >
                                <ChevronDown className={"h-4 w-4 transition-transform " + (expandedStudentCode === student.studentCode ? "rotate-180" : "")} />
                              </button>
                              <div>
                                <div className="font-semibold text-gray-900">{student.fullName || t.dashboard.unnamedStudent}</div>
                                <div className="font-mono text-xs text-gray-600">{student.studentCode}</div>
                                {hasIncompleteProfile(student) && (
                                  <span className="mt-1 inline-flex rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600">{t.dashboard.profileIncomplete}</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-gray-700">{student.className}</td>
                          <td className="px-3 py-3 text-center font-semibold text-gray-900">{student.totalShifts}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-center font-medium text-gray-800">{formatTotalHours(student.totalHours, t)}</td>
                          <td className="whitespace-nowrap px-3 py-3 font-mono text-gray-700">
                            {student.latestLog?.checkInTime ? `${formatLabDate(student.latestLog.checkInTime)} ${formatLabTime(student.latestLog.checkInTime)}` : "—"}
                          </td>
                          <td className="px-3 py-3 text-center">
                            {student.isInLab ? (
                              <span className="inline-flex whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">{t.dashboard.currentlyInLab}</span>
                            ) : (
                              <span className="inline-flex whitespace-nowrap rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700">{t.dashboard.checkedOut}</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-center">
                            {student.checkoutCorrectionCount > 0 ? (
                              <span className="inline-flex whitespace-nowrap rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">{student.checkoutCorrectionCount}</span>
                            ) : <span className="text-gray-500">0</span>}
                          </td>
                        </tr>
                        {expandedStudentCode === student.studentCode && (
                          <tr className="print:hidden bg-gray-50/70">
                            <td colSpan={8} className="px-5 py-4">
                              <div className="mb-2 text-xs font-semibold text-gray-700">{t.dashboard.recentVisits}</div>
                              <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
                                <table className="w-full min-w-[640px] text-left text-xs text-gray-700">
                                  <thead className="border-b border-gray-200 bg-gray-50 text-[11px] font-semibold uppercase text-gray-600">
                                    <tr>
                                      <th className="px-3 py-2">{t.dashboard.dateColumn}</th>
                                      <th className="px-3 py-2">{t.dashboard.checkInTime}</th>
                                      <th className="px-3 py-2">{t.dashboard.checkOutTime}</th>
                                      <th className="px-3 py-2">{t.dashboard.duration}</th>
                                      <th className="px-3 py-2">{t.dashboard.statusColumn}</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-gray-100">
                                    {student.logs.slice(0, 10).map((log: any) => (
                                      <tr key={log.id}>
                                        <td className="whitespace-nowrap px-3 py-2">{formatLabDate(log.checkInTime || log.dutyDate)}</td>
                                        <td className="whitespace-nowrap px-3 py-2 font-mono">{log.checkInTime ? formatLabTime(log.checkInTime) : "—"}</td>
                                        <td className="whitespace-nowrap px-3 py-2 font-mono"><CheckOutTimeDisplay log={log} /></td>
                                        <td title={getLogDurationHint(log, t)} className="whitespace-nowrap px-3 py-2">{getLogDurationLabel(log, t, lang)}</td>
                                        <td className="whitespace-nowrap px-3 py-2"><LogStatusBadge log={log} /></td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              <button type="button" onClick={() => {
                                setStatusFilter("ALL");
                                setStudentFilter(student.studentCode);
                                setActiveTab("logs");
                              }} className="mt-3 text-xs font-semibold text-rose-700 underline underline-offset-2 hover:text-rose-900">
                                {t.dashboard.viewAllInLog}
                              </button>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )) : (
                      <tr><td colSpan={8} className="px-3 py-10 text-center text-sm text-gray-600">{t.dashboard.noFilteredStudents}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
              <p>
                {totalStudentsPages > 1 ? (
                  <>
                    {t.dashboard.showingStudents}{" "}
                    <strong>
                      {(safeStudentsPage - 1) * DASHBOARD_PAGE_SIZE + 1}–{Math.min(safeStudentsPage * DASHBOARD_PAGE_SIZE, filteredStudentStats.length)}
                    </strong>{" "}
                    / <strong>{filteredStudentStats.length}</strong> {t.dashboard.studentCountUnit}
                  </>
                ) : (
                  <>
                    {t.dashboard.showingStudents} <strong>{filteredStudentStats.length}</strong> {t.dashboard.studentCountUnit}
                  </>
                )}
              </p>
              {totalStudentsPages > 1 && (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setStudentsPage((p) => Math.max(1, p - 1))}
                    disabled={safeStudentsPage <= 1}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>{lang === "en" ? "Prev" : "Trước"}</span>
                  </button>
                  <span className="px-2 font-mono font-semibold text-gray-800">
                    {safeStudentsPage} / {totalStudentsPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStudentsPage((p) => Math.min(totalStudentsPages, p + 1))}
                    disabled={safeStudentsPage >= totalStudentsPages}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                  >
                    <span>{lang === "en" ? "Next" : "Sau"}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* PRINT ALL RECORDS AND BOTH TABLES REGARDLESS OF ACTIVE TAB */}
          <div className="hidden print:block">
            <section className="mb-6 print:break-inside-auto">
              <h3 className="mb-2 text-sm font-bold text-gray-900">{t.dashboard.studentsTableTitle}</h3>
              <div className="overflow-visible">
                <table className="w-full text-left text-xs text-gray-800">
                  <thead className="border-b border-gray-300 bg-gray-100 text-[11px] font-semibold text-gray-800">
                    <tr>
                      <th className="px-2 py-2">{t.dashboard.rowNumber}</th>
                      <th className="px-2 py-2">{t.dashboard.studentNameColumn}</th>
                      <th className="px-2 py-2">{t.dashboard.studentCodeLabel}</th>
                      <th className="px-2 py-2">{t.dashboard.classColumn}</th>
                      <th className="px-2 py-2">{t.dashboard.totalShifts}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudentStats.length > 0 ? filteredStudentStats.map((student: any, index: number) => (
                      <tr key={student.id || student.studentCode} className="border-b border-gray-200 print:break-inside-avoid">
                        <td className="px-2 py-1.5">{index + 1}</td>
                        <td className="px-2 py-1.5 break-words">{student.fullName || t.dashboard.unnamedStudent}</td>
                        <td className="px-2 py-1.5 font-mono whitespace-nowrap">{student.studentCode}</td>
                        <td className="px-2 py-1.5 break-words">{student.className || "DTH-CNTT"}</td>
                        <td className="px-2 py-1.5">{student.totalShifts || 0}</td>
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={5} className="px-2 py-4 text-center text-gray-500">{t.dashboard.noFilteredStudents}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="print:break-inside-auto">
              <h3 className="mb-2 text-sm font-bold text-gray-900">{t.dashboard.logsTableTitle}</h3>
              <div className="overflow-visible">
                <table className="w-full text-left text-[11px] text-gray-800">
                  <thead className="border-b border-gray-300 bg-gray-100 text-[10px] font-semibold text-gray-800">
                    <tr>
                      <th className="px-1.5 py-1.5">{t.dashboard.rowNumber}</th>
                      <th className="px-1.5 py-1.5">{t.dashboard.studentNameColumn}</th>
                      <th className="px-1.5 py-1.5">{t.dashboard.studentCodeLabel}</th>
                      <th className="px-1.5 py-1.5">{t.dashboard.dateColumn}</th>
                      <th className="px-1.5 py-1.5">{t.dashboard.checkInTime}</th>
                      <th className="px-1.5 py-1.5">{t.dashboard.checkOutTime}</th>
                      <th className="px-1.5 py-1.5">{t.dashboard.duration}</th>
                      <th className="px-1.5 py-1.5">{t.dashboard.statusColumn}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.length > 0 ? filteredLogs.map((log: any, index: number) => (
                      <tr key={log.id} className="border-b border-gray-200 print:break-inside-avoid">
                        <td className="px-1.5 py-1">{index + 1}</td>
                        <td className="px-1.5 py-1 break-words">{log.studentName || t.dashboard.unnamedStudent}</td>
                        <td className="px-1.5 py-1 font-mono whitespace-nowrap">{log.studentCode}</td>
                        <td className="px-1.5 py-1 whitespace-nowrap">{formatLabDate(log.checkInTime || log.dutyDate)}</td>
                        <td className="px-1.5 py-1 whitespace-nowrap font-mono">{log.checkInTime ? formatLabTime(log.checkInTime) : "—"}</td>
                        <td className="px-1.5 py-1 whitespace-nowrap font-mono"><CheckOutTimeDisplay log={log} /></td>
                        <td title={getLogDurationHint(log, t)} className="px-1.5 py-1 whitespace-nowrap">{getLogDurationLabel(log, t, lang)}</td>
                        <td className="whitespace-nowrap px-1.5 py-1"><LogStatusBadge log={log} /></td>
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={8} className="px-1.5 py-4 text-center text-gray-500">{t.dashboard.noFilteredLogs}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </section>
        {/* XÁC NHẬN KHI IN ẤN A4 (TINH GỌN) */}
        <div className="hidden print:flex print:break-inside-avoid justify-end pt-8 pr-12 text-xs">
          <div className="text-center">
            <div className="text-gray-500">{t.dashboard.printedDate} {new Date().toLocaleDateString(lang === "vi" ? "vi-VN" : "en-US")}</div>
            <div className="font-bold mt-2">{t.dashboard.preparedBy}</div>
            <div className="mt-14 font-semibold">{t.dashboard.signature}</div>
          </div>
        </div>

      </div>

      {/* MODAL 1: ĐIỂM DANH BỔ SUNG THỦ CÔNG (KHI SV QUÊN THẺ) */}
      {showManualModal && (
        <div className="print:hidden fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white border border-gray-200 rounded-2xl max-w-md w-full p-6 shadow-2xl relative">
            <button
              onClick={() => setShowManualModal(false)}
              className="absolute top-4 right-4 text-gray-500 hover:text-gray-700"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-gray-100 pb-3 mb-4">
              <div className="p-2 rounded-xl bg-rose-50 text-rose-500">
                <PlusCircle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">{t.dashboard.manualTitle}</h3>
                <p className="text-xs text-gray-500">{t.dashboard.manualDescription}</p>
              </div>
            </div>

            <form onSubmit={handleManualAttendanceSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="text-gray-700 font-semibold block mb-1">{t.dashboard.manualStudentCode}</label>
                <input
                  type="text"
                  required
                  placeholder="vd: 2374802010001"
                  value={manualStudentCode}
                  onChange={(e) => setManualStudentCode(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-rose-400 font-mono"
                />
              </div>

              <div>
                <label className="text-gray-700 font-semibold block mb-1">{t.dashboard.dutyDate}</label>
                <input
                  type="date"
                  required
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-rose-400 font-mono"
                />
              </div>

              {/* GỢI Ý CHỌN NHANH KHUNG GIỜ PHÒNG LAB */}
              <div className="bg-gray-50 border border-gray-100 rounded-lg p-2.5 space-y-1.5">
                <span className="text-[11px] font-semibold text-gray-500 block">{t.dashboard.quickTimeRange}</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setManualInTime("08:00"); setManualOutTime("12:00"); }}
                    className="px-2.5 py-1 rounded bg-white hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 border border-gray-200 text-[11px] font-medium text-gray-700 transition"
                  >
                    {t.dashboard.morning} (08:00 - 12:00)
                  </button>
                  <button
                    type="button"
                    onClick={() => { setManualInTime("13:00"); setManualOutTime("17:00"); }}
                    className="px-2.5 py-1 rounded bg-white hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 border border-gray-200 text-[11px] font-medium text-gray-700 transition"
                  >
                    {t.dashboard.afternoon} (13:00 - 17:00)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-gray-700 font-semibold block mb-1">{t.dashboard.checkInRequired}</label>
                  <input
                    type="time"
                    required
                    value={manualInTime}
                    onChange={(e) => setManualInTime(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-rose-400 font-mono"
                  />
                </div>
                <div>
                  <label className="text-gray-700 font-semibold block mb-1">{t.dashboard.checkOutTime} {t.dashboard.optional}</label>
                  <input
                    type="time"
                    value={manualOutTime}
                    onChange={(e) => setManualOutTime(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-rose-400 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-gray-700 font-semibold block mb-1">{t.dashboard.adjustmentReasonInput}</label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder={t.dashboard.adjustmentReasonExample}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-rose-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-semibold"
                >
                  {t.dashboard.cancel}
                </button>
                <button
                  type="submit"
                  disabled={manualSubmitting}
                  className="px-4 py-2 bg-rose-500 hover:bg-rose-600 disabled:opacity-40 text-white rounded-lg font-semibold transition"
                >
                  {manualSubmitting ? t.dashboard.savingAttendance : t.dashboard.confirmAttendance}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {adjustmentLog && (
        <div className="print:hidden fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs animate-in fade-in">
          <div className="relative max-h-[calc(100vh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl">
            <button
              type="button"
              onClick={() => setAdjustmentLog(null)}
              aria-label={t.dashboard.close}
              className="absolute right-3 top-3 text-gray-400 hover:text-gray-700"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="mb-4 border-b border-gray-100 pb-3">
              <h3 className="text-base font-bold text-gray-900">{t.dashboard.adjustCheckoutTitle}</h3>
              <div className="mt-3 grid gap-3 rounded-xl bg-gray-50 p-3 text-xs sm:grid-cols-2">
                <div>
                  <div className="text-[11px] font-medium text-gray-500">{t.dashboard.studentNameColumn}</div>
                  <div className="mt-1 font-semibold text-gray-900">{getStudentDisplayName({ studentCode: adjustmentLog.studentCode }, adjustmentLog.studentName) || t.dashboard.unnamedStudent}</div>
                  <div className="mt-1 font-mono text-gray-600">{adjustmentLog.studentCode}</div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-gray-500">{t.dashboard.checkInTime}</div>
                  <div className="mt-1 font-mono font-semibold text-gray-800">
                    {adjustmentLog.checkInTime
                      ? `${formatLabDate(adjustmentLog.checkInTime)} ${formatLabTime(adjustmentLog.checkInTime)}`
                      : "—"}
                  </div>
                </div>
              </div>
            </div>
            <form noValidate onSubmit={handleAttendanceAdjustmentSubmit} className="space-y-4 text-xs">
              <div className="space-y-2 rounded-xl border border-gray-200 p-3">
                <label htmlFor="adjust-checkout-time" className="block font-semibold text-gray-800">{t.dashboard.checkOutTime} *</label>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex flex-col gap-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5">
                    <span className="text-[10px] font-medium text-gray-500">{t.dashboard.adjustmentLabDate}</span>
                    <span className="font-mono text-xs text-gray-700">{adjustmentLabDate.split("-").reverse().join("/")}</span>
                  </span>
                  <input
                    id="adjust-checkout-time"
                    ref={adjustmentTimeInputRef}
                    type="time"
                    step={1}
                    min={adjustmentMinTime}
                    max={adjustmentMaxTime}
                    value={adjustmentCheckOutTime}
                    onChange={(event) => { setAdjustmentCheckOutTime(event.target.value); setAdjustmentError(""); }}
                    className="min-w-48 flex-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-sm text-gray-800 focus:border-rose-400 focus:outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button type="button" onClick={openAdjustmentTimePicker} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50">
                    <Clock className="h-3.5 w-3.5" />
                    {t.dashboard.chooseTime}
                  </button>
                </div>
                <p className="text-[11px] leading-5 text-gray-500">{t.dashboard.adjustmentTimeHint}</p>
              </div>
              <div className="space-y-2 rounded-xl border border-gray-200 p-3">
                <label htmlFor="adjust-checkout-reason" className="block font-semibold text-gray-800">{t.dashboard.adjustmentReason} *</label>
                <textarea
                  id="adjust-checkout-reason"
                  maxLength={300}
                  rows={3}
                  value={adjustmentReason}
                  onChange={(event) => { setAdjustmentReason(event.target.value); setAdjustmentError(""); }}
                  placeholder={t.dashboard.adjustmentReasonPlaceholder}
                  className="w-full resize-y rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs leading-5 text-gray-800 placeholder-gray-500 focus:border-rose-400 focus:outline-none"
                />
                <div className="text-right text-[11px] text-gray-500">{adjustmentReason.trim().length}/300</div>
              </div>
              {adjustmentError && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{adjustmentError}</div>}
              <div className="flex justify-end gap-2 border-t border-gray-100 pt-2">
                <button type="button" onClick={() => setAdjustmentLog(null)} className="rounded-lg bg-gray-100 px-4 py-2 font-semibold text-gray-700 hover:bg-gray-200">
                  {t.dashboard.cancelAdjustment}
                </button>
                <button type="submit" disabled={adjustmentSubmitting} className="rounded-lg bg-rose-500 px-4 py-2 font-semibold text-white transition hover:bg-rose-600 disabled:opacity-40">
                  {adjustmentSubmitting ? t.dashboard.savingAdjustment : t.dashboard.saveAdjustment}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: XEM ẢNH SNAPSHOT WEBCAM PHÓNG TO */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="print:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-white rounded-2xl overflow-hidden max-w-lg w-full p-4 relative space-y-3">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                <Camera className="h-4 w-4 text-rose-500" />
                {t.dashboard.photoPreviewTitle}
              </span>
              <button onClick={() => setPreviewImage(null)} aria-label={t.dashboard.close} className="text-gray-400 hover:text-gray-700">
                <X className="h-4 w-4" />
              </button>
            </div>
              <img src={previewImage} alt={t.dashboard.scanPhoto} className="w-full rounded-xl object-contain max-h-[70vh]" />
          </div>
        </div>
      )}

    </div>
  );
}

export default function DashboardPageView() {
  return (
    <ProtectedRoute allowedRoles={["ADMIN", "LECTURER",]}>
      <DashboardContent />
    </ProtectedRoute>
  );
}
