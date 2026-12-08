import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import type { Game, NavAction } from "../types";
import type { Collections } from "../lib/collections";
import { useI18n } from "../lib/i18n";

interface Props {
  game: Game;
  fav: boolean;
  toggleFav: (id: number) => void;
  collections: Collections;
  onClose: () => void;
  bindNav: (h: (a: NavAction) => boolean) => void;
}

type Row = { kind: "fav" } | { kind: "col"; id: string; name: string; on: boolean; count: number } | { kind: "new" };

const Check = ({ on }: { on: boolean }) => (
  <span className={`coll-check ${on ? "is-on" : ""}`} aria-hidden>
    {on && (
      <svg viewBox="0 0 16 16" width="14" height="14">
        <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )}
  </span>
);

/** Side sheet for putting one game into favorites and collections. */
export function CollectionsMenu({ game, fav, toggleFav, collections, onClose, bindNav }: Props) {
  const { t } = useI18n();
  const [row, setRow] = useState(0);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const own = collections.all.filter((c) => !c.steam);
  const fromSteam = collections.all.filter((c) => c.steam && c.apps.includes(game.appid));
  const rows: Row[] = [
    { kind: "fav" },
    ...own.map((c) => ({ kind: "col" as const, id: c.id, name: c.name, on: c.apps.includes(game.appid), count: c.apps.length })),
    { kind: "new" },
  ];
  const cur = rows[Math.min(row, rows.length - 1)];

  useEffect(() => { setConfirm(null); }, [row]);

  const create = () => {
    const name = draft.trim();
    if (!name) return;
    collections.create(name, game.appid);
    setDraft("");
    setRow((r) => r + 1); // the list grew by one; stay on the "new" row
  };

  const activate = (r: Row) => {
    if (r.kind === "fav") toggleFav(game.appid);
    else if (r.kind === "col") collections.toggle(r.id, game.appid);
    else inputRef.current?.focus();
  };

  const remove = (id: string) => {
    if (confirm === id) { collections.remove(id); setConfirm(null); }
    else setConfirm(id);
  };

  bindNav((a) => {
    if (editing) {
      // Escape already blurred the field; Enter creates; arrows leave the field
      if (a === "ok") create();
      else if (a === "up" || a === "down") {
        inputRef.current?.blur();
        if (a === "up") setRow(rows.length - 2);
      }
      return true;
    }
    if (a === "up") setRow((i) => Math.max(0, i - 1));
    else if (a === "down") setRow((i) => Math.min(rows.length - 1, i + 1));
    else if (a === "ok") activate(cur);
    else if (a === "remove" && cur.kind === "col") remove(cur.id);
    else if (a === "back" || a === "collect") onClose();
    return true;
  });

  return (
    <motion.div className="sheet-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.aside
        className="sheet"
        role="dialog"
        aria-label={t("coll.title")}
        initial={{ x: 40, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: 40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 36 }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-head">
          <div className="coll-head">
            <h2>{t("coll.title")}</h2>
            <span className="coll-game">{game.name}</span>
          </div>
          <button className="sheet-close" onClick={onClose} aria-label={t("hint.close")} tabIndex={-1}>
            <svg viewBox="0 0 12 12" width="14" height="14"><path d="m2.5 2.5 7 7m0-7-7 7" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
        </header>

        <div className="coll-rows" role="listbox" aria-multiselectable>
          {rows.map((r, i) => {
            const focus = i === row;
            const cls = `coll-row ${focus ? "is-focus" : ""}`;
            if (r.kind === "new") {
              return (
                <label key="new" className={`${cls} coll-row--new`} onMouseEnter={() => setRow(i)}>
                  <span className="coll-plus" aria-hidden>+</span>
                  <input
                    ref={inputRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onFocus={() => { setEditing(true); setRow(i); }}
                    onBlur={() => setEditing(false)}
                    placeholder={t("coll.newPlaceholder")}
                    maxLength={40}
                    spellCheck={false}
                  />
                  {editing && draft.trim() && <kbd>Enter</kbd>}
                </label>
              );
            }
            const on = r.kind === "fav" ? fav : r.on;
            return (
              <div
                key={r.kind === "fav" ? "fav" : r.id}
                className={`${cls} ${r.kind === "fav" ? "coll-row--fav" : ""}`}
                role="option"
                aria-selected={on}
                onMouseEnter={() => setRow(i)}
                onClick={() => activate(r)}
              >
                <Check on={on} />
                <span className="coll-name">{r.kind === "fav" ? t("lib.filter.favs") : r.name}</span>
                {r.kind === "col" && (
                  confirm === r.id ? (
                    <span className="coll-confirm">{t("coll.confirmDelete")}</span>
                  ) : (
                    <span className="coll-count">{r.count}</span>
                  )
                )}
                {r.kind === "col" && (
                  <button
                    className="coll-del"
                    onClick={(e) => { e.stopPropagation(); remove(r.id); }}
                    title={t("coll.delete")}
                    aria-label={t("coll.delete")}
                    tabIndex={-1}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                      <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {own.length === 0 && <p className="coll-note">{t("coll.emptyNote")}</p>}
        {fromSteam.length > 0 && (
          <p className="coll-note">{t("coll.inSteam", { list: fromSteam.map((c) => c.name).join(", ") })}</p>
        )}
      </motion.aside>
    </motion.div>
  );
}
