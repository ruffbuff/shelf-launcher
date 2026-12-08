export interface Art {
  cover?: string;
  hero?: string;
  heroBlur?: string;
  logo?: string;
  header?: string;
  video?: string;
}

export interface LogoPos {
  pinned: string;
  widthPct: number;
  heightPct: number;
}

/** Where Shelf gets a game from. New integrations should add a stable id here. */
export type GameSource = "steam" | "epic" | "gog" | "local" | (string & {});

export type LaunchTarget =
  | { kind: "steam"; appid: number }
  | { kind: "epic"; appId: string }
  | { kind: "gog"; gameId: string }
  | { kind: "executable"; path: string; args: string[]; workingDir?: string };

export interface Game {
  appid: number;
  source: GameSource;
  launchTarget: LaunchTarget;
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
  sources: SourceInfo[];
  games: Game[];
  localGames: LocalGame[];
  recentAchievements: Achievement[];
  collections: SteamCollection[];
  history: History;
  /** Demo mode: made-up user data, Steam actions disabled. */
  demo: boolean;
}

export interface LocalGame {
  id: number;
  name: string;
  path: string;
  args: string[];
  workingDir?: string;
}

export interface SourceInfo {
  id: GameSource;
  name: string;
  connected: boolean;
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
  source?: GameSource;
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
