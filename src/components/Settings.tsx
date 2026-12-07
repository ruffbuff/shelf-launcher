import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import type { Collection, LocalGame, NavAction, SourceInfo } from "../types";
import { LOCALES, useI18n, type Locale } from "../lib/i18n";
import { useSettings } from "../lib/settings";
import { HIDDEN_ID } from "../lib/collections";
import { PICK_POOLS, type PickPool } from "../lib/pick";
import { UI_SOUND_LEVELS, playUi, setUiSoundLevel, type UiSoundLevel } from "../lib/sound";
import { addLocalGame, pickLocalFolder, removeLocalGame, scanLocalFolder } from "../lib/local";
import { getItem, setItem } from "../lib/store";

interface Props {
  onClose: () => void;
  bindNav: (h: (a: NavAction) => boolean) => void;
  steamPath?: string;
  gameCount: number;
  collections: Collection[];
  sources: SourceInfo[];
  localGames: LocalGame[];
  onLocalChanged: () => void;
  /** Row selected when the sheet opens. */
  openRow?: string;
}

interface Row<T> {
  id: string;
  label: string;
  note?: string;
  options: { value: T; label: string }[];
  value: T;
  set: (v: T) => void;
}

/** Side sheet with the app's few settings; fully drivable by keys or a gamepad. */
export function Settings({ onClose, bindNav, steamPath, gameCount, collections, sources, localGames, onLocalChanged, openRow }: Props) {
  const { t, locale, setLocale } = useI18n();
  const { trailers, setTrailers, muted, setMuted, homeShelf, setHomeShelf, pickPool, setPickPool, uiSound, setUiSound, minimizeOnLaunch, setMinimizeOnLaunch, findGames, setFindGames } = useSettings();
  const [row, setRow] = useState(0);
  const [localFolder, setLocalFolder] = useState(() => getItem("shelf.localFolder") || "");
  const [localCandidates, setLocalCandidates] = useState<LocalGame[]>([]);
  const [scanningLocal, setScanningLocal] = useState(false);
  const [localError, setLocalError] = useState("");
  const rowsRef = useRef<HTMLDivElement>(null);
  // on short windows the list scrolls; keep the selected row in view
  useEffect(() => {
    rowsRef.current?.children[row]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [row]);

  const onOff = [
    { value: true, label: t("set.on") },
    { value: false, label: t("set.off") },
  ];
  const rows = [
    {
      id: "lang", label: t("set.language"),
      options: LOCALES.map((l) => ({ value: l.id, label: l.label })),
      value: locale, set: (v: Locale) => setLocale(v),
    } as Row<Locale>,
    { id: "trailers", label: t("set.trailers"), note: t("set.trailersNote"), options: onOff, value: trailers, set: setTrailers } as Row<boolean>,
    { id: "sound", label: t("set.sound"), options: onOff, value: !muted, set: (v: boolean) => setMuted(!v) } as Row<boolean>,
  ] as Row<unknown>[];
  rows.push({
    id: "findGames", label: t("set.findGames"), note: t("set.findGamesNote"),
    options: onOff, value: findGames,
    set: (v: boolean) => { setFindGames(v); if (v && !findGames) onLocalChanged(); },
  } as Row<boolean> as Row<unknown>);
  rows.push({
    id: "minimize", label: t("set.minimize"), note: t("set.minimizeNote"),
    options: onOff, value: minimizeOnLaunch, set: setMinimizeOnLaunch,
  } as Row<boolean> as Row<unknown>);
  rows.push({
    id: "uiSound", label: t("set.uiSound"), note: t("set.uiSoundNote"),
    options: UI_SOUND_LEVELS.map((l) => ({ value: l, label: t(`set.uiSound.${l}`) })),
    value: uiSound,
    // play a sample at the new volume right away
    set: (v: UiSoundLevel) => { setUiSound(v); setUiSoundLevel(v); playUi("select"); },
  } as Row<UiSoundLevel> as Row<unknown>);
  rows.push({
    id: "pick", label: t("set.pickPool"), note: t(`set.pickNote.${pickPool}`),
    options: PICK_POOLS.map((p) => ({ value: p, label: t(`set.pick.${p}`) })),
    value: pickPool, set: setPickPool,
  } as Row<PickPool> as Row<unknown>);
  const shelves = collections.filter((c) => c.id !== HIDDEN_ID);
  if (shelves.length > 0) {
    rows.push({
      id: "shelf", label: t("set.homeShelf"), note: t("set.homeShelfNote"),
      options: [{ value: "recent", label: t("set.shelfRecent") }, ...shelves.map((c) => ({ value: c.id, label: c.name }))],
      // a shelf whose collection was deleted shows as "recent", which is what Home falls back to
      value: shelves.some((c) => c.id === homeShelf) ? homeShelf : "recent",
      set: setHomeShelf,
    } as Row<string> as Row<unknown>);
  }

  useEffect(() => {
    const i = rows.findIndex((r) => r.id === openRow);
    if (i >= 0) setRow(i);
    // once, when the sheet opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const step = (d: number) => {
    const r = rows[row];
    const i = r.options.findIndex((o) => o.value === r.value);
    const next = r.options[(i + d + r.options.length) % r.options.length];
    r.set(next.value);
  };

  const chooseLocalFolder = async () => {
    setLocalError("");
    const folder = await pickLocalFolder();
    if (folder) {
      setItem("shelf.localFolder", folder);
      setLocalFolder(folder);
      setLocalCandidates([]);
      void scanFolder(folder);
      onLocalChanged(); // the new folder is searched right away
    }
  };

  const scanFolder = async (path = localFolder) => {
    if (!path) return;
    setScanningLocal(true); setLocalError("");
    try {
      setLocalCandidates(await scanLocalFolder(path));
    } catch (err) {
      setLocalError(String(err));
    } finally {
      setScanningLocal(false);
    }
  };

  const addGame = async (game: LocalGame) => {
    setLocalError("");
    try {
      await addLocalGame(game.name, game.path, game.args.join(" "), game.workingDir);
      setLocalCandidates((items) => items.filter((item) => item.id !== game.id));
      onLocalChanged();
    } catch (err) {
      setLocalError(String(err));
    }
  };

  const removeGame = async (id: number) => {
    try {
      await removeLocalGame(id);
      onLocalChanged();
    } catch (err) {
      setLocalError(String(err));
    }
  };

  // the automatic search may have added some of them already
  const candidates = localCandidates.filter((c) => !localGames.some((g) => g.id === c.id));

  const addAllGames = async () => {
    for (const game of candidates) await addGame(game);
  };

  bindNav((a) => {
    if (a === "up") setRow((i) => Math.max(0, i - 1));
    else if (a === "down") setRow((i) => Math.min(rows.length - 1, i + 1));
    else if (a === "left") step(-1);
    else if (a === "right" || a === "ok") step(1);
    else if (a === "back" || a === "settings") onClose();
    return true;
  });

  return (
    <motion.div className="sheet-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.aside
        className="sheet"
        role="dialog"
        aria-label={t("set.title")}
        initial={{ x: 40, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: 40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 36 }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-head">
          <h2>{t("set.title")}</h2>
          <button className="sheet-close" onClick={onClose} aria-label={t("hint.close")} tabIndex={-1}>
            <svg viewBox="0 0 12 12" width="14" height="14"><path d="m2.5 2.5 7 7m0-7-7 7" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
        </header>

        <div className="sheet-content">
        <section className="set-sources" aria-labelledby="set-sources-title">
          <h3 id="set-sources-title">{t("set.sources")}</h3>
          <div className="set-source-list">
            {sources.map((source) => (
              <div className="set-source" key={source.id}>
                <span className="set-source-name">{source.name}</span>
                <span className={`set-source-state ${source.connected ? "is-connected" : ""}`}>
                  {source.connected ? t("set.sourceConnected") : t("set.sourceDisconnected")}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="set-local" aria-labelledby="set-local-title">
          <h3 id="set-local-title">{t("set.localTitle")}</h3>
          <p className="set-note">{t("set.localNote")}</p>
          <div className="set-local-scan">
            <button type="button" onClick={chooseLocalFolder}>{t("set.localChooseFolder")}</button>
            <span title={localFolder}>{localFolder || t("set.localFolderNone")}</span>
            <button type="button" className={scanningLocal ? "is-busy" : ""} onClick={() => void scanFolder()} disabled={!localFolder || scanningLocal} aria-busy={scanningLocal}>
              {scanningLocal && <span className="set-local-spinner" aria-hidden />}
              {scanningLocal ? t("set.localScanning") : t("set.localScan")}
            </button>
          </div>
          {localError && <p className="set-local-error">{localError}</p>}
          {candidates.length > 0 && (
            <div className="set-local-candidates">
              <div className="set-local-list-head">
                <span>{t("set.localFound", { n: candidates.length })}</span>
                <button type="button" onClick={addAllGames}>{t("set.localAddAll")}</button>
              </div>
              {candidates.map((game) => (
                <div className="set-local-item" key={game.id}>
                  <span title={game.path}>{game.name}</span>
                  <button type="button" onClick={() => addGame(game)}>{t("set.localAdd")}</button>
                </div>
              ))}
            </div>
          )}
          {localGames.length > 0 && (
            <div className="set-local-list">
              {localGames.map((game) => (
                <div className="set-local-item" key={game.id}>
                  <span title={game.path}>{game.name}</span>
                  <button type="button" onClick={() => removeGame(game.id)} aria-label={`${t("set.localRemove")} ${game.name}`}>×</button>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="sheet-rows" ref={rowsRef}>
          {rows.map((r, i) => (
            <div key={r.id} className={`set-row ${row === i ? "is-focus" : ""}`} onMouseEnter={() => setRow(i)}>
              <div className="set-text">
                <span className="set-label">{r.label}</span>
                {r.note && <span className="set-note">{r.note}</span>}
              </div>
              <div className="segmented" role="radiogroup" aria-label={r.label}>
                {r.options.map((o) => (
                  <button
                    key={String(o.value)}
                    role="radio"
                    aria-checked={o.value === r.value}
                    className={o.value === r.value ? "is-on" : ""}
                    onClick={() => r.set(o.value)}
                    tabIndex={-1}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        </div>

        <p className="sheet-about">{t("set.about", { path: steamPath ?? "?", n: gameCount })}</p>
      </motion.aside>
    </motion.div>
  );
}
