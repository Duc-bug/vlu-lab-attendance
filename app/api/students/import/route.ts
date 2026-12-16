import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { PDFParse } from "pdf-parse";
import prisma from "@/lib/prisma";
import { requireStaffAuth } from "@/lib/auth-server";
import { parseVluStudentInfo } from "@/lib/vlu-student-helper";
import { recordAuditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_IMPORT_ROWS = 1000;

function hasValidMagicBytes(buffer: Buffer, fileName: string): boolean {
  if (buffer.length === 0) return false;
  if (fileName.endsWith(".pdf")) {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (fileName.endsWith(".xlsx")) {
    // OOXML (.xlsx) là định dạng nén ZIP bắt đầu bằng "PK\x03\x04" hoặc "PK\x05\x06"
    return (
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05) &&
      (buffer[3] === 0x04 || buffer[3] === 0x06)
    );
  }
  return true;
}

export interface ParsedImportStudent {
  studentCode: string;
  fullName: string;
  email: string;
  phone: string;
  className: string;
  existsInDb?: boolean;
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function isLikelyStudentCode(token: string): boolean {
  const clean = String(token || "").trim().replace(/[\s._-]+/g, "").replace(/\.0$/, "");
  if (/^\d{3,14}$/.test(clean)) {
    // Tránh nhầm số điện thoại Việt Nam (10 số bắt đầu bằng 0) với MSSV
    if (clean.length === 10 && clean.startsWith("0")) return false;
    return true;
  }
  return /^[A-Za-z]{1,4}\d{3,12}$/.test(clean);
}

function normalizeStudentCode(raw: unknown): string {
  return String(raw || "")
    .trim()
    .replace(/[\s._-]+/g, "")
    .replace(/\.0$/, "");
}

function headerContains(header: string, aliases: string[]): boolean {
  return !!header && aliases.some((alias) =>
    header === alias ||
    header.includes(alias) ||
    alias.includes(header)
  );
}

function parseExcelRows(buffer: Buffer): ParsedImportStudent[] {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];

  const sheet = workbook.Sheets[firstSheetName];
  const rows2D = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  if (!rows2D.length) return [];

  // Tìm dòng tiêu đề thật sự (trong 10 dòng đầu) nếu file Excel có tiêu đề trường/khoa ở trên
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(rows2D.length, 10); i++) {
    const cells = rows2D[i].map((c) => normalizeHeaderKey(String(c || "")));
    const hasCodeCol = cells.some((k) =>
      headerContains(k, ["mssv", "masv", "masinhvien", "studentcode", "code", "ma"])
    );
    const hasNameCol = cells.some((k) =>
      headerContains(k, ["hoten", "hovaten", "fullname", "tensinhvien", "name"])
    );
    if (hasCodeCol || hasNameCol) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = rows2D[headerRowIdx].map((h) => normalizeHeaderKey(String(h || "")));
  const findCol = (aliases: string[]) =>
    headers.findIndex((h) => headerContains(h, aliases));

  const codeIdx = findCol(["mssv", "masv", "masinhvien", "studentcode", "code", "ma"]);
  const fullNameIdx = findCol(["hoten", "hovaten", "fullname", "tensinhvien", "hovatensinhvien", "name"]);
  const lastNameIdx = findCol(["ho", "holot", "hodem", "firstname"]);
  const firstNameIdx = findCol(["ten", "lastname"]);
  const emailIdx = findCol(["email", "mail", "gmail", "diachiemail"]);
  const classIdx = findCol(["lop", "class", "classname", "malop", "lophoc", "tenlop", "nhom"]);
  const phoneIdx = findCol(["sdt", "dienthoai", "sodienthoai", "phone", "tel", "mobile"]);

  const results: ParsedImportStudent[] = [];
  for (let r = headerRowIdx + 1; r < rows2D.length; r++) {
    const row = rows2D[r];
    if (!row || row.every((c) => !String(c || "").trim())) continue;

    let studentCode = codeIdx >= 0 ? normalizeStudentCode(row[codeIdx]) : "";
    if (!studentCode) {
      // Quét fallback từng ô trên dòng để tìm MSSV nếu tiêu đề cột đặt tên lạ
      const detected = row
        .map((c) => normalizeStudentCode(c))
        .find(isLikelyStudentCode);
      if (detected) studentCode = detected;
    }
    if (!studentCode || !isLikelyStudentCode(studentCode)) continue;

    let fullName = fullNameIdx >= 0 ? String(row[fullNameIdx] || "").trim() : "";
    if (!fullName && (lastNameIdx >= 0 || firstNameIdx >= 0)) {
      const ho = lastNameIdx >= 0 ? String(row[lastNameIdx] || "").trim() : "";
      const ten = firstNameIdx >= 0 ? String(row[firstNameIdx] || "").trim() : "";
      fullName = `${ho} ${ten}`.trim();
    }

    const vluInfo = parseVluStudentInfo(studentCode, fullName);
    const rawEmail = emailIdx >= 0 ? String(row[emailIdx] || "").trim().toLowerCase() : "";
    const rawClass = classIdx >= 0 ? String(row[classIdx] || "").trim() : "";
    const rawPhone = phoneIdx >= 0 ? String(row[phoneIdx] || "").trim() : "";

    results.push({
      studentCode,
      fullName: fullName || vluInfo.defaultFullName,
      email: rawEmail && rawEmail.includes("@") ? rawEmail : vluInfo.defaultEmail,
      phone: rawPhone,
      className: rawClass || vluInfo.suggestedClass,
    });
  }

  return deduplicateStudents(results);
}

async function parsePdfRows(buffer: Buffer): Promise<ParsedImportStudent[]> {
  const parser = new PDFParse({ data: buffer });
  let text = "";
  try {
    const data = await parser.getText();
    text = String(data?.text || "");
  } finally {
    await parser.destroy().catch(() => {});
  }

  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const results: ParsedImportStudent[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const headerKey = normalizeHeaderKey(line);
    if (
      (headerKey.includes("mssv") || headerKey.includes("masinhvien")) &&
      (headerKey.includes("hoten") || headerKey.includes("hovaten"))
    ) {
      continue;
    }

    const codeMatch = line.match(/\b(\d{3,14}|[A-Za-z]{1,4}\d{3,12})\b/g);
    const spacedCodeMatch = line.match(/\b\d(?:[\s.-]*\d){2,13}\b/g);
    const candidates = [
      ...(codeMatch || []),
      ...(spacedCodeMatch || []).map((value) => normalizeStudentCode(value)),
    ];
    const studentCode = candidates.find(isLikelyStudentCode);
    if (!studentCode) continue;

    // Gom thêm dòng kế tiếp nếu PDF tách cột bảng thành nhiều dòng
    const nextLine = rawLines[i + 1] && !rawLines[i + 1].match(/\b\d{7,14}\b/) ? rawLines[i + 1] : "";
    const combined = `${line} ${nextLine}`.trim();

    const emailMatch = combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    const phoneCandidates = combined.match(/\b\d{6,11}\b/g) || [];
    const phoneMatch = phoneCandidates.find((value) => value !== studentCode);
    const classMatch = combined.match(/\b(K\d{2}[A-Za-z0-9_-]{0,10}|\d{2}[A-Za-z]{2,6}\d{0,4})\b/);

    // Loại bỏ STT, MSSV, Email, SĐT, Lớp để trích ra Họ và tên
    let nameCandidate = line
      .replace(/^\d{1,3}[\s.)|-]+/, "")
      .replace(studentCode, " ");
    if (emailMatch) nameCandidate = nameCandidate.replace(emailMatch[0], " ");
    if (phoneMatch) nameCandidate = nameCandidate.replace(phoneMatch, " ");
    if (classMatch) nameCandidate = nameCandidate.replace(classMatch[0], " ");
    nameCandidate = nameCandidate.replace(/[|,;•]+/g, " ").replace(/\s+/g, " ").trim();

    if (nameCandidate.length < 3 && nextLine) {
      let nextCandidate = nextLine;
      if (emailMatch) nextCandidate = nextCandidate.replace(emailMatch[0], " ");
      if (phoneMatch) nextCandidate = nextCandidate.replace(phoneMatch, " ");
      if (classMatch) nextCandidate = nextCandidate.replace(classMatch[0], " ");
      nextCandidate = nextCandidate.replace(/[|,;•]+/g, " ").replace(/\s+/g, " ").trim();
      if (nextCandidate.length >= 3) nameCandidate = nextCandidate;
    }

    const vluInfo = parseVluStudentInfo(
      studentCode,
      nameCandidate.length >= 2 ? nameCandidate : ""
    );
    results.push({
      studentCode,
      fullName: nameCandidate.length >= 2 ? nameCandidate : vluInfo.defaultFullName,
      email: emailMatch ? emailMatch[0].toLowerCase() : vluInfo.defaultEmail,
      phone: phoneMatch || "",
      className: classMatch ? classMatch[0].toUpperCase() : vluInfo.suggestedClass,
    });
  }

  return deduplicateStudents(results);
}

