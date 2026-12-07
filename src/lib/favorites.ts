import { useCallback, useEffect, useState } from "react";
import { getItem, setItem } from "./store";

const KEY = "shelf.favorites";

export function useFavorites() {
  const [favs, setFavs] = useState<Set<number>>(() => {
    try { return new Set(JSON.parse(getItem(KEY) || "[]")); } catch { return new Set(); }
  });
  useEffect(() => { setItem(KEY, JSON.stringify([...favs])); }, [favs]);
  const toggle = useCallback((id: number) => {
    setFavs((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }, []);
  return { favs, toggle };
}
