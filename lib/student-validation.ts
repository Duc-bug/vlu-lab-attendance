export type StudentInputField = "studentCode" | "fullName" | "className" | "phone" | "email";
export type StudentInputErrors = Partial<Record<StudentInputField, string>>;
export type StudentValidationMode = "create" | "edit";

export interface StudentInputValues {
  studentCode?: unknown;
  fullName?: unknown;
  className?: unknown;
  phone?: unknown;
  email?: unknown;
}

function trimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function validateStudentInput(
  input: StudentInputValues,
  mode: StudentValidationMode,
  locale: "vi" | "en" = "vi"
): StudentInputErrors {
  const errors: StudentInputErrors = {};
  const studentCode = trimmedString(input.studentCode);
  const fullName = trimmedString(input.fullName).normalize("NFC");
  const className = trimmedString(input.className);
  const phone = trimmedString(input.phone);
  const email = trimmedString(input.email);
  const message = (vi: string, en: string) => locale === "en" ? en : vi;

  if ((!studentCode && mode === "edit") || (studentCode && !/^[a-z\d]{4,20}$/i.test(studentCode))) {
    errors.studentCode = studentCode
      ? message("Mã số chỉ gồm chữ và số, dài 4–20 ký tự.", "The ID must contain only letters and numbers and be 4–20 characters long.")
      : message("Vui lòng nhập mã số sinh viên.", "Enter a student ID.");
  }

  if (!fullName) {
    errors.fullName = message("Vui lòng nhập họ và tên.", "Enter the student's full name.");
  } else if (fullName.length < 2 || fullName.length > 100) {
    errors.fullName = message("Họ tên phải dài 2–100 ký tự.", "The name must be 2–100 characters long.");
  } else if (!/^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u1E00-\u1EFF ]+$/.test(fullName)) {
    errors.fullName = message("Họ tên chỉ gồm chữ cái và khoảng trắng, không nhập số hoặc ký tự đặc biệt.", "The name can contain only letters and spaces.");
  } else if (fullName.trim().split(/\s+/).length < 2) {
    errors.fullName = message("Vui lòng nhập ít nhất hai từ trong họ tên.", "Enter at least two words for the name.");
  }

  if (className.length > 30) {
    errors.className = message("Tên lớp tối đa 30 ký tự.", "The class name cannot exceed 30 characters.");
  } else if (className && !/^[A-Za-z0-9\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u1E00-\u1EFF_ -]+$/.test(className)) {
    errors.className = message("Lớp chỉ gồm chữ, số, dấu gạch ngang hoặc gạch dưới.", "The class can contain letters, numbers, hyphens, and underscores only.");
  }

  if (phone) {
    const normalizedPhone = phone.replace(/[ .-]/g, "");
    if (!/^[\d+ .-]+$/.test(phone) || !/^(0|\+84)\d{9}$/.test(normalizedPhone)) {
      errors.phone = message("Số điện thoại chỉ gồm chữ số (vd: 0912345678 hoặc +84912345678).", "Enter a valid phone number, such as 0912345678 or +84912345678.");
    }
  }

  if (email) {
    const basicEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (email.length > 120) {
      errors.email = message("Email tối đa 120 ký tự.", "Email cannot exceed 120 characters.");
    } else if (!basicEmailPattern.test(email)) {
      errors.email = message("Email không hợp lệ (vd: ten@vidu.vn).", "Enter a valid email address.");
    } else if (!email.toLowerCase().endsWith("@vanlanguni.vn")) {
      errors.email = message("Email phải sử dụng tên miền @vanlanguni.vn.", "Use an @vanlanguni.vn email address.");
    }
  }

  return errors;
}
