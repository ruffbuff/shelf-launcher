import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { PICK_POOLS, type PickPool } from "./pick";
import { UI_SOUND_LEVELS, type UiSoundLevel } from "./sound";
import { getItem, setItem } from "./store";

interface Settings {
  trailers: boolean;
  setTrailers: (v: boolean) => void;
  muted: boolean;
  setMuted: (v: boolean | ((m: boolean) => boolean)) => void;
  /** What the Home shelf shows: "recent" or a collection id. */
  homeShelf: string;
  setHomeShelf: (v: string) => void;
  /** Pool for "What should I play?". */
  pickPool: PickPool;
  setPickPool: (v: PickPool) => void;
  /** Interface sounds: off or a volume. */
  uiSound: UiSoundLevel;
  setUiSound: (v: UiSoundLevel) => void;
  /** Minimize Shelf once a game starts. */
  minimizeOnLaunch: boolean;
  setMinimizeOnLaunch: (v: boolean) => void;
  /** Add games found in the game folders. */
  findGames: boolean;
  setFindGames: (v: boolean) => void;
}

const Ctx = createContext<Settings>({
  trailers: true, setTrailers: () => {}, muted: true, setMuted: () => {}, homeShelf: "recent", setHomeShelf: () => {},
  pickPool: "any", setPickPool: () => {},
  uiSound: "quiet", setUiSound: () => {},
  minimizeOnLaunch: true, setMinimizeOnLaunch: () => {},
  findGames: true, setFindGames: () => {},
});

const flag = (k: string, d: boolean) => {
  const v = getItem(k);
  return v === null ? d : v === "1";
};

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [trailers, setTrailers] = useState(() => flag("shelf.trailers", true));
  const [muted, setMuted] = useState(() => flag("shelf.muted", true));
  useEffect(() => { setItem("shelf.trailers", trailers ? "1" : "0"); }, [trailers]);
  const [homeShelf, setHomeShelf] = useState(() => getItem("shelf.homeShelf") || "recent");
  useEffect(() => { setItem("shelf.muted", muted ? "1" : "0"); }, [muted]);
  const [pickPool, setPickPool] = useState<PickPool>(() => {
    const v = getItem("shelf.pickPool") as PickPool;
    return PICK_POOLS.includes(v) ? v : "any";
  });
  useEffect(() => { setItem("shelf.homeShelf", homeShelf); }, [homeShelf]);
  const [uiSound, setUiSound] = useState<UiSoundLevel>(() => {
    const v = getItem("shelf.uiSound") as UiSoundLevel;
    return UI_SOUND_LEVELS.includes(v) ? v : "quiet";
  });
  useEffect(() => { setItem("shelf.pickPool", pickPool); }, [pickPool]);
  const [minimizeOnLaunch, setMinimizeOnLaunch] = useState(() => flag("shelf.minimizeOnLaunch", true));
  useEffect(() => { setItem("shelf.uiSound", uiSound); }, [uiSound]);
  useEffect(() => { setItem("shelf.minimizeOnLaunch", minimizeOnLaunch ? "1" : "0"); }, [minimizeOnLaunch]);
  // saved at once, not in an effect: the next library read takes it from the store
  const [findGames, setFound] = useState(() => flag("shelf.findGames", true));
  const setFindGames = useCallback((v: boolean) => { setItem("shelf.findGames", v ? "1" : "0"); setFound(v); }, []);
  const value = useMemo(
    () => ({
      trailers, setTrailers, muted, setMuted, homeShelf, setHomeShelf, pickPool, setPickPool, uiSound, setUiSound,
      minimizeOnLaunch, setMinimizeOnLaunch, findGames, setFindGames,
    }),
    [trailers, muted, homeShelf, pickPool, uiSound, minimizeOnLaunch, findGames, setFindGames],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSettings = () => useContext(Ctx);
