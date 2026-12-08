import type { Game } from "../types";

/** Which games "What should I play?" picks from. */
export type PickPool = "any" | "unplayed" | "short" | "forgotten";
export const PICK_POOLS: PickPool[] = ["any", "unplayed", "short", "forgotten"];

const SHORT_MINUTES = 120;
const FORGOTTEN_DAYS = 120;

/** Installed but never launched. */
const unplayed = (g: Game) => g.installed && g.playtimeMinutes === 0;
/** Started, but under two hours in. */
const short = (g: Game) => g.playtimeMinutes > 0 && g.playtimeMinutes < SHORT_MINUTES;
/** Played before, not touched for 120+ days. */
const forgotten = (g: Game, now: number) => g.lastPlayed > 0 && now - g.lastPlayed > FORGOTTEN_DAYS * 86400;

export function poolGames(games: Game[], pool: PickPool, hidden: Set<number>, now = Date.now() / 1000): Game[] {
  const visible = games.filter((g) => !hidden.has(g.appid));
  const test: (g: Game) => boolean =
    pool === "unplayed" ? unplayed
      : pool === "short" ? short
        : pool === "forgotten" ? (g) => forgotten(g, now)
          : (g) => unplayed(g) || short(g) || forgotten(g, now);
  return visible.filter(test);
}

function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const SPIN_LENGTH = 14;

/**
 * Picks a game and builds a short roulette route. The target is placed at a
 * random position in the route, rather than always being the final card.
 * Returns null when there is nothing to pick from at all.
 */
export function buildSpin(games: Game[], pool: PickPool, hidden: Set<number>, origin?: Game): { pick: Game; row: Game[]; targetIndex: number } | null {
  let candidates = poolGames(games, pool, hidden);
  const visible = games.filter((g) => !hidden.has(g.appid));
  if (candidates.length === 0) candidates = visible;
  if (candidates.length === 0) return null;
  const start = origin && visible.some((g) => g.appid === origin.appid) ? origin : visible[0];
  const pickPool = candidates.filter((g) => g.appid !== start.appid);
  const pick = (pickPool.length ? pickPool : candidates)[Math.floor(Math.random() * (pickPool.length || candidates.length))];
  const decoys = shuffle(visible.filter((g) => g.appid !== start.appid && g.appid !== pick.appid));
  const routeLength = Math.min(SPIN_LENGTH, decoys.length + 2);
  if (routeLength < 2) return { pick, row: [pick], targetIndex: 0 };
  const targetIndex = Math.min(routeLength - 1, 5 + Math.floor(Math.random() * 6));
  const row: Game[] = [start];
  for (let i = 1; i < routeLength; i++) row.push(i === targetIndex ? pick : decoys.shift()!);
  return { pick, row, targetIndex };
}

/**
 * Delays between steps of the spin: quick at first, then slowing down
 * (ease-out), about 2.6 s in total.
 */
export function spinDelays(steps: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < steps; i++) {
    const t = steps > 1 ? i / (steps - 1) : 1;
    out.push(55 + 430 * t * t * t);
  }
  return out;
}

// demo mode (trailers) always animates, whatever the system setting
let forceMotion = false;
export const setForceMotion = (v: boolean) => {
  forceMotion = v;
  document.documentElement.classList.toggle("force-motion", v);
};

export const prefersReducedMotion = () =>
  !forceMotion && typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
