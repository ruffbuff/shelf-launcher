import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Collection, Game, NavAction, Screenshot, Session } from "../types";
import { Art } from "./Art";
import { ActionBar, actionsFor } from "./Actions";
import { GameTitle } from "./GameTitle";
import { Lightbox, ShotGrid } from "./Shots";
import { TrailerVideo } from "./TrailerVideo";
import { lastPlayed, playtime, releaseYear, shortDate, size } from "../lib/format";
import { dayKey, minutesByDay } from "../lib/history";
import { getScreenshots, steamAction } from "../lib/steam";
import type { DownloadInfo } from "../lib/downloads";
import { genreName, useI18n } from "../lib/i18n";
import { useSettings } from "../lib/settings";

interface Props {
  game: Game;
  fav: boolean;
  toggleFav: (id: number) => void;
  onCollect: (g: Game) => void;
  /** Collections this game is in. */
  inCollections: Collection[];
  /** All recorded sessions; the page shows this game's. */
  sessions: Session[];
  download?: DownloadInfo;
  onLaunch: (g: Game) => void;
  onSteamJob: () => void;
  onClose: () => void;
  bindNav: (h: (a: NavAction) => boolean) => void;
  active: boolean;
  muted: boolean;
}

const CONTROLLER: Record<string, string> = { full: "det.ctrlFull", partial: "det.ctrlPartial" };

/** Maps Steam's logo pin to a CSS placement over the hero. */
function logoStyle(g: Game): React.CSSProperties {
  const p = g.logoPos?.pinned ?? "BottomLeft";
  const w = Math.min(g.logoPos?.widthPct ?? 40, 46);
  const style: React.CSSProperties = { width: `${w}%` };
  if (p.startsWith("Upper")) style.top = "14%";
  else if (p.startsWith("Center")) style.top = "36%";
  else style.bottom = "24%"; // clear of the action bar, which overlaps the hero's faded bottom
  if (p.endsWith("Center")) {
    style.left = "50%";
    style.transform = "translateX(-50%)";
  } else style.left = "var(--pad-x)";
  return style;
}

