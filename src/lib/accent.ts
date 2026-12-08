import { useEffect } from "react";
import type { Game } from "../types";
import { artSources } from "./steam";
import { cachedMediaHit } from "./media-cache";

const memo = new Map<number, string | null>();
const pending = new Map<number, Promise<string | null>>();

async function load(src: string): Promise<HTMLImageElement> {
  const cached = await cachedMediaHit(src);
  return new Promise((res, rej) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = cached ?? src;
  });
}

/** Most vivid mid-bright colour of an image, as "r g b". */
function pick(img: HTMLImageElement): string | null {
  const c = document.createElement("canvas");
  c.width = c.height = 24;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, 24, 24);
  let data: Uint8ClampedArray;
  try { data = ctx.getImageData(0, 0, 24, 24).data; } catch { return null; }
  // bucket by hue, weight by saturation * brightness
  const buckets = new Map<number, { w: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const v = max / 255, s = max ? (max - min) / max : 0;
    if (v < 0.25 || s < 0.25) continue;
    let h = 0;
    if (max !== min) {
      if (max === r) h = ((g - b) / (max - min)) % 6;
      else if (max === g) h = (b - r) / (max - min) + 2;
      else h = (r - g) / (max - min) + 4;
    }
    const key = Math.round(((h * 60 + 360) % 360) / 30);
    const w = s * v;
    const bk = buckets.get(key) ?? { w: 0, r: 0, g: 0, b: 0 };
    bk.w += w; bk.r += r * w; bk.g += g * w; bk.b += b * w;
    buckets.set(key, bk);
  }
  let best: { w: number; r: number; g: number; b: number } | null = null;
  for (const bk of buckets.values()) if (!best || bk.w > best.w) best = bk;
  if (!best || best.w < 2) return null;
  // lift toward a readable, luminous accent on dark backgrounds
  let r = best.r / best.w, g = best.g / best.w, b = best.b / best.w;
  const lift = 200 / Math.max(r, g, b);
  r = Math.min(255, r * lift); g = Math.min(255, g * lift); b = Math.min(255, b * lift);
  return `${Math.round(r)} ${Math.round(g)} ${Math.round(b)}`;
}

async function accentOf(g: Game): Promise<string | null> {
  if (memo.has(g.appid)) return memo.get(g.appid)!;
  const already = pending.get(g.appid);
  if (already) return already;
  const task = (async () => {
    let out: string | null = null;
    for (const kind of ["cover", "header"] as const) {
      for (const src of artSources(g, kind)) {
        try { out = pick(await load(src)); } catch { continue; }
        if (out) break;
      }
      if (out) break;
    }
    memo.set(g.appid, out);
    pending.delete(g.appid);
    return out;
  })();
  pending.set(g.appid, task);
  return task;
}

const DEFAULT = "207 224 255";

/** Tints the UI (focus rings, glows, bars) with the focused game's colour. */
export function useAccent(g?: Game) {
  useEffect(() => {
    let live = true;
    const root = document.documentElement;
    const apply = (c: string) => {
      root.style.setProperty("--accent", c);
      // a registered <color> twin of --accent, so backgrounds can fade between games
      root.style.setProperty("--accent-c", `rgb(${c})`);
    };
    if (!g) { apply(DEFAULT); return; }
    accentOf(g).then((c) => { if (live) apply(c ?? DEFAULT); });
    return () => { live = false; };
  }, [g?.appid]);
}
