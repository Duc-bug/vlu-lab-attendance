import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "../lib/password";

describe("Scrypt Password Hashing & Verification (lib/password.ts)", () => {
  it("hashes password in scrypt$<32-hex-salt>$<128-hex-key> format and verifies correctly", async () => {
    const plain = "VluLab@2026!#Secure";
    const stored = await hashPassword(plain);

    const parts = stored.split("$");
    assert.equal(parts.length, 3);
    assert.equal(parts[0], "scrypt");
    assert.match(parts[1], /^[a-f0-9]{32}$/);
    assert.match(parts[2], /^[a-f0-9]{128}$/);

    assert.equal(await verifyPassword(plain, stored), true);
  });

  it("generates unique random salts for identical passwords", async () => {
    const plain = "SamePassword123!";
    const hash1 = await hashPassword(plain);
    const hash2 = await hashPassword(plain);

    assert.notEqual(hash1, hash2);
    assert.notEqual(hash1.split("$")[1], hash2.split("$")[1]);
    assert.notEqual(hash1.split("$")[2], hash2.split("$")[2]);

    assert.equal(await verifyPassword(plain, hash1), true);
    assert.equal(await verifyPassword(plain, hash2), true);
  });

  it("rejects incorrect passwords, case differences, and extra whitespace", async () => {
    const stored = await hashPassword("AdminLab2026");

    assert.equal(await verifyPassword("WrongPassword", stored), false);
    assert.equal(await verifyPassword("adminlab2026", stored), false);
    assert.equal(await verifyPassword("AdminLab2026 ", stored), false);
    assert.equal(await verifyPassword("", stored), false);
  });

  it("handles Unicode passwords accurately", async () => {
    const unicodePw = "MậtKhẩuPhòngLab_2026🔒";
    const stored = await hashPassword(unicodePw);

    assert.equal(await verifyPassword(unicodePw, stored), true);
    assert.equal(await verifyPassword("MatKhauPhongLab_2026🔒", stored), false);
  });

  it("safely returns false for malformed stored hashes without throwing", async () => {
    const validSalt = "0123456789abcdef0123456789abcdef";
    const validHexKey = "a".repeat(128);

    const malformedHashes = [
      "",
      "plaintext_password",
      `bcrypt$${validSalt}$${validHexKey}`,
      `scrypt$$${validHexKey}`,
      `scrypt$${validSalt}$`,
      `scrypt$${validSalt}$${validHexKey}$extra`,
      `scrypt$${validSalt}$${"a".repeat(126)}`,
      `scrypt$${validSalt}$${"a".repeat(130)}`,
      `scrypt$${validSalt}$${"g".repeat(128)}`,
    ];

    for (const badHash of malformedHashes) {
      assert.equal(
        await verifyPassword("any-password", badHash),
        false,
        `Expected false for malformed hash: ${badHash}`
      );
    }
  });
});
