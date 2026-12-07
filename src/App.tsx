import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Game, Library as Lib, NavAction } from "./types";
import { loadLibrary, localFile } from "./lib/steam";
import { useFavorites } from "./lib/favorites";
import { HIDDEN_ID, useCollections } from "./lib/collections";
import { playUi, setUiSoundBlocked, setUiSoundLevel, type UiSound } from "./lib/sound";
import { useNav } from "./lib/nav";
import { useAppActive } from "./lib/activity";
import { useAccent } from "./lib/accent";
import { useI18n } from "./lib/i18n";
import { useSettings } from "./lib/settings";
import { Backdrop } from "./components/Backdrop";
import { TopBar, TABS, type Tab } from "./components/TopBar";
import { Home } from "./components/Home";
import { Library } from "./components/Library";
import { Stats } from "./components/Stats";
import { Detail } from "./components/Detail";
import { Settings } from "./components/Settings";
import { CollectionsMenu } from "./components/CollectionsMenu";
import { Launch } from "./components/Launch";
import { useDownloads } from "./lib/downloads";
import { launchGame } from "./lib/launch";
import { setForceMotion } from "./lib/pick";
import { Hints } from "./components/Hints";
import { FpsMeter } from "./components/FpsMeter";

type Handler = (a: NavAction) => boolean;

/** Which interface sound each input plays; actions not listed stay silent. */
const NAV_SOUND: Partial<Record<NavAction, UiSound>> = {
  left: "move", right: "move", up: "move", down: "move",
  ok: "select", settings: "select", collect: "select",
  back: "back", remove: "back",
  menu: "fav",
  prevTab: "tab", nextTab: "tab", prevFilter: "tab", nextFilter: "tab", search: "tab",
};

