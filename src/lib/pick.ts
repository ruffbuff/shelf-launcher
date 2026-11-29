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

const SPIN_LENGTH = 16;

/**
 * Picks a game and builds the row the shelf spins through: covers to pass on the
 * way, ending with the pick. An empty pool falls back to every visible game.
 * Returns null when there is nothing to pick from at all.
 */
export function buildSpin(games: Game[], pool: PickPool, hidden: Set<number>): { pick: Game; row: Game[] } | null {
  let candidates = poolGames(games, pool, hidden);
  const visible = games.filter((g) => !hidden.has(g.appid));
  if (candidates.length === 0) candidates = visible;
  if (candidates.length === 0) return null;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  // pass covers from the same pool first, topped up from the rest of the library
  const others = shuffle(candidates.filter((g) => g !== pick));
  const extra = shuffle(visible.filter((g) => g !== pick && !others.includes(g)));
  const passing = [...others, ...extra].slice(0, SPIN_LENGTH - 1);
  return { pick, row: [...passing, pick] };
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
