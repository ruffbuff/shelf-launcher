import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Collection, Game, NavAction } from "../types";
import { Cover } from "./Art";
import { artSources, type ArtKind } from "../lib/steam";
import { warmMediaSources } from "../lib/media-cache";
import { gamesCount, hoursShort } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { HIDDEN_ID } from "../lib/collections";
import { progress, type DownloadInfo } from "../lib/downloads";

type BaseFilter = "all" | "installed" | "favs" | "unplayed" | "updating";
/** A base filter, `s:<source id>`, or `c:<collection id>`. */
type Filter = BaseFilter | `s:${string}` | `c:${string}`;
type Sort = "recent" | "name" | "playtime" | "release" | "size";

const FILTERS: BaseFilter[] = ["all", "installed", "favs", "unplayed", "updating"];
const SORTS: Sort[] = ["recent", "name", "playtime", "release", "size"];
const VIRTUAL_THRESHOLD = 120;
const OVERSCAN_ROWS = 2;

interface Props {
  games: Game[];
  favs: Set<number>;
  toggleFav: (id: number) => void;
  onFocusGame: (g?: Game) => void;
  onOpenGame: (g: Game) => void;
  onCollect: (g: Game) => void;
  collections: Collection[];
  hidden: Set<number>;
  downloads: Map<number, DownloadInfo>;
  bindNav: (h: (a: NavAction) => boolean) => void;
}

