"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import * as XLSX from "xlsx";
import { getLabDateKey, formatLabTime } from "@/lib/attendance-rules";
import {
  Users,
  UserPlus,
  Search,
  GraduationCap,
  Phone,
  Mail,
  CheckCircle2,
  X,
  Trash2,
  Pencil,
  AlertTriangle,
  Sparkles,
  QrCode,
  FileSpreadsheet,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import ProtectedRoute from "@/components/ProtectedRoute";
import { parseVluStudentInfo, extractCohort } from "@/lib/vlu-student-helper";
import { getAssetPath } from "@/lib/asset-path";
import { useLanguage } from "@/lib/language-context";
import StudentQrModal from "@/components/modals/StudentQrModal";
import StudentBulkImportModal from "@/components/modals/StudentBulkImportModal";
import {
  StudentInputErrors,
  StudentInputField,
  StudentInputValues,
  validateStudentInput,
} from "@/lib/student-validation";

const STUDENT_FIELD_ORDER: StudentInputField[] = ["studentCode", "fullName", "className", "phone", "email"];
const STUDENT_CLASS_OPTIONS = [
  { value: "K30CNTT01", vi: "Khóa K30 - CNTT 01", en: "Cohort K30 - IT 01" },
  { value: "K29CNTT16", vi: "Khóa K29 - CNTT 16", en: "Cohort K29 - IT 16" },
  { value: "K29CNTT01", vi: "Khóa K29 - CNTT 01", en: "Cohort K29 - IT 01" },
  { value: "K28CNTT01", vi: "Khóa K28 - CNTT 01", en: "Cohort K28 - IT 01" },
  { value: "K27CNTT25", vi: "Khóa K27 - CNTT 25", en: "Cohort K27 - IT 25" },
  { value: "Giảng viên", vi: "Giảng viên Khoa CNTT", en: "FIT Lecturer" },
  { value: "Khách ngoài", vi: "Khách ngoài / Đối tác", en: "External Guest" },
];
const STUDENT_QUICK_CLASS_PICKS = [
  { value: "K30CNTT01", vi: "K30CNTT01", en: "K30CNTT01" },
  { value: "K29CNTT16", vi: "K29CNTT16", en: "K29CNTT16" },
  { value: "K28CNTT01", vi: "K28CNTT01", en: "K28CNTT01" },
  { value: "K27CNTT25", vi: "K27CNTT25", en: "K27CNTT25" },
  { value: "Giảng viên", vi: "Giảng viên", en: "Lecturer" },
  { value: "Khách ngoài", vi: "Khách ngoài", en: "Guest" },
];

async function readJsonSafe(res: Response): Promise<{ data: any | null; status: number }> {
  try {
    const text = await res.text();
    if (!text.trim()) return { data: null, status: res.status };
    try {
      return { data: JSON.parse(text), status: res.status };
    } catch {
      return { data: null, status: res.status };
    }
  } catch {
    return { data: null, status: res.status };
  }
}

function getStudentRequestError(status: number, data: any | null, copy: ReturnType<typeof useLanguage>["t"]["students"]): string {
  if (status === 401 || status === 403) return copy.requestDenied;
  if (status === 404) return copy.notFound;
  if (status === 405) return copy.unsupported;
  if (status >= 500) return copy.serverError;
  if (!data) return copy.invalidResponse;
  return copy.saveError;
}

function focusFirstStudentField(prefix: string, errors: StudentInputErrors) {
  const field = STUDENT_FIELD_ORDER.find((name) => errors[name]);
  if (field) setTimeout(() => document.getElementById(`${prefix}-${field}`)?.focus(), 0);
}

function applyStudentResponseError(
  data: any | null,
  status: number,
  prefix: string,
  setFieldErrors: (errors: StudentInputErrors) => void,
  setFormError: (error: string) => void,
  copy: ReturnType<typeof useLanguage>["t"]["students"]
) {
  const errors: StudentInputErrors = {};
  if (data?.errors && typeof data.errors === "object") {
    for (const field of STUDENT_FIELD_ORDER) {
      if (typeof data.errors[field] === "string") errors[field] = data.errors[field];
    }
  }
  if (Object.keys(errors).length > 0) {
    setFieldErrors(errors);
    focusFirstStudentField(prefix, errors);
    return;
  }
  setFormError(getStudentRequestError(status, data, copy));
}

function StudentFormFields({
  prefix,
  values,
  errors,
  onChange,
  studentCodeHint,
  showClassQuickPicks = false,
}: {
  prefix: string;
  values: StudentInputValues;
  errors: StudentInputErrors;
  onChange: (field: StudentInputField, value: string) => void;
  studentCodeHint: string;
  showClassQuickPicks?: boolean;
}) {
  const { lang, t } = useLanguage();
  const copy = t.students;
  const [classOptionsOpen, setClassOptionsOpen] = useState(false);
  const fieldId = (field: StudentInputField) => `${prefix}-${field}`;
  const fieldProps = (field: StudentInputField) => ({
    id: fieldId(field),
    "aria-invalid": Boolean(errors[field]) || undefined,
    "aria-describedby": errors[field] ? `${fieldId(field)}-error` : undefined,
  });
  const inputClass = (field: StudentInputField) =>
    "w-full rounded-xl border px-3 py-2 text-gray-900 focus:outline-none focus:ring-2 " +
    (field === "studentCode" ? "font-mono " : "") +
    (errors[field]
      ? "border-rose-400 bg-rose-50/40 focus:ring-rose-200"
      : "border-gray-200 bg-gray-50 focus:border-rose-400 focus:ring-rose-100");
  const fieldError = (field: StudentInputField) => errors[field] ? (
    <p id={`${fieldId(field)}-error`} className="mt-1 text-xs text-rose-600">{errors[field]}</p>
  ) : null;

  return (
    <>
      <div>
        <label htmlFor={fieldId("studentCode")} className="mb-1 block font-semibold text-gray-700">
          {copy.mssv}
        </label>
        <input
          {...fieldProps("studentCode")}
          type="text"
          required
          placeholder={lang === "en" ? "e.g. 2374802010001" : "vd: 2374802010001"}
          value={String(values.studentCode ?? "")}
          onChange={(event) => onChange("studentCode", event.target.value)}
          className={inputClass("studentCode")}
        />
        {fieldError("studentCode")}
        <span className="mt-0.5 block text-[10px] text-gray-400">{studentCodeHint}</span>
      </div>

      <div>
        <label htmlFor={fieldId("fullName")} className="mb-1 block font-semibold text-gray-700">{copy.fullName}</label>
        <input
          {...fieldProps("fullName")}
          type="text"
          required
          placeholder={lang === "en" ? "e.g. Nguyen Van A" : "vd: Nguyễn Văn A"}
          value={String(values.fullName ?? "")}
          onChange={(event) => onChange("fullName", event.target.value)}
          className={inputClass("fullName")}
        />
        {fieldError("fullName")}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor={fieldId("className")} className="font-semibold text-gray-700">{copy.className}</label>
            <span className="text-[10px] text-gray-400">{copy.chooseOrEnter}</span>
          </div>
          <div className="relative">
            <input
              {...fieldProps("className")}
              type="text"
              placeholder={lang === "en" ? "e.g. K29CNTT01, Guest..." : "vd: K29CNTT01, GV..."}
              value={String(values.className ?? "")}
              onFocus={() => setClassOptionsOpen(true)}
              onClick={() => setClassOptionsOpen(true)}
              onBlur={() => setTimeout(() => setClassOptionsOpen(false), 120)}
              onChange={(event) => {
                onChange("className", event.target.value);
                setClassOptionsOpen(true);
              }}
              className={`${inputClass("className")} pr-9`}
              aria-expanded={classOptionsOpen}
              aria-controls={`${prefix}-class-options`}
              autoComplete="off"
            />
            <button
              type="button"
              aria-label={copy.showClassList}
              aria-expanded={classOptionsOpen}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setClassOptionsOpen((open) => !open)}
              className="absolute inset-y-0 right-0 flex items-center px-2.5 text-gray-500"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
            {classOptionsOpen && (() => {
              const query = String(values.className ?? "").trim().toLowerCase();
              const isExactPreset = STUDENT_CLASS_OPTIONS.some((opt) => opt.value.toLowerCase() === query);
              const filteredOptions =
                !query || isExactPreset
                  ? STUDENT_CLASS_OPTIONS
                  : STUDENT_CLASS_OPTIONS.filter(
                      (opt) =>
                        opt.value.toLowerCase().includes(query) ||
                        opt.vi.toLowerCase().includes(query) ||
                        opt.en.toLowerCase().includes(query)
                    );
              const list = filteredOptions.length > 0 ? filteredOptions : STUDENT_CLASS_OPTIONS;
              return (
                <ul
                  id={`${prefix}-class-options`}
                  role="listbox"
                  className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
                >
                  {list.map((option) => {
                    const isSelected = String(values.className ?? "").trim().toLowerCase() === option.value.toLowerCase();
                    return (
                      <li key={option.value} role="option" aria-selected={isSelected}>
                        <button
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            onChange("className", option.value);
                            setClassOptionsOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-left text-xs transition ${
                            isSelected
                              ? "bg-rose-50 font-semibold text-rose-700"
                              : "text-gray-700 hover:bg-rose-50 hover:text-rose-700"
                          }`}
                        >
                          {lang === "en" ? option.en : option.vi}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              );
            })()}
          </div>
          {fieldError("className")}
          {showClassQuickPicks && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {STUDENT_QUICK_CLASS_PICKS.map((pick) => {
                const active = String(values.className ?? "").trim().toLowerCase() === pick.value.toLowerCase();
                return (
                  <button
                    key={pick.value}
                    type="button"
                    onClick={() => {
                      onChange("className", pick.value);
                      setClassOptionsOpen(false);
                    }}
                    className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition ${
                      active
                        ? "border-rose-600 bg-rose-600 font-semibold text-white"
                        : "border-gray-200 bg-gray-100 text-gray-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
                    }`}
                  >
                    {lang === "en" ? pick.en : pick.vi}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div>
          <label htmlFor={fieldId("phone")} className="mb-1 block font-semibold text-gray-700">{copy.phone}</label>
          <input
            {...fieldProps("phone")}
            type="tel"
            placeholder={lang === "en" ? "e.g. +84 912 345 678" : "vd: 0912345678"}
            value={String(values.phone ?? "")}
            onChange={(event) => onChange("phone", event.target.value)}
            className={inputClass("phone")}
          />
          {fieldError("phone")}
        </div>
      </div>

      <div>
        <label htmlFor={fieldId("email")} className="mb-1 block font-semibold text-gray-700">Email</label>
        <input
          {...fieldProps("email")}
          type="email"
          placeholder={lang === "en" ? "e.g. student@vanlanguni.vn" : "vd: student@vanlanguni.vn"}
          value={String(values.email ?? "")}
          onChange={(event) => onChange("email", event.target.value)}
          className={inputClass("email")}
        />
        {fieldError("email")}
      </div>
    </>
  );
}

function ModalPortal({ children }: { children: React.ReactNode }) {
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => setIsMounted(true), []);

  return isMounted ? createPortal(children, document.body) : null;
}

const STUDENTS_PAGE_SIZE = 25;

function StudentsManagementContent() {
  const { user } = useAuth();
  const { lang, t } = useLanguage();
  const [students, setStudents] = useState<any[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusTab, setStatusTab] = useState<"APPROVED" | "PENDING">("APPROVED");
  const [approvingStudentId, setApprovingStudentId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCohort, setSelectedCohort] = useState<string>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [showAddModal, setShowAddModal] = useState(false);
  const [modalRoot, setModalRoot] = useState<HTMLElement | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [qrStudent, setQrStudent] = useState<any | null>(null);
  const [exportingStudentId, setExportingStudentId] = useState<string | null>(null);
  const [sendQrOnAdd, setSendQrOnAdd] = useState(true);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Form states
  const [studentCode, setStudentCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [className, setClassName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [addFieldErrors, setAddFieldErrors] = useState<StudentInputErrors>({});
  const [addFormError, setAddFormError] = useState("");

  // Edit states
  const [editingStudent, setEditingStudent] = useState<any | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editStudentCode, setEditStudentCode] = useState("");
  const [editClassName, setEditClassName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editFieldErrors, setEditFieldErrors] = useState<StudentInputErrors>({});
  const [editFormError, setEditFormError] = useState("");

  const openAddModal = () => {
    setAddFieldErrors({});
    setAddFormError("");
    setShowAddModal(true);
  };

  const closeAddModal = () => {
    setShowAddModal(false);
    setAddFieldErrors({});
    setAddFormError("");
    setStudentCode("");
    setFullName("");
    setClassName("");
    setEmail("");
    setPhone("");
    setSendQrOnAdd(true);
  };

  const closeEditModal = () => {
    setEditingStudent(null);
    setEditFieldErrors({});
    setEditFormError("");
  };

  const updateAddField = (field: StudentInputField, value: string) => {
    if (field === "studentCode") setStudentCode(value);
    if (field === "fullName") setFullName(value);
    if (field === "className") setClassName(value);
    if (field === "phone") setPhone(value);
    if (field === "email") setEmail(value);
    setAddFieldErrors((previous) => {
      if (!previous[field]) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
  };

  const updateEditField = (field: StudentInputField, value: string) => {
    if (field === "studentCode") setEditStudentCode(value);
    if (field === "fullName") setEditFullName(value);
    if (field === "className") setEditClassName(value);
    if (field === "phone") setEditPhone(value);
    if (field === "email") setEditEmail(value);
    setEditFieldErrors((previous) => {
      if (!previous[field]) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
  };

  const openEditModal = (sv: any) => {
    setEditFieldErrors({});
    setEditFormError("");
    setEditingStudent(sv);
    setEditFullName(sv.fullName || "");
    setEditStudentCode(sv.studentCode);
    setEditClassName(sv.className || "");
    setEditEmail(sv.email || "");
    setEditPhone(sv.phone || "");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    const values = {
      studentCode: editStudentCode,
      fullName: editFullName,
      className: editClassName,
      email: editEmail,
      phone: editPhone,
    };
    const validationErrors = validateStudentInput(values, "edit", lang);
    if (Object.keys(validationErrors).length > 0) {
      setEditFieldErrors(validationErrors);
      setEditFormError("");
      focusFirstStudentField("edit", validationErrors);
      return;
    }

    setEditFieldErrors({});
    setEditFormError("");
    setIsSavingEdit(true);
    try {
      const res = await fetch(getAssetPath("/api/students"), {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({
          id: editingStudent.id,
          ...values,
        }),
      });
      const { data, status } = await readJsonSafe(res);
      if (res.ok && data?.success) {
        setActionMessage(`${t.students.updated} ${editFullName}`);
        setTimeout(() => setActionMessage(null), 4000);
        closeEditModal();
        loadStudents();
      } else {
        applyStudentResponseError(data, status, "edit", setEditFieldErrors, setEditFormError, t.students);
      }
    } catch {
      setEditFormError(t.students.networkError);
    } finally {
      setIsSavingEdit(false);
    }
  };

  const loadStudents = async () => {
    setLoadingStudents(true);
    setLoadError(null);
    try {
      const res = await fetch(getAssetPath("/api/students"), {
        credentials: "include",
        headers: { "Accept-Language": lang },
      });
      const { data: json, status } = await readJsonSafe(res);
      if (!res.ok || !json?.success) {
        if (status === 401 || status === 403) {
          setLoadError(
            lang === "en"
              ? "Your session has expired or you do not have permission. Please sign in again."
              : json?.message || "Phiên đăng nhập đã hết hạn hoặc bạn không có quyền truy cập. Vui lòng đăng nhập lại."
          );
        } else {
          setLoadError(
            lang === "en"
              ? "Unable to load the directory. Please try again."
              : json?.message || "Không thể tải danh sách sinh viên. Vui lòng thử lại."
          );
        }
        return;
      }
      setStudents(json.students || []);
    } catch (e) {
      console.error(e);
      setLoadError(
        lang === "en"
          ? "Unable to connect to the server to load the directory."
          : "Không thể kết nối máy chủ để tải danh sách."
      );
    } finally {
      setLoadingStudents(false);
    }
  };

  useEffect(() => {
    loadStudents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusTab, searchTerm, selectedCohort]);

  useEffect(() => {
    setModalRoot(document.body);
  }, []);

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const values = { studentCode, fullName, className, email, phone };
    const validationErrors = validateStudentInput(values, "create", lang);
    if (Object.keys(validationErrors).length > 0) {
      setAddFieldErrors(validationErrors);
      setAddFormError("");
      focusFirstStudentField("add", validationErrors);
      return;
    }

    setAddFieldErrors({});
    setAddFormError("");
    setIsSubmitting(true);
    try {
      const res = await fetch(getAssetPath("/api/students"), {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({
          studentCode,
          fullName,
          className,
          email,
          phone,
          sendQrEmail: sendQrOnAdd,
          ttlDays: 90,
        }),
      });
      const { data, status } = await readJsonSafe(res);
      if (res.ok && data?.success) {
        setActionMessage(`${t.students.added} ${fullName}`);
        setTimeout(() => setActionMessage(null), 5000);
        closeAddModal();
        setStudentCode("");
        setFullName("");
        setClassName("");
        setEmail("");
        setPhone("");
        loadStudents();
      } else {
        applyStudentResponseError(data, status, "add", setAddFieldErrors, setAddFormError, t.students);
      }
    } catch {
      setAddFormError(t.students.networkError);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportStudentExcel = async (sv: any) => {
    setExportingStudentId(sv.id);
    try {
      const res = await fetch(getAssetPath("/api/dashboard"), {
        credentials: "include",
        headers: { "Accept-Language": lang },
      });
      const { data: json } = await readJsonSafe(res);
      if (!res.ok || !json?.success) {
        alert(json?.message || (lang === "en" ? "Unable to load attendance history." : "Không thể tải lịch sử điểm danh."));
        return;
      }

      const copy = t.dashboard.excel;
      const personLogs = (json.allLogs || []).filter(
        (log: any) => String(log.studentCode) === String(sv.studentCode)
      );

      const formatMethod = (method?: string) => {
        switch (method) {
          case "DYNAMIC_QR": return copy.dynamicQr;
          case "WEBCAM": return copy.webcam;
          case "USB_SCANNER": return copy.usbScanner;
          case "MANUAL": return copy.manual;
          default: return method || copy.station;
        }
      };

      const formatStatus = (log: any) => {
        if (log.attendanceStatus === "MISSING_CHECKOUT") return copy.missingCheckout;
        if (!log.checkOutTime) return copy.present;
        if (log.attendanceStatus === "LATE") return copy.late;
        if (log.attendanceStatus === "EARLY_LEAVE") return copy.earlyLeave;
        if (log.attendanceStatus === "ADJUSTED") return copy.adjusted;
        if (!log.isValidSession) return copy.needsReview;
        return copy.completed;
      };

      const formatDate = (value?: string | null) => {
        if (!value) return "—";
        const key = getLabDateKey(new Date(value));
        const [y, m, d] = key.split("-");
        return `${d}/${m}/${y}`;
      };

      const completedLogs = personLogs.filter((l: any) => l.isValidSession);
      const totalHours = Math.round(
        completedLogs.reduce((acc: number, l: any) => acc + (Number(l.totalHours) || 0), 0) * 10
      ) / 10;

      const summaryRows = [
        {
          [copy.columns.fullName]: sv.fullName || copy.unnamed,
          [copy.columns.identifier]: sv.studentCode,
          [copy.columns.class]: sv.className || "—",
          [copy.columns.phone]: sv.phone || "—",
          [copy.columns.email]: sv.email || "—",
          [copy.columns.totalVisits]: personLogs.length,
          [copy.columns.completedVisits]: completedLogs.length,
          [copy.columns.totalHours]: totalHours,
          [copy.columns.mostRecent]: personLogs[0]?.checkInTime ? formatDate(personLogs[0].checkInTime) : "—",
        },
      ];

      const detailRows = personLogs.map((log: any, idx: number) => {
        const isStillInLab = !log.checkOutTime && log.attendanceStatus !== "MISSING_CHECKOUT";
        return {
          [copy.columns.number]: idx + 1,
          [copy.columns.date]: formatDate(log.checkInTime || log.dutyDate),
          [copy.columns.checkIn]: log.checkInTime ? formatLabTime(new Date(log.checkInTime)) : "—",
          [copy.columns.checkOut]: isStillInLab
            ? copy.inLab
            : log.checkOutTime
              ? formatLabTime(new Date(log.checkOutTime))
              : "—",
          [copy.columns.duration]: isStillInLab ? copy.inLabDuration : (log.durationText || "—"),
          [copy.columns.method]: formatMethod(log.scanMethod),
          [copy.columns.photo]: log.snapshot ? copy.hasPhoto : copy.noPhoto,
          [copy.columns.status]: formatStatus(log),
        };
      });

      const workbook = XLSX.utils.book_new();
      const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
      wsSummary["!cols"] = [
        { wch: 28 }, { wch: 22 }, { wch: 18 }, { wch: 16 },
        { wch: 28 }, { wch: 14 }, { wch: 16 }, { wch: 20 }, { wch: 18 },
      ];
      XLSX.utils.book_append_sheet(workbook, wsSummary, copy.summarySheet);

      const wsDetails = XLSX.utils.json_to_sheet(
        detailRows.length > 0
          ? detailRows
          : [{ [copy.columns.number]: "", [copy.columns.date]: lang === "en" ? "No attendance records yet" : "Chưa có lượt điểm danh nào" }]
      );
      wsDetails["!cols"] = [
        { wch: 6 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
        { wch: 20 }, { wch: 26 }, { wch: 14 }, { wch: 24 },
      ];
      XLSX.utils.book_append_sheet(workbook, wsDetails, copy.logSheet);

      XLSX.writeFile(
        workbook,
        `VLU_DiemDanh_${sv.studentCode}_${getLabDateKey(new Date())}.xlsx`
      );
      setActionMessage(
        lang === "en"
          ? `Exported Excel for ${sv.fullName || sv.studentCode}`
          : `Đã xuất Excel cho ${sv.fullName || sv.studentCode} (${personLogs.length} lượt)`
      );
      setTimeout(() => setActionMessage(null), 3500);
    } catch {
      alert(lang === "en" ? "Unable to export Excel." : "Lỗi khi xuất file Excel.");
    } finally {
      setExportingStudentId(null);
    }
  };

  const handleApproveStudent = async (sv: any) => {
    setApprovingStudentId(sv.id);
    try {
      const res = await fetch(getAssetPath("/api/students"), {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({ id: sv.id, action: "APPROVE" }),
      });
      const { data } = await readJsonSafe(res);
      if (res.ok && data?.success) {
        setActionMessage(
          lang === "en"
            ? `Approved ${sv.fullName} into the official directory.`
            : `Đã duyệt ${sv.fullName} vào danh sách chính thức!`
        );
        setTimeout(() => setActionMessage(null), 3500);
        loadStudents();
      } else {
        alert(data?.message || (lang === "en" ? "Unable to approve." : "Không thể duyệt hồ sơ."));
      }
    } catch {
      alert(lang === "en" ? "Unable to approve." : "Lỗi khi duyệt hồ sơ.");
    } finally {
      setApprovingStudentId(null);
    }
  };

  const handleDeleteStudent = async (id: string, name: string) => {
    if (!confirm(`${t.students.deleteConfirm} "${name}"?`)) return;
    try {
      const res = await fetch(getAssetPath("/api/students"), {
        method: "DELETE",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": lang,
        },
        body: JSON.stringify({ id }),
      });
      const { data } = await readJsonSafe(res);
      if (res.ok && data?.success) {
        setActionMessage(`${t.students.deleted} ${name}`);
        setTimeout(() => setActionMessage(null), 3000);
        loadStudents();
      } else {
        alert(data?.message || (lang === "en" ? "Unable to delete the student." : "Không thể xóa hồ sơ. Vui lòng thử lại."));
      }
    } catch (e) {
      alert(lang === "en" ? "Unable to delete the student." : "Lỗi khi xóa");
    }
  };

  const COHORT_TABS = [
    { key: "ALL", label: t.students.all },
    ...["K27", "K28", "K29", "K30", "K31", "K32"].map((key) => ({
      key,
      label: `${t.students.cohort} ${key}`,
    })),
    { key: "OTHER", label: t.students.guest },
  ];

  const getCohortBadgeStyle = (cohort: string) => {
    switch (cohort) {
      case "K27":
        return "bg-blue-50 text-blue-700 border-blue-200";
      case "K28":
        return "bg-indigo-50 text-indigo-700 border-indigo-200";
      case "K29":
        return "bg-sky-50 text-sky-700 border-sky-200";
      case "K30":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "K31":
        return "bg-amber-50 text-amber-700 border-amber-200";
      case "K32":
        return "bg-rose-50 text-rose-700 border-rose-200";
      default:
        return "bg-gray-100 text-gray-700 border-gray-200";
    }
  };

  const pendingCount = students.filter((sv) => sv.qrVersion === 0).length;
  const approvedCount = students.length - pendingCount;

  const filteredStudents = students.filter((sv) => {
    const isPending = sv.qrVersion === 0;
    if (statusTab === "PENDING" && !isPending) return false;
    if (statusTab === "APPROVED" && isPending) return false;

    const matchesSearch =
      (sv.fullName || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      sv.studentCode.includes(searchTerm) ||
      (sv.className && sv.className.toLowerCase().includes(searchTerm.toLowerCase()));

    if (!matchesSearch) return false;

    if (selectedCohort === "ALL") return true;
    const cohort = extractCohort(sv.className, sv.studentCode);
    return cohort === selectedCohort;
  });

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / STUDENTS_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedStudents = filteredStudents.slice(
    (safePage - 1) * STUDENTS_PAGE_SIZE,
    safePage * STUDENTS_PAGE_SIZE
  );

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-gray-900 font-sans p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* HEADER */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-5">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <Users className="h-6 w-6 text-rose-500" />
                {t.students.title}
              </h1>
              <p className="text-xs text-gray-500">
                {t.students.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              onClick={() => setShowImportModal(true)}
              className="px-4 py-2 bg-white hover:bg-gray-50 text-gray-800 border border-gray-200 rounded-xl text-xs font-semibold flex items-center gap-2 shadow-xs transition"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              {t.students.importBtn}
            </button>
            <button
              onClick={openAddModal}
              className="px-4 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-xl text-xs font-semibold flex items-center gap-2 shadow-xs transition"
            >
              <UserPlus className="h-4 w-4" />
              {t.students.addBtn}
            </button>
          </div>
        </header>

        {/* THÔNG BÁO HÀNH ĐỘNG */}
        {actionMessage && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-900 flex items-center gap-2 shadow-xs">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{actionMessage}</span>
          </div>
        )}

        {/* THÔNG BÁO LỖI TẢI DỮ LIỆU */}
        {loadError && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={loadStudents}
              disabled={loadingStudents}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStudents ? "animate-spin" : ""}`} />
              <span>{lang === "en" ? "Retry" : "Thử lại"}</span>
            </button>
          </div>
        )}

        {/* TAB CHÍNH THỨC / CHỜ DUYỆT */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setStatusTab("APPROVED")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              statusTab === "APPROVED"
                ? "bg-gray-900 text-white border-gray-900"
                : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
            }`}
          >
            {lang === "en" ? `Official (${approvedCount})` : `Chính thức (${approvedCount})`}
          </button>
          <button
            type="button"
            onClick={() => setStatusTab("PENDING")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition flex items-center gap-2 cursor-pointer ${
              statusTab === "PENDING"
                ? "bg-rose-600 text-white border-rose-600"
                : "bg-white text-gray-700 border-gray-200 hover:bg-rose-50"
            }`}
          >
            <span>{lang === "en" ? "Pending Approval" : "Chờ duyệt"}</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                statusTab === "PENDING"
                  ? "bg-white/20 text-white"
                  : pendingCount > 0
                  ? "bg-rose-100 text-rose-700"
                  : "bg-gray-100 text-gray-500"
              }`}
            >
              {pendingCount}
            </span>
          </button>
        </div>

        {/* BỘ LỌC TÌM KIẾM VÀ DANH SÁCH KHÓA */}
        <div className="bg-white p-3.5 rounded-2xl border border-gray-200 shadow-xs flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder={t.students.searchPlaceholder}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs text-gray-800 placeholder-gray-400 focus:outline-none focus:border-rose-400 transition"
            />
          </div>

          {/* LIST DROPDOWN LỌC THEO KHÓA */}
          <div className="w-full sm:w-auto">
            <select
              value={selectedCohort}
              onChange={(e) => setSelectedCohort(e.target.value)}
              className="w-full sm:w-48 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-700 font-medium focus:outline-none focus:border-rose-400 transition cursor-pointer"
            >
              <option value="ALL">{t.students.allCohorts}</option>
              <option value="K27">{lang === "en" ? "Cohort K27" : "Khóa K27"}</option>
              <option value="K28">{lang === "en" ? "Cohort K28" : "Khóa K28"}</option>
              <option value="K29">{lang === "en" ? "Cohort K29" : "Khóa K29"}</option>
              <option value="K30">{lang === "en" ? "Cohort K30" : "Khóa K30"}</option>
              <option value="K31">{lang === "en" ? "Cohort K31" : "Khóa K31"}</option>
              <option value="K32">{lang === "en" ? "Cohort K32" : "Khóa K32"}</option>
              <option value="OTHER">{t.students.other}</option>
            </select>
          </div>
        </div>

        {/* BẢNG DANH SÁCH SINH VIÊN */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-gray-700">
              <thead className="bg-gray-50 text-gray-400 uppercase text-[10px] font-semibold tracking-wider border-b border-gray-100">
                <tr>
                  <th className="py-3 px-4">{t.students.rowNumber}</th>
                  <th className="py-3 px-4">{t.students.nameColumn}</th>
                  <th className="py-3 px-4">{t.students.typeColumn}</th>
                  <th className="py-3 px-4">{t.students.qrStatus}</th>
                  <th className="py-3 px-4">{t.students.contact}</th>
                  <th className="py-3 px-4 text-right">{t.students.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loadingStudents && students.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-gray-400">
                      {lang === "en" ? "Loading directory..." : "Đang tải danh sách..."}
                    </td>
                  </tr>
                ) : paginatedStudents.length > 0 ? (
                  paginatedStudents.map((sv, idx) => {
                    const cohort = extractCohort(sv.className, sv.studentCode);
                    const isAutoGenerated =
                      (sv.fullName || "").includes("Sinh viên ") ||
                      (sv.fullName || "").includes("Khách vãng lai") ||
                      (sv.fullName || "").includes(`(${sv.studentCode})`);
                    const hasPhone = Boolean(sv.phone && sv.phone.trim());
                    const rowIndex = (safePage - 1) * STUDENTS_PAGE_SIZE + idx + 1;

                    return (
                      <tr key={sv.id} className="hover:bg-gray-50/80 transition">
                        <td className="py-3.5 px-4 text-gray-400 font-mono">{rowIndex}</td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-gray-900">{sv.fullName || t.students.noName}</span>
                            {isAutoGenerated && (
                              <button
                                onClick={() => openEditModal(sv)}
                                className="px-1.5 py-0.5 rounded text-[9px] bg-rose-50 text-rose-600 border border-rose-200 font-medium hover:bg-rose-100 cursor-pointer"
                                title={t.students.editGeneratedName}
                              >
                                {t.students.generatedName}
                              </button>
                            )}
                          </div>
                          <div className="text-[11px] text-gray-400 font-mono">{sv.studentCode}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          {sv.className ? (
                            <span
                              className={`px-2.5 py-0.5 rounded-md font-semibold text-[11px] border ${getCohortBadgeStyle(
                                cohort
                              )}`}
                            >
                              {sv.className}
                            </span>
                          ) : (
                            <span className="text-gray-400 italic text-[11px]">-</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {sv.qrVersion === 0 ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold border bg-purple-50 text-purple-700 border-purple-200">
                              {lang === "en" ? "Pending approval" : "Chờ duyệt"}
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${
                                sv.qrSentAt
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-amber-50 text-amber-700 border-amber-200"
                              }`}
                            >
                              {sv.qrSentAt ? t.students.qrSent : t.students.qrNotSent}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 space-y-1">
                          {sv.email && (
                            <div className="flex items-center gap-1.5 text-gray-500 text-[11px]">
                              <Mail className="h-3 w-3 text-gray-400 shrink-0" />
                              <span className="truncate max-w-[190px]">{sv.email}</span>
                            </div>
                          )}
                          {hasPhone ? (
                            <div className="flex items-center gap-1.5 text-gray-600 font-mono text-[11px]">
                              <Phone className="h-3 w-3 text-emerald-600 shrink-0" />
                              <span>{sv.phone}</span>
                            </div>
                          ) : (
                            <button
                              onClick={() => openEditModal(sv)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-[10px] font-medium transition cursor-pointer"
                              title={t.students.addPhone}
                            >
                              <AlertTriangle className="h-2.5 w-2.5 text-amber-600" />
                              <span>{t.students.missingPhone}</span>
                            </button>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                          {sv.qrVersion === 0 ? (
                            <button
                              onClick={() => handleApproveStudent(sv)}
                              disabled={approvingStudentId === sv.id}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-semibold transition disabled:opacity-50 cursor-pointer"
                              title={lang === "en" ? "Approve into official directory" : "Duyệt vào danh sách chính thức"}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{lang === "en" ? "Accept" : "Duyệt"}</span>
                            </button>
                          ) : (
                            <>
                              <button
                                onClick={() => handleExportStudentExcel(sv)}
                                disabled={exportingStudentId === sv.id}
                                className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg border border-emerald-200 transition disabled:opacity-50"
                                title={lang === "en" ? "Export personal attendance Excel" : "Xuất Excel lịch sử điểm danh cá nhân"}
                              >
                                <FileSpreadsheet className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => setQrStudent(sv)}
                                className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg border border-rose-200 transition"
                                title={t.students.qrCardActions}
                              >
                                <QrCode className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => openEditModal(sv)}
                            className="p-1.5 bg-gray-50 hover:bg-rose-50 text-gray-600 hover:text-rose-600 rounded-lg border border-gray-200 transition"
                            title={t.students.editInfo}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteStudent(sv.id, sv.fullName || t.students.noName)}
                            className="p-1.5 bg-gray-50 hover:bg-rose-50 text-gray-400 hover:text-rose-600 rounded-lg border border-gray-200 transition"
                            title={sv.qrVersion === 0 ? (lang === "en" ? "Reject & delete" : "Từ chối & xóa") : t.students.delete}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-gray-400">
                      {t.students.noResults}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {filteredStudents.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-gray-50/50 px-4 py-2.5 text-xs text-gray-600">
              <span>
                {lang === "en"
                  ? `Showing ${(safePage - 1) * STUDENTS_PAGE_SIZE + 1}–${Math.min(safePage * STUDENTS_PAGE_SIZE, filteredStudents.length)} of ${filteredStudents.length}`
                  : `Hiển thị ${(safePage - 1) * STUDENTS_PAGE_SIZE + 1}–${Math.min(safePage * STUDENTS_PAGE_SIZE, filteredStudents.length)} / ${filteredStudents.length} hồ sơ`}
              </span>
              {totalPages > 1 && (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>{lang === "en" ? "Prev" : "Trước"}</span>
                  </button>
                  <span className="px-2 font-mono font-semibold text-gray-800">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                  >
                    <span>{lang === "en" ? "Next" : "Sau"}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* MODAL THÊM MỚI */}
        {showAddModal && (
          <ModalPortal>
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-200 relative animate-in fade-in zoom-in-95">
              <button
                onClick={closeAddModal}
                className="absolute top-4 right-4 text-gray-400 hover:text-gray-700"
              >
                <X className="h-5 w-5" />
              </button>
              <h3 className="text-base font-bold text-gray-900 mb-4 flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-rose-500" />
                {t.students.add}
              </h3>

              <form noValidate onSubmit={handleAddStudent} className="space-y-3.5 text-xs">
                {addFormError && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{addFormError}</div>}
                <StudentFormFields
                  prefix="add"
                  values={{ studentCode, fullName, className, phone, email }}
                  errors={addFieldErrors}
                  onChange={updateAddField}
                  studentCodeHint={t.students.studentCodeHint}
                  showClassQuickPicks
                />
                <label className="flex items-center gap-2 pt-1 text-gray-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendQrOnAdd}
                    onChange={(e) => setSendQrOnAdd(e.target.checked)}
                    className="rounded border-gray-300 text-rose-600 focus:ring-rose-500"
                  />
                  <span>{t.students.autoQr}</span>
                </label>

                <div className="flex justify-end gap-2.5 pt-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={closeAddModal}
                    className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-medium"
                  >
                    {t.students.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-4 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-xl font-semibold shadow-xs disabled:opacity-50"
                  >
                    {isSubmitting ? t.students.saving : t.students.save}
                  </button>
                </div>
              </form>
            </div>
            </div>
          </ModalPortal>
        )}

        {/* MODAL CHỈNH SỬA SINH VIÊN */}
        {editingStudent && (
          <ModalPortal>
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-200 relative animate-in fade-in zoom-in-95">
              <button
                onClick={closeEditModal}
                className="absolute top-4 right-4 text-gray-400 hover:text-gray-700"
              >
                <X className="h-5 w-5" />
              </button>
              <h3 className="text-base font-bold text-gray-900 mb-4 flex items-center gap-2">
                <Pencil className="h-5 w-5 text-rose-500" />
                {t.students.editTitle}
              </h3>

              <form noValidate onSubmit={handleSaveEdit} className="space-y-3.5 text-xs">
                {editFormError && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{editFormError}</div>}
                <StudentFormFields
                  prefix="edit"
                  values={{ studentCode: editStudentCode, fullName: editFullName, className: editClassName, phone: editPhone, email: editEmail }}
                  errors={editFieldErrors}
                  onChange={updateEditField}
                  studentCodeHint={t.students.editCodeHint}
                  showClassQuickPicks
                />
                <div className="flex justify-end gap-2.5 pt-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={closeEditModal}
                    className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-medium"
                  >
                    {t.students.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingEdit}
                    className="px-4 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-xl font-semibold shadow-xs disabled:opacity-50"
                  >
                    {isSavingEdit ? t.students.saving : t.students.saveChanges}
                  </button>
                </div>
              </form>
            </div>
            </div>
          </ModalPortal>
        )}

        {qrStudent && (
          <ModalPortal>
            <StudentQrModal
              student={qrStudent}
              userId={user?.id}
              userEmail={user?.email}
              username={user?.username}
              onClose={() => setQrStudent(null)}
              onUpdated={loadStudents}
            />
          </ModalPortal>
        )}

        {showImportModal && (
          <ModalPortal>
            <StudentBulkImportModal
              userId={user?.id}
              userEmail={user?.email}
              username={user?.username}
              onClose={() => setShowImportModal(false)}
              onImported={loadStudents}
            />
          </ModalPortal>
        )}
      </div>
    </div>
  );
}

export default function StudentsManagementPageView() {
  return (
    <ProtectedRoute allowedRoles={["ADMIN", "LECTURER"]}>
      <StudentsManagementContent />
    </ProtectedRoute>
  );
}
