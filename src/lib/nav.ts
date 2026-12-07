import { useEffect, useRef } from "react";
import type { NavAction } from "../types";

const KEYMAP: Record<string, NavAction> = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
  Enter: "ok", Escape: "back", Backspace: "back", "/": "search",
  "[": "prevFilter", "]": "nextFilter",
  Delete: "remove",
};

// Ctrl shortcuts go by physical key, so any keyboard layout works
const CTRL_KEYMAP: Record<string, NavAction> = {
  KeyQ: "prevTab", KeyE: "nextTab", KeyF: "menu", KeyM: "sound",
  KeyS: "settings", KeyC: "collect", KeyR: "random",
};
// the WebView's own find / reload / save, blocked inside inputs too
const BROWSER_KEYS = ["KeyF", "KeyR", "KeyS"];

// Standard gamepad mapping: A, B, X, Y, LB, RB, LT, RT, Back, Start, stick clicks, d-pad
const BUTTONS: Record<number, NavAction> = {
  0: "ok", 1: "back", 2: "sound", 3: "collect", 4: "prevTab", 5: "nextTab", 6: "prevFilter", 7: "nextFilter",
  8: "search", 9: "settings", 10: "random", 11: "random",
  12: "up", 13: "down", 14: "left", 15: "right",
};

/**
 * Unified keyboard + gamepad input. Typing inside inputs is left alone
 * except for Escape / Enter / arrows up-down. A letter or digit typed anywhere
 * else goes to `onType`.
 */
export function useNav(handler: (a: NavAction) => void, onType?: (char: string) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  const typeRef = useRef(onType);
  typeRef.current = onType;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.tagName === "INPUT";
      // AltGr arrives as Ctrl+Alt and types a character: not a shortcut
      const shortcut = e.ctrlKey && !e.altKey && !e.metaKey ? CTRL_KEYMAP[e.code] : undefined;
      if (typing) {
        if (shortcut) {
          if (BROWSER_KEYS.includes(e.code)) e.preventDefault();
          return;
        }
        if (!["Escape", "ArrowDown", "ArrowUp", "Enter"].includes(e.key)) return;
      }
      const a = shortcut ?? KEYMAP[e.key];
      if (!a) {
        if (typeRef.current && !e.ctrlKey && !e.altKey && !e.metaKey && /^[\p{L}\p{N}]$/u.test(e.key)) {
          e.preventDefault();
          typeRef.current(e.key);
        }
        return;
      }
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
      // a held Enter is one press: it must not answer its own "press again"
      if (e.repeat && a === "ok") return;
      ref.current(a);
    };
    const repeatAt = new Map<NavAction, number>();
    window.addEventListener("keydown", onKey);

    // gamepad polling with key-repeat for held directions
    let raf = 0;
    const held = new Map<NavAction, number>();
    // the loop runs only while a pad is connected: an idle frame allocates nothing
    const tick = (t: number) => {
      raf = 0;
      const pads = navigator.getGamepads?.() ?? [];
      const active = new Set<NavAction>();
      let connected = false;
      for (const p of pads) {
        if (!p) continue;
        connected = true;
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
      if (connected && !raf) raf = requestAnimationFrame(tick);
    };
    const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };
    window.addEventListener("gamepadconnected", wake);
    // one look at start, for a pad that is already connected
    wake();
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("gamepadconnected", wake);
      cancelAnimationFrame(raf);
    };
  }, []);
}
