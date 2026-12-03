"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarDays,
  Clock3,
  LogIn,
  QrCode,
  UserRound,
  Zap,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";

type AttendanceLog = {
  id: string;
  studentCode: string;
  dutyDate: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  totalHours: number;
  durationText: string;
  attendanceStatus: string;
};

type DutySchedule = {
  id: string;
  userId: string;
  dutyDate: string;
  scheduleStatus: string;
  shift: { shiftName: string; startTime: string; endTime: string };
  labRoom: { labCode: string };
  attendanceLog?: { checkInTime: string | null; checkOutTime: string | null } | null;
};

type DashboardPayload = { allLogs: AttendanceLog[] };

type StaffActiveStudent = {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  labCode: string;
  checkInTime: string | null;
  attendanceStatus: string;
};

type StaffSchedule = {
  userId: string;
  dutyDate: string;
  scheduleStatus: string;
  shift: { startTime: string; endTime: string };
  labRoom: { labCode: string };
};

type StaffIncident = {
  incidentStatus: string;
};

function SiteFooter() {
  const { lang } = useLanguage();
  return (
    <footer className="border-t border-gray-200 bg-white px-4 py-4 text-center text-xs leading-relaxed text-gray-600 sm:px-6">
      <p className="font-medium text-slate-800">{lang === "en" ? "Lab 5.18, Floor 5, Building A, Main Campus • Van Lang University" : "Phòng Lab 5.18, Lầu 5, Tòa A, Cơ sở chính • Trường Đại học Văn Lang"}</p>
      <p className="mt-0.5">{lang === "en" ? "Lab Management & Attendance System • Faculty of Information Technology" : "Hệ thống Quản lý & Điểm danh Phòng Lab • Khoa Công nghệ Thông tin"}</p>
    </footer>
  );
}

function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateKey(value: string) {
  return value.slice(0, 10);
}

