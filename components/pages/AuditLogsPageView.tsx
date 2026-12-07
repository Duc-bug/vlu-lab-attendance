"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Filter, History, RefreshCw, Search } from "lucide-react";
import ProtectedRoute from "@/components/ProtectedRoute";
import { getAssetPath } from "@/lib/asset-path";
import { useLanguage } from "@/lib/language-context";

interface AuditLogItem {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  detail: string | null;
  createdAt: string;
}

const ACTION_META: Record<string, { label: string; group: string; badgeClass: string }> = {
  QR_REISSUE: {
        label: "Reissue QR",
    group: "QR",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  QR_SEND_EMAIL: {
        label: "Email QR",
    group: "QR",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
  },
  MANUAL_ATTENDANCE: {
        label: "Manual attendance",
    group: "ATTENDANCE",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
  FORCE_CHECKOUT: {
        label: "Force check-out",
    group: "ATTENDANCE",
    badgeClass: "bg-orange-50 text-orange-700 border-orange-200",
  },
  AUTO_CLOSE_SESSION: {
        label: "Auto-close missed check-out",
    group: "ATTENDANCE",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  ATTENDANCE_ADJUST: {
        label: "Edit check-out time",
    group: "ATTENDANCE",
    badgeClass: "bg-slate-50 text-slate-700 border-slate-200",
  },
  STUDENT_CREATE: {
        label: "Add participant",
    group: "STUDENT",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  STUDENT_APPROVE: {
    label: "Approve participant",
    group: "STUDENT",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  STUDENT_UPDATE: {
        label: "Edit student",
    group: "STUDENT",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  STUDENT_DELETE: {
        label: "Delete student",
    group: "STUDENT",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
  },
  STUDENT_IMPORT: {
        label: "Import PDF/Excel",
    group: "STUDENT",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  USER_CREATE: {
        label: "Create account",
    group: "USER",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
  },
  USER_APPROVE: {
        label: "Approve account",
    group: "USER",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  USER_DEACTIVATE: {
        label: "Lock account",
    group: "USER",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  USER_REGISTER_REQUEST: {
        label: "Registration request",
    group: "USER",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
  },
  USER_DELETE: {
        label: "Delete account",
    group: "USER",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
  },
  USER_UPDATE: {
    label: "Update profile",
    group: "USER",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  PASSWORD_CHANGE: {
        label: "Change password",
    group: "USER",
    badgeClass: "bg-teal-50 text-teal-700 border-teal-200",
  },
};

function localizeAuditRole(role: string, t: ReturnType<typeof useLanguage>["t"]): string {
  return t.audit.roles[role as keyof typeof t.audit.roles] || role;
}

function localizeAuditActor(log: AuditLogItem, lang: "vi" | "en", t: ReturnType<typeof useLanguage>["t"]): string {
  if (lang === "en" && log.actorRole === "SYSTEM" && log.actorName === "Hệ thống") {
    return t.audit.roles.SYSTEM;
  }
  return log.actorName;
}

function localizeAuditTarget(log: AuditLogItem, lang: "vi" | "en", t: ReturnType<typeof useLanguage>["t"]): string {
  if (lang === "vi") return log.target;
  const closedSessions = /^Tự đóng (\d+) lượt tồn đọng$/.exec(log.target);
  if (closedSessions) return `${t.audit.targets.closedSessions} ${closedSessions[1]} ${t.audit.targets.sessionUnit}`;
  const importedStudents = /^(\d+) sinh viên$/.exec(log.target);
  if (importedStudents) return `${importedStudents[1]} ${t.audit.targets.importedStudentUnit}`;
  return log.target;
}

function localizeAuditDetail(action: string, detail: string | null, t: ReturnType<typeof useLanguage>["t"]): string {
  if (!detail) return "—";
  const labels = t.audit.detailLabels;
  let localized = detail;

  switch (action) {
    case "ATTENDANCE_ADJUST":
      localized = localized
        .split("MSSV:").join(labels.studentId)
        .split("Giờ ra:").join(labels.checkOut)
        .split("Lý do:").join(labels.reason)
        .split("chưa có").join(labels.notSet);
      break;
    case "MANUAL_ATTENDANCE":
      localized = localized.replace(/^Ngày\s/, `${labels.date} `);
      break;
    case "FORCE_CHECKOUT":
      localized = localized.replace(/^Force-checkout lúc/, labels.autoCheckout);
      break;
    case "AUTO_CLOSE_SESSION":
      localized = localized.replace(/^MSSV:/, labels.studentIds);
      break;
    case "QR_REISSUE":
      localized = localized
        .replace("Thu hồi mã cũ & cấp mã mới", labels.qrRevoked)
        .replace("đã gửi email", labels.qrEmailSent)
        .replace("reset trạng thái gửi QR", labels.qrReset);
      break;
    case "QR_SEND_EMAIL":
      localized = localized
        .replace("Gửi thẻ QR qua email", labels.qrSentPrefix)
        .replace("Gửi email thất bại:", labels.emailFailurePrefix);
      break;
    case "STUDENT_CREATE":
      localized = localized
        .replace("Lớp/Đối tượng:", labels.classCategory)
        .replace("Chưa phân loại", labels.uncategorized)
        .replace("Đã gửi QR qua email", labels.emailed);
      break;
    case "STUDENT_DELETE":
      localized = localized.replace("Xóa khỏi danh sách phòng Lab", labels.studentDeleted);
      break;
    case "STUDENT_UPDATE":
      localized = localized
        .replace("Cập nhật thông tin", labels.studentUpdated)
        .replace("Chưa phân loại", labels.uncategorized);
      break;
    case "STUDENT_IMPORT":
      localized = localized.replace("Nhập danh sách sinh viên từ file PDF/Excel", labels.importStudents);
      break;
    case "USER_CREATE":
      localized = localized.replace("Tạo tài khoản mới", labels.newAccount).replace("Vai trò:", labels.role);
      break;
    case "USER_DELETE":
      localized = localized.replace("Xóa tài khoản", labels.deleteAccount);
      break;
    case "USER_APPROVE":
      localized = localized
        .replace("Duyệt kích hoạt tài khoản đăng ký mới", labels.approveAccount)
        .replace("Mở khóa tài khoản", labels.unlockAccount);
      break;
    case "USER_DEACTIVATE":
      localized = localized.replace("Tạm khóa tài khoản", labels.lockAccount);
      break;
    case "USER_REGISTER_REQUEST":
      localized = localized.replace("Gửi yêu cầu đăng ký tài khoản (Chờ Admin duyệt)", labels.registrationRequest);
      break;
    case "USER_UPDATE":
      localized = localized.replace("Cập nhật thông tin cá nhân", labels.profileUpdated);
      break;
  }

  return localized.replace(/\b(ADMIN|LECTURER|STAFF|SYSTEM|PENDING)\b/g, (role) => localizeAuditRole(role, t));
}

function AuditLogsContent() {
  const { lang, t } = useLanguage();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [groupFilter, setGroupFilter] = useState("ALL");

  const loadLogs = async () => {
    setLoading(true);
    try {
      const res = await fetch(getAssetPath("/api/audit-logs"));
      const json = await res.json();
      if (json.success && Array.isArray(json.logs)) {
        setLogs(json.logs);
      }
    } catch (err) {
      console.error("Failed to load audit logs:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const filteredLogs = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return logs.filter((log) => {
      const meta = ACTION_META[log.action];
      if (groupFilter !== "ALL" && meta?.group !== groupFilter) return false;
      if (!term) return true;
      return (
        localizeAuditActor(log, lang, t).toLowerCase().includes(term) ||
        log.target.toLowerCase().includes(term) ||
        (log.detail || "").toLowerCase().includes(term) ||
        localizeAuditDetail(log.action, log.detail, t).toLowerCase().includes(term) ||
        localizeAuditTarget(log, lang, t).toLowerCase().includes(term) ||
        log.actorRole.toLowerCase().includes(term) ||
        localizeAuditRole(log.actorRole, t).toLowerCase().includes(term) ||
        (t.audit.actions[log.action as keyof typeof t.audit.actions] || log.action).toLowerCase().includes(term)
      );
    });
  }, [logs, searchTerm, groupFilter, lang, t]);

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-gray-900 font-sans p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-5">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <History className="h-6 w-6 text-rose-500" />
                {t.audit.title}
              </h1>
              <p className="text-xs text-gray-500">
                {t.audit.subtitle}
              </p>
            </div>
          </div>

          <button
            onClick={loadLogs}
            className="px-3.5 py-2 bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin text-rose-500" : "text-gray-500"}`} />
            <span>{t.audit.refreshBtn}</span>
          </button>
        </header>

        {/* BỘ LỌC */}
        <div className="bg-white p-3.5 rounded-2xl border border-gray-200 shadow-xs flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder={t.audit.searchPlaceholder}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs text-gray-800 placeholder-gray-400 focus:outline-none focus:border-rose-400 transition"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-gray-50 px-3 py-1.5 rounded-xl border border-gray-200 text-xs">
            <Filter className="h-3.5 w-3.5 text-gray-400" />
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="bg-transparent text-gray-700 text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="ALL">{t.audit.allActions}</option>
              <option value="QR">{t.audit.groupQr}</option>
              <option value="ATTENDANCE">{t.audit.groupAttendance}</option>
              <option value="STUDENT">{t.audit.groupStudents}</option>
              <option value="USER">{t.audit.groupUsers}</option>
            </select>
          </div>
        </div>

        {/* BẢNG NHẬT KÝ */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-gray-700">
              <thead className="bg-gray-50 text-gray-400 uppercase text-[10px] font-semibold tracking-wider border-b border-gray-100">
                <tr>
                  <th className="py-3 px-4">{t.audit.time}</th>
                  <th className="py-3 px-4">{t.audit.actor}</th>
                  <th className="py-3 px-4">{t.audit.action}</th>
                  <th className="py-3 px-4">{t.audit.target}</th>
                  <th className="py-3 px-4">{t.audit.details}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredLogs.length > 0 ? (
                  filteredLogs.map((log) => {
                    const meta = ACTION_META[log.action] || {
                      label: log.action,
                      badgeClass: "bg-gray-100 text-gray-700 border-gray-200",
                    };
                    const actionLabel = t.audit.actions[log.action as keyof typeof t.audit.actions] || log.action;
                    return (
                      <tr key={log.id} className="hover:bg-gray-50/80 transition">
                        <td className="py-3.5 px-4 font-mono text-gray-600 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString(lang === "en" ? "en-US" : "vi-VN")}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-semibold text-gray-900">{localizeAuditActor(log, lang, t)}</span>{" "}
                          {log.actorRole !== "SYSTEM" && (
                            <span className="whitespace-nowrap px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-mono text-[10px]">
                              {localizeAuditRole(log.actorRole, t)}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.badgeClass}`}>
                            {actionLabel}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-medium text-gray-900">{localizeAuditTarget(log, lang, t)}</td>
                        <td className="py-3.5 px-4 text-gray-500">{localizeAuditDetail(log.action, log.detail, t)}</td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-gray-400">
                      {loading ? t.audit.loading : t.audit.empty}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AuditLogsPageView() {
  return (
    <ProtectedRoute allowedRoles={["ADMIN"]}>
      <AuditLogsContent />
    </ProtectedRoute>
  );
}
