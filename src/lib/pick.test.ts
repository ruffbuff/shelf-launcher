import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game } from "../types";
import { buildSpin, poolGames, spinDelays } from "./pick";

const NOW = 1_000_000_000;
const DAY = 86400;
const game = (appid: number, over: Partial<Game> = {}) =>
  ({ appid, installed: true, playtimeMinutes: 0, lastPlayed: 0, ...over }) as Game;

const games = [
  game(1),
  game(2, { installed: false }),
  game(3, { playtimeMinutes: 119, lastPlayed: NOW - DAY }),
  game(4, { playtimeMinutes: 120, lastPlayed: NOW - 121 * DAY }),
  game(5, { playtimeMinutes: 500, lastPlayed: NOW - 120 * DAY }),
];
const ids = (list: Game[]) => list.map((g) => g.appid);

afterEach(() => vi.restoreAllMocks());

describe("poolGames", () => {
  it("filters by pool", () => {
    expect(ids(poolGames(games, "unplayed", new Set(), NOW))).toEqual([1]);
    expect(ids(poolGames(games, "short", new Set(), NOW))).toEqual([3]);
    expect(ids(poolGames(games, "forgotten", new Set(), NOW))).toEqual([4]);
    expect(ids(poolGames(games, "any", new Set(), NOW))).toEqual([1, 3, 4]);
  });
  it("leaves out hidden games", () => {
    expect(ids(poolGames(games, "any", new Set([1, 4]), NOW))).toEqual([3]);
  });
});

describe("buildSpin", () => {
  const many = Array.from({ length: 30 }, (_, i) => game(i + 1));

  it("returns null when nothing is visible", () => {
    expect(buildSpin([], "any", new Set())).toBeNull();
    expect(buildSpin([game(1)], "any", new Set([1]))).toBeNull();
  });
  it("repeats the only game as start and target", () => {
    const only = game(1);
    expect(buildSpin([only], "any", new Set())).toEqual({ pick: only, row: [only, only], targetIndex: 1 });
  });
  it("builds a route from the origin to the pick without repeats", () => {
    for (const r of [0, 0.5, 0.999]) {
      vi.spyOn(Math, "random").mockReturnValue(r);
      const spin = buildSpin(many, "unplayed", new Set(), many[7])!;
      expect(spin.row).toHaveLength(14);
      expect(spin.row[0]).toBe(many[7]);
      expect(spin.pick).not.toBe(many[7]);
      expect(spin.row[spin.targetIndex]).toBe(spin.pick);
      expect(new Set(ids(spin.row)).size).toBe(14);
    }
  });
  it("falls back to all visible games when the pool is empty", () => {
    const played = [game(1, { playtimeMinutes: 500 }), game(2, { playtimeMinutes: 500 })];
    expect(buildSpin(played, "unplayed", new Set())!.pick.appid).toBe(2);
  });
});

describe("spinDelays", () => {
  it("slows down from 55 ms to 485 ms", () => {
    const d = spinDelays(10);
    expect(d).toHaveLength(10);
    expect(d[0]).toBe(55);
    expect(d[9]).toBe(485);
    expect([...d].sort((a, b) => a - b)).toEqual(d);
    expect(spinDelays(1)).toEqual([485]);
    expect(spinDelays(0)).toEqual([]);
  });
});
