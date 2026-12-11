import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  generatePersonalQrToken,
  verifyPersonalQrToken,
  generateQrSessionToken,
  verifyQrSessionToken,
} from "../lib/qr-security";

describe("Personal QR Token (generatePersonalQrToken / verifyPersonalQrToken)", () => {
  it("generates and verifies a valid non-expiring personal QR token with 16-char hex HMAC", () => {
    const { token, expiresAtSec } = generatePersonalQrToken("  2174802010001  ", 1, 0);

    assert.equal(expiresAtSec, 0);
    assert.ok(token.startsWith("VLUQR:"));

    const parts = token.slice(6).split(".");
    assert.equal(parts.length, 4);
    assert.equal(parts[0], "2174802010001");
    assert.equal(parts[1], "1");
    assert.equal(parts[2], "0");
    assert.match(parts[3], /^[a-f0-9]{16}$/);

    const result = verifyPersonalQrToken(`  ${token}  `);
    assert.equal(result.valid, true);
    assert.deepEqual(result.payload, {
      studentCode: "2174802010001",
      qrVersion: 1,
      expiresAtSec: 0,
    });
  });

  it("supports qrVersion increment for revocation and rejects tampered qrVersion", () => {
    const v1 = generatePersonalQrToken("2174802010002", 1, 0);
    const v2 = generatePersonalQrToken("2174802010002", 2, 0);

    assert.notEqual(v1.token, v2.token);

    const verifiedV1 = verifyPersonalQrToken(v1.token);
    const verifiedV2 = verifyPersonalQrToken(v2.token);
    assert.equal(verifiedV1.valid, true);
    assert.equal(verifiedV2.valid, true);
    assert.equal(verifiedV1.payload?.qrVersion, 1);
    assert.equal(verifiedV2.payload?.qrVersion, 2);

    // Simulating DB revocation check: active student qrVersion is now 2, so v1 is revoked
    const currentDbQrVersion = 2;
    assert.notEqual(verifiedV1.payload?.qrVersion, currentDbQrVersion);
    assert.equal(verifiedV2.payload?.qrVersion, currentDbQrVersion);

    // Tampering version from 1 to 2 in v1 token must fail HMAC verification
    const parts = v1.token.slice(6).split(".");
    const tamperedVersionToken = `VLUQR:${parts[0]}.2.${parts[2]}.${parts[3]}`;
    const tamperedResult = verifyPersonalQrToken(tamperedVersionToken);
    assert.equal(tamperedResult.valid, false);
    assert.ok(tamperedResult.error?.includes("Chữ ký"));
  });

  it("rejects modified HMAC signature or forged studentCode", () => {
    const { token } = generatePersonalQrToken("2174802010003", 1, 0);
    const parts = token.slice(6).split(".");
    const originalSig = parts[3];

    // Flip first hex character of signature
    const flippedFirstChar = originalSig[0] === "a" ? "b" : "a";
    const badSigToken = `VLUQR:${parts[0]}.${parts[1]}.${parts[2]}.${flippedFirstChar}${originalSig.slice(1)}`;
    assert.equal(verifyPersonalQrToken(badSigToken).valid, false);

    // Truncated signature
    const shortSigToken = `VLUQR:${parts[0]}.${parts[1]}.${parts[2]}.${originalSig.slice(0, 15)}`;
    assert.equal(verifyPersonalQrToken(shortSigToken).valid, false);

    // Forged studentCode keeping original signature
    const forgedCodeToken = `VLUQR:2174802019999.${parts[1]}.${parts[2]}.${originalSig}`;
    assert.equal(verifyPersonalQrToken(forgedCodeToken).valid, false);
  });

  it("enforces ttlDays expiration accurately at boundary", (t) => {
    const baseMs = Date.UTC(2026, 3, 10, 8, 0, 0);
    let fakeNowMs = baseMs;
    t.mock.method(Date, "now", () => fakeNowMs);

    const { token, expiresAtSec } = generatePersonalQrToken("2174802010004", 1, 7);
    const expectedExpSec = Math.floor(baseMs / 1000) + 7 * 86400;
    assert.equal(expiresAtSec, expectedExpSec);

    // Valid right before expiry
    fakeNowMs = expectedExpSec * 1000 - 1000;
    assert.equal(verifyPersonalQrToken(token).valid, true);

    // Valid at exact expiry second (nowSec === expiresAtSec)
    fakeNowMs = expectedExpSec * 1000;
    assert.equal(verifyPersonalQrToken(token).valid, true);

    // Expired 1 second after expiry
    fakeNowMs = (expectedExpSec + 1) * 1000;
    const expiredResult = verifyPersonalQrToken(token);
    assert.equal(expiredResult.valid, false);
    assert.ok(expiredResult.error?.includes("hết hạn"));
  });

  it("rejects malformed personal QR strings", () => {
    const invalidInputs = [
      "",
      "   ",
      "2174802010001",
      "OTHER:2174802010001.1.0.0123456789abcdef",
      "VLUQR:2174802010001.1.0",
      "VLUQR:2174802010001.1.0.abc.extra",
      "VLUQR:.1.0.0123456789abcdef",
      "VLUQR:2174802010001.0.0.0123456789abcdef",
      "VLUQR:2174802010001.-1.0.0123456789abcdef",
      "VLUQR:2174802010001.1.5.0.0123456789abcdef",
      "VLUQR:2174802010001.1.NaN.0123456789abcdef",
    ];

    for (const input of invalidInputs) {
      assert.equal(verifyPersonalQrToken(input).valid, false, `Expected invalid for "${input}"`);
    }
  });

  it("safely rejects multi-byte UTF-8 signature of equal string length without throwing RangeError", () => {
    const { token } = generatePersonalQrToken("2174802010005", 1, 0);
    const parts = token.slice(6).split(".");
    const utf8Sig16Chars = "á".repeat(16); // length === 16 chars, 32 UTF-8 bytes
    assert.equal(utf8Sig16Chars.length, 16);
    assert.equal(Buffer.from(utf8Sig16Chars, "utf8").length, 32);

    const res = verifyPersonalQrToken(`VLUQR:${parts[0]}.${parts[1]}.${parts[2]}.${utf8Sig16Chars}`);
    assert.equal(res.valid, false);
  });
});

