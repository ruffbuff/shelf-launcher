import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gamesCount, hoursShort, lastPlayed, num, playtime, releaseYear, shortDate, size } from "./format";

// the default locale is English
const ts = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime() / 1000;

beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 5, 17, 12) }));
afterEach(() => vi.useRealTimers());

describe("format", () => {
  it("formats playtime", () => {
    expect(playtime(0)).toBe("Not played yet");
    expect(playtime(59)).toBe("59 min");
    expect(playtime(90)).toBe("1.5 h");
    expect(playtime(6012)).toBe("100 h");
    expect(hoursShort(0)).toBe("0 min");
    expect(hoursShort(90)).toBe("2 h");
  });
  it("formats the last played date", () => {
    expect(lastPlayed(0)).toBe("Never");
    expect(lastPlayed(ts(2026, 6, 17))).toBe("Today");
    expect(lastPlayed(ts(2026, 6, 16))).toBe("Yesterday");
    expect(lastPlayed(ts(2026, 6, 11))).toBe("6 days ago");
    expect(lastPlayed(ts(2026, 6, 10))).toBe("June 10");
    expect(lastPlayed(ts(2025, 1, 2))).toBe("January 2, 2025");
  });
  it("formats the release year", () => {
    expect(releaseYear(0)).toBeNull();
    expect(releaseYear(ts(2020, 5, 5))).toBe("2020");
  });
  it("formats sizes", () => {
    expect(size(0)).toBe("—");
    expect(size(500 * 1024 ** 2)).toBe("500 MB");
    expect(size(1.25 * 1024 ** 3)).toBe("1.3 GB");
    expect(size(12.4 * 1024 ** 3)).toBe("12 GB");
  });
  it("formats counts and numbers", () => {
    expect(gamesCount(1)).toBe("1 game");
    expect(gamesCount(1200)).toBe("1,200 games");
    expect(num(1234567)).toBe("1,234,567");
  });
  it("shows the year of a short date only when it differs", () => {
    expect(shortDate(new Date(2026, 10, 24))).toBe("Nov 24");
    expect(shortDate(new Date(2025, 10, 24))).toBe("Nov 24, 2025");
    expect(shortDate(new Date(2026, 10, 24), true)).toBe("Tue, Nov 24");
  });
});
