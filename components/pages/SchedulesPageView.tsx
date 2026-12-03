"use client";

import React, { useState, useEffect } from "react";
import {
  Calendar as CalendarIcon,
  Plus,
  X,
  Trash2,
  Search,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import ProtectedRoute from "@/components/ProtectedRoute";
import { useLanguage } from "@/lib/language-context";

function getLocalDateValue() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 10);
}

function getPcStatus(schedule: any): "GOOD" | "ISSUE" | "UNKNOWN" {
  if (schedule.labRoom?.status === "MAINTENANCE") return "ISSUE";
  const computers = schedule.labRoom?.equipments || [];
  if (computers.length === 0) return "UNKNOWN";
  return computers.some((computer: any) => computer.status !== "GOOD") ? "ISSUE" : "GOOD";
}

function getPcStatusLabel(schedule: any, t: ReturnType<typeof useLanguage>["t"]) {
  const status = getPcStatus(schedule);
  const computers = schedule.labRoom?.equipments || [];
  if (status === "UNKNOWN") return t.schedules.noPcData;
  if (schedule.labRoom?.status === "MAINTENANCE") return t.schedules.labMaintenance;
  if (status === "GOOD") return `${computers.length} ${t.schedules.activeComputers}`;
  const issueCount = computers.filter((computer: any) => computer.status !== "GOOD").length;
  return `${issueCount} ${t.schedules.computersNeedReview}`;
}

function getAttendanceLabel(schedule: any, t: ReturnType<typeof useLanguage>["t"]) {
  const attendance = schedule.attendanceLog;
  if (schedule.scheduleStatus === "ABSENT") return { label: t.schedules.absent, className: "border-rose-300 bg-rose-50 text-rose-900" };
  if (attendance?.checkInTime) {
    if (attendance.attendanceStatus === "LATE") return { label: t.schedules.checkedInLate, className: "border-amber-300 bg-amber-50 text-amber-900" };
    if (attendance.checkOutTime) return { label: t.schedules.completed, className: "border-emerald-300 bg-emerald-50 text-emerald-900" };
    return { label: t.schedules.checkedInStatus, className: "border-emerald-300 bg-emerald-50 text-emerald-900" };
  }
  if (schedule.scheduleStatus === "REJECTED") return { label: t.schedules.rejected, className: "border-gray-300 bg-gray-100 text-gray-800" };
  return { label: t.schedules.notCheckedIn, className: "border-blue-300 bg-blue-50 text-blue-900" };
}

function formatCheckTime(value: string | Date | null | undefined, lang: "vi" | "en") {
  return value ? new Date(value).toLocaleTimeString(lang === "en" ? "en-US" : "vi-VN", { hour: "2-digit", minute: "2-digit" }) : "—";
}

function PcStatusBadge({ schedule }: { schedule: any }) {
  const { t } = useLanguage();
  const status = getPcStatus(schedule);
  const className = status === "GOOD"
    ? "border-emerald-300 bg-emerald-50 text-emerald-900"
    : status === "ISSUE"
      ? "border-amber-300 bg-amber-50 text-amber-900"
      : "border-gray-300 bg-gray-100 text-gray-800";
  return <span className={`inline-flex rounded-md border px-2 py-1 text-xs font-medium ${className}`}>{getPcStatusLabel(schedule, t)}</span>;
}

function AttendanceBadge({ schedule }: { schedule: any }) {
  const { t } = useLanguage();
  const { label, className } = getAttendanceLabel(schedule, t);
  return <span className={`inline-flex rounded-md border px-2 py-1 text-xs font-medium ${className}`}>{label}</span>;
}