describe("Dynamic QR Session Token (generateQrSessionToken / verifyQrSessionToken)", () => {
  it("generates and verifies valid dynamic QR token with 180s TTL and unique sessionId", (t) => {
    const baseMs = Date.UTC(2026, 3, 10, 9, 0, 0);
    t.mock.method(Date, "now", () => baseMs);

    const first = generateQrSessionToken("LAB-A518", 180);
    const second = generateQrSessionToken("LAB-A518", 180);

    assert.equal(first.payload.labCode, "LAB-A518");
    assert.equal(first.payload.issuedAt, baseMs);
    assert.equal(first.payload.expiresAt, baseMs + 180_000);
    assert.match(first.payload.sessionId, /^[a-f0-9]{16}$/);
    assert.notEqual(first.payload.sessionId, second.payload.sessionId);
    assert.notEqual(first.token, second.token);

    const verified = verifyQrSessionToken(first.token);
    assert.equal(verified.valid, true);
    assert.deepEqual(verified.payload, first.payload);
  });

  it("respects default 30s TTL when ttlSeconds is omitted", (t) => {
    const baseMs = Date.UTC(2026, 3, 10, 9, 30, 0);
    t.mock.method(Date, "now", () => baseMs);

    const { token, payload } = generateQrSessionToken();
    assert.equal(payload.labCode, "LAB-A518");
    assert.equal(payload.expiresAt - payload.issuedAt, 30_000);
    assert.equal(verifyQrSessionToken(token).valid, true);
  });

  it("enforces 180s TTL with exact 3-second clock skew tolerance", (t) => {
    const baseMs = Date.UTC(2026, 3, 10, 10, 0, 0);
    let fakeNowMs = baseMs;
    t.mock.method(Date, "now", () => fakeNowMs);

    const { token, payload } = generateQrSessionToken("LAB-CS3-G801", 180);

    // At exact expiry (180s): still valid
    fakeNowMs = payload.expiresAt;
    assert.equal(verifyQrSessionToken(token).valid, true);

    // At +2999ms past expiry (within 3s tolerance): still valid
    fakeNowMs = payload.expiresAt + 2999;
    assert.equal(verifyQrSessionToken(token).valid, true);

    // At exact +3000ms boundary: still valid
    fakeNowMs = payload.expiresAt + 3000;
    assert.equal(verifyQrSessionToken(token).valid, true);

    // At +3001ms past expiry: rejected as expired
    fakeNowMs = payload.expiresAt + 3001;
    const expired = verifyQrSessionToken(token);
    assert.equal(expired.valid, false);
    assert.ok(expired.error?.includes("hết hạn"));
  });

  it("rejects forged payload, wrong secret signature, and corrupted signatures", () => {
    const { token, payload } = generateQrSessionToken("LAB-A518", 180);
    const [payloadB64, sig] = token.split(".");

    // 1. Forge payload extending expiresAt by 1 hour with original signature
    const forgedPayload = { ...payload, expiresAt: payload.expiresAt + 3_600_000 };
    const forgedB64 = Buffer.from(JSON.stringify(forgedPayload)).toString("base64url");
    assert.equal(verifyQrSessionToken(`${forgedB64}.${sig}`).valid, false);

    // 2. Sign forged payload with wrong secret
    const wrongSig = crypto
      .createHmac("sha256", "wrong_attacker_secret")
      .update(forgedB64)
      .digest("base64url");
    assert.equal(verifyQrSessionToken(`${forgedB64}.${wrongSig}`).valid, false);

    // 3. Corrupt valid signature
    const mutatedSig = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
    const badSigRes = verifyQrSessionToken(`${payloadB64}.${mutatedSig}`);
    assert.equal(badSigRes.valid, false);
    assert.ok(badSigRes.error?.includes("Chữ ký"));
  });

  it("rejects malformed or empty dynamic QR tokens", () => {
    const invalidTokens: unknown[] = [
      "",
      null,
      undefined,
      12345,
      "no_dot_separator",
      "a.b.c",
      ".onlysig",
      "onlypayload.",
    ];

    for (const bad of invalidTokens) {
      const res = verifyQrSessionToken(bad as string);
      assert.equal(res.valid, false);
    }
  });

  it("safely rejects multi-byte UTF-8 signature of equal string length without throwing RangeError", () => {
    const { token } = generateQrSessionToken("LAB-A518", 180);
    const [payloadB64, sig] = token.split(".");
    const utf8SigSameLength = "á".repeat(sig.length);
    assert.equal(utf8SigSameLength.length, sig.length);
    assert.notEqual(Buffer.from(utf8SigSameLength, "utf8").length, Buffer.from(sig, "utf8").length);

    const res = verifyQrSessionToken(`${payloadB64}.${utf8SigSameLength}`);
    assert.equal(res.valid, false);
  });
});
