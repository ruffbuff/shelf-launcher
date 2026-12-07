import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { Downloads, Game, Library, Screenshot, Trailer } from "../types";
import { getItem } from "./store";

export const loadLibrary = (force = false) =>
  invoke<Library>("get_library", { force, findGames: getItem("shelf.findGames") !== "0" });

export type SteamAction = "run" | "install" | "store" | "details" | "uninstall" | "screenshots" | "achievements" | "downloads";
export const steamAction = (appid: number, action: SteamAction) => invoke("steam_action", { appid, action });

export const openFolder = (path: string) => invoke("open_folder", { path });

export const getScreenshots = (appid: number) => invoke<Screenshot[]>("get_screenshots", { appid });
export const getDownloads = () => invoke<Downloads>("get_downloads");

const trailerMemo = new Map<number, Promise<Trailer | null>>();
/** Trailer info for a game; null when there is none or the store is unreachable. */
export function getTrailer(appid: number): Promise<Trailer | null> {
  let p = trailerMemo.get(appid);
  if (!p) {
    p = invoke<Trailer>("get_trailer", { appid })
      .then((t) => (t.hls ? t : null))
      .catch(() => {
        trailerMemo.delete(appid); // retry later, e.g. when the network is back
        return null;
      });
    trailerMemo.set(appid, p);
  }
  return p;
}

export const localFile = (p?: string) => (p ? convertFileSrc(p) : undefined);

export type ArtKind = "cover" | "hero" | "logo" | "header";

const CDN = [
  "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps",
  "https://cdn.cloudflare.steamstatic.com/steam/apps",
];
const CDN_FILE: Record<ArtKind, string> = {
  cover: "library_600x900.jpg",
  hero: "library_hero.jpg",
  logo: "logo.png",
  header: "header.jpg",
};

/** Local cached file first, then Steam's public image CDN. */
export function artSources(g: Game, kind: ArtKind): string[] {
  const local = g.art[kind];
  const out: string[] = [];
  if (local) out.push(convertFileSrc(local));
  if (g.source !== "steam") return out;
  for (const base of CDN) out.push(`${base}/${g.appid}/${CDN_FILE[kind]}`);
  return out;
}
