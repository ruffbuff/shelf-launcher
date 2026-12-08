import { memo, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import type { Collection, Game, NavAction } from "../types";
import { Cover } from "./Art";
import { ActionBar, actionsFor } from "./Actions";
import { GameTitle } from "./GameTitle";
import { lastPlayed, playtime, size } from "../lib/format";
import { genreName, useI18n } from "../lib/i18n";
import { useSettings } from "../lib/settings";
import { buildSpin, prefersReducedMotion, spinDelays } from "../lib/pick";
import { playUi } from "../lib/sound";
import type { DownloadInfo } from "../lib/downloads";
import { artSources, type ArtKind } from "../lib/steam";
import { warmMediaSources } from "../lib/media-cache";

interface Props {
  games: Game[];
  total: number;
  favs: Set<number>;
  toggleFav: (id: number) => void;
  onFocusGame: (g?: Game) => void;
  onOpenLibrary: () => void;
  onOpenGame: (g: Game) => void;
  onCollect: (g: Game) => void;
  /** When set, the shelf shows this collection instead of recent games. */
  shelf?: Collection;
  hidden: Set<number>;
  /** "What should I play?" was asked for (R, gamepad stick click, or the button). */
  spinPending: boolean;
  onSpinStarted: () => void;
  onRandom: () => void;
  downloads: Map<number, DownloadInfo>;
  onLaunch: (g: Game) => void;
  onSteamJob: () => void;
  bindNav: (h: (a: NavAction) => boolean) => void;
}

const Dice = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="1.7" />
    <circle cx="9" cy="9" r="1.4" fill="currentColor" />
    <circle cx="15" cy="15" r="1.4" fill="currentColor" />
    <circle cx="15" cy="9" r="1.4" fill="currentColor" />
    <circle cx="9" cy="15" r="1.4" fill="currentColor" />
  </svg>
);

const ROW_SIZE = 16;
const GAP = 14;
type HomeSort = "recent" | "alpha" | "installed";