function deduplicateStudents(items: ParsedImportStudent[]): ParsedImportStudent[] {
  const map = new Map<string, ParsedImportStudent>();
  for (const item of items) {
    const code = item.studentCode.trim();
    if (!code) continue;
    if (!map.has(code)) {
      map.set(code, { ...item, studentCode: code });
    }
  }
  return Array.from(map.values());
}

/**
 * POST /api/students/import
 * - multipart/form-data (action="parse", file): Trích xuất danh sách sinh viên từ PDF / Excel / CSV để xem trước.
 * - application/json (action="save", students): Lưu hàng loạt sinh viên đã xác nhận vào CSDL.
 */
export async function POST(req: NextRequest) {
  const auth = await requireStaffAuth(req);
  if (!("user" in auth)) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  try {
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");

      if (!(file instanceof File)) {
        return NextResponse.json(
          { success: false, message: "Vui lòng chọn tệp PDF, Excel (.xlsx) hoặc CSV!" },
          { status: 400 }
        );
      }

      if (file.size <= 0) {
        return NextResponse.json(
          { success: false, message: "Tệp tải lên bị rỗng!" },
          { status: 400 }
        );
      }

      if (file.size > MAX_IMPORT_FILE_BYTES) {
        return NextResponse.json(
          { success: false, message: "Dung lượng tệp vượt quá giới hạn 10 MB!" },
          { status: 413 }
        );
      }

      const fileName = file.name.toLowerCase();
      if (
        !fileName.endsWith(".pdf") &&
        !fileName.endsWith(".xlsx") &&
        !fileName.endsWith(".xls") &&
        !fileName.endsWith(".csv")
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "Định dạng tệp không hỗ trợ! Chỉ chấp nhận .pdf, .xlsx, .xls hoặc .csv.",
          },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      if (!hasValidMagicBytes(buffer, fileName)) {
        return NextResponse.json(
          {
            success: false,
            message: "Nội dung tệp không khớp với định dạng khai báo (.pdf / .xlsx)!",
          },
          { status: 400 }
        );
      }

      let parsed: ParsedImportStudent[] = [];

      if (fileName.endsWith(".pdf")) {
        parsed = await parsePdfRows(buffer);
      } else {
        parsed = parseExcelRows(buffer);
      }

      if (parsed.length > MAX_IMPORT_ROWS) {
        return NextResponse.json(
          {
            success: false,
            message: `Tệp chứa quá nhiều dòng (${parsed.length}). Mỗi lần nhập tối đa ${MAX_IMPORT_ROWS} sinh viên.`,
          },
          { status: 400 }
        );
      }

      if (parsed.length === 0) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Không trích xuất được MSSV nào từ tệp. Nếu PDF là bản scan ảnh, hãy xuất sang Excel/PDF có text hoặc dùng file Excel mẫu!",
          },
          { status: 422 }
        );
      }

      const codes = parsed.map((s) => s.studentCode);
      const existing = await prisma.student.findMany({
        where: { studentCode: { in: codes } },
        select: { studentCode: true },
      });
      const existingSet = new Set(existing.map((e) => e.studentCode));

      const previewStudents = parsed.map((s) => ({
        ...s,
        existsInDb: existingSet.has(s.studentCode),
      }));

      return NextResponse.json({
        success: true,
        total: previewStudents.length,
        students: previewStudents,
      });
    }

    // Lưu hàng loạt danh sách đã kiểm tra (JSON)
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, message: "Dữ liệu gửi lên không hợp lệ!" },
        { status: 400 }
      );
    }

    const rawStudents = Array.isArray(body?.students) ? body.students : [];
    if (rawStudents.length === 0) {
      return NextResponse.json(
        { success: false, message: "Danh sách sinh viên lưu vào rỗng!" },
        { status: 400 }
      );
    }
    if (rawStudents.length > MAX_IMPORT_ROWS) {
      return NextResponse.json(
        { success: false, message: `Mỗi lần lưu tối đa ${MAX_IMPORT_ROWS} sinh viên!` },
        { status: 400 }
      );
    }

    const preparedMap = new Map<
      string,
      {
        code: string;
        fullName: string;
        email: string;
        phone: string | null;
        className: string;
      }
    >();

    for (const row of rawStudents) {
      if (!row || typeof row !== "object") continue;
      const code = typeof row.studentCode === "string" ? row.studentCode.trim() : "";
      const fullName = typeof row.fullName === "string" ? row.fullName.trim() : "";
      if (
        !code ||
        code.length < 3 ||
        code.length > 32 ||
        !/^[A-Za-z0-9._-]+$/.test(code) ||
        !fullName ||
        fullName.length < 2 ||
        fullName.length > 120
      ) {
        continue;
      }

      const vluInfo = parseVluStudentInfo(code, fullName);
      const rawEmail = typeof row.email === "string" ? row.email.trim().toLowerCase() : "";
      const email =
        rawEmail && rawEmail.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)
          ? rawEmail
          : vluInfo.defaultEmail;
      const rawPhone = typeof row.phone === "string" ? row.phone.trim() : "";
      const phone = rawPhone && rawPhone.length <= 20 ? rawPhone : null;
      const rawClassName = typeof row.className === "string" ? row.className.trim() : "";
      const className =
        rawClassName && rawClassName.length <= 60 ? rawClassName : vluInfo.suggestedClass;

      preparedMap.set(code, { code, fullName, email, phone, className });
    }

    const preparedRows = Array.from(preparedMap.values());
    const BATCH_SIZE = 50;
    const savedStudents = [];

    for (let i = 0; i < preparedRows.length; i += BATCH_SIZE) {
      const chunk = preparedRows.slice(i, i + BATCH_SIZE);
      const upsertedBatch = await prisma.$transaction(
        chunk.map((item) =>
          prisma.student.upsert({
            where: { studentCode: item.code },
            create: {
              studentCode: item.code,
              fullName: item.fullName,
              email: item.email,
              phone: item.phone,
              className: item.className,
              isActive: true,
            },
            update: {
              fullName: item.fullName,
              email: item.email,
              phone: item.phone,
              className: item.className,
              isActive: true,
            },
          })
        )
      );

      for (const upserted of upsertedBatch) {
        savedStudents.push({
          id: upserted.id,
          studentCode: upserted.studentCode,
          fullName: upserted.fullName,
          email: upserted.email,
          className: upserted.className,
          qrVersion: upserted.qrVersion,
          qrSentAt: upserted.qrSentAt,
        });
      }
    }

    await recordAuditLog({
      actor: auth.user,
      action: "STUDENT_IMPORT",
      target: `${savedStudents.length} sinh viên`,
      detail: `Nhập danh sách sinh viên từ file PDF/Excel`,
    });

    return NextResponse.json({
      success: true,
      savedCount: savedStudents.length,
      students: savedStudents,
      message: `Đã lưu thành công ${savedStudents.length} sinh viên vào hệ thống!`,
    });
  } catch (error: any) {
    console.error("Students import error:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi xử lý nhập danh sách. Vui lòng kiểm tra tệp và thử lại." },
      { status: 500 }
    );
  }
}
