import { describe, expect, it } from "vitest";
import type { Session } from "../types";
import { calendar, dayKey, level, longestSession, minutesByDay, streaks, weeklyMinutes } from "./history";

// local time on purpose: the module works in local calendar days
const at = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour);
const session = (d: Date, minutes: number, appid = 1): Session => ({ appid, start: d.getTime() / 1000, minutes });
const NOW = at(6, 17); // a Wednesday

describe("history", () => {
  it("formats a day key with padding", () => {
    expect(dayKey(at(3, 5))).toBe("2026-03-05");
  });
  it("sums minutes per start day, optionally for one game", () => {
    const list = [session(at(6, 1, 1), 10), session(at(6, 1, 23), 20, 2), session(at(6, 2), 5)];
    expect([...minutesByDay(list)]).toEqual([["2026-06-01", 30], ["2026-06-02", 5]]);
    expect([...minutesByDay(list, 2)]).toEqual([["2026-06-01", 20]]);
  });
  it("builds Monday-first weeks ending with the current one", () => {
    const cols = calendar(new Map([["2026-06-16", 42]]), 2, at(6, 10, 18).getTime() / 1000, NOW);
    expect(cols.map((c) => c.length)).toEqual([7, 7]);
    expect(cols[0][0].key).toBe("2026-06-08");
    expect(cols[1][1].minutes).toBe(42);
    expect(cols[0][1].beforeSince).toBe(true);
    expect(cols[0][2].beforeSince).toBe(false);
    expect(cols[1][2].future).toBe(false);
    expect(cols[1][3].future).toBe(true);
  });
  it("sums minutes per week, oldest first, dropping older sessions", () => {
    const weeks = weeklyMinutes([session(at(6, 7), 99), session(at(6, 8), 10), session(at(6, 14), 5), session(at(6, 15), 7)], 2, NOW);
    expect(weeks.map((w) => w.minutes)).toEqual([15, 7]);
    expect(dayKey(weeks[0].start)).toBe("2026-06-08");
  });
  it("counts current and best streaks", () => {
    const byDay = new Map([["2026-06-01", 1], ["2026-06-02", 1], ["2026-06-03", 1], ["2026-06-15", 1], ["2026-06-16", 1]]);
    expect(streaks(byDay, NOW)).toEqual({ current: 2, best: 3 }); // today not played yet
    expect(streaks(byDay, at(6, 18))).toEqual({ current: 0, best: 3 });
    expect(streaks(new Map(), NOW)).toEqual({ current: 0, best: 0 });
  });
  it("finds the longest session", () => {
    const long = session(at(6, 2), 90);
    expect(longestSession([session(at(6, 1), 10), long])).toBe(long);
    expect(longestSession([])).toBeUndefined();
  });
  it("maps minutes to intensity levels", () => {
    expect([0, 1, 29, 30, 59, 60, 119, 120].map(level)).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
  });
});
