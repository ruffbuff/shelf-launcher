import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { PICK_POOLS, type PickPool } from "./pick";
import { UI_SOUND_LEVELS, type UiSoundLevel } from "./sound";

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
}

const Ctx = createContext<Settings>({
  trailers: true, setTrailers: () => {}, muted: true, setMuted: () => {}, homeShelf: "recent", setHomeShelf: () => {},
  pickPool: "any", setPickPool: () => {},
  uiSound: "quiet", setUiSound: () => {},
  minimizeOnLaunch: true, setMinimizeOnLaunch: () => {},
});

const flag = (k: string, d: boolean) => {
  const v = localStorage.getItem(k);
  return v === null ? d : v === "1";
};

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [trailers, setTrailers] = useState(() => flag("shelf.trailers", true));
  const [muted, setMuted] = useState(() => flag("shelf.muted", true));
  useEffect(() => { localStorage.setItem("shelf.trailers", trailers ? "1" : "0"); }, [trailers]);
  const [homeShelf, setHomeShelf] = useState(() => localStorage.getItem("shelf.homeShelf") || "recent");
  useEffect(() => { localStorage.setItem("shelf.muted", muted ? "1" : "0"); }, [muted]);
  const [pickPool, setPickPool] = useState<PickPool>(() => {
    const v = localStorage.getItem("shelf.pickPool") as PickPool;
    return PICK_POOLS.includes(v) ? v : "any";
  });
  useEffect(() => { localStorage.setItem("shelf.homeShelf", homeShelf); }, [homeShelf]);
  const [uiSound, setUiSound] = useState<UiSoundLevel>(() => {
    const v = localStorage.getItem("shelf.uiSound") as UiSoundLevel;
    return UI_SOUND_LEVELS.includes(v) ? v : "quiet";
  });
  useEffect(() => { localStorage.setItem("shelf.pickPool", pickPool); }, [pickPool]);
  const [minimizeOnLaunch, setMinimizeOnLaunch] = useState(() => flag("shelf.minimizeOnLaunch", true));
  useEffect(() => { localStorage.setItem("shelf.uiSound", uiSound); }, [uiSound]);
  useEffect(() => { localStorage.setItem("shelf.minimizeOnLaunch", minimizeOnLaunch ? "1" : "0"); }, [minimizeOnLaunch]);
  const value = useMemo(
    () => ({
      trailers, setTrailers, muted, setMuted, homeShelf, setHomeShelf, pickPool, setPickPool, uiSound, setUiSound,
      minimizeOnLaunch, setMinimizeOnLaunch,
    }),
    [trailers, muted, homeShelf, pickPool, uiSound, minimizeOnLaunch],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSettings = () => useContext(Ctx);