function ScheduleTableRow({ schedule, role, onDelete }: { schedule: any; role: string | null; onDelete: (id: string) => void }) {
  const { lang, t } = useLanguage();
  return (
    <tr className="align-top hover:bg-gray-50">
      <td className="whitespace-nowrap px-4 py-3">
        <div className="font-semibold text-gray-900">{schedule.shift.shiftName}</div>
        <div className="mt-1 text-xs tabular-nums text-gray-600">{schedule.shift.startTime}–{schedule.shift.endTime}</div>
      </td>
      <td className="px-4 py-3">
        <div className="font-semibold text-gray-900">{schedule.user.fullName}</div>
        <div className="mt-1 font-mono text-xs tabular-nums text-gray-700">{schedule.user.studentCode}</div>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-gray-800">{schedule.labRoom.labCode}</td>
      <td className="whitespace-nowrap px-4 py-3 font-mono text-sm tabular-nums text-gray-900">{formatCheckTime(schedule.attendanceLog?.checkInTime, lang)}</td>
      <td className="whitespace-nowrap px-4 py-3 font-mono text-sm tabular-nums text-gray-900">{formatCheckTime(schedule.attendanceLog?.checkOutTime, lang)}</td>
      <td className="px-4 py-3"><AttendanceBadge schedule={schedule} /></td>
      <td className="px-4 py-3"><PcStatusBadge schedule={schedule} /></td>
      {role === "ADMIN" && (
        <td className="px-2 py-2">
          <button
            type="button"
            onClick={() => onDelete(schedule.id)}
            aria-label={`${t.schedules.deleteShift} ${schedule.user.fullName}`}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-gray-600 transition-colors duration-150 hover:bg-rose-50 hover:text-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700"
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
          </button>
        </td>
      )}
    </tr>
  );
}

