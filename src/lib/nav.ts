import { useEffect, useRef } from "react";
import type { NavAction } from "../types";

const KEYMAP: Record<string, NavAction> = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
  Enter: "ok", Escape: "back", Backspace: "back", q: "prevTab", e: "nextTab",
  Q: "prevTab", E: "nextTab", f: "menu", F: "menu", "/": "search",
  m: "sound", M: "sound", "й": "prevTab", "у": "nextTab", "а": "menu", "ь": "sound",
  s: "settings", S: "settings", "ы": "settings", "Ы": "settings", "Й": "prevTab", "У": "nextTab", "А": "menu", "Ь": "sound",
  c: "collect", C: "collect", "с": "collect", "С": "collect",
  "[": "prevFilter", "]": "nextFilter", "х": "prevFilter", "ъ": "nextFilter", "Х": "prevFilter", "Ъ": "nextFilter",
  Delete: "remove",
  r: "random", R: "random", "к": "random", "К": "random",
};

// Standard gamepad mapping: A, B, X, Y, LB, RB, LT, RT, Back, Start, stick clicks, d-pad
const BUTTONS: Record<number, NavAction> = {
  0: "ok", 1: "back", 2: "sound", 3: "collect", 4: "prevTab", 5: "nextTab", 6: "prevFilter", 7: "nextFilter",
  8: "search", 9: "settings", 10: "random", 11: "random",
  12: "up", 13: "down", 14: "left", 15: "right",
};

/**
 * Unified keyboard + gamepad input. Typing inside inputs is left alone
 * except for Escape / arrows up-down.
 */
export function useNav(handler: (a: NavAction) => void) {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.tagName === "INPUT";
      if (typing && !["Escape", "ArrowDown", "ArrowUp", "Enter"].includes(e.key)) return;
      const a = KEYMAP[e.key];
      if (!a) return;
      // OS key-repeat can arrive faster than the shelf animation can settle.
      // Keep the first press immediate, then cap held directional input at a
      // predictable cadence so updates do not queue up behind one another.
      if (e.repeat && ["left", "right", "up", "down"].includes(a)) {
        const now = performance.now();
        const last = repeatAt.get(a) ?? 0;
        if (now - last < 88) return;
        repeatAt.set(a, now);
      } else if (["left", "right", "up", "down"].includes(a)) {
        repeatAt.set(a, performance.now());
      }
      if (typing && a === "back") (e.target as HTMLElement).blur();
      e.preventDefault();
      ref.current(a);
    };
    const repeatAt = new Map<NavAction, number>();
    window.addEventListener("keydown", onKey);

    // Gamepad polling with key-repeat for held directions. Do not keep a
    // 60fps RAF alive on keyboard-only systems; Omarchy laptops are commonly
    // battery-powered and most sessions have no gamepad connected.
    let raf = 0;
    const held = new Map<NavAction, number>();
    const padsConnected = () => (navigator.getGamepads?.() ?? []).some(Boolean);
    const stopPolling = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      held.clear();
    };
    const startPolling = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const tick = (t: number) => {
      const pads = navigator.getGamepads?.() ?? [];
      if (!pads.some(Boolean)) {
        stopPolling();
        return;
      }
      const active = new Set<NavAction>();
      for (const p of pads) {
        if (!p) continue;
        p.buttons.forEach((b, i) => { if (b.pressed && BUTTONS[i]) active.add(BUTTONS[i]); });
        const [x = 0, y = 0] = p.axes;
        if (x < -0.55) active.add("left");
        if (x > 0.55) active.add("right");
        if (y < -0.55) active.add("up");
        if (y > 0.55) active.add("down");
      }
      for (const a of active) {
        const since = held.get(a);
        if (since === undefined) { held.set(a, t); ref.current(a); }
        else if (["left", "right", "up", "down"].includes(a) && t - since > 380) {
          held.set(a, t - 380 + 110); ref.current(a);
        }
      }
      for (const a of [...held.keys()]) if (!active.has(a)) held.delete(a);
      raf = requestAnimationFrame(tick);
    };
    const onGamepadConnected = () => startPolling();
    const onGamepadDisconnected = () => { if (!padsConnected()) stopPolling(); };
    window.addEventListener("gamepadconnected", onGamepadConnected);
    window.addEventListener("gamepaddisconnected", onGamepadDisconnected);
    if (padsConnected()) startPolling();
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("gamepadconnected", onGamepadConnected);
      window.removeEventListener("gamepaddisconnected", onGamepadDisconnected);
      stopPolling();
    };
  }, []);
}
