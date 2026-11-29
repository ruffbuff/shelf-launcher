export interface Art {
  cover?: string;
  hero?: string;
  heroBlur?: string;
  logo?: string;
  header?: string;
}

export interface LogoPos {
  pinned: string;
  widthPct: number;
  heightPct: number;
}

export interface Game {
  appid: number;
  name: string;
  sortName: string;
  installed: boolean;
  updating: boolean;
  sizeOnDisk: number;
  installPath?: string;
  playtimeMinutes: number;
  playtime2wks: number;
  lastPlayed: number;
  releaseDate: number;
  developer?: string;
  publisher?: string;
  reviewPct?: number;
  metacritic?: number;
  controller?: string;
  art: Art;
  logoPos?: LogoPos;
  genres: string[];
  achieved: number;
  achievementsTotal: number;
  screenshots: number;
  singlePlayer: boolean;
  multiPlayer: boolean;
  coop: boolean;
  freeToPlay: boolean;
  earlyAccess: boolean;
}

export interface Achievement {
  appid: number;
  name: string;
  description: string;
  icon?: string;
  unlocked: number;
}

export interface Library {
  steamPath: string;
  userName?: string;
  avatar?: string;
  games: Game[];
  recentAchievements: Achievement[];
  collections: SteamCollection[];
  history: History;
  /** Demo mode: made-up user data, Steam actions disabled. */
  demo: boolean;
}

/** One recorded play session (Shelf's own log; Steam keeps only totals). */
export interface Session {
  appid: number;
  /** Unix seconds. */
  start: number;
  minutes: number;
}

export interface Screenshot {
  path: string;
  thumb?: string;
  /** Unix seconds. */
  time: number;
}

export type DownloadState = "downloading" | "paused" | "queued" | "validating" | "uninstalling";

export interface Download {
  appid: number;
  state: DownloadState;
  done: number;
  total: number;
}

export interface Downloads {
  active: Download[];
  installed: number[];
}

export interface History {
  /** Unix seconds when recording began. */
  since: number;
  sessions: Session[];
}

/** Static collection read from the Steam client. */
export interface SteamCollection {
  id: string;
  name: string;
  apps: number[];
}

/** A collection as the page uses it: Shelf's own (editable) or one from Steam (read-only). */
export interface Collection {
  id: string;
  name: string;
  apps: number[];
  steam?: boolean;
}

export interface Trailer {
  hls?: string;
  thumb?: string;
  name?: string;
}

export type NavAction =
  | "left" | "right" | "up" | "down"
  | "ok" | "back" | "prevTab" | "nextTab" | "menu" | "search" | "sound" | "settings"
  | "collect" | "prevFilter" | "nextFilter" | "remove" | "random";
