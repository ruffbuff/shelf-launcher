import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNav } from "./nav";

// The maps are private, so they are checked through the hook: no DOM or renderer,
// the effect runs at once and window / navigator are plain fakes.
const react = vi.hoisted(() => ({ cleanup: undefined as void | (() => void) }));
vi.mock("react", () => ({
  useRef: (current: unknown) => ({ current }),
  useEffect: (effect: () => void | (() => void)) => { react.cleanup = effect(); },
}));

let win: EventTarget;
let frame: (t: number) => void;
let pads: unknown[];
const handler = vi.fn();

const typed = vi.fn();

function press(key: string, tagName = "DIV", mods: { code?: string; ctrlKey?: boolean; altKey?: boolean } = {}) {
  const e = Object.assign(new Event("keydown", { cancelable: true }), { key, repeat: false, ...mods });
  Object.defineProperty(e, "target", { value: { tagName, blur: vi.fn() } });
  win.dispatchEvent(e);
  return e;
}

beforeEach(() => {
  win = new EventTarget();
  pads = [];
  vi.stubGlobal("window", win);
  vi.stubGlobal("navigator", { getGamepads: () => pads });
  vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => { frame = cb; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  useNav(handler, typed);
});
afterEach(() => {
  react.cleanup?.();
  handler.mockClear();
  typed.mockClear();
  vi.unstubAllGlobals();
});

describe("keyboard map", () => {
  const map: Record<string, string[]> = {
    left: ["ArrowLeft"], right: ["ArrowRight"], up: ["ArrowUp"], down: ["ArrowDown"],
    ok: ["Enter"], back: ["Escape", "Backspace"], search: ["/"], remove: ["Delete"],
    prevFilter: ["["], nextFilter: ["]"],
  };
  it.each(Object.entries(map))("maps keys to %s", (action, keys) => {
    for (const key of keys) {
      handler.mockClear();
      expect(press(key).defaultPrevented).toBe(true);
      expect(handler.mock.calls).toEqual([[action]]);
    }
  });
  it.each([
    ["KeyQ", "prevTab"], ["KeyE", "nextTab"], ["KeyF", "menu"], ["KeyM", "sound"],
    ["KeyS", "settings"], ["KeyC", "collect"], ["KeyR", "random"],
  ])("maps Ctrl+%s to %s in any layout", (code, action) => {
    expect(press("й", "DIV", { code, ctrlKey: true }).defaultPrevented).toBe(true);
    expect(handler.mock.calls).toEqual([[action]]);
    expect(typed).not.toHaveBeenCalled();
  });
  it("sends letters and digits to onType", () => {
    const keys = ["q", "E", "f", "m", "s", "c", "r", "й", "х", "ъ", "7"];
    for (const key of keys) expect(press(key).defaultPrevented).toBe(true);
    expect(typed.mock.calls.flat()).toEqual(keys);
    expect(handler).not.toHaveBeenCalled();
  });
  it("ignores other keys and modified characters", () => {
    for (const key of [" ", "-", "Shift", "F5"]) expect(press(key).defaultPrevented).toBe(false);
    expect(press("z", "DIV", { code: "KeyZ", ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press("q", "DIV", { code: "KeyQ", altKey: true }).defaultPrevented).toBe(false);
    expect(handler).not.toHaveBeenCalled();
    expect(typed).not.toHaveBeenCalled();
  });
  it("leaves typing in inputs alone, except Escape, Enter and up/down", () => {
    for (const key of ["q", "Backspace", "ArrowLeft"]) press(key, "INPUT");
    expect(press("c", "INPUT", { code: "KeyC", ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press("r", "INPUT", { code: "KeyR", ctrlKey: true }).defaultPrevented).toBe(true);
    expect(handler).not.toHaveBeenCalled();
    expect(typed).not.toHaveBeenCalled();
    for (const key of ["Escape", "Enter", "ArrowUp", "ArrowDown"]) press(key, "INPUT");
    expect(handler.mock.calls.flat()).toEqual(["back", "ok", "up", "down"]);
  });
});

describe("gamepad button map", () => {
  const buttons = [
    "ok", "back", "sound", "collect", "prevTab", "nextTab", "prevFilter", "nextFilter",
    "search", "settings", "random", "random", "up", "down", "left", "right",
  ];
  it.each(buttons.map((action, i) => [i, action] as const))("maps button %i to %s", (index, action) => {
    pads = [{ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === index })), axes: [0, 0] }];
    frame(0);
    expect(handler.mock.calls).toEqual([[action]]);
  });
  it("ignores unmapped buttons", () => {
    pads = [{ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 16 })), axes: [0, 0] }];
    frame(0);
    expect(handler).not.toHaveBeenCalled();
  });
});