/** Small mark for collections that come from the Steam client. */
const SteamMark = () => (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden className="chip-mark">
    <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <circle cx="10" cy="6.5" r="1.7" fill="currentColor" />
    <path d="M2.5 9.5 6.4 11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

const loadPref = <T,>(k: string, d: T): T => (localStorage.getItem(k) as T) || d;

interface CardProps {
  game: Game;
  index: number;
  focused: boolean;
  favorite: boolean;
  download?: DownloadInfo;
  setIndex: React.Dispatch<React.SetStateAction<number>>;
  onOpenGame: (g: Game) => void;
  t: ReturnType<typeof useI18n>["t"];
}

const LibraryCard = memo(function LibraryCard({ game, index, focused, favorite, download, setIndex, onOpenGame, t }: CardProps) {
  return (
    <button
      className={`card ${focused ? "is-focus" : ""}`}
      data-index={index}
      onMouseEnter={() => setIndex(index)}
      onClick={() => onOpenGame(game)}
      tabIndex={-1}
    >
      <div className="card-art">
        <Cover game={game} />
        {favorite && <span className="tile-fav" />}
        <span className="card-source">{t(`source.${game.source}`)}</span>
        {download ? (
          <span className="card-dl" style={{ ["--p" as string]: progress(download) }}>
            <i />
            {download.state === "uninstalling" ? t("dl.uninstalling") : `${Math.floor(progress(download) * 100)}%`}
          </span>
        ) : (
          <span className={`card-badge ${game.installed ? "" : "card-badge--muted"}`}>
            {game.installed ? t("lib.installed") : t("lib.notInstalled")}
          </span>
        )}
      </div>
      <div className="card-meta">
        <span className="card-name">{game.name}</span>
        <span className="card-sub">{game.playtimeMinutes > 0 ? hoursShort(game.playtimeMinutes) : t("lib.neverPlayed")}</span>
      </div>
    </button>
  );
});

export const Library = memo(function Library({ games, favs, toggleFav, onFocusGame, onOpenGame, onCollect, collections, hidden, downloads, bindNav }: Props) {
  const { t } = useI18n();
  const [filterPref, setFilter] = useState<Filter>(() => loadPref("shelf.filter", "all"));
  const sourceIds = useMemo(() => Array.from(new Set(games.map((g) => g.source)).values()).sort(), [games]);
  const filters: Filter[] = useMemo(
    () => [...FILTERS, ...sourceIds.map((source) => `s:${source}` as Filter), ...collections.map((c) => `c:${c.id}` as Filter)],
    [collections, sourceIds],
  );
  // a saved collection filter whose collection is gone falls back to "all"
  const filter: Filter = filters.includes(filterPref) ? filterPref : "all";
  const sourceFilter = filter.startsWith("s:") ? filter.slice(2) : undefined;
  const coll = filter.startsWith("c:") ? collections.find((c) => `c:${c.id}` === filter) : undefined;
  const [sort, setSort] = useState<Sort>(() => loadPref("shelf.sort", "recent"));
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [idx, setIdx] = useState(0);
  const [cols, setCols] = useState(6);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(720);
  const [rowHeight, setRowHeight] = useState(320);
  const gridRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollTopRef = useRef(0);
  const scrollFrame = useRef<number | null>(null);
  const lastDirectionalNav = useRef(0);

  useEffect(() => () => {
    if (scrollFrame.current != null) cancelAnimationFrame(scrollFrame.current);
  }, []);

  useEffect(() => { localStorage.setItem("shelf.filter", filterPref); }, [filterPref]);
  useEffect(() => { localStorage.setItem("shelf.sort", sort); }, [sort]);

  const list = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const inColl = coll ? new Set(coll.apps) : null;
    const showHidden = coll?.id === HIDDEN_ID;
    let l = games.filter((g) => {
      if (inColl && !inColl.has(g.appid)) return false;
      if (!showHidden && hidden.has(g.appid)) return false;
      if (sourceFilter && g.source !== sourceFilter) return false;
      if (filter === "installed" && !g.installed) return false;
      if (filter === "favs" && !favs.has(g.appid)) return false;
      if (filter === "unplayed" && g.playtimeMinutes > 0) return false;
      if (filter === "updating" && !g.updating) return false;
      return !q || g.name.toLowerCase().includes(q) || g.developer?.toLowerCase().includes(q);
    });
    const byName = (a: Game, b: Game) => a.sortName.localeCompare(b.sortName);
    l = [...l].sort((a, b) => {
      if (sort === "recent") return b.lastPlayed - a.lastPlayed || byName(a, b);
      if (sort === "playtime") return b.playtimeMinutes - a.playtimeMinutes || byName(a, b);
      if (sort === "release") return b.releaseDate - a.releaseDate || byName(a, b);
      if (sort === "size") return b.sizeOnDisk - a.sizeOnDisk || byName(a, b);
      return byName(a, b);
    });
    return l;
  }, [games, filter, sourceFilter, coll, hidden, sort, deferredQuery, favs]);

  useEffect(() => {
    setIdx(0);
    setScrollTop(0);
    gridRef.current?.scrollTo({ top: 0 });
  }, [filter, sort, query]);
  const focused = list[Math.min(idx, list.length - 1)];
  // Changing the focused card is cheap; changing the full-screen backdrop is
  // not. Let keyboard/gamepad bursts settle before decoding and blurring the
  // next hero image, so rapid library navigation stays on the compositor.
  useEffect(() => {
    const timer = window.setTimeout(() => onFocusGame(focused), 120);
    return () => window.clearTimeout(timer);
  }, [focused, onFocusGame]);

  // Decode/cache only the small window around the focused card. The bounded
  // preloader keeps a large library responsive while making the next move
  // feel immediate.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const radius = Math.max(cols * 2, 8);
      const nearby = list.slice(Math.max(0, idx - radius), Math.min(list.length, idx + radius + 1));
      const kinds: ArtKind[] = ["cover", "hero"];
      warmMediaSources(nearby.flatMap((game) => kinds
        .map((kind) => artSources(game, kind)[0])
        .filter((src): src is string => Boolean(src))));
    }, 140);
    return () => window.clearTimeout(timer);
  }, [cols, idx, list]);

  // column count follows the CSS grid
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const n = style.gridTemplateColumns.split(" ").filter(Boolean).length;
      setCols(Math.max(1, n));
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const gapX = parseFloat(style.columnGap) || 20;
      const gapY = parseFloat(style.rowGap) || 30;
      const width = Math.max(1, (el.clientWidth - padX - gapX * (n - 1)) / Math.max(1, n));
      setRowHeight(Math.max(280, Math.round(width * 1.5 + 44 + gapY)));
      setViewportHeight(el.clientHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const virtual = list.length > VIRTUAL_THRESHOLD;
  const totalRows = Math.ceil(list.length / cols);
  const focusRow = Math.floor(idx / cols);
  const firstRow = virtual ? Math.max(0, Math.min(totalRows, Math.floor(scrollTop / rowHeight) - OVERSCAN_ROWS)) : 0;
  const visibleRows = Math.max(1, Math.ceil(viewportHeight / rowHeight) + OVERSCAN_ROWS * 2);
  const lastRow = virtual ? Math.min(totalRows, firstRow + visibleRows) : totalRows;
  const renderStart = firstRow * cols;
  const renderEnd = Math.min(list.length, lastRow * cols);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const smooth = performance.now() - lastDirectionalNav.current > 180;
    if (virtual && (focusRow < firstRow || focusRow >= lastRow)) {
      grid.scrollTo({ top: Math.max(0, focusRow * rowHeight - rowHeight * OVERSCAN_ROWS), behavior: smooth ? "smooth" : "auto" });
      return;
    }
    grid.querySelector<HTMLElement>(`[data-index="${idx}"]`)?.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" });
  }, [idx, virtual, focusRow, firstRow, lastRow, rowHeight]);

  const cycle = <T,>(arr: T[], cur: T, d: number) => arr[(arr.indexOf(cur) + d + arr.length) % arr.length];

  bindNav((a) => {
    const n = list.length;
    const maxIdx = Math.max(0, n - 1);
    if (a === "left" || a === "right" || a === "up" || a === "down") lastDirectionalNav.current = performance.now();
    if (a === "search") { searchRef.current?.focus(); return true; }
    if (document.activeElement === searchRef.current) {
      if (a === "down" || a === "ok") { searchRef.current?.blur(); return true; }
      return a !== "back" ? true : (searchRef.current?.blur(), true);
    }
    if (a === "left") setIdx((i) => Math.max(0, i - 1));
    else if (a === "right") setIdx((i) => Math.min(maxIdx, i + 1));
    else if (a === "down") setIdx((i) => Math.min(maxIdx, i + cols));
    else if (a === "up") {
      if (idx < cols) searchRef.current?.focus();
      else setIdx((i) => Math.max(0, i - cols));
    }
    else if (a === "ok" && focused) onOpenGame(focused);
    else if (a === "menu" && focused) toggleFav(focused.appid);
    else if (a === "collect" && focused) onCollect(focused);
    else if (a === "prevFilter" || a === "nextFilter") setFilter(cycle(filters, filter, a === "prevFilter" ? -1 : 1));
    else return false;
    return true;
  });

  return (
    <div className="library">
      <header className="lib-head">
        <div className="lib-heading">
          <h1>{t("lib.title")}</h1>
          <span className="lib-count">{gamesCount(list.length)}</span>
        </div>
        <div className="lib-tools">
          <div className="chips" role="tablist">
            {FILTERS.map((f) => (
              <button key={f} className={`chip ${filter === f ? "is-on" : ""}`} onClick={() => setFilter(f)} tabIndex={-1}>
                {t(`lib.filter.${f}`)}
              </button>
            ))}
          </div>
          {sourceIds.length > 1 && (
            <div className="chips chips--source" role="tablist" aria-label={t("lib.sources")}>
              {sourceIds.map((source) => {
                const f = `s:${source}` as Filter;
                const label = ["steam", "epic", "gog", "local"].includes(source) ? t(`source.${source}`) : source;
                return (
                  <button key={source} className={`chip ${filter === f ? "is-on" : ""}`} onClick={() => setFilter(f)} tabIndex={-1}>
                    {label}
                  </button>
                );
              })}
            </div>
          )}
          {collections.length > 0 && (
            <div className="chips chips--coll" role="tablist" aria-label={t("coll.title")}>
              {collections.map((c) => {
                const f = `c:${c.id}` as Filter;
                return (
                  <button
                    key={c.id}
                    className={`chip ${filter === f ? "is-on" : ""}`}
                    onClick={() => setFilter(f)}
                    title={c.steam ? t("coll.fromSteam") : undefined}
                    tabIndex={-1}
                  >
                    {c.steam && <SteamMark />}
                    {c.name}
                  </button>
                );
              })}
            </div>
          )}
          <button className="chip chip--sort" onClick={() => setSort(cycle(SORTS, sort, 1))} tabIndex={-1} title={t("lib.sortHint")}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t(`lib.sort.${sort}`)}
          </button>
          <label className="search">
            <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
              <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="m16 16 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("lib.search")}
              spellCheck={false}
            />
          </label>
        </div>
      </header>

      {list.length === 0 ? (
        <div className="empty">
          <p>
            {query
              ? t("lib.emptyQuery", { q: query })
              : filter === "favs"
                ? t("lib.emptyFavs")
                : coll && !coll.steam
                  ? t("lib.emptyColl")
                  : t("lib.empty")}
          </p>
        </div>
      ) : null}

      <div
        className={`grid ${virtual ? "grid--virtual" : ""}`}
        ref={gridRef}
        onScroll={(e) => {
          scrollTopRef.current = e.currentTarget.scrollTop;
          if (scrollFrame.current != null) return;
          scrollFrame.current = requestAnimationFrame(() => {
            scrollFrame.current = null;
            setScrollTop(scrollTopRef.current);
          });
        }}
      >
        {virtual && renderStart > 0 && <div className="grid-spacer" style={{ height: firstRow * rowHeight }} aria-hidden />}
        {list.slice(renderStart, renderEnd).map((g, offset) => {
          const i = renderStart + offset;
          return <LibraryCard key={g.appid} game={g} index={i} focused={i === idx} favorite={favs.has(g.appid)} download={downloads.get(g.appid)} setIndex={setIdx} onOpenGame={onOpenGame} t={t} />;
        })}
        {virtual && renderEnd < list.length && <div className="grid-spacer" style={{ height: (totalRows - lastRow) * rowHeight }} aria-hidden />}
      </div>
    </div>
  );
});
