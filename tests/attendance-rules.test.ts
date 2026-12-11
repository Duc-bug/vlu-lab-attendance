import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_SESSION_HOURS,
  LAB_TIMEZONE,
  MIN_SECONDS_BEFORE_CHECKOUT,
  MIN_SECONDS_BEFORE_RECHECKIN,
  SHORT_VISIT_MINUTES,
  getCooldownRemainingSeconds,
  formatCooldownWait,
  getLabDateKey,
  getLabStartOfDay,
  formatLabTime,
  formatLabTimeAndDate,
  classifyOpenSession,
} from "../lib/attendance-rules";

describe("Attendance Rules Constants", () => {
  it("exports expected operational thresholds", () => {
    assert.equal(MAX_SESSION_HOURS, 10);
    assert.equal(LAB_TIMEZONE, "Asia/Ho_Chi_Minh");
    assert.equal(MIN_SECONDS_BEFORE_CHECKOUT, 120);
    assert.equal(MIN_SECONDS_BEFORE_RECHECKIN, 30);
    assert.equal(SHORT_VISIT_MINUTES, 5);
  });
});

describe("Cooldown Calculation (getCooldownRemainingSeconds & formatCooldownWait)", () => {
  it("blocks checkout before 120 seconds and allows at/after 120 seconds", () => {
    const checkIn = new Date("2026-04-10T08:00:00+07:00");

    assert.equal(
      getCooldownRemainingSeconds(checkIn, new Date(checkIn.getTime()), MIN_SECONDS_BEFORE_CHECKOUT),
      120
    );
    assert.equal(
      getCooldownRemainingSeconds(checkIn, new Date(checkIn.getTime() + 60_000), MIN_SECONDS_BEFORE_CHECKOUT),
      60
    );
    // 119.001s elapsed -> 999ms left -> ceil rounds up to 1s
    assert.equal(
      getCooldownRemainingSeconds(checkIn, new Date(checkIn.getTime() + 119_001), MIN_SECONDS_BEFORE_CHECKOUT),
      1
    );
    // Exact 120s -> allowed (0 remaining)
    assert.equal(
      getCooldownRemainingSeconds(checkIn, new Date(checkIn.getTime() + 120_000), MIN_SECONDS_BEFORE_CHECKOUT),
      0
    );
    // Well past 120s -> clamped to 0
    assert.equal(
      getCooldownRemainingSeconds(checkIn, new Date(checkIn.getTime() + 300_000), MIN_SECONDS_BEFORE_CHECKOUT),
      0
    );
  });

  it("blocks re-checkin before 30 seconds and allows at/after 30 seconds", () => {
    const checkOut = new Date("2026-04-10T10:00:00+07:00");

    assert.equal(
      getCooldownRemainingSeconds(checkOut, new Date(checkOut.getTime()), MIN_SECONDS_BEFORE_RECHECKIN),
      30
    );
    assert.equal(
      getCooldownRemainingSeconds(checkOut, new Date(checkOut.getTime() + 15_500), MIN_SECONDS_BEFORE_RECHECKIN),
      15
    );
    assert.equal(
      getCooldownRemainingSeconds(checkOut, new Date(checkOut.getTime() + 29_999), MIN_SECONDS_BEFORE_RECHECKIN),
      1
    );
    assert.equal(
      getCooldownRemainingSeconds(checkOut, new Date(checkOut.getTime() + 30_000), MIN_SECONDS_BEFORE_RECHECKIN),
      0
    );
    assert.equal(
      getCooldownRemainingSeconds(checkOut, new Date(checkOut.getTime() + 60_000), MIN_SECONDS_BEFORE_RECHECKIN),
      0
    );
  });

  it("formats cooldown wait text in Vietnamese and English", () => {
    assert.equal(formatCooldownWait(25), "25 giây");
    assert.equal(formatCooldownWait(60), "1 phút 0 giây");
    assert.equal(formatCooldownWait(119), "1 phút 59 giây");
    assert.equal(formatCooldownWait(120, "vi"), "2 phút 0 giây");

    assert.equal(formatCooldownWait(25, "en"), "25 sec");
    assert.equal(formatCooldownWait(60, "en"), "1 min 0 sec");
    assert.equal(formatCooldownWait(119, "en"), "1 min 59 sec");
  });
});

