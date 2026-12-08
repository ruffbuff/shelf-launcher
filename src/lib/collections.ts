import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Collection, SteamCollection } from "../types";

/** Id of Steam's built-in "Hidden" collection; its games are left out everywhere but its own filter. */
export const HIDDEN_ID = "steam:hidden";

const valid = (c: unknown): c is Collection =>
  !!c && typeof c === "object" &&
  typeof (c as Collection).id === "string" &&
  typeof (c as Collection).name === "string" &&
  Array.isArray((c as Collection).apps);

/**
 * Shelf's own collections (kept in shelf-data/collections.json) merged with the
 * static collections of the Steam client, which are shown but never written.
 */
export function useCollections(steam: SteamCollection[] | undefined) {
  const [local, setLocal] = useState<Collection[] | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    invoke<string>("load_collections")
      .then((s) => {
        const v: unknown = JSON.parse(s);
        setLocal(Array.isArray(v) ? v.filter(valid).map(({ id, name, apps }) => ({ id, name, apps })) : []);
      })
      .catch(() => setLocal([]));
  }, []);

  useEffect(() => {
    if (local === null) return;
    // the first value is what was just read from disk; don't write it back
    if (!loaded.current) { loaded.current = true; return; }
    invoke("save_collections", { json: JSON.stringify(local, null, 2) }).catch((e) => console.error("save collections", e));
  }, [local]);

  const create = useCallback((name: string, appid?: number) => {
    const id = `c${Date.now().toString(36)}`;
    setLocal((l) => [...(l ?? []), { id, name: name.trim(), apps: appid != null ? [appid] : [] }]);
    return id;
  }, []);

  const toggle = useCallback((id: string, appid: number) => {
    setLocal((l) => (l ?? []).map((c) =>
      c.id !== id ? c : { ...c, apps: c.apps.includes(appid) ? c.apps.filter((a) => a !== appid) : [...c.apps, appid] },
    ));
  }, []);

  const remove = useCallback((id: string) => setLocal((l) => (l ?? []).filter((c) => c.id !== id)), []);

  const { all, hidden } = useMemo(() => {
    const fromSteam: Collection[] = (steam ?? [])
      .filter((c) => c.apps.length > 0)
      .map((c) => ({ id: `steam:${c.id}`, name: c.name, apps: c.apps, steam: true }));
    const hiddenCol = fromSteam.find((c) => c.id === HIDDEN_ID);
    const mine = [...(local ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    return {
      // own first, then Steam's; Steam's hidden list goes last
      all: [...mine, ...fromSteam.filter((c) => c !== hiddenCol), ...(hiddenCol ? [hiddenCol] : [])],
      hidden: new Set(hiddenCol?.apps ?? []),
    };
  }, [steam, local]);

  return { all, hidden, create, toggle, remove };
}

export type Collections = ReturnType<typeof useCollections>;
