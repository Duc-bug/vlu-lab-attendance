import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateStudentInput } from "../lib/student-validation";

describe("Student Input Validation & Normalization (lib/student-validation.ts)", () => {
  it("accepts a complete valid student payload in both create and edit modes", () => {
    const validInput = {
      studentCode: "  2174802010001  ",
      fullName: "  Nguyễn Văn An  ",
      className: "  K29CNTT-16_A  ",
      phone: "  0912 345 678  ",
      email: "  an.nguyen@vanlanguni.vn  ",
    };

    assert.deepEqual(validateStudentInput(validInput, "create"), {});
    assert.deepEqual(validateStudentInput(validInput, "edit"), {});
  });

  it("normalizes Vietnamese NFD decomposed fullName to NFC and accepts it", () => {
    const nfdName = "Nguyễn Văn Ánh".normalize("NFD");
    assert.notEqual(nfdName, nfdName.normalize("NFC"));

    const errors = validateStudentInput(
      {
        studentCode: "2174802010002",
        fullName: nfdName,
      },
      "create"
    );
    assert.deepEqual(errors, {});
  });

  it("enforces studentCode optionality in create mode vs required in edit mode, and 4-20 alphanumeric bounds", () => {
    // Empty studentCode allowed in create, rejected in edit
    assert.equal(validateStudentInput({ studentCode: "", fullName: "Trần Bình" }, "create").studentCode, undefined);
    assert.ok(validateStudentInput({ studentCode: "", fullName: "Trần Bình" }, "edit").studentCode);

    // Boundary lengths: 4 and 20 valid; 3 and 21 invalid
    assert.equal(validateStudentInput({ studentCode: "AB12", fullName: "Trần Bình" }, "edit").studentCode, undefined);
    assert.equal(
      validateStudentInput({ studentCode: "A1B2C3D4E5F6G7H8I9J0", fullName: "Trần Bình" }, "edit").studentCode,
      undefined
    );
    assert.ok(validateStudentInput({ studentCode: "AB1", fullName: "Trần Bình" }, "create").studentCode);
    assert.ok(
      validateStudentInput({ studentCode: "A1B2C3D4E5F6G7H8I9J0X", fullName: "create" }, "create").studentCode
    );

    // Non-alphanumeric characters rejected
    assert.ok(validateStudentInput({ studentCode: "2174-0001", fullName: "Trần Bình" }, "create").studentCode);
    assert.ok(validateStudentInput({ studentCode: "SV 001", fullName: "Trần Bình" }, "create").studentCode);
  });

  it("validates fullName rules (required, >= 2 words, letters/spaces only, length 2-100)", () => {
    assert.ok(validateStudentInput({ fullName: "   " }, "create").fullName);
    assert.ok(validateStudentInput({ fullName: "An" }, "create").fullName);
    assert.ok(validateStudentInput({ fullName: "Nguyễn" }, "create").fullName);
    assert.ok(validateStudentInput({ fullName: "Nguyễn Văn 1" }, "create").fullName);
    assert.ok(validateStudentInput({ fullName: "Lê @Bình" }, "create").fullName);
    assert.ok(validateStudentInput({ fullName: "Trần_Minh" }, "create").fullName);

    // Exactly 100 chars with >= 2 words passes; 101 chars fails
    const exact100 = `${"A".repeat(49)} ${"B".repeat(50)}`;
    assert.equal(exact100.length, 100);
    assert.equal(validateStudentInput({ fullName: exact100 }, "create").fullName, undefined);

    const over100 = `${"A".repeat(50)} ${"B".repeat(50)}`;
    assert.equal(over100.length, 101);
    assert.ok(validateStudentInput({ fullName: over100 }, "create").fullName);
  });

  it("validates optional className characters and max length 30", () => {
    assert.equal(validateStudentInput({ fullName: "Lê Minh", className: "" }, "create").className, undefined);
    assert.equal(
      validateStudentInput({ fullName: "Lê Minh", className: "Giảng viên_CNTT-01" }, "create").className,
      undefined
    );
    assert.equal(
      validateStudentInput({ fullName: "Lê Minh", className: "C".repeat(30) }, "create").className,
      undefined
    );

    assert.ok(validateStudentInput({ fullName: "Lê Minh", className: "C".repeat(31) }, "create").className);
    assert.ok(validateStudentInput({ fullName: "Lê Minh", className: "K29@CNTT!" }, "create").className);
  });

  it("validates Vietnamese phone formats (0xxxxxxxxx and +84xxxxxxxxx with optional separators)", () => {
    const validPhones = ["", "0912345678", "+84912345678", "0912 345 678", "0912-345.678", "+84 912-345.678"];
    for (const phone of validPhones) {
      assert.equal(
        validateStudentInput({ fullName: "Phạm Anh", phone }, "create").phone,
        undefined,
        `Expected valid phone: "${phone}"`
      );
    }

    const invalidPhones = [
      "091234567", // 9 digits total
      "09123456789", // 11 digits total
      "1912345678", // does not start with 0 or +84
      "+1912345678", // non-VN country code
      "091234567a", // letter
      "0912+345678", // misplaced plus
    ];
    for (const phone of invalidPhones) {
      assert.ok(
        validateStudentInput({ fullName: "Phạm Anh", phone }, "create").phone,
        `Expected invalid phone: "${phone}"`
      );
    }
  });

  it("validates optional email format, length <= 120, and @vanlanguni.vn domain (case-insensitive)", () => {
    assert.equal(validateStudentInput({ fullName: "Đỗ Huy", email: "" }, "create").email, undefined);
    assert.equal(
      validateStudentInput({ fullName: "Đỗ Huy", email: "huy.do@vanlanguni.vn" }, "create").email,
      undefined
    );
    assert.equal(
      validateStudentInput({ fullName: "Đỗ Huy", email: "HUY.DO@VANLANGUNI.VN" }, "create").email,
      undefined
    );

    assert.ok(validateStudentInput({ fullName: "Đỗ Huy", email: "huy@gmail.com" }, "create").email);
    assert.ok(validateStudentInput({ fullName: "Đỗ Huy", email: "huy@sub.vanlanguni.vn" }, "create").email);
    assert.ok(validateStudentInput({ fullName: "Đỗ Huy", email: "not-an-email" }, "create").email);
    assert.ok(
      validateStudentInput({ fullName: "Đỗ Huy", email: `${"a".repeat(108)}@vanlanguni.vn` }, "create").email
    );
  });

  it("handles non-string inputs safely and returns localized vi/en messages", () => {
    const viErrors = validateStudentInput(
      {
        studentCode: null,
        fullName: 12345,
        className: { bad: true },
        phone: undefined,
        email: ["test@vanlanguni.vn"],
      },
      "edit",
      "vi"
    );
    assert.ok(viErrors.studentCode?.includes("mã số"));
    assert.ok(viErrors.fullName?.includes("họ và tên"));
    assert.equal(viErrors.className, undefined);
    assert.equal(viErrors.phone, undefined);
    assert.equal(viErrors.email, undefined);

    const enErrors = validateStudentInput(
      {
        studentCode: "",
        fullName: "Single",
        className: "Bad@Class",
        phone: "123",
        email: "user@gmail.com",
      },
      "edit",
      "en"
    );
    assert.ok(enErrors.studentCode?.includes("student ID"));
    assert.ok(enErrors.fullName?.includes("at least two words"));
    assert.ok(enErrors.className?.includes("letters, numbers"));
    assert.ok(enErrors.phone?.includes("valid phone number"));
    assert.ok(enErrors.email?.includes("@vanlanguni.vn"));
  });
});
