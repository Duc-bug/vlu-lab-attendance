import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  getSessionCookieOptions,
  createSignedSessionToken,
  verifySignedSessionToken,
} from "../lib/auth-server";

describe("Signed Session Cookie (lib/auth-server.ts)", () => {
  it("exports expected cookie constants and HttpOnly cookie options", () => {
    assert.equal(SESSION_COOKIE_NAME, "vlu_user_session");
    assert.equal(SESSION_TTL_SECONDS, 60 * 60 * 24 * 7);

    const defaultOpts = getSessionCookieOptions();
    assert.equal(defaultOpts.httpOnly, true);
    assert.equal(defaultOpts.sameSite, "lax");
    assert.equal(defaultOpts.path, "/");
    assert.equal(defaultOpts.maxAge, SESSION_TTL_SECONDS);

    const logoutOpts = getSessionCookieOptions(0);
    assert.equal(logoutOpts.httpOnly, true);
    assert.equal(logoutOpts.maxAge, 0);
  });

  it("creates and verifies a valid signed session token with normalized fields", (t) => {
    const baseMs = Date.UTC(2026, 3, 16, 10, 0, 0);
    t.mock.method(Date, "now", () => baseMs);

    const token = createSignedSessionToken({
      id: "  usr_admin_01  ",
      username: "  admin  ",
      email: "  Admin@VanLangUni.VN  ",
      role: "  ADMIN  ",
    });

    const parts = token.split(".");
    assert.equal(parts.length, 2);
    assert.match(parts[0], /^[A-Za-z0-9_-]+$/);
    assert.match(parts[1], /^[A-Za-z0-9_-]+$/);

    const verified = verifySignedSessionToken(`  ${token}  `);
    assert.equal(verified.valid, true);
    if (verified.valid) {
      const expectedIat = Math.floor(baseMs / 1000);
      assert.deepEqual(verified.payload, {
        id: "usr_admin_01",
        username: "admin",
        email: "admin@vanlanguni.vn",
        role: "ADMIN",
        iat: expectedIat,
        exp: expectedIat + SESSION_TTL_SECONDS,
      });
    }
  });

  it("rejects tampered payload (privilege escalation or modified exp) and wrong-secret signatures", (t) => {
    const baseMs = Date.UTC(2026, 3, 16, 10, 0, 0);
    t.mock.method(Date, "now", () => baseMs);

    const token = createSignedSessionToken({
      id: "usr_lec_01",
      username: "lecturer1",
      email: "lec1@vanlanguni.vn",
      role: "LECTURER",
    });
    const [payloadB64, sig] = token.split(".");
    const decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));

    // 1. Tamper role from LECTURER to ADMIN keeping original signature
    const escalatedB64 = Buffer.from(
      JSON.stringify({ ...decoded, role: "ADMIN" }),
      "utf8"
    ).toString("base64url");
    const escalatedRes = verifySignedSessionToken(`${escalatedB64}.${sig}`);
    assert.equal(escalatedRes.valid, false);

    // 2. Extend expiration keeping original signature
    const extendedB64 = Buffer.from(
      JSON.stringify({ ...decoded, exp: decoded.exp + 86400 * 365 }),
      "utf8"
    ).toString("base64url");
    const extendedRes = verifySignedSessionToken(`${extendedB64}.${sig}`);
    assert.equal(extendedRes.valid, false);

    // 3. Sign escalated payload with wrong attacker secret
    const wrongSig = crypto
      .createHmac("sha256", "wrong_attacker_secret")
      .update(escalatedB64)
      .digest("base64url");
    const wrongSecretRes = verifySignedSessionToken(`${escalatedB64}.${wrongSig}`);
    assert.equal(wrongSecretRes.valid, false);
  });

  it("rejects corrupted signatures and multi-byte UTF-8 signatures without throwing RangeError", () => {
    const token = createSignedSessionToken({
      id: "usr_lec_02",
      username: "lecturer2",
      email: "lec2@vanlanguni.vn",
      role: "LECTURER",
    });
    const [payloadB64, sig] = token.split(".");

    // Flip first character
    const mutatedSig = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
    assert.equal(verifySignedSessionToken(`${payloadB64}.${mutatedSig}`).valid, false);

    // Truncated & extended signatures
    assert.equal(verifySignedSessionToken(`${payloadB64}.${sig.slice(0, -1)}`).valid, false);
    assert.equal(verifySignedSessionToken(`${payloadB64}.${sig}X`).valid, false);

    // Multi-byte UTF-8 with same string .length (2x byte length) -> must NOT throw RangeError
    const utf8SameCharLen = "á".repeat(sig.length);
    assert.equal(utf8SameCharLen.length, sig.length);
    assert.notEqual(
      Buffer.byteLength(utf8SameCharLen, "utf8"),
      Buffer.byteLength(sig, "utf8")
    );
    assert.equal(verifySignedSessionToken(`${payloadB64}.${utf8SameCharLen}`).valid, false);

    // Multi-byte UTF-8 crafted to exact same UTF-8 byte length (43 bytes = 21*2 + 1) -> hits timingSafeEqual safely
    const expectedBytes = Buffer.byteLength(sig, "utf8");
    const utf8SameByteLen =
      "á".repeat(Math.floor(expectedBytes / 2)) + (expectedBytes % 2 === 1 ? "a" : "");
    assert.equal(Buffer.byteLength(utf8SameByteLen, "utf8"), expectedBytes);
    assert.equal(verifySignedSessionToken(`${payloadB64}.${utf8SameByteLen}`).valid, false);
  });

  it("enforces token expiration accurately at the exp boundary", (t) => {
    const baseMs = Date.UTC(2026, 3, 16, 12, 0, 0);
    let fakeNowMs = baseMs;
    t.mock.method(Date, "now", () => fakeNowMs);

    const ttlSeconds = 300; // 5 minutes
    const token = createSignedSessionToken(
      {
        id: "usr_exp_01",
        username: "staff1",
        email: "staff1@vanlanguni.vn",
        role: "LECTURER",
      },
      ttlSeconds
    );
    const expSec = Math.floor(baseMs / 1000) + ttlSeconds;

    // 1 second before expiry -> valid
    fakeNowMs = (expSec - 1) * 1000;
    assert.equal(verifySignedSessionToken(token).valid, true);

    // At exact exp second (nowSec >= exp) -> expired
    fakeNowMs = expSec * 1000;
    const atExpiry = verifySignedSessionToken(token);
    assert.equal(atExpiry.valid, false);
    if (!atExpiry.valid) {
      assert.ok(atExpiry.error.includes("hết hạn"));
    }

    // Well after expiry -> expired
    fakeNowMs = (expSec + 60) * 1000;
    assert.equal(verifySignedSessionToken(token).valid, false);

    // Non-positive TTL expires immediately
    const zeroTtlToken = createSignedSessionToken(
      {
        id: "usr_exp_02",
        username: "staff2",
        email: "staff2@vanlanguni.vn",
        role: "LECTURER",
      },
      0
    );
    assert.equal(verifySignedSessionToken(zeroTtlToken).valid, false);
  });

  it("rejects legacy unsigned JSON cookies and malformed inputs", () => {
    const legacyJson = JSON.stringify({
      id: "usr_admin_01",
      username: "admin",
      email: "admin@vanlanguni.vn",
      role: "ADMIN",
    });

    const invalidInputs: Array<string | null | undefined> = [
      null,
      undefined,
      "",
      "   ",
      legacyJson,
      encodeURIComponent(legacyJson),
      Buffer.from(legacyJson, "utf8").toString("base64url"),
      "invalid_single_segment",
      "a.b.c",
      ".onlysig",
      "onlypayload.",
      `${"a".repeat(4100)}.${"b".repeat(43)}`,
    ];

    for (const raw of invalidInputs) {
      const res = verifySignedSessionToken(raw);
      assert.equal(res.valid, false, `Expected invalid for input: ${String(raw).slice(0, 60)}`);
    }
  });
});