function formatDate(value: string, lang: "vi" | "en") {
  return new Date(`${dateKey(value)}T00:00:00`).toLocaleDateString(lang === "en" ? "en-US" : "vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatTime(value: string | null, lang: "vi" | "en" = "vi") {
  return value
    ? new Date(value).toLocaleTimeString(lang === "en" ? "en-US" : "vi-VN", { hour: "2-digit", minute: "2-digit" })
    : "—";
}

function formatAttendanceDuration(log: AttendanceLog, lang: "vi" | "en", t: ReturnType<typeof useLanguage>["t"]) {
  if (!log.checkInTime || !log.checkOutTime) return "—";
  const seconds = Math.max(0, Math.floor((new Date(log.checkOutTime).getTime() - new Date(log.checkInTime).getTime()) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  if (hours > 0) return `${hours} ${t.home.hoursUnit} ${minutes} ${t.home.minutesUnit}`;
  if (minutes > 0) return `${minutes} ${t.home.minutesUnit} ${remainingSeconds} ${t.home.secondsUnit}`;
  return `${remainingSeconds} ${t.home.secondsUnit}`;
}

function attendanceLabel(status: string, t: ReturnType<typeof useLanguage>["t"]) {
  switch (status) {
    case "ON_TIME": return { label: t.home.checkInOnTime, className: "border-emerald-300 bg-emerald-50 text-emerald-900" };
    case "LATE": return { label: t.home.late, className: "border-amber-300 bg-amber-50 text-amber-900" };
    case "EARLY_LEAVE": return { label: t.home.earlyLeave, className: "border-blue-300 bg-blue-50 text-blue-900" };
    case "MISSING_CHECKOUT": return { label: t.home.missingCheckout, className: "border-amber-300 bg-amber-50 text-amber-900" };
    case "ADJUSTED": return { label: t.home.adjusted, className: "border-slate-300 bg-slate-50 text-slate-800" };
    default: return { label: t.home.recorded, className: "border-gray-300 bg-gray-100 text-gray-800" };
  }
}

function StudentOverview({ userName, userId, studentCode }: { userName: string; userId: string; studentCode: string }) {
  const { lang, t } = useLanguage();
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [schedules, setSchedules] = useState<DutySchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadOverview() {
      setLoading(true);
      setLoadError("");
      try {
        const [dashboardResponse, schedulesResponse] = await Promise.all([
          fetch("/api/dashboard"),
          fetch("/api/schedules"),
        ]);
        const [dashboardResult, schedulesResult] = await Promise.all([
          dashboardResponse.json(),
          schedulesResponse.json(),
        ]);

        if (!dashboardResult.success || !schedulesResult.success) {
          throw new Error(t.home.recentActivityError);
        }
        if (!cancelled) {
          setDashboard(dashboardResult);
          setSchedules(schedulesResult.schedules || []);
        }
      } catch (error) {
        if (!cancelled) setLoadError(lang === "en" ? t.home.recentActivityError : error instanceof Error ? error.message : t.home.recentActivityError);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadOverview();
    return () => { cancelled = true; };
  }, [userId, lang, t.home.recentActivityError]);

  const today = localDateKey(new Date());
  const monthPrefix = today.slice(0, 7);

  const studentLogs = useMemo(() => {
    return (dashboard?.allLogs || [])
      .filter((log) => log.studentCode === studentCode)
      .sort((a, b) => new Date(b.checkInTime || b.dutyDate).getTime() - new Date(a.checkInTime || a.dutyDate).getTime());
  }, [dashboard, studentCode]);

  const monthlyHours = studentLogs
    .filter((log) => dateKey(log.dutyDate).startsWith(monthPrefix))
    .reduce((total, log) => total + (Number(log.totalHours) || 0), 0);

  const nextShift = useMemo(() => {
    const now = new Date();
    return schedules
      .filter((schedule) => schedule.userId === userId && dateKey(schedule.dutyDate) >= today)
      .filter((schedule) => !["REJECTED", "ABSENT", "COMPLETED"].includes(schedule.scheduleStatus))
      .filter((schedule) => {
        const start = new Date(`${dateKey(schedule.dutyDate)}T${schedule.shift.startTime}:00`);
        return start >= now && !schedule.attendanceLog?.checkInTime;
      })
      .sort((a, b) => {
        const aStart = `${dateKey(a.dutyDate)}T${a.shift.startTime}`;
        const bStart = `${dateKey(b.dutyDate)}T${b.shift.startTime}`;
        return aStart.localeCompare(bStart);
      })[0] || null;
  }, [schedules, userId, today]);

  const todaysSchedules = schedules.filter(
    (schedule) => schedule.userId === userId && dateKey(schedule.dutyDate) === today
  );
  const checkedInToday = todaysSchedules.find((schedule) => schedule.attendanceLog?.checkInTime);
  const hasCheckedOut = Boolean(checkedInToday?.attendanceLog?.checkOutTime);
  const statusLabel = checkedInToday ? (hasCheckedOut ? t.home.checkedOut : t.home.inShift) : t.home.notCheckedIn;
  const statusClass = checkedInToday
    ? hasCheckedOut
      ? "border-blue-300 bg-blue-50 text-blue-900"
      : "border-emerald-300 bg-emerald-50 text-emerald-900"
    : "border-amber-300 bg-amber-50 text-amber-900";

  return (
    <div className="flex min-h-[calc(100dvh-53px)] flex-col bg-gray-50 text-slate-900">
      <section aria-labelledby="overview-title" className="flex-1 px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto w-full max-w-6xl space-y-6">
          <header>
            <h2 id="overview-title" className="text-xl font-bold leading-tight text-slate-900 sm:text-2xl">
              {t.home.greeting} {userName}
            </h2>
            <p className="mt-1 text-sm text-gray-600">{t.home.studentOverview}</p>
          </header>

          {loadError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900">
              <span>{loadError}</span>
              <button type="button" onClick={() => window.location.reload()} className="min-h-10 rounded-md border border-rose-300 bg-white px-3 font-semibold hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700">
                {t.home.reload}
              </button>
            </div>
          )}

          <section aria-label={t.home.scheduleSummary} className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <article className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <CalendarDays aria-hidden="true" className="h-4 w-4 text-gray-500" />
                {t.home.nextShift}
              </div>
              {loading ? (
                <p role="status" className="mt-3 text-sm text-gray-600">{t.home.loading}</p>
              ) : nextShift ? (
                <>
                  <p className="mt-3 text-lg font-bold tabular-nums text-gray-900">
                    {nextShift.shift.startTime} - {nextShift.shift.endTime}
                  </p>
                  <p className="mt-1 text-sm text-gray-700">{nextShift.labRoom.labCode}</p>
                  <p className="mt-1 text-xs text-gray-600">{formatDate(nextShift.dutyDate, lang)}</p>
                </>
              ) : (
                <p className="mt-3 text-sm text-gray-700">{t.home.noUpcomingShift}</p>
              )}
            </article>

            <article className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <Clock3 aria-hidden="true" className="h-4 w-4 text-gray-500" />
                {t.home.monthlyHours}
              </div>
              <p className="mt-3 text-2xl font-bold tabular-nums text-gray-900">
                {loading ? "—" : `${new Intl.NumberFormat(lang === "en" ? "en-US" : "vi-VN", { maximumFractionDigits: 1 }).format(monthlyHours)} ${t.home.hours}`}
              </p>
              <p className="mt-1 text-xs text-gray-600">{t.home.hoursDescription}</p>
            </article>

            <article className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <UserRound aria-hidden="true" className="h-4 w-4 text-gray-500" />
                {t.home.attendanceStatus}
              </div>
              {loading ? (
                <p role="status" className="mt-3 text-sm text-gray-600">{t.home.loading}</p>
              ) : (
                <>
                  <span className={`mt-3 inline-flex min-h-7 items-center rounded-md border px-2.5 text-sm font-semibold ${statusClass}`}>
                    {statusLabel}
                  </span>
                  <p className="mt-2 text-xs text-gray-600">{todaysSchedules.length ? t.home.todayShiftStatus : t.home.noShiftToday}</p>
                </>
              )}
            </article>
          </section>

          <section aria-labelledby="quick-actions-title">
            <h3 id="quick-actions-title" className="mb-3 text-base font-bold text-slate-900">{t.home.quickActions}</h3>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/scan-station"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-red-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2"
              >
                <Zap aria-hidden="true" className="h-4 w-4" />
                {t.home.scanBarcode}
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
              <Link
                href="/incidents"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 transition-colors duration-150 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2"
              >
                <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                {t.home.reportIncident}
              </Link>
              <Link
                href="/mobile-checkin"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 transition-colors duration-150 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2"
              >
                <QrCode aria-hidden="true" className="h-4 w-4" />
                {t.home.qrAttendance}
              </Link>
            </div>
          </section>

          <section aria-labelledby="recent-activity-title" className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-4 py-3 sm:px-5">
              <div>
                <h3 id="recent-activity-title" className="text-base font-bold text-slate-900">{t.home.activityHistory}</h3>
                <p className="mt-0.5 text-xs text-gray-600">{t.home.recentAttendance}</p>
              </div>
              <Link href="/dashboard" className="inline-flex min-h-10 items-center gap-1 rounded-md px-2 text-sm font-semibold text-red-800 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700">
                {t.home.seeAll}
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>

            {loading ? (
              <div role="status" className="px-4 py-8 text-center text-sm text-gray-600">{t.home.loadingHistory}</div>
            ) : studentLogs.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-gray-700">{t.home.noAttendanceHistory}</div>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <caption className="sr-only">{t.home.recentVisitsCaption}</caption>
                    <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-700">
                      <tr>
                        <th scope="col" className="px-4 py-3">{t.home.date}</th>
                        <th scope="col" className="px-4 py-3">{t.home.checkIn}</th>
                        <th scope="col" className="px-4 py-3">{t.home.checkOut}</th>
                        <th scope="col" className="px-4 py-3">{t.home.hoursColumn}</th>
                        <th scope="col" className="px-4 py-3">{t.home.status}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {studentLogs.slice(0, 3).map((log) => {
                        const badge = attendanceLabel(log.attendanceStatus, t);
                        return (
                          <tr key={log.id} className="hover:bg-gray-50">
                            <td className="whitespace-nowrap px-4 py-3 text-gray-800">{formatDate(log.dutyDate, lang)}</td>
                            <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-gray-900">{formatTime(log.checkInTime, lang)}</td>
                            <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-gray-900">{formatTime(log.checkOutTime, lang)}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-gray-800">{formatAttendanceDuration(log, lang, t)}</td>
                            <td className="px-4 py-3"><span className={`inline-flex rounded-md border px-2 py-1 text-xs font-medium ${badge.className}`}>{badge.label}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="divide-y divide-gray-200 md:hidden">
                  {studentLogs.slice(0, 3).map((log) => {
                    const badge = attendanceLabel(log.attendanceStatus, t);
                    return (
                      <article key={log.id} className="px-4 py-3">
                        <div className="flex items-center justify-between gap-3">
                          <h4 className="text-sm font-semibold text-gray-900">{formatDate(log.dutyDate, lang)}</h4>
                          <span className={`inline-flex rounded-md border px-2 py-1 text-xs font-medium ${badge.className}`}>{badge.label}</span>
                        </div>
                        <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                          <div><dt className="text-gray-600">{t.home.checkIn}</dt><dd className="mt-0.5 font-mono tabular-nums text-gray-900">{formatTime(log.checkInTime, lang)}</dd></div>
                          <div><dt className="text-gray-600">{t.home.checkOut}</dt><dd className="mt-0.5 font-mono tabular-nums text-gray-900">{formatTime(log.checkOutTime, lang)}</dd></div>
                          <div><dt className="text-gray-600">{t.home.hoursColumn}</dt><dd className="mt-0.5 text-gray-900">{formatAttendanceDuration(log, lang, t)}</dd></div>
                        </dl>
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </div>
      </section>
      <SiteFooter />
    </div>
  );
}

function StaffOverview({ userName, isLecturer }: { userName: string; isLecturer: boolean }) {
  const { lang, t } = useLanguage();
  const [activeStudents, setActiveStudents] = useState<StaffActiveStudent[]>([]);
  const [incidents, setIncidents] = useState<StaffIncident[]>([]);
  const [schedules, setSchedules] = useState<StaffSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const loadManagementOverview = async () => {
      try {
        const [attendanceResponse, incidentsResponse, schedulesResponse] = await Promise.all([
          fetch("/api/attendance/scan"),
          fetch("/api/incidents"),
          fetch("/api/schedules"),
        ]);
        const [attendanceResult, incidentsResult, schedulesResult] = await Promise.all([
          attendanceResponse.json(),
          incidentsResponse.json(),
          schedulesResponse.json(),
        ]);

        if (!attendanceResult.success || !incidentsResult.success || !schedulesResult.success) {
          throw new Error(t.home.recentActivityError);
        }
        if (cancelled) return;

        setActiveStudents(attendanceResult.activeStudents || []);
        setIncidents(incidentsResult.incidents || []);
        setSchedules(schedulesResult.schedules || []);
        setLoadError("");
      } catch (error) {
        if (!cancelled) setLoadError(lang === "en" ? t.home.recentActivityError : error instanceof Error ? error.message : t.home.recentActivityError);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadManagementOverview();
    const intervalId = window.setInterval(loadManagementOverview, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [lang, t.home.recentActivityError]);

  const today = localDateKey(new Date());
  const currentTime = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  const currentShift = schedules.find((schedule) =>
    dateKey(schedule.dutyDate) === today &&
    schedule.scheduleStatus === "APPROVED" &&
    schedule.shift.startTime <= currentTime &&
    schedule.shift.endTime > currentTime
  );
  const pendingIncidents = incidents.filter(
    (incident) => incident.incidentStatus === "OPEN" || incident.incidentStatus === "IN_PROGRESS"
  ).length;
  const overviewTitle = isLecturer ? t.home.lecturerOverview : t.home.adminOverview;

  return (
    <div className="flex min-h-[calc(100dvh-53px)] flex-col bg-gray-50 text-slate-900">
      <section aria-labelledby="staff-overview-title" className="flex-1 px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto w-full max-w-6xl space-y-6">
          <header>
            <h2 id="staff-overview-title" className="text-xl font-bold leading-tight text-slate-900 sm:text-2xl">
              <span className="block text-sm font-semibold text-gray-600">{overviewTitle}</span>
              <span className="mt-1 block">{t.home.greeting} {userName}</span>
            </h2>
            <p className="mt-2 text-sm text-gray-600">{t.home.managementOverview}</p>
          </header>

          {loadError && (
            <div role="alert" className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900">
              {loadError}
            </div>
          )}

          <section aria-label={t.home.managementMetrics} className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <article className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <UserRound aria-hidden="true" className="h-4 w-4 text-gray-500" />
                {t.home.studentsOnDuty}
              </div>
              <p className="mt-3 text-2xl font-bold tabular-nums text-gray-900">
                {loading ? "—" : <>{activeStudents.length} <span className="text-base font-semibold">{t.home.studentUnit}</span></>}
              </p>
              <p className="mt-1 text-xs text-gray-600">{t.home.checkedInAtLab}</p>
            </article>

            <article className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <AlertTriangle aria-hidden="true" className={`h-4 w-4 ${pendingIncidents > 0 ? "text-amber-700" : "text-gray-500"}`} />
                {t.home.hardwareIncidents}
              </div>
              <p className={`mt-3 text-2xl font-bold tabular-nums ${pendingIncidents > 0 ? "text-amber-800" : "text-gray-900"}`}>
                {loading ? "—" : <>{pendingIncidents} <span className="text-base font-semibold">{t.home.brokenComputers}</span></>}
              </p>
              <p className="mt-1 text-xs text-gray-600">{t.home.incidentsPending}</p>
            </article>

            <article className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <CalendarDays aria-hidden="true" className="h-4 w-4 text-gray-500" />
                {t.home.currentShift}
              </div>
              {loading ? (
                <p className="mt-3 text-sm text-gray-600">{t.home.loading}</p>
              ) : currentShift ? (
                <>
                  <p className="mt-3 text-lg font-bold tabular-nums text-gray-900">{currentShift.shift.startTime} - {currentShift.shift.endTime}</p>
                  <p className="mt-1 text-sm text-gray-700">{currentShift.labRoom.labCode}</p>
                </>
              ) : (
                <p className="mt-3 text-sm font-medium text-gray-700">{t.home.noCurrentShift}</p>
              )}
            </article>
          </section>

          <section aria-labelledby="management-actions-title">
            <h3 id="management-actions-title" className="mb-3 text-base font-bold text-slate-900">{t.home.quickActions}</h3>
            <div className="flex flex-wrap gap-3">
              <Link href="/schedules" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-red-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2">
                <CalendarDays aria-hidden="true" className="h-4 w-4" />
                {t.home.manageSchedule}
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
              <Link href="/incidents" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-700 focus-visible:ring-offset-2">
                <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                {t.home.reviewIncidents}
              </Link>
            </div>
          </section>

          <section aria-labelledby="active-students-title" className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-3 sm:px-5">
              <div>
                <h3 id="active-students-title" className="text-base font-bold text-slate-900">{t.home.currentlyPresent}</h3>
                <p className="mt-0.5 text-xs text-gray-600">{t.home.autoRefreshStudents}</p>
              </div>
              <span aria-live="polite" className="rounded-md border border-gray-300 bg-gray-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-gray-800">
                {loading ? t.home.loading : `${activeStudents.length} ${t.home.labStudents}`}
              </span>
            </div>

            {loading ? (
              <div role="status" className="px-4 py-8 text-center text-sm text-gray-600">{t.home.loadingAttendance}</div>
            ) : activeStudents.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-gray-700">{t.home.noStudentsPresent}</div>
            ) : (
              <>
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <caption className="sr-only">{t.home.currentStudentsCaption}</caption>
                    <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-700">
                      <tr>
                        <th scope="col" className="px-4 py-3">MSSV</th>
                        <th scope="col" className="px-4 py-3">{t.profileDialog.fullName}</th>
                        <th scope="col" className="px-4 py-3">{t.home.checkIn}</th>
                        <th scope="col" className="px-4 py-3">{t.home.status}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {activeStudents.map((student) => (
                        <tr key={student.id} className="hover:bg-gray-50">
                          <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-gray-800">{student.studentCode}</td>
                          <td className="px-4 py-3 font-medium text-gray-900">{student.studentName}</td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-gray-800">{formatTime(student.checkInTime, lang)}</td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-md border px-2 py-1 text-xs font-medium ${student.attendanceStatus === "LATE" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-emerald-300 bg-emerald-50 text-emerald-900"}`}>
                              {student.attendanceStatus === "LATE" ? t.home.presentLate : t.home.checkInStatus}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="divide-y divide-gray-200 sm:hidden">
                  {activeStudents.map((student) => (
                    <article key={student.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-xs tabular-nums text-gray-700">{student.studentCode}</p>
                          <h4 className="mt-0.5 text-sm font-semibold text-gray-900">{student.studentName}</h4>
                        </div>
                        <span className={`inline-flex rounded-md border px-2 py-1 text-xs font-medium ${student.attendanceStatus === "LATE" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-emerald-300 bg-emerald-50 text-emerald-900"}`}>
                          {student.attendanceStatus === "LATE" ? t.home.presentLate : t.home.checkInStatus}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-gray-700">{t.home.checkIn}: <span className="font-mono tabular-nums">{formatTime(student.checkInTime, lang)}</span></p>
                    </article>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      </section>
      <SiteFooter />
    </div>
  );
}

function GuestOverview({ isLoading }: { isLoading: boolean }) {
  const { lang, t } = useLanguage();
  return (
    <div className="flex min-h-[calc(100dvh-53px)] flex-col bg-white text-slate-900">
      <section aria-labelledby="guest-home-title" className="flex flex-1 items-center justify-center border-b border-gray-200 px-4 py-10 text-center sm:px-6 sm:py-12">
        <div className="w-full max-w-3xl space-y-4">
          <div className="inline-flex max-w-full items-center gap-2 rounded-md border border-red-100 bg-red-50 px-3 py-1.5 text-xs font-semibold tracking-wide text-red-800">
            <Building2 aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>{t.home.faculty}</span>
          </div>
          <h1 id="guest-home-title" className="text-3xl font-bold leading-tight tracking-tight text-slate-900 sm:text-4xl lg:text-[2.75rem]">
            {t.home.labSystem} <span className="text-red-700">{lang === "en" ? "Barcode & QR codes" : "Barcode & Mã QR"}</span>
          </h1>
          <p className="mx-auto max-w-2xl text-sm leading-relaxed text-gray-700 sm:text-base">{t.home.guestDescription}</p>
          {isLoading ? (
            <p role="status" className="min-h-11 content-center text-sm text-gray-600">{t.home.checkingSession}</p>
          ) : (
            <Link href="/login" className="mx-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-red-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2">
              <LogIn aria-hidden="true" className="h-4 w-4" />
              {t.home.loginToUse}
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          )}
        </div>
      </section>
      <SiteFooter />
    </div>
  );
}

export default function HomePageView() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <GuestOverview isLoading />;
  if (!user) return <GuestOverview isLoading={false} />;
  return <StaffOverview userName={user.fullName} isLecturer={user.role === "LECTURER"} />;
}