export default function App() {
  const { t } = useI18n();
  const { trailers, muted, setMuted, homeShelf, uiSound, minimizeOnLaunch } = useSettings();
  const [lib, setLib] = useState<Lib | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [visitedTabs, setVisitedTabs] = useState<Set<Tab>>(() => new Set(["home"]));
  const [focusGame, setFocusGame] = useState<Game | undefined>();
  const [detailId, setDetailId] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [collectId, setCollectId] = useState<number | null>(null);
  const [spinPending, setSpinPending] = useState(false);
  // characters typed outside the search field, until Library takes them
  const [typed, setTyped] = useState("");
  const [videoOn, setVideoOn] = useState(false);
  const { favs, toggle } = useFavorites();
  const active = useAppActive();
  const collections = useCollections(lib?.collections);
  const [launching, setLaunching] = useState<Game | null>(null);

  // an unchanged library keeps the old object, so a refresh re-renders nothing
  const libJson = useRef("");
  const reload = useCallback((force = false) => {
    loadLibrary(force)
      .then((l) => {
        const json = JSON.stringify(l);
        if (json !== libJson.current) { libJson.current = json; setLib(l); }
        setError(null);
      })
      .catch((e) => setError(String(e)));
  }, []);
  useEffect(reload, [reload]);
  const demo = !!lib?.demo;
  useEffect(() => { setForceMotion(demo); }, [demo]);
  // a demo profile may ask for the settings sheet, for screenshots
  const demoRow = lib?.demo ? lib.openSettings : undefined;
  useEffect(() => { if (demoRow) setSettingsOpen(true); }, [demoRow]);
  // installs and removals finishing in Steam refresh the library on their own
  const refresh = useCallback(() => reload(true), [reload]);
  // the search for new games runs on a forced read: ask for one once the first screen is up
  const searched = useRef(false);
  useEffect(() => {
    if (!lib || searched.current) return;
    searched.current = true;
    refresh();
  }, [lib, refresh]);
  const { downloads, watch: watchSteamJob } = useDownloads(active, refresh);

  const launchTimers = useRef<number[]>([]);
  const demoRef = useRef(false);
  demoRef.current = !!lib?.demo;
  const launch = useCallback((g: Game) => {
    launchTimers.current.forEach((h) => clearTimeout(h));
    void launchGame(g.launchTarget);
    playUi("land");
    setLaunching(g);
    launchTimers.current = [
      window.setTimeout(() => { if (minimizeOnLaunch && !demoRef.current) void getCurrentWindow().minimize(); }, 2600),
      window.setTimeout(() => setLaunching(null), minimizeOnLaunch ? 3200 : 3000),
    ];
  }, [minimizeOnLaunch]);
  useEffect(() => () => launchTimers.current.forEach((h) => clearTimeout(h)), []);
  // refresh when the window regains focus, e.g. after a game session
  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const viewNav = useRef<Record<Tab, Handler>>({ home: () => false, library: () => false, stats: () => false });
  const detailNav = useRef<Handler>(() => false);
  const settingsNav = useRef<Handler>(() => false);
  const collectNav = useRef<Handler>(() => false);
  const bindHome = useCallback((h: Handler) => { viewNav.current.home = h; }, []);
  const bindLibrary = useCallback((h: Handler) => { viewNav.current.library = h; }, []);
  const bindStats = useCallback((h: Handler) => { viewNav.current.stats = h; }, []);
  const bindDetail = useCallback((h: Handler) => { detailNav.current = h; }, []);
  const bindSettings = useCallback((h: Handler) => { settingsNav.current = h; }, []);
  const bindCollect = useCallback((h: Handler) => { collectNav.current = h; }, []);

  const games = lib?.games ?? [];
  const detail = detailId != null ? games.find((g) => g.appid === detailId) ?? null : null;
  const openGame = useCallback((g: Game) => setDetailId(g.appid), []);
  const openCollect = useCallback((g: Game) => setCollectId(g.appid), []);
  // "What should I play?" always runs on Home's shelf
  const askPick = useCallback(() => { setTab("home"); setSpinPending(true); }, []);
  const spinStarted = useCallback(() => setSpinPending(false), []);
  const collectGame = collectId != null ? games.find((g) => g.appid === collectId) ?? null : null;
  const homeCollection = homeShelf !== "recent" ? collections.all.find((c) => c.id === homeShelf) : undefined;
  const detailCollections = useMemo(
    () => (detail ? collections.all.filter((c) => c.id !== HIDDEN_ID && c.apps.includes(detail.appid)) : []),
    [detail, collections.all],
  );
  const switchTab = useCallback((x: Tab) => {
    setDetailId(null);
    setVisitedTabs((visited) => visited.has(x) ? visited : new Set(visited).add(x));
    setTab(x);
  }, []);
  const typedTaken = useCallback(() => setTyped(""), []);
  const openLibrary = useCallback(() => switchTab("library"), [switchTab]);
  const cycleTab = (d: number) => switchTab(TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]);

  useNav((a) => {
    if (launching) { if (a === "back") setLaunching(null); return; }
    const s = NAV_SOUND[a];
    if (s) playUi(s);
    if (collectGame) { collectNav.current(a); return; }
    if (settingsOpen) { settingsNav.current(a); return; }
    if (a === "settings") { setSettingsOpen(true); return; }
    if (a === "sound") { setMuted((m) => !m); return; }
    if (detail) { detailNav.current(a); return; }
    if (a === "random") { askPick(); return; }
    // Esc during the switch to Home, before the spin has started, cancels it too
    if (a === "back" && spinPending) { setSpinPending(false); return; }
    if (viewNav.current[tab](a)) return;
    if (a === "prevTab") cycleTab(-1);
    else if (a === "nextTab") cycleTab(1);
    else if (a === "back" && tab !== "home") setTab("home");
    else if (a === "search") switchTab("library");
  }, (char) => {
    if (launching || collectGame || settingsOpen) return;
    switchTab("library");
    setSpinPending(false);
    setTyped((s) => s + char);
  });

  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if (e.key === "F11") {
        e.preventDefault();
        const w = getCurrentWindow();
        w.setFullscreen(!(await w.isFullscreen()));
      } else if (e.key === "F5") {
        e.preventDefault();
        refresh();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reload]);

  const totalHours = useMemo(() => Math.round(games.reduce((s, g) => s + g.playtimeMinutes, 0) / 60), [games]);
  const onFocusGame = useCallback((g?: Game) => setFocusGame(g), []);
  useAccent(detail ?? focusGame);

  if (error && !lib) {
    return (
      <div className="app">
        <TopBar tab={tab} setTab={switchTab} totalHours={0} onSettings={() => setSettingsOpen(true)} />
        <div className="message">
          <h1>{t("app.errTitle")}</h1>
          <p>{t("app.errText", { e: error })}</p>
        </div>
      </div>
    );
  }

  const homeVideo = trailers && tab === "home" && !detail && !settingsOpen && !collectGame && !launching && active;
  // interface sounds stay quiet while the window is idle or a trailer plays with sound
  const trailerAudible = !muted && ((homeVideo && videoOn) || (!!detail && trailers && active));
  setUiSoundLevel(uiSound);
  setUiSoundBlocked(!active || trailerAudible);

  return (
    <div className="app">
      <Backdrop
        game={detail ? undefined : focusGame}
        dim={tab !== "home"}
        video={homeVideo}
        muted={muted}
        onVideo={setVideoOn}
        trailers={trailers}
      />
      <TopBar
        tab={tab}
        setTab={switchTab}
        userName={lib?.userName}
        avatar={localFile(lib?.avatar)}
        totalHours={totalHours}
        onSettings={() => setSettingsOpen(true)}
      />
      <main className="view">
        {!lib ? (
          <div className="loading" aria-live="polite">
            <span className="loading-bar" />
            {t("app.loading")}
          </div>
        ) : (
          <>
          {visitedTabs.has("home") && <div className={`view-pane ${tab === "home" ? "is-active" : ""}`} aria-hidden={tab !== "home"}>
                <Home
                  games={games}
                  total={games.length}
                  favs={favs}
                  toggleFav={toggle}
                  onFocusGame={onFocusGame}
                  onOpenLibrary={openLibrary}
                  onOpenGame={openGame}
                  onCollect={openCollect}
                  shelf={homeCollection}
                  hidden={collections.hidden}
                  spinPending={spinPending}
                  onSpinStarted={spinStarted}
                  onRandom={askPick}
                  downloads={downloads}
                  onLaunch={launch}
                  onSteamJob={watchSteamJob}
                  onRemoved={refresh}
                  bindNav={bindHome}
                />
          </div>}
          {visitedTabs.has("library") && <div className={`view-pane ${tab === "library" ? "is-active" : ""}`} aria-hidden={tab !== "library"}>
                <Library
                  games={games}
                  favs={favs}
                  toggleFav={toggle}
                  onFocusGame={onFocusGame}
                  onOpenGame={openGame}
                  onCollect={openCollect}
                  collections={collections.all}
                  hidden={collections.hidden}
                  downloads={downloads}
                  bindNav={bindLibrary}
                  typed={typed}
                  onTypedTaken={typedTaken}
                />
          </div>}
          {visitedTabs.has("stats") && <div className={`view-pane ${tab === "stats" ? "is-active" : ""}`} aria-hidden={tab !== "stats"}>
                <Stats lib={lib} onOpenGame={openGame} onFocusGame={onFocusGame} bindNav={bindStats} />
          </div>}
          </>
        )}
      </main>
      <AnimatePresence>
        {detail && (
          <Detail
            key={detail.appid}
            game={detail}
            fav={favs.has(detail.appid)}
            toggleFav={toggle}
            onCollect={openCollect}
            inCollections={detailCollections}
            sessions={lib?.history.sessions ?? []}
            download={downloads.get(detail.appid)}
            onLaunch={launch}
            onSteamJob={watchSteamJob}
            onRemoved={refresh}
            onClose={() => setDetailId(null)}
            bindNav={bindDetail}
            active={active && trailers && !settingsOpen && !collectGame}
            muted={muted}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {settingsOpen && (
          <Settings
            onClose={() => setSettingsOpen(false)}
            bindNav={bindSettings}
            steamPath={lib?.steamPath}
            gameCount={games.length}
            collections={collections.all}
            sources={lib?.sources ?? []}
            localGames={lib?.localGames ?? []}
            onLocalChanged={refresh}
            openRow={demoRow ?? undefined}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {collectGame && (
          <CollectionsMenu
            key={collectGame.appid}
            game={collectGame}
            fav={favs.has(collectGame.appid)}
            toggleFav={toggle}
            collections={collections}
            onClose={() => setCollectId(null)}
            bindNav={bindCollect}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>{launching && <Launch key={launching.appid} game={launching} />}</AnimatePresence>
      {import.meta.env.DEV && !lib?.demo && <FpsMeter />}
      <Hints
        mode={collectGame ? "collect" : settingsOpen ? "settings" : detail ? "detail" : tab}
        video={detail ? trailers : homeVideo && videoOn}
        muted={muted}
        hidden={settingsOpen || !!collectGame}
      />
    </div>
  );
}
