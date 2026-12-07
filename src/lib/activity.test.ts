import { afterEach, describe, expect, it, vi } from "vitest";
import { useAppActive } from "./activity";

// No DOM or renderer: effects run at once, document and window are plain fakes.
const react = vi.hoisted(() => ({ setState: vi.fn(), cleanups: [] as (() => void)[] }));
vi.mock("react", () => ({
  useState: (init: () => unknown) => [init(), react.setState],
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (cleanup) react.cleanups.push(cleanup);
  },
}));

function setup(hidden: boolean, focused: boolean) {
  const toggle = vi.fn();
  const doc = Object.assign(new EventTarget(), {
    hidden,
    hasFocus: () => focused,
    documentElement: { classList: { toggle } },
  });
  const win = new EventTarget();
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  return { doc, win, toggle };
}

afterEach(() => {
  react.cleanups.length = 0;
  react.setState.mockClear();
  vi.unstubAllGlobals();
});

describe("useAppActive", () => {
  it("is active only when visible and focused, and marks the root otherwise", () => {
    for (const [hidden, focused, active] of [[false, true, true], [true, true, false], [false, false, false]]) {
      const { toggle } = setup(hidden, focused);
      expect(useAppActive()).toBe(active);
      expect(toggle).toHaveBeenCalledWith("is-idle", !active);
    }
  });
  it("follows visibility and focus events until unmounted", () => {
    const { doc, win } = setup(false, true);
    useAppActive();
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("blur"));
    win.dispatchEvent(new Event("focus"));
    expect(react.setState.mock.calls).toEqual([[false], [false], [false]]);
    react.cleanups.forEach((c) => c());
    win.dispatchEvent(new Event("focus"));
    expect(react.setState).toHaveBeenCalledTimes(3);
  });
});
