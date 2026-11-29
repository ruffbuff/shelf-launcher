import { useEffect, useState } from "react";

/**
 * True while the window is visible and focused. When it is not (minimised,
 * covered by a game, alt-tabbed), the root gets `is-idle`, which pauses every
 * CSS animation, and video players stop.
 */
export function useAppActive(): boolean {
  const [active, setActive] = useState(() => !document.hidden && document.hasFocus());
  useEffect(() => {
    const update = () => setActive(!document.hidden && document.hasFocus());
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("is-idle", !active);
  }, [active]);
  return active;
}