export function Detail({
  game, fav, toggleFav, onCollect, inCollections, sessions, download, onLaunch, onSteamJob, onClose, bindNav, active, muted,
}: Props) {
  const { t } = useI18n();
  const { trailers } = useSettings();
  const [act, setAct] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  // Uninstall waits for a second press; the arm wears off after a few seconds
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!armed) return;
    const h = window.setTimeout(() => setArmed(null), 3500);
    return () => clearTimeout(h);
  }, [armed]);
  const actions = actionsFor(game, { fav, toggleFav, onCollect, onLaunch, onSteamJob, download, withUninstall: true }).map((a) =>
    a.danger ? { ...a, run: () => (armed === a.id ? (setArmed(null), a.run()) : setArmed(a.id)) } : a,
  );
  useEffect(() => { setAct((i) => Math.min(i, actions.length - 1)); }, [actions.length]);

  const [shots, setShots] = useState<Screenshot[]>([]);
  useEffect(() => {
    let live = true;
    if (game.source === "steam") getScreenshots(game.appid).then((s) => live && setShots(s)).catch(() => {});
    return () => { live = false; };
  }, [game.appid]);
  const [zone, setZone] = useState<"actions" | "shots">("actions");
  const [shot, setShot] = useState(0);
  const [viewer, setViewer] = useState<number | null>(null);
  const shownShots = Math.min(shots.length, 8);
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (zone === "actions") pageRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [zone]);

  bindNav((a) => {
    if (viewer != null) {
      if (a === "left") setViewer((i) => Math.max(0, (i ?? 0) - 1));
      else if (a === "right") setViewer((i) => Math.min(shots.length - 1, (i ?? 0) + 1));
      else if (a === "back" || a === "ok") setViewer(null);
      return a !== "sound";
    }
    if (zone === "shots") {
      if (a === "left") setShot((i) => Math.max(0, i - 1));
      else if (a === "right") setShot((i) => Math.min(shownShots - 1, i + 1));
      else if (a === "ok") setViewer(shot);
      else if (a === "up" || a === "back") setZone("actions");
      else return a === "sound" ? false : true;
      return true;
    }
    if (a === "left") setAct((i) => Math.max(0, i - 1));
    else if (a === "right") setAct((i) => Math.min(actions.length - 1, i + 1));
    else if (a === "ok") actions[act]?.run();
    else if (a === "down" && shots.length > 0) setZone("shots");
    else if (a === "back" || a === "up") onClose();
    else if (a === "menu") toggleFav(game.appid);
    else if (a === "collect") onCollect(game);
    else return a === "sound" ? false : true;
    return true;
  });

  const year = releaseYear(game.releaseDate);
  const facts: [string, string][] = [
    [t("fact.source"), t(`source.${game.source}`)],
    [t("fact.played"), playtime(game.playtimeMinutes)],
    ...(game.playtime2wks > 0 ? [[t("fact.twoWeeks"), playtime(game.playtime2wks)] as [string, string]] : []),
    [t("fact.lastPlayed"), lastPlayed(game.lastPlayed)],
    [game.installed ? t("fact.onDisk") : t("fact.status"), game.installed ? size(game.sizeOnDisk) : t("fact.notInstalled")],
  ];
  if (game.reviewPct != null && game.reviewPct > 0) facts.push([t("fact.reviews"), t("fact.reviewsVal", { n: game.reviewPct })]);
  if (game.metacritic) facts.push([t("fact.metacritic"), String(game.metacritic)]);

  let credit = game.developer ?? "";
  if (game.publisher && game.publisher !== game.developer) credit += credit ? `, ${t("det.publisher")} ${game.publisher}` : `${t("det.publisherStart")} ${game.publisher}`;
  if (year) credit += credit ? `, ${year}` : year;

  const chips = [
    ...game.genres.map(genreName),
    game.singlePlayer && t("det.single"),
    game.coop && t("det.coop"),
    game.multiPlayer && t("det.multi"),
    game.freeToPlay && t("det.f2p"),
    game.earlyAccess && t("det.ea"),
  ].filter(Boolean) as string[];
  const achPct = game.achievementsTotal ? Math.round((game.achieved / game.achievementsTotal) * 100) : 0;

  // "Your sessions": the last 30 days, one bar per day
  const mine = sessions.filter((x) => x.appid === game.appid);
  const byDay = minutesByDay(mine);
  const today = new Date();
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29 + i);
    return { d, minutes: byDay.get(dayKey(d)) ?? 0 };
  });
  const maxDay = Math.max(30, ...days.map((x) => x.minutes));
  const longest = mine.reduce((a, x) => Math.max(a, x.minutes), 0);

  return (
    <motion.div
      className="detail"
      ref={pageRef}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
    >
      {/* the hero, blurred and dimmed, carries on behind the whole page */}
      <div className="detail-bg" aria-hidden>
        <Art game={game} kind="hero" eager className="detail-bg-img" fallback={<Art game={game} kind="header" eager className="detail-bg-img" />} />
      </div>
      <motion.div
        className={`detail-hero ${videoReady ? "has-video" : ""}`}
        initial={{ scale: 1.03 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}
      >
        <Art
          game={game}
          kind="hero"
          eager
          className="detail-hero-img"
          fallback={<Art game={game} kind="header" eager className="detail-hero-img detail-hero-img--soft" />}
        />
        {trailers && (game.source === "steam" || !!game.art.video) && <TrailerVideo appid={game.appid} localVideo={game.art.video} playing={active} muted={muted} delay={900} className="detail-trailer" onReady={setVideoReady} />}
        <div className="detail-hero-shade" />
        <div className="detail-logo" style={logoStyle(game)}>
          <GameTitle game={game} />
        </div>
      </motion.div>

      <section className="detail-body">
        <div className="detail-main">
          <ActionBar actions={actions} focus={act} active={zone === "actions"} armed={armed} />
          <dl className="facts facts--wide">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {game.achievementsTotal > 0 && (
            <div className="detail-ach">
              <div className="detail-ach-head">
                <span>{t("fact.achievements")}</span>
                <span>{t("fact.ofTotalPct", { a: game.achieved, b: game.achievementsTotal, p: achPct })}</span>
              </div>
              <div className="ach-bar ach-bar--wide"><span style={{ width: `${achPct}%` }} /></div>
            </div>
          )}
          {mine.length > 0 && (
            <div className="detail-sessions">
              <div className="detail-ach-head">
                <span>{t("det.sessions")}</span>
                <span>{t("det.sessionsNote", { n: mine.length, l: playtime(longest) })}</span>
              </div>
              <div className="spark" role="img" aria-label={t("det.last30")}>
                {days.map((x) => (
                  <span
                    key={x.d.getTime()}
                    className={x.minutes ? "on" : ""}
                    style={{ height: `${x.minutes ? Math.max(8, (x.minutes / maxDay) * 100) : 4}%` }}
                    title={`${shortDate(x.d, true)}: ${x.minutes ? playtime(x.minutes) : "—"}`}
                  />
                ))}
              </div>
              <div className="spark-axis"><span>{t("det.last30")}</span><span>{t("fmt.today")}</span></div>
            </div>
          )}
          {shots.length > 0 && (
            <div className="detail-shots">
              <div className="detail-ach-head">
                <span>{t("shots.title")}</span>
                <span>{t("shots.total", { n: shots.length })}</span>
              </div>
              <ShotGrid shots={shots} focus={zone === "shots" ? shot : null} onOpen={(i) => { setShot(i); setViewer(i); }} />
            </div>
          )}
        </div>
        <aside className="detail-side">
          <h2 className="detail-name">{game.name}</h2>
          {credit && <p className="detail-credit">{credit}</p>}
          {chips.length > 0 && (
            <ul className="chips-static">
              {chips.map((c) => <li key={c}>{c}</li>)}
            </ul>
          )}
          {inCollections.length > 0 && (
            <p className="detail-note detail-colls">
              {t("det.inCollections")} {inCollections.map((c) => c.name).join(", ")}
            </p>
          )}
          {game.controller && CONTROLLER[game.controller] && <p className="detail-note">{t(CONTROLLER[game.controller])}</p>}
          {game.source === "steam" && <div className="detail-links">
            {game.achievementsTotal > 0 && (
              <button onClick={() => steamAction(game.appid, "achievements")} tabIndex={-1}>{t("det.achSteam")}</button>
            )}
            {game.screenshots > 0 && (
              <button onClick={() => steamAction(game.appid, "screenshots")} tabIndex={-1}>{t("det.screensSteam")}</button>
            )}
            <button onClick={() => steamAction(game.appid, "store")} tabIndex={-1}>{t("det.store")}</button>
          </div>}
        </aside>
      </section>

      <button className="detail-close" onClick={onClose} tabIndex={-1} aria-label={t("det.back")}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
          <path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {t("det.back")}
      </button>

      <AnimatePresence>
        {viewer != null && shots[viewer] && <Lightbox shots={shots} index={viewer} onClose={() => setViewer(null)} />}
      </AnimatePresence>
    </motion.div>
  );
}
