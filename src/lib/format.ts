import { currentLocale, translate as t } from "./i18n";

const tag = () => (currentLocale() === "ru" ? "ru-RU" : "en-US");

export function playtime(min: number): string {
  if (min <= 0) return t("fmt.never");
  if (min < 60) return t("fmt.min", { n: min });
  const h = Math.round(min / 6) / 10;
  const v = h >= 100 ? Math.round(h) : h;
  return t("fmt.h", { n: v.toLocaleString(tag()) });
}

export function hoursShort(min: number): string {
  if (min < 60) return t("fmt.min", { n: min });
  return t("fmt.h", { n: Math.round(min / 60).toLocaleString(tag()) });
}

export function lastPlayed(ts: number): string {
  if (!ts) return t("fmt.lastNever");
  const d = new Date(ts * 1000);
  const now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86400000);
  if (diff <= 0) return t("fmt.today");
  if (diff === 1) return t("fmt.yesterday");
  if (diff < 7) return t("fmt.daysAgo", { n: diff });
  return d.toLocaleDateString(tag(), {
    day: "numeric", month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

export function releaseYear(ts: number): string | null {
  return ts > 0 ? String(new Date(ts * 1000).getFullYear()) : null;
}

export function size(bytes: number): string {
  if (!bytes) return "—";
  const gb = bytes / 1024 ** 3;
  return gb >= 1
    ? t("fmt.gb", { n: gb.toLocaleString(tag(), { maximumFractionDigits: gb >= 10 ? 0 : 1 }) })
    : t("fmt.mb", { n: Math.round(bytes / 1024 ** 2) });
}

export function gamesCount(n: number) {
  return t("fmt.games", { n });
}

export const num = (n: number) => n.toLocaleString(tag());

/** "Nov 24" or "Mon, Nov 24"; the year only when it isn't this year. */
export function shortDate(d: Date, weekday = false): string {
  return d.toLocaleDateString(tag(), {
    weekday: weekday ? "short" : undefined,
    day: "numeric",
    month: "short",
    year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
}
