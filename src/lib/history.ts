import type { Session } from "../types";

const DAY_MS = 86400000;

/** Local calendar day, "YYYY-MM-DD". Sessions count toward the day they started. */
export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Monday of the week that contains `d`. */
const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));

export function minutesByDay(sessions: Session[], appid?: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sessions) {
    if (appid != null && s.appid !== appid) continue;
    const k = dayKey(new Date(s.start * 1000));
    out.set(k, (out.get(k) ?? 0) + s.minutes);
  }
  return out;
}

export interface DayCell {
  key: string;
  date: Date;
  minutes: number;
  /** Before history started: no data, rather than "didn't play". */
  beforeSince: boolean;
  future: boolean;
}

/** Calendar columns (weeks, Monday first) ending with the current week. */
export function calendar(byDay: Map<string, number>, weeks: number, since: number, now = new Date()): DayCell[][] {
  const first = addDays(startOfWeek(now), -7 * (weeks - 1));
  const sinceDay = startOfDay(new Date(since * 1000)).getTime();
  const today = startOfDay(now).getTime();
  const cols: DayCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: DayCell[] = [];
    for (let d = 0; d < 7; d++) {
      const date = addDays(first, w * 7 + d);
      const key = dayKey(date);
      col.push({
        key, date,
        minutes: byDay.get(key) ?? 0,
        beforeSince: date.getTime() < sinceDay,
        future: date.getTime() > today,
      });
    }
    cols.push(col);
  }
  return cols;
}

/** Minutes per week for the last `weeks` weeks, oldest first. */
export function weeklyMinutes(sessions: Session[], weeks: number, now = new Date()): { start: Date; minutes: number }[] {
  const thisWeek = startOfWeek(now);
  const out = Array.from({ length: weeks }, (_, i) => ({ start: addDays(thisWeek, -7 * (weeks - 1 - i)), minutes: 0 }));
  const firstMs = out[0].start.getTime();
  for (const s of sessions) {
    const ms = s.start * 1000;
    if (ms < firstMs) continue;
    const i = Math.floor((startOfWeek(new Date(ms)).getTime() - firstMs) / (7 * DAY_MS) + 0.5);
    if (i >= 0 && i < weeks) out[i].minutes += s.minutes;
  }
  return out;
}

/** Current streak (ending today or yesterday) and the best one, in days. */
export function streaks(byDay: Map<string, number>, now = new Date()): { current: number; best: number } {
  const days = [...byDay.entries()].filter(([, m]) => m > 0).map(([k]) => k).sort();
  let best = 0, run = 0, prev: Date | null = null;
  for (const k of days) {
    const [y, m, d] = k.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    run = prev && Math.round((date.getTime() - prev.getTime()) / DAY_MS) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = date;
  }
  let current = 0;
  let day = startOfDay(now);
  if (!byDay.get(dayKey(day))) day = addDays(day, -1); // today not played yet doesn't break it
  while (byDay.get(dayKey(day))) { current++; day = addDays(day, -1); }
  return { current, best };
}

export const longestSession = (sessions: Session[]) =>
  sessions.reduce<Session | undefined>((a, s) => (!a || s.minutes > a.minutes ? s : a), undefined);

/** Intensity step 0-4 for a day's minutes: one hue, light to strong. */
export function level(minutes: number): number {
  if (minutes <= 0) return 0;
  if (minutes < 30) return 1;
  if (minutes < 60) return 2;
  if (minutes < 120) return 3;
  return 4;
}
