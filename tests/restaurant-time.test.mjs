import assert from "node:assert/strict";
import test from "node:test";
import {
  RESTAURANT_TIME_ZONE, restaurantDateKey, restaurantDayBounds, restaurantReportBounds,
} from "../lib/restaurant-time.ts";

test("restaurant dates use Berlin even when the UTC calendar day differs", () => {
  assert.equal(RESTAURANT_TIME_ZONE, "Europe/Berlin");
  assert.equal(restaurantDateKey(new Date("2026-09-25T22:30:00Z")), "2026-09-26");
  assert.equal(restaurantDateKey(new Date("2026-12-31T23:30:00Z")), "2027-01-01");
});

test("Berlin day boundaries account for both daylight-saving transitions", () => {
  assert.deepEqual(restaurantDayBounds("2026-03-29"), {
    from: "2026-03-28T23:00:00.000Z", to: "2026-03-29T22:00:00.000Z",
  });
  assert.deepEqual(restaurantDayBounds("2026-10-25"), {
    from: "2026-10-24T22:00:00.000Z", to: "2026-10-25T23:00:00.000Z",
  });
});

test("sales report ranges start and end at Berlin calendar midnights", () => {
  const now = new Date("2026-09-25T22:30:00Z");
  assert.deepEqual(restaurantReportBounds("today", now), {
    from: "2026-09-25T22:00:00.000Z", to: "2026-09-26T22:00:00.000Z",
  });
  assert.deepEqual(restaurantReportBounds("week", now), {
    from: "2026-09-19T22:00:00.000Z", to: "2026-09-26T22:00:00.000Z",
  });
  assert.deepEqual(restaurantReportBounds("month", now), {
    from: "2026-08-31T22:00:00.000Z", to: "2026-09-26T22:00:00.000Z",
  });
  assert.deepEqual(restaurantReportBounds("year", now), {
    from: "2025-12-31T23:00:00.000Z", to: "2026-09-26T22:00:00.000Z",
  });
});