describe("Asia/Ho_Chi_Minh Timezone Helpers", () => {
  it("computes lab date key accurately around UTC/VN midnight boundary", () => {
    // 16:59:59 UTC = 23:59:59 ICT (+07:00) on 2026-04-10
    assert.equal(getLabDateKey(new Date("2026-04-10T16:59:59Z")), "2026-04-10");
    // 17:00:00 UTC = 00:00:00 ICT (+07:00) on 2026-04-11
    assert.equal(getLabDateKey(new Date("2026-04-10T17:00:00Z")), "2026-04-11");
  });

  it("computes start of day in Asia/Ho_Chi_Minh (+07:00)", () => {
    // 00:30 ICT on 2026-04-11 is 2026-04-10T17:30:00Z -> start of day is 2026-04-10T17:00:00Z
    const startOfDay = getLabStartOfDay(new Date("2026-04-10T17:30:00Z"));
    assert.equal(startOfDay.toISOString(), "2026-04-10T17:00:00.000Z");
  });

  it("formats 24h lab time (including 00:00:00 midnight) and date", () => {
    assert.equal(formatLabTime(new Date("2026-04-10T17:00:00Z")), "00:00:00");
    assert.equal(formatLabTime(new Date("2026-04-11T07:05:09Z")), "14:05:09");
    assert.equal(formatLabTimeAndDate(new Date("2026-04-11T01:30:45Z")), "08:30 11/04");
  });
});

describe("Open Session Classification (classifyOpenSession)", () => {
  it("returns VALID for normal same-day session up to exact 10 hours", () => {
    const checkIn = new Date("2026-04-10T07:30:00+07:00");
    const afterTwoHours = new Date("2026-04-10T09:30:00+07:00");
    const atExactTenHours = new Date(checkIn.getTime() + 10 * 60 * 60 * 1000);

    assert.equal(classifyOpenSession(checkIn, afterTwoHours), "VALID");
    assert.equal(classifyOpenSession(checkIn, atExactTenHours), "VALID");
  });

  it("returns STALE_TOO_LONG when same-day session exceeds 10 hours", () => {
    const checkIn = new Date("2026-04-10T07:00:00+07:00");
    const tenHoursOneMs = new Date(checkIn.getTime() + 10 * 60 * 60 * 1000 + 1);
    const twelveHours = new Date("2026-04-10T19:00:00+07:00");

    assert.equal(classifyOpenSession(checkIn, tenHoursOneMs), "STALE_TOO_LONG");
    assert.equal(classifyOpenSession(checkIn, twelveHours), "STALE_TOO_LONG");
  });

  it("returns STALE_OTHER_DAY when crossing midnight in Asia/Ho_Chi_Minh even after only minutes", () => {
    // Same UTC date (2026-04-10), but crosses VN midnight (23:55 -> 00:05)
    const lateNight = new Date("2026-04-10T16:55:00Z"); // 23:55 ICT Apr 10
    const justAfterMidnight = new Date("2026-04-10T17:05:00Z"); // 00:05 ICT Apr 11

    assert.equal(classifyOpenSession(lateNight, justAfterMidnight), "STALE_OTHER_DAY");
  });

  it("stays VALID across UTC midnight if still the same day in Asia/Ho_Chi_Minh", () => {
    // 01:00 ICT Apr 11 (2026-04-10T18:00:00Z) -> 08:00 ICT Apr 11 (2026-04-11T01:00:00Z) = 7h same VN day
    const earlyMorningVn = new Date("2026-04-10T18:00:00Z");
    const morningVn = new Date("2026-04-11T01:00:00Z");

    assert.equal(classifyOpenSession(earlyMorningVn, morningVn), "VALID");
  });
});