function ScheduleMobileCard({ schedule, role, onDelete }: { schedule: any; role: string | null; onDelete: (id: string) => void }) {
  const { lang, t } = useLanguage();
  return (
    <article className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3 border-b border-gray-200 pb-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-gray-900">{schedule.shift.shiftName}</h3>
          <p className="mt-1 text-sm tabular-nums text-gray-600">{schedule.shift.startTime}–{schedule.shift.endTime} <span aria-hidden="true">·</span> {schedule.labRoom.labCode}</p>
        </div>
        {role === "ADMIN" && (
          <button
            type="button"
            onClick={() => onDelete(schedule.id)}
            aria-label={`${t.schedules.deleteShift} ${schedule.user.fullName}`}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-gray-600 hover:bg-rose-50 hover:text-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700"
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="space-y-3 pt-3 text-sm">
        <div>
          <p className="font-semibold text-gray-900">{schedule.user.fullName}</p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-gray-700">MSSV: {schedule.user.studentCode}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <div><dt className="text-xs text-gray-600">{t.schedules.checkIn}</dt><dd className="mt-0.5 font-mono tabular-nums text-gray-900">{formatCheckTime(schedule.attendanceLog?.checkInTime, lang)}</dd></div>
          <div><dt className="text-xs text-gray-600">{t.schedules.checkOut}</dt><dd className="mt-0.5 font-mono tabular-nums text-gray-900">{formatCheckTime(schedule.attendanceLog?.checkOutTime, lang)}</dd></div>
          <div><dt className="mb-1 text-xs text-gray-600">{t.schedules.attendance}</dt><dd><AttendanceBadge schedule={schedule} /></dd></div>
          <div><dt className="mb-1 text-xs text-gray-600">{t.schedules.pcStatus}</dt><dd><PcStatusBadge schedule={schedule} /></dd></div>
        </dl>
      </div>
    </article>
  );
}

function SchedulesContent() {
  const { user, role } = useAuth();
  const { lang, t } = useLanguage();
  const [schedules, setSchedules] = useState<any[]>([]);
  const [labs, setLabs] = useState<any[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [pcFilter, setPcFilter] = useState("ALL");
  const [selectedDate, setSelectedDate] = useState(getLocalDateValue());

  // Form states
  const [newUserId, setNewUserId] = useState("");
  const [newLabId, setNewLabId] = useState("");
  const [newShiftId, setNewShiftId] = useState("");
  const [newDutyDate, setNewDutyDate] = useState(new Date().toISOString().slice(0, 10));
  const [newNote, setNewNote] = useState("");

  const loadSchedules = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch("/api/schedules");
      const json = await res.json();
      if (json.success) {
        setSchedules(json.schedules || []);
        setLabs(json.labs || []);
        setShifts(json.shifts || []);
        setStudents(json.students || []);

        if (json.students?.length > 0 && !newUserId) setNewUserId(json.students[0].id);
        if (json.labs?.length > 0 && !newLabId) setNewLabId(json.labs[0].id);
        if (json.shifts?.length > 0 && !newShiftId) setNewShiftId(json.shifts[0].id);
      } else {
        setLoadError(json.message || t.schedules.loadError);
      }
    } catch {
      setLoadError(t.schedules.connectionError);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSchedules();
  }, []);

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: newUserId,
          labId: newLabId,
          shiftId: newShiftId,
          dutyDate: newDutyDate,
          note: newNote,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowAddModal(false);
        setNewNote("");
        loadSchedules();
      } else {
        alert(`${lang === "en" ? "Error" : "Lỗi"}: ${lang === "en" ? "Unable to save the assignment." : data.message}`);
      }
    } catch (err: any) {
      alert(t.schedules.connectionError);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    if (!confirm(t.schedules.confirmDelete)) return;
    try {
      const res = await fetch(`/api/schedules?id=${id}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        loadSchedules();
      } else {
        alert(`${lang === "en" ? "Error" : "Lỗi"}: ${lang === "en" ? "Unable to delete the assignment." : data.message}`);
      }
    } catch (err: any) {
      alert(t.schedules.connectionError);
    }
  };

  const filteredSchedules = schedules.filter((schedule) => {
    const scheduleDate = new Date(schedule.dutyDate).toISOString().slice(0, 10);
    const query = searchTerm.trim().toLocaleLowerCase("vi-VN");
    const matchesDate = scheduleDate === selectedDate;
    const matchesStudent =
      !query ||
      schedule.user.fullName.toLocaleLowerCase("vi-VN").includes(query) ||
      schedule.user.studentCode.toLocaleLowerCase("vi-VN").includes(query);
    const pcStatus = getPcStatus(schedule);
    const matchesPc = pcFilter === "ALL" || pcStatus === pcFilter;
    return matchesDate && matchesStudent && matchesPc;
  });

  const checkedInCount = filteredSchedules.filter((schedule) => schedule.attendanceLog?.checkInTime).length;

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* HEADER */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-5">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <CalendarIcon className="h-6 w-6 text-blue-600" />
                {t.schedules.title}
              </h1>
              <p className="text-xs text-gray-500">
                {t.schedules.subtitle}
              </p>
            </div>
          </div>

            <button
              onClick={() => {
                setShowAddModal(true);
              }}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm transition"
            >
              <Plus className="h-4 w-4" />
              {t.schedules.assign}
            </button>
        </header>

        <section aria-labelledby="schedule-list-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="schedule-list-heading" className="text-base font-bold text-gray-900">{t.schedules.todayTitle}</h2>
              <p className="mt-1 text-sm text-gray-600">{t.schedules.todayDescription}</p>
            </div>
            <div className="text-sm text-gray-700" aria-live="polite">
              <span className="font-semibold tabular-nums">{filteredSchedules.length}</span> {t.schedules.shifts}
              <span className="px-2 text-gray-400" aria-hidden="true">·</span>
              <span className="font-semibold tabular-nums">{checkedInCount}</span> {t.schedules.checkedIn}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-lg border border-gray-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-[minmax(14rem,1fr)_12rem_12rem_auto] lg:items-end">
            <div>
              <label htmlFor="schedule-date" className="mb-1.5 block text-sm font-medium text-gray-800">{t.schedules.date}</label>
              <input
                id="schedule-date"
                type="date"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
                className="min-h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-1"
              />
            </div>
            <div>
              <label htmlFor="schedule-search" className="mb-1.5 block text-sm font-medium text-gray-800">{t.schedules.searchStudent}</label>
              <div className="relative">
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
                <input
                  id="schedule-search"
                  type="search"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder={t.schedules.searchPlaceholder}
                  className="min-h-11 w-full rounded-md border border-gray-300 bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-1"
                />
              </div>
            </div>
            <div>
              <label htmlFor="pc-status-filter" className="mb-1.5 block text-sm font-medium text-gray-800">{t.schedules.pcStatus}</label>
              <select
                id="pc-status-filter"
                value={pcFilter}
                onChange={(event) => setPcFilter(event.target.value)}
                className="min-h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-1"
              >
                <option value="ALL">{t.schedules.allPcStatuses}</option>
                <option value="GOOD">{t.schedules.active}</option>
                <option value="ISSUE">{t.schedules.needsRepair}</option>
                <option value="UNKNOWN">{t.schedules.noPcData}</option>
              </select>
            </div>
            <button
              type="button"
              onClick={loadSchedules}
              disabled={loading}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-800 transition-colors duration-150 hover:bg-gray-50 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-1"
            >
              <RefreshCw aria-hidden="true" className="h-4 w-4" />
              {t.schedules.refresh}
            </button>
          </div>

          {loadError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900" role="alert">
              <span>{loadError}</span>
              <button onClick={loadSchedules} className="min-h-10 rounded-md border border-rose-300 bg-white px-3 font-semibold hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-1">{t.schedules.retry}</button>
            </div>
          ) : loading ? (
            <div className="rounded-md border border-gray-200 bg-white px-4 py-8 text-center text-sm text-gray-600" role="status">{t.schedules.loading}</div>
          ) : filteredSchedules.length === 0 ? (
            <div className="rounded-md border border-gray-200 bg-white px-4 py-8 text-center text-sm text-gray-700">
              {t.schedules.empty}
            </div>
          ) : (
            <>
              <div className="hidden overflow-hidden rounded-lg border border-gray-200 bg-white lg:block">
                <table className="w-full border-collapse text-left text-sm">
                  <caption className="sr-only">{t.schedules.tableCaption}</caption>
                  <thead className="bg-gray-100 text-xs font-semibold uppercase tracking-wide text-gray-700">
                    <tr>
                      <th scope="col" className="px-4 py-3">{t.schedules.shift}</th>
                      <th scope="col" className="px-4 py-3">{t.schedules.student}</th>
                      <th scope="col" className="px-4 py-3">{t.schedules.lab}</th>
                      <th scope="col" className="px-4 py-3">{t.schedules.checkIn}</th>
                      <th scope="col" className="px-4 py-3">{t.schedules.checkOut}</th>
                      <th scope="col" className="px-4 py-3">{t.schedules.attendance}</th>
                      <th scope="col" className="px-4 py-3">{t.schedules.pcStatus}</th>
                      {role === "ADMIN" && <th scope="col" className="px-4 py-3"><span className="sr-only">{t.schedules.actions}</span></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {filteredSchedules.map((schedule) => <ScheduleTableRow key={schedule.id} schedule={schedule} role={role} onDelete={handleDeleteSchedule} />)}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3 lg:hidden">
                {filteredSchedules.map((schedule) => <ScheduleMobileCard key={schedule.id} schedule={schedule} role={role} onDelete={handleDeleteSchedule} />)}
              </div>
            </>
          )}
        </section>
      </div>

      {/* MODAL PHÂN CÔNG CA TRỰC MỚI */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-4">
              <h3 className="text-base font-bold text-gray-900">{t.schedules.createTitle}</h3>
              <button onClick={() => setShowAddModal(false)} className="text-gray-400 hover:text-gray-700">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSchedule} className="space-y-3.5 text-xs">
              <div>
                <label className="text-gray-700 font-medium block mb-1">{t.schedules.assignedStudent}</label>
                <select
                  value={newUserId}
                  onChange={(e) => setNewUserId(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                >
                  {students.map((sv) => (
                    <option key={sv.id} value={sv.id}>
                      {sv.fullName} ({sv.studentCode})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-gray-700 font-medium block mb-1">{t.schedules.assignedLab}</label>
                <select
                  value={newLabId}
                  onChange={(e) => setNewLabId(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                >
                  {labs.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.labCode} - {l.labName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-gray-700 font-medium block mb-1">{t.schedules.shiftTime}</label>
                  <select
                    value={newShiftId}
                    onChange={(e) => setNewShiftId(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  >
                    {shifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shiftName} ({s.startTime} - {s.endTime})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-gray-700 font-medium block mb-1">{t.schedules.date}</label>
                  <input
                    type="date"
                    value={newDutyDate}
                    onChange={(e) => setNewDutyDate(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-gray-700 font-medium block mb-1">{t.schedules.note}</label>
                <input
                  type="text"
                  placeholder={t.schedules.notePlaceholder}
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-medium"
                >
                  {t.schedules.cancel}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg text-xs shadow-sm"
                >
                  {t.schedules.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SchedulesPageView() {
  return (
    <ProtectedRoute allowedRoles={["ADMIN", "LECTURER"]}>
      <SchedulesContent />
    </ProtectedRoute>
  );
}
