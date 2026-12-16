"use client";

import React, { useState, useEffect } from "react";
import {
  Users,
  UserPlus,
  Search,
  Shield,
  GraduationCap,
  Phone,
  Mail,
  CheckCircle2,
  CheckCircle,
  Clock,
  Lock,
  Unlock,
  X,
  Trash2,
  AlertCircle,
  Eye,
  EyeOff,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import ProtectedRoute from "@/components/ProtectedRoute";
import { useLanguage } from "@/lib/language-context";
import { getAssetPath } from "@/lib/asset-path";

function UsersManagementContent() {
  const { user, role: userRole } = useAuth();
  const { lang, t } = useLanguage();
  const copy = t.usersPage;
  const [users, setUsers] = useState<any[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);

  // Toast feedback notification
  const [toast, setToast] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  const showToast = (message: string, type: "success" | "error" | "info" = "success") => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Form states
  const [studentCode, setStudentCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("LECTURER");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resetAddForm = () => {
    setStudentCode("");
    setFullName("");
    setEmail("");
    setPhone("");
    setRole("LECTURER");
    setPassword("");
    setShowPassword(false);
  };

  const closeAddModal = () => {
    setShowAddModal(false);
    resetAddForm();
  };

  const loadUsers = async () => {
    setLoadingUsers(true);
    setLoadError(null);
    try {
      const res = await fetch(getAssetPath("/api/users"), {
        credentials: "include",
        headers: { "Accept-Language": lang },
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        if (res.status === 401 || res.status === 403) {
          setLoadError(
            lang === "en"
              ? "Your session has expired or you do not have permission. Please sign in again."
              : json?.message || "Phiên đăng nhập đã hết hạn hoặc không có quyền truy cập. Vui lòng đăng nhập lại."
          );
        } else {
          setLoadError(
            lang === "en"
              ? "Unable to load accounts. Please try again."
              : json?.message || "Không thể tải danh sách tài khoản. Vui lòng thử lại."
          );
        }
        return;
      }
      setUsers(json.users || []);
    } catch (e) {
      console.error(e);
      setLoadError(
        lang === "en"
          ? "Unable to connect to the server to load accounts."
          : "Không thể kết nối máy chủ để tải danh sách tài khoản."
      );
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await fetch(getAssetPath("/api/users"), {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({ studentCode, fullName, email, phone, role, password }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        const addedName = fullName;
        closeAddModal();
        loadUsers();
        showToast(`${copy.created} ${addedName}`, "success");
      } else {
        showToast(`${copy.error} ${data?.message || (lang === "en" ? "Unable to create the account." : "Không thể tạo tài khoản.")}`, "error");
      }
    } catch (err: any) {
      showToast(`${copy.connectionError} ${lang === "en" ? "Unable to reach the server." : err.message}`, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteUser = async (id: string, name: string, isPendingReject = false) => {
    const confirmText = isPendingReject
      ? `${copy.confirmReject} "${name}"?`
      : `${copy.confirmDelete} "${name}"?`;
    if (!confirm(confirmText)) return;
    try {
      const res = await fetch(getAssetPath(`/api/users?id=${encodeURIComponent(id)}`), {
        method: "DELETE",
        credentials: "include",
        headers: { "Accept-Language": lang },
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        loadUsers();
        showToast(
          isPendingReject
            ? `${copy.rejected} ${name}`
            : `${copy.removed} ${name}`,
          "info"
        );
      } else {
        showToast(`${copy.error} ${data?.message || (lang === "en" ? "Unable to delete the account." : "Không thể xóa tài khoản.")}`, "error");
      }
    } catch (err: any) {
      showToast(`${copy.deleteError} ${lang === "en" ? "Unable to delete the account." : err.message}`, "error");
    }
  };

  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "ACTIVE" | "LOCKED">("ALL");
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  const handleToggleActive = async (id: string, nextActive: boolean, name: string, isFromPending = false) => {
    const confirmation = isFromPending
      ? copy.confirmApprove
      : nextActive
      ? copy.confirmUnlock
      : copy.confirmLock;
    if (!confirm(`${confirmation} "${name}"?`)) return;
    setActionLoadingId(id);
    try {
      const res = await fetch(getAssetPath("/api/users"), {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({ id, isActive: nextActive }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        loadUsers();
        showToast(
          isFromPending ? `${copy.approved} ${name}` : nextActive ? `${copy.unlockedSuccess} ${name}` : `${copy.lockedSuccess} ${name}`,
          nextActive ? "success" : "info"
        );
      } else {
        showToast(`${copy.error} ${data?.message || (lang === "en" ? "Unable to update the account." : "Không thể cập nhật tài khoản.")}`, "error");
      }
    } catch (err: any) {
      showToast(`${copy.connectionError} ${lang === "en" ? "Unable to reach the server." : err.message}`, "error");
    } finally {
      setActionLoadingId(null);
    }
  };

  const nonAdminUsers = users.filter((u) => u.username !== "admin");
  const pendingUsersCount = nonAdminUsers.filter((u) => !u.isActive && u.role === "PENDING").length;
  const activeUsersCount = nonAdminUsers.filter((u) => u.isActive).length;
  const lockedUsersCount = nonAdminUsers.filter((u) => !u.isActive && u.role !== "PENDING").length;

  const filteredUsers = nonAdminUsers.filter((u) => {
    const isPending = !u.isActive && u.role === "PENDING";
    const isLocked = !u.isActive && u.role !== "PENDING";
    const isActive = u.isActive;

    if (statusFilter === "PENDING" && !isPending) return false;
    if (statusFilter === "ACTIVE" && !isActive) return false;
    if (statusFilter === "LOCKED" && !isLocked) return false;

    return (
      u.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.username?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase())
    );
  });

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans p-6 relative">
      {/* TOAST NOTIFICATION */}
      {toast && (
        <div
          role="alert"
          className={`fixed top-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl shadow-xl border text-xs font-semibold transition-all duration-200 animate-in fade-in slide-in-from-top-4 ${
            toast.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : toast.type === "info"
              ? "bg-amber-50 border-amber-200 text-amber-900"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          {toast.type === "error" ? (
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
          ) : toast.type === "info" ? (
            <Clock className="h-4 w-4 text-amber-600 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          )}
          <span className="max-w-xs">{toast.message}</span>
          <button
            onClick={() => setToast(null)}
            className="p-1 hover:bg-black/5 rounded-lg transition text-gray-500 hover:text-gray-800 ml-1 cursor-pointer"
            title={copy.closeNotice}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="max-w-7xl mx-auto space-y-6">
        {/* HEADER */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-5">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <Shield className="h-6 w-6 text-red-600" />
                {copy.title}
              </h1>
              <p className="text-xs text-gray-500">
                {copy.subtitle}
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2.5 bg-red-600 hover:bg-red-500 active:scale-95 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm transition cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            {copy.add}
          </button>
        </header>

        {/* FILTERS & SEARCH */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md min-w-[260px]">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-3" />
            <input
              type="text"
              placeholder={copy.search}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-white border border-gray-200 rounded-xl pl-9 pr-4 py-2.5 text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:border-red-500 shadow-sm"
            />
          </div>

          <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl text-xs font-semibold">
            <button
              onClick={() => setStatusFilter("ALL")}
              className={`px-3 py-1.5 rounded-lg transition active:scale-95 cursor-pointer ${
                statusFilter === "ALL"
                  ? "bg-white text-gray-900 shadow-xs font-bold"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              {copy.all} ({nonAdminUsers.length})
            </button>
            <button
              onClick={() => setStatusFilter("PENDING")}
              className={`px-3 py-1.5 rounded-lg transition active:scale-95 cursor-pointer flex items-center gap-1.5 ${
                statusFilter === "PENDING"
                  ? "bg-white text-amber-700 shadow-xs font-bold"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              {copy.pending}
              {pendingUsersCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-amber-500 text-white text-[10px] flex items-center justify-center font-bold">
                  {pendingUsersCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setStatusFilter("ACTIVE")}
              className={`px-3 py-1.5 rounded-lg transition active:scale-95 cursor-pointer ${
                statusFilter === "ACTIVE"
                  ? "bg-white text-emerald-700 shadow-xs font-bold"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              {copy.active} ({activeUsersCount})
            </button>
            <button
              onClick={() => setStatusFilter("LOCKED")}
              className={`px-3 py-1.5 rounded-lg transition active:scale-95 cursor-pointer flex items-center gap-1.5 ${
                statusFilter === "LOCKED"
                  ? "bg-white text-rose-700 shadow-xs font-bold"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              {copy.locked}
              {lockedUsersCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center font-bold">
                  {lockedUsersCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {loadError && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={loadUsers}
              disabled={loadingUsers}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingUsers ? "animate-spin" : ""}`} />
              <span>{lang === "en" ? "Retry" : "Thử lại"}</span>
            </button>
          </div>
        )}

        {/* USERS GRID */}
        {loadingUsers && users.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center shadow-sm text-xs text-gray-500">
            {lang === "en" ? "Loading accounts..." : "Đang tải danh sách tài khoản..."}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center shadow-sm space-y-3">
            <Shield className="h-10 w-10 text-gray-300 mx-auto" />
            <h3 className="text-sm font-bold text-gray-700">{copy.noAccounts}</h3>
            <p className="text-xs text-gray-400 max-w-sm mx-auto">
              {copy.addHint}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredUsers.map((u) => {
              const isPending = !u.isActive && u.role === "PENDING";
              const isLocked = !u.isActive && u.role !== "PENDING";
              const isActive = u.isActive;

              return (
                <div
                  key={u.id}
                  className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3.5 shadow-sm hover:shadow-md hover:border-gray-300 transition flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 border ${
                          isPending
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-indigo-50 text-indigo-800 border-indigo-200"
                        }`}
                      >
                        {isPending ? <GraduationCap className="h-3 w-3" /> : <Shield className="h-3 w-3" />}
                        {isPending ? copy.newRegistration : copy.lecturer}
                      </span>

                      {isPending ? (
                        <span className="text-[10px] font-mono text-amber-800 bg-amber-50 border border-amber-300 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                          <Clock className="h-3 w-3 text-amber-600" />
                          {copy.pending}
                        </span>
                      ) : isLocked ? (
                        <span className="text-[10px] font-mono text-rose-700 bg-rose-50 border border-rose-300 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                          <Lock className="h-3 w-3 text-rose-600" />
                          {copy.locked}
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                          <CheckCircle className="h-3 w-3" />
                          {copy.active}
                        </span>
                      )}
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-gray-900">{u.fullName}</h3>
                      <div className="text-xs text-gray-500 font-mono mt-0.5">{copy.username} {u.username}</div>
                    </div>

                    <div className="space-y-1.5 text-xs text-gray-500 pt-2 border-t border-gray-100">
                      <div className="flex items-center gap-2">
                        <Mail className="h-3.5 w-3.5 text-gray-400" />
                        <span className="truncate">{u.email}</span>
                      </div>
                      {u.phone && (
                        <div className="flex items-center gap-2">
                          <Phone className="h-3.5 w-3.5 text-gray-400" />
                          <span>{u.phone}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ACTION FOOTER */}
                  <div className="pt-3 border-t border-gray-100">
                    {isPending ? (
                      <div className="flex items-center justify-between w-full gap-2">
                        <button
                          onClick={() => handleToggleActive(u.id, true, u.fullName, true)}
                          disabled={actionLoadingId === u.id}
                          className="flex-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs transition cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle className="h-3.5 w-3.5" />
                          {actionLoadingId === u.id ? copy.approving : copy.approve}
                        </button>
                        <button
                          onClick={() => handleDeleteUser(u.id, u.fullName, true)}
                          disabled={actionLoadingId === u.id}
                          className="py-1.5 px-3 bg-gray-100 hover:bg-rose-50 active:scale-95 text-gray-700 hover:text-rose-700 border border-gray-200 hover:border-rose-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 shadow-2xs"
                          title={copy.reject}
                        >
                          <X className="h-3.5 w-3.5" />
                          {copy.reject}
                        </button>
                      </div>
                    ) : isLocked ? (
                      <div className="flex items-center justify-end w-full gap-2">
                        <button
                          onClick={() => handleToggleActive(u.id, true, u.fullName, false)}
                          disabled={actionLoadingId === u.id}
                          className="py-1.5 px-3 bg-emerald-50 hover:bg-emerald-100 active:scale-95 text-emerald-800 border border-emerald-200 hover:border-emerald-300 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shadow-2xs"
                          title={copy.unlock}
                        >
                          <Unlock className="h-3.5 w-3.5 text-emerald-600" />
                          {actionLoadingId === u.id ? copy.unlocking : copy.unlock}
                        </button>
                        <button
                          onClick={() => handleDeleteUser(u.id, u.fullName, false)}
                          disabled={actionLoadingId === u.id}
                          className="py-1.5 px-3 bg-rose-50 hover:bg-rose-100 active:scale-95 text-rose-700 border border-rose-200 hover:border-rose-300 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shadow-2xs"
                          title={copy.delete}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                          {copy.delete}
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end w-full gap-2">
                        <button
                          onClick={() => handleToggleActive(u.id, false, u.fullName, false)}
                          disabled={actionLoadingId === u.id}
                          className="py-1.5 px-3 bg-amber-50 hover:bg-amber-100 active:scale-95 text-amber-800 border border-amber-200 hover:border-amber-300 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shadow-2xs"
                          title={copy.lock}
                        >
                          <Lock className="h-3.5 w-3.5 text-amber-600" />
                          {actionLoadingId === u.id ? copy.locking : copy.lock}
                        </button>
                        <button
                          onClick={() => handleDeleteUser(u.id, u.fullName, false)}
                          disabled={actionLoadingId === u.id}
                          className="py-1.5 px-3 bg-rose-50 hover:bg-rose-100 active:scale-95 text-rose-700 border border-rose-200 hover:border-rose-300 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shadow-2xs"
                          title={copy.delete}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                          {copy.delete}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODAL THÊM NGƯỜI DÙNG THẬT */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-4">
              <h3 className="text-base font-bold text-gray-900">{copy.add}</h3>
              <button type="button" onClick={closeAddModal} className="text-gray-400 hover:text-gray-700">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddUser} className="space-y-3.5 text-xs">
              <div>
                <label className="text-gray-700 font-medium block mb-1">{copy.usernameLabel}</label>
                <input
                  type="text"
                  required
                  placeholder={lang === "en" ? "e.g. lecturer01 or staff01" : "vd: gv01 hoặc canbo01"}
                  value={studentCode}
                  onChange={(e) => setStudentCode(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 font-mono focus:outline-none focus:border-red-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="text-gray-700 font-medium block mb-1">{copy.fullName}</label>
                <input
                  type="text"
                  required
                  placeholder={lang === "en" ? "e.g. Nguyen Van A" : "vd: Nguyễn Văn A"}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:outline-none focus:border-red-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="text-gray-700 font-medium block mb-1">Email:</label>
                <input
                  type="email"
                  required
                  placeholder={lang === "en" ? "e.g. name@vanlanguni.vn" : "vd: nguyenvana@vanlanguni.vn"}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:outline-none focus:border-red-500 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-gray-700 font-medium block mb-1">{copy.phone}</label>
                  <input
                    type="text"
                    placeholder={lang === "en" ? "e.g. +84 981 234 567" : "vd: 0981234567"}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:outline-none focus:border-red-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="text-gray-700 font-medium block mb-1">{copy.role}</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 text-gray-900 focus:outline-none focus:border-red-500 focus:bg-white font-semibold"
                  >
                    <option value="LECTURER">{copy.lecturer}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-gray-700 font-medium block mb-1">{copy.initialPassword}</label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder={lang === "en" ? "At least 6 characters" : "Nhập mật khẩu (tối thiểu 6 ký tự)"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-300 rounded-lg pl-3 pr-9 py-2 text-gray-900 font-mono focus:outline-none focus:border-red-500 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? t.passwordDialog.hidePassword : t.passwordDialog.showPassword}
                    className="absolute inset-y-0 right-0 flex items-center px-2.5 text-gray-500 hover:text-gray-800 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={closeAddModal}
                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-semibold transition active:scale-95 cursor-pointer"
                >
                  {copy.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-red-600 hover:bg-red-500 active:scale-95 text-white font-bold rounded-xl text-xs shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? copy.saving : copy.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function UsersManagementPageView() {
  return (
    <ProtectedRoute allowedRoles={["ADMIN"]}>
      <UsersManagementContent />
    </ProtectedRoute>
  );
}
