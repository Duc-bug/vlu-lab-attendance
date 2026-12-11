import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  VLU_MAIN_CAMPUS_COORDS,
  calculateDistanceInMeters,
  verifyVluLocation,
} from "../lib/geo-security";

describe("Haversine GPS Distance (calculateDistanceInMeters)", () => {
  it("returns 0 meters for identical coordinates", () => {
    const d = calculateDistanceInMeters(
      VLU_MAIN_CAMPUS_COORDS.latitude,
      VLU_MAIN_CAMPUS_COORDS.longitude,
      VLU_MAIN_CAMPUS_COORDS.latitude,
      VLU_MAIN_CAMPUS_COORDS.longitude
    );
    assert.equal(d, 0);
  });

  it("is symmetric between two points", () => {
    const d1 = calculateDistanceInMeters(10.82754, 106.70003, 10.7769, 106.6953);
    const d2 = calculateDistanceInMeters(10.7769, 106.6953, 10.82754, 106.70003);
    assert.equal(d1, d2);
    // ~5.65 km from VLU Campus 3 (Binh Thanh) to District 1
    assert.ok(d1 >= 5500 && d1 <= 5800, `Unexpected distance: ${d1}m`);
  });

  it("computes accurate short distances (~100m and ~300m)", () => {
    // 1 degree latitude ~= 111,195 m => 0.0009 deg ~= 100m
    const d100 = calculateDistanceInMeters(
      VLU_MAIN_CAMPUS_COORDS.latitude,
      VLU_MAIN_CAMPUS_COORDS.longitude,
      VLU_MAIN_CAMPUS_COORDS.latitude + 0.0009,
      VLU_MAIN_CAMPUS_COORDS.longitude
    );
    assert.ok(d100 >= 98 && d100 <= 102, `Expected ~100m, got ${d100}m`);
  });
});

describe("VLU Campus Geofencing (verifyVluLocation)", () => {
  const { latitude: centerLat, longitude: centerLng, maxAllowedRadiusMeters } =
    VLU_MAIN_CAMPUS_COORDS;

  it("accepts exact VLU Main Campus center (0m)", () => {
    const res = verifyVluLocation(centerLat, centerLng);
    assert.equal(res.isValid, true);
    assert.equal(res.distanceMeters, 0);
    assert.equal(res.formattedDistance, "0 mét");
    assert.equal(res.error, undefined);
  });

  it("accepts coordinates inside campus (~150m from center)", () => {
    const res = verifyVluLocation(centerLat + 0.00135, centerLng);
    assert.equal(res.isValid, true);
    assert.ok(res.distanceMeters > 0 && res.distanceMeters <= maxAllowedRadiusMeters);
    assert.ok(res.formattedDistance.endsWith("mét"));
  });

  it("accepts coordinate right at the 300m boundary and rejects just beyond 300m", () => {
    // Exact 300m offset along latitude: 300 / (6371000 * pi / 180) ≈ 0.0026979648 deg
    const exactBoundaryLat = centerLat + 0.002698;
    const atBoundary = verifyVluLocation(exactBoundaryLat, centerLng);
    assert.equal(atBoundary.distanceMeters, 300);
    assert.equal(atBoundary.isValid, true);

    // Just outside 300m (~305m)
    const outsideBoundaryLat = centerLat + 0.002745;
    const justOutside = verifyVluLocation(outsideBoundaryLat, centerLng);
    assert.ok(justOutside.distanceMeters > 300, `Expected > 300m, got ${justOutside.distanceMeters}m`);
    assert.equal(justOutside.isValid, false);
    assert.ok(justOutside.error?.includes("300m"));
  });

  it("rejects coordinates far outside campus and formats distance in km", () => {
    // District 1, HCMC (~5.65 km away)
    const res = verifyVluLocation(10.7769, 106.6953);
    assert.equal(res.isValid, false);
    assert.ok(res.distanceMeters >= 5500);
    assert.match(res.formattedDistance, /^\d+\.\d km$/);
    assert.ok(res.error?.includes("Đại học Văn Lang"));
  });

  it("rejects missing, null, or undefined coordinates", () => {
    const missingCases: Array<[number | null | undefined, number | null | undefined]> = [
      [undefined, undefined],
      [null, null],
      [centerLat, null],
      [centerLat, undefined],
      [null, centerLng],
      [undefined, centerLng],
    ];

    for (const [lat, lng] of missingCases) {
      const res = verifyVluLocation(lat, lng);
      assert.equal(res.isValid, false);
      assert.equal(res.distanceMeters, -1);
      assert.equal(res.formattedDistance, "Không xác định");
      assert.ok(res.error?.includes("GPS"));
    }
  });

  it("rejects distant/extreme coordinates such as Null Island (0, 0) and poles", () => {
    const extremeCoords: Array<[number, number]> = [
      [0, 0],
      [90, 180],
      [-90, -180],
      [21.0285, 105.8542], // Hanoi
    ];

    for (const [lat, lng] of extremeCoords) {
      const res = verifyVluLocation(lat, lng);
      assert.equal(res.isValid, false);
      assert.ok(res.distanceMeters > maxAllowedRadiusMeters);
    }
  });

  it("rejects NaN, Infinity, non-numeric, and out-of-range coordinates (regression for GPS bypass)", () => {
    const invalidCoords: Array<[unknown, unknown]> = [
      [NaN, NaN],
      [NaN, centerLng],
      [centerLat, NaN],
      [Infinity, centerLng],
      [centerLat, -Infinity],
      ["10.82754", "106.70003"],
      ["abc", "xyz"],
      [{}, {}],
      [centerLat + 360, centerLng], // 370.82754 trigonometric wrap attack
      [90.0001, centerLng],
      [-90.0001, centerLng],
      [centerLat, 180.0001],
      [centerLat, -180.0001],
    ];

    for (const [lat, lng] of invalidCoords) {
      const res = verifyVluLocation(lat as number, lng as number);
      assert.equal(res.isValid, false, `Expected invalid for (${String(lat)}, ${String(lng)})`);
      assert.equal(res.distanceMeters, -1);
      assert.equal(res.formattedDistance, "Không xác định");
    }
  });
});
