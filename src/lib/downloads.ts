import { useCallback, useEffect, useRef, useState } from "react";
import type { Download } from "../types";
import { getDownloads } from "./steam";

export interface DownloadInfo extends Download {
  /** Bytes per second, smoothed; 0 while unknown. */
  speed: number;
}

function sameDownloads(a: Map<number, DownloadInfo>, b: Map<number, DownloadInfo>) {
  if (a.size !== b.size) return false;
  for (const [id, next] of b) {
    const prev = a.get(id);
    if (!prev || prev.state !== next.state || prev.done !== next.done || prev.total !== next.total || prev.speed !== next.speed) return false;
  }
  return true;
}

const FAST = 1500; // something is downloading, or an install/uninstall was just asked for
const SLOW = 15000;
const WATCH_MS = 120000;

/**
 * Follows Steam's downloads by polling the app manifests (cheap, no full
 * library read). When the set of installed games changes, `onInstalledChange`
 * runs so the library can be reloaded. Polls only while the window is active.
 */
export function useDownloads(active: boolean, onInstalledChange: () => void) {
  const [list, setList] = useState<Map<number, DownloadInfo>>(new Map());
  const watchUntil = useRef(0);
  const lastInstalled = useRef<string | null>(null);
  const samples = useRef(new Map<number, { done: number; t: number; speed: number }>());
  const timer = useRef<number | undefined>(undefined);
  const changed = useRef(onInstalledChange);
  changed.current = onInstalledChange;
  const busy = useRef(false);
  const listRef = useRef(list);
  listRef.current = list;
  // restarts the poll loop right away; set while the loop runs
  const kick = useRef<(() => void) | null>(null);

  const poll = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const d = await getDownloads();
      const now = performance.now();
      const next = new Map<number, DownloadInfo>();
      for (const x of d.active) {
        const prev = samples.current.get(x.appid);
        let speed = prev?.speed ?? 0;
        if (prev && x.done > prev.done && now > prev.t) {
          const inst = ((x.done - prev.done) * 1000) / (now - prev.t);
          speed = prev.speed ? prev.speed * 0.6 + inst * 0.4 : inst;
        }
        if (x.state !== "downloading") speed = 0;
        if (!prev || x.done !== prev.done) samples.current.set(x.appid, { done: x.done, t: now, speed });
        next.set(x.appid, { ...x, speed });
      }
      for (const id of [...samples.current.keys()]) if (!next.has(id)) samples.current.delete(id);
      setList((prev) => sameDownloads(prev, next) ? prev : next);
      const key = d.installed.join(",");
      if (lastInstalled.current !== null && lastInstalled.current !== key) changed.current();
      lastInstalled.current = key;
    } catch {
      // Steam folder unreadable for a moment; try again next tick
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    let gen = 0; // a kick starts a new generation; older iterations stop rescheduling
    const loop = async () => {
      const mine = ++gen;
      await poll();
      if (stop || mine !== gen) return;
      const fast = performance.now() < watchUntil.current || listRef.current.size > 0;
      timer.current = window.setTimeout(loop, fast ? FAST : SLOW);
    };
    kick.current = () => { clearTimeout(timer.current); void loop(); };
    void loop();
    return () => { stop = true; kick.current = null; clearTimeout(timer.current); };
  }, [active, poll]);

  /** Poll fast for a while, e.g. right after Install or Uninstall was pressed. */
  const watch = useCallback(() => {
    watchUntil.current = performance.now() + WATCH_MS;
    kick.current?.();
  }, []);

  return { downloads: list, watch };
}

export const progress = (d: Download) => (d.total > 0 ? Math.min(1, d.done / d.total) : 0);
