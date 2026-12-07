import { useEffect, useState } from "react";

/** How long an armed action waits for its second press. */
export const ARM_MS = 3500;

/**
 * One press of an action. `armed` is the key already waiting, `confirm` says
 * whether this action needs a second press at all. Pressing anything else disarms.
 */
export function pressArm(armed: string | null, key: string, confirm: boolean): { armed: string | null; run: boolean } {
  if (!confirm || armed === key) return { armed: null, run: true };
  return { armed: key, run: false };
}

/**
 * Makes actions with a `confirm` text wait for a second press. The arm wears off
 * after ARM_MS and when the focus (`focusKey`) or the game (`appid`) changes.
 */
export function useArming<A extends { id: string; confirm?: string; run: () => void }>(
  list: A[], appid: number | undefined, focusKey: string,
): { actions: A[]; armed: string | null } {
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => { setArmed(null); }, [appid, focusKey]);
  useEffect(() => {
    if (!armed) return;
    const h = window.setTimeout(() => setArmed(null), ARM_MS);
    return () => clearTimeout(h);
  }, [armed]);
  // the game is part of the key, so another game never inherits the arm
  const keyOf = (id: string) => `${appid}:${id}`;
  const actions = list.map((a) => ({
    ...a,
    run: (): void => {
      const next = pressArm(armed, keyOf(a.id), !!a.confirm);
      setArmed(next.armed);
      if (next.run) a.run();
    },
  }));
  return { actions, armed: list.find((a) => keyOf(a.id) === armed)?.id ?? null };
}