function useViewportHeight() {
  const [h, setH] = useState(window.innerHeight);
  useEffect(() => {
    const f = () => setH(window.innerHeight);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return h;
}

/** Position of a shelf item `d` steps away from the focused one. */
function slot(d: number, big: number, small: number) {
  const a = Math.abs(d);
  if (a === 0) return { y: 0, scale: 1, x: 0, opacity: 1 };
  const y = Math.sign(d) * (big / 2 + GAP + (a - 1) * (small + GAP) + small / 2);
  return {
    y,
    // the column leans: items above drift right, below drift left
    x: -d * 26,
    scale: (small / big) * Math.pow(0.94, a - 1),
    opacity: a > 4 ? 0 : 1 - a * 0.17,
  };
}

export const Home = memo(function Home({
  games, total, favs, toggleFav, onFocusGame, onOpenLibrary, onOpenGame, onCollect, shelf, hidden,
  spinPending, onSpinStarted, onRandom, downloads, onLaunch, onSteamJob, bindNav,
}: Props) {
  const { t } = useI18n();
  const { pickPool } = useSettings();
  const [sortMode, setSortMode] = useState<HomeSort>(() => {
    const saved = localStorage.getItem("shelf.homeSort") as HomeSort;
    return saved === "alpha" || saved === "installed" ? saved : "recent";
  });
  const cycleSort = () => setSortMode((mode) => {
    const next = mode === "recent" ? "alpha" : mode === "alpha" ? "installed" : "recent";
    localStorage.setItem("shelf.homeSort", next);
    return next;
  });
  const orderedRow = useMemo(() => {
    const byRecent = (a: Game, b: Game) => b.lastPlayed - a.lastPlayed || a.sortName.localeCompare(b.sortName);
    const byAlpha = (a: Game, b: Game) => a.sortName.localeCompare(b.sortName);
    const byInstalled = (a: Game, b: Game) => Number(b.installed) - Number(a.installed) || byAlpha(a, b);
    const sorter = sortMode === "alpha" ? byAlpha : sortMode === "installed" ? byInstalled : byRecent;
    if (shelf) {
      const ids = new Set(shelf.apps);
      return games.filter((g) => ids.has(g.appid)).sort(sorter);
    }
    // Keep the full library in a stable order. Home reveals it in small batches.
    const visible = games.filter((g) => !hidden.has(g.appid));
    return [...visible].sort(sorter);
  }, [games, shelf, hidden, sortMode]);
  const [visibleLimit, setVisibleLimit] = useState(ROW_SIZE);
  const baseRow = shelf ? orderedRow : orderedRow.slice(0, visibleLimit);
  const hasMore = !shelf && visibleLimit < orderedRow.length;
  const [idx, setIdx] = useState(0);
  // while "What should I play?" runs, the shelf shows the spin row instead
  const [spin, setSpin] = useState<{ row: Game[]; pick: Game } | null>(null);
  const [landed, setLanded] = useState(false);
  const row = spin?.row ?? baseRow;
  const [zone, setZone] = useState<"row" | "actions" | "quick">("row");
  const [act, setAct] = useState(0);
  const [quickAct, setQuickAct] = useState(0);
  const onLibraryTile = idx === row.length;
  const game = onLibraryTile ? undefined : row[idx];
  const actions = game
    ? actionsFor(game, { fav: favs.has(game.appid), toggleFav, onCollect, onLaunch, onSteamJob, download: downloads.get(game.appid) })
    : [];
  useEffect(() => { setAct((i) => Math.min(i, Math.max(0, actions.length - 1))); }, [actions.length]);

  // Avoid starting artwork/trailer work for every intermediate arrow press.
  useEffect(() => {
    if (spin) return;
    const timer = window.setTimeout(() => onFocusGame(game), 120);
    return () => window.clearTimeout(timer);
  }, [game, onFocusGame, spin]);
  // Warm only the next few likely choices. The debounce keeps rapid arrow
  // presses from starting a request for every intermediate selection.
  useEffect(() => {
    if (spin || !game) return;
    const timer = window.setTimeout(() => {
      const nearby = [row[idx - 1], row[idx + 1], row[idx + 2]].filter(Boolean) as Game[];
      const kinds: ArtKind[] = ["cover", "hero"];
      warmMediaSources(nearby.flatMap((candidate) => kinds
        .map((kind) => artSources(candidate, kind)[0])
        .filter((src): src is string => Boolean(src))));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [game, idx, row, spin]);
  // a different shelf, or one that shrank: start from the top
  useEffect(() => { setIdx(0); setVisibleLimit(ROW_SIZE); setZone("row"); }, [shelf?.id]);
  useEffect(() => { setIdx((i) => Math.min(i, row.length)); }, [row.length]);
  useEffect(() => { setAct(0); }, [idx]);

  const vh = useViewportHeight();
  const big = Math.round(Math.min(380, Math.max(250, vh * 0.4)));
  const small = Math.round(big * 0.46);

  const move = (d: number) => setIdx((i) => Math.max(0, Math.min(row.length, i + d)));
  const activateLibraryTile = () => {
    if (hasMore) {
      setVisibleLimit((n) => Math.min(n + ROW_SIZE, orderedRow.length));
      setIdx(row.length);
    } else {
      onOpenLibrary();
    }
  };
  const sortLabel = sortMode === "alpha" ? t("home.sortAlpha") : sortMode === "installed" ? t("home.sortInstalled") : t("home.sortRecent");
  const quickActions = [
    ...(hasMore ? [{ id: "load", label: t("home.loadMore"), run: activateLibraryTile }] : []),
    { id: "library", label: t("home.openLibrary"), run: onOpenLibrary },
    { id: "sort", label: `${t("home.sort")}: ${sortLabel}`, run: cycleSort },
    { id: "random", label: t("pick.button"), run: onRandom, icon: true, disabled: !!spin },
  ];
  useEffect(() => { setQuickAct((i) => Math.min(i, quickActions.length - 1)); }, [quickActions.length]);

  const timers = useRef<number[]>([]);
  const spinning = useRef(false);
  const spinOriginIdx = useRef(0);
  const clearTimers = () => { timers.current.forEach((h) => clearTimeout(h)); timers.current = []; };
  const stopSpin = () => {
    clearTimers();
    spinning.current = false;
    setSpin(null);
    setLanded(false);
    setIdx(spinOriginIdx.current);
  };
  useEffect(() => () => { clearTimers(); spinning.current = false; }, []);

  const focusPickedGame = (picked: Game) => {
    const target = orderedRow.findIndex((g) => g.appid === picked.appid);
    if (target < 0) {
      setIdx(spinOriginIdx.current);
      return;
    }
    if (!shelf) setVisibleLimit((n) => Math.max(n, Math.min(orderedRow.length, target + 1)));
    setIdx(target);
  };

  const startSpin = () => {
    if (spinning.current) return;
    spinOriginIdx.current = idx;
    const s = buildSpin(games, pickPool, hidden, game);
    if (!s) return;
    if (prefersReducedMotion()) { focusPickedGame(s.pick); onOpenGame(s.pick); return; }
    spinning.current = true;
    setZone("row");
    setLanded(false);
    setSpin(s);
    setIdx(0);
    let at = 0;
    spinDelays(s.targetIndex).forEach((d, i) => {
      at += d;
      timers.current.push(window.setTimeout(() => { setIdx(i + 1); playUi("tick"); }, at));
    });
    timers.current.push(window.setTimeout(() => { setLanded(true); onFocusGame(s.pick); playUi("land"); }, at + 80));
    timers.current.push(window.setTimeout(() => {
      clearTimers();
      spinning.current = false;
      setSpin(null);
      setLanded(false);
      focusPickedGame(s.pick);
      onOpenGame(s.pick);
    }, at + 1100));
  };

  useEffect(() => {
    if (!spinPending) return;
    onSpinStarted();
    startSpin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinPending]);

  // mouse wheel walks the shelf, one step per notch
  const wheelLock = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    const now = performance.now();
    if (spin || now - wheelLock.current < 90) return;
    wheelLock.current = now;
    move(e.deltaY > 0 ? 1 : -1);
  };

  bindNav((a) => {
    if (spin) {
      // the spin owns the shelf; Esc / B cancels it
      if (a === "back") stopSpin();
      return a !== "sound" && a !== "settings";
    }
    if (zone === "row") {
      if (a === "up") move(-1);
      else if (a === "down") move(1);
      else if (a === "right" && game) setZone("actions");
      else if (a === "right" && !game) setZone("quick");
      else if (a === "ok") game ? setZone("actions") : activateLibraryTile();
      else if (a === "menu" && game) toggleFav(game.appid);
      else if (a === "collect" && game) onCollect(game);
      else return false;
    } else if (zone === "actions") {
      if (a === "left") act === 0 ? setZone("row") : setAct((i) => i - 1);
      else if (a === "right") setAct((i) => Math.min(actions.length - 1, i + 1));
      else if (a === "up") { setZone("row"); move(-1); }
      else if (a === "down") setZone("quick");
      else if (a === "back") setZone("row");
      else if (a === "ok") actions[act]?.run();
      else if (a === "menu" && game) toggleFav(game.appid);
      else if (a === "collect" && game) onCollect(game);
      else return false;
    } else {
      if (a === "left") quickAct === 0 ? setZone("row") : setQuickAct((i) => i - 1);
      else if (a === "right") setQuickAct((i) => Math.min(quickActions.length - 1, i + 1));
      else if (a === "up") { setZone("row"); move(-1); }
      else if (a === "down") { setZone("row"); move(1); }
      else if (a === "back") setZone("row");
      else if (a === "ok") quickActions[quickAct]?.run();
      else return false;
    }
    return true;
  });

  const facts: [string, string][] = game
    ? [
        [t("fact.played"), playtime(game.playtimeMinutes)],
        ...(game.playtime2wks > 0 ? [[t("fact.twoWeeks"), playtime(game.playtime2wks)] as [string, string]] : []),
        [t("fact.lastPlayed"), lastPlayed(game.lastPlayed)],
        ...(game.achievementsTotal > 0
          ? [[t("fact.achievements"), t("fact.ofTotal", { a: game.achieved, b: game.achievementsTotal })] as [string, string]]
          : []),
        [game.installed ? t("fact.onDisk") : t("fact.status"), game.installed ? size(game.sizeOnDisk) : t("fact.notInstalled")],
      ]
    : [];

  return (
    <div className="home" style={{ ["--big" as string]: `${big}px` }}>
      <div className="spine" onWheel={onWheel} role="listbox" aria-label={shelf?.name ?? t("home.recent")}>
        <div className="spine-tilt">
          {[...row, null].map((g, i) => {
            const d = i - idx;
            const s = slot(d, big, small);
            const focus = d === 0;
            return (
              <motion.button
                key={g ? g.appid : "library"}
                className={[
                  "spine-item",
                  !g && "spine-item--library",
                  focus && "is-current",
                  focus && zone === "row" && "is-focus",
                  focus && landed && "is-picked",
                ].filter(Boolean).join(" ")}
                style={{ width: big * (2 / 3), height: big, zIndex: 50 - Math.abs(d) }}
                initial={false}
                animate={{ y: s.y, x: s.x, scale: s.scale, opacity: s.opacity }}
                transition={{ type: "tween", duration: 0.14, ease: [0.2, 0.7, 0.2, 1] }}
                onClick={() => (spin ? undefined : focus ? (g ? onOpenGame(g) : activateLibraryTile()) : setIdx(i))}
                tabIndex={-1}
                aria-selected={focus}
              >
                {g ? (
                  <>
                    <Cover game={g} eager={Math.abs(d) < 6} />
                    {favs.has(g.appid) && <span className="tile-fav" aria-label={t("home.favorite")} />}
                  </>
                ) : (
                  <>
                    <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden>
                      <path d="M4 4h4v16H4zM10 4h4v16h-4zM16.5 4.6l3.8 1 -3.9 14.8-3.8-1z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                    </svg>
                    <span>{hasMore ? t("home.loadMore") : t("home.allLibrary")}</span>
                    <small>{hasMore ? `${baseRow.length} / ${orderedRow.length}` : total}</small>
                  </>
                )}
              </motion.button>
            );
          })}
        </div>
        <div className="spine-count" aria-hidden>
          {shelf && <span className="spine-shelf">{shelf.name}</span>}
          {Math.min(idx + 1, row.length + 1)} / {row.length + 1}
        </div>
      </div>

      <div className="home-info">
        {game ? (
          <motion.div
            key={game.appid}
            className="home-info-inner"
            initial={spin && !landed ? false : { opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0.7, 0.2, 1] }}
          >
            {spin && (
              <p className={`pick-status ${landed ? "is-landed" : ""}`} aria-live="polite">
                <Dice /> {landed ? t("pick.landed") : t("pick.spinning")}
              </p>
            )}
            {(game.genres.length > 0 || game.developer) && (
              <p className="home-kicker">
                {[game.developer, game.genres.slice(0, 2).map(genreName).join(", ")].filter(Boolean).join("  /  ")}
              </p>
            )}
            <GameTitle game={game} className="home-title" />
            <dl className="facts">
              {facts.map(([k, v]) => (
                <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
            {game.achievementsTotal > 0 && (
              <div className="ach-bar" title={t("fact.achPct", { p: Math.round((game.achieved / game.achievementsTotal) * 100) })}>
                <span style={{ width: `${(game.achieved / game.achievementsTotal) * 100}%` }} />
              </div>
            )}
            <ActionBar actions={actions} focus={act} active={zone === "actions"} />
            <div className="home-extra">
              <QuickActions actions={quickActions} focus={zone === "quick" ? quickAct : -1} />
              <button className="link-more" onClick={() => onOpenGame(game)} tabIndex={-1}>{t("home.more")}</button>
            </div>
          </motion.div>
        ) : (
          <div className="home-info-inner">
            <h1 className="title-text home-title">{t("home.allLibrary")}</h1>
            <p className="lede">{t("home.allLede", { n: total })}</p>
            <div className="home-extra">
              <QuickActions actions={quickActions} focus={zone === "quick" ? quickAct : -1} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

function QuickActions({ actions, focus }: { actions: { id: string; label: string; run: () => void; icon?: boolean; disabled?: boolean }[]; focus: number }) {
  return (
    <div className="home-quick-actions" role="toolbar" aria-label="Home actions">
      {actions.map((action, i) => (
        <button
          key={action.id}
          className={`home-action ${action.icon ? "home-action--random" : ""} ${focus === i ? "is-focus" : ""}`}
          onClick={action.run}
          disabled={action.disabled}
          tabIndex={-1}
        >
          {action.icon && <Dice />}
          {action.label}
          {action.icon && <kbd>R</kbd>}
        </button>
      ))}
    </div>
  );
}
