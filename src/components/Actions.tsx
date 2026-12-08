import type { Game } from "../types";
import { openFolder, steamAction } from "../lib/steam";
import { epicAction, launchGame } from "../lib/launch";
import { removeLocalGame } from "../lib/local";
import { translate as t } from "../lib/i18n";
import { progress, type DownloadInfo } from "../lib/downloads";
import { size } from "../lib/format";

export interface ActionDef {
  id: string;
  label: string;
  primary?: boolean;
  icon?: React.ReactNode;
  on?: boolean;
  /** 0..1: the button doubles as a progress bar */
  progress?: number;
  /** second line under the label, e.g. "1.2 GB of 3 GB" */
  sub?: string;
  /** destructive look */
  danger?: boolean;
  /** asks for a second press before running; the text shown while it waits */
  confirm?: string;
  run: () => void;
}

const Heart = ({ on }: { on: boolean }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
    <path
      d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z"
      fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"
    />
  </svg>
);
const Stack = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
    <path d="M4 8.5 12 4l8 4.5-8 4.5-8-4.5Z M4 12.5l8 4.5 8-4.5 M4 16.5l8 4.5 8-4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
  </svg>
);
const Play = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M7 4.8v14.4L19 12 7 4.8Z" fill="currentColor" /></svg>
);
const Down = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Trash = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export interface ActionOptions {
  fav: boolean;
  toggleFav: (id: number) => void;
  onCollect?: (g: Game) => void;
  /** Plays the launch animation and starts the game. */
  onLaunch?: (g: Game) => void;
  /** Install / uninstall pressed: the app follows the download closely. */
  onSteamJob?: () => void;
  /** A local game was removed from Shelf: the app reloads the library. */
  onRemoved?: () => void;
  download?: DownloadInfo;
  /** Offer Uninstall (game page only). */
  withUninstall?: boolean;
}

const speedText = (bps: number) => (bps > 0 ? `${size(bps)}/s` : "");

export function actionsFor(g: Game, o: ActionOptions): ActionDef[] {
  const list: ActionDef[] = [];
  const steam = g.source === "steam";
  const epic = g.source === "epic";
  const d = o.download;
  if (d) {
    const p = progress(d);
    const label =
      d.state === "uninstalling" ? t("dl.uninstalling")
        : d.state === "paused" ? t("dl.paused")
          : d.state === "queued" ? t("dl.queued")
            : d.state === "validating" ? t("dl.validating")
              : g.installed ? t("dl.updating") : t("dl.installing");
    const sub =
      d.state === "uninstalling" ? ""
        : d.total > 0
          ? [t("dl.of", { a: size(d.done), b: size(d.total) }), speedText(d.speed)].filter(Boolean).join("  ·  ")
          : "";
    list.push({
      id: "progress", label: d.total > 0 && d.state !== "uninstalling" ? `${label} ${Math.floor(p * 100)}%` : label,
      sub, primary: true, progress: d.state === "uninstalling" ? undefined : p,
      run: () => steamAction(g.appid, "downloads"),
    });
  } else if (g.installed) {
    list.push({
      id: "run", label: t("act.playVia", { source: t(`source.${g.source}`) }), primary: true, icon: <Play />,
      run: () => (o.onLaunch ? o.onLaunch(g) : void launchGame(g.launchTarget)),
    });
  } else if (g.source === "local") {
    list.push({
      id: "remove", label: t("act.removeLocal"), primary: true, icon: <Trash />, confirm: t("act.confirmRemove"),
      run: () => void removeLocalGame(g.appid).then(() => o.onRemoved?.()).catch((e) => console.error("remove_local_game", e)),
    });
  } else if (steam || epic) {
    list.push({
      id: "install", label: t("act.install"), primary: true, icon: <Down />,
      run: () => {
        if (epic && g.launchTarget.kind === "epic") void epicAction(g.launchTarget.appId, "install");
        else { steamAction(g.appid, "install"); o.onSteamJob?.(); }
      },
    });
  }
  list.push({ id: "fav", label: o.fav ? t("act.favOn") : t("act.favOff"), icon: <Heart on={o.fav} />, on: o.fav, run: () => o.toggleFav(g.appid) });
  if (o.onCollect) list.push({ id: "coll", label: t("act.collections"), icon: <Stack />, run: () => o.onCollect!(g) });
  if (steam) list.push({ id: "details", label: t("act.steam"), run: () => steamAction(g.appid, "details") });
  if (g.installed && g.installPath) list.push({ id: "folder", label: t("act.folder"), run: () => openFolder(g.installPath!) });
  if (steam && o.withUninstall && g.installed && !d) {
    list.push({
      id: "uninstall", label: t("act.uninstall"), icon: <Trash />, danger: true, confirm: t("act.confirm"),
      run: () => { steamAction(g.appid, "uninstall"); o.onSteamJob?.(); },
    });
  }
  if (epic && o.withUninstall && g.installed && !d) {
    list.push({
      id: "uninstall", label: t("act.uninstall"), icon: <Trash />, danger: true, confirm: t("act.confirm"),
      run: () => g.launchTarget.kind === "epic" ? void epicAction(g.launchTarget.appId, "uninstall") : undefined,
    });
  }
  return list;
}

const ICON_ONLY = new Set(["fav", "coll", "uninstall"]);

export function ActionBar({
  actions, focus, active, armed,
}: { actions: ActionDef[]; focus: number; active: boolean; /** id of an action waiting for its second press */ armed?: string | null }) {
  return (
    <div className="actions">
      {actions.map((a, i) => {
        const iconOnly = ICON_ONLY.has(a.id) && armed !== a.id;
        return (
          <button
            key={a.id}
            className={[
              "btn",
              a.primary && "btn--primary",
              a.progress != null && "btn--progress",
              iconOnly && "btn--icon",
              a.danger && "btn--danger",
              armed === a.id && "is-armed",
              active && i === focus && "is-focus",
            ].filter(Boolean).join(" ")}
            data-fav={a.id === "fav" && a.on}
            style={a.progress != null ? { ["--p" as string]: a.progress } : undefined}
            onClick={a.run}
            title={a.label}
            tabIndex={-1}
          >
            {a.icon}
            {!iconOnly && (
              <span className="btn-text">
                <span>{armed === a.id ? a.confirm : a.label}</span>
                {a.sub && <small>{a.sub}</small>}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
