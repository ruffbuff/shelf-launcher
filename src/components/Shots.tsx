import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Screenshot } from "../types";
import { localFile } from "../lib/steam";
import { shortDate } from "../lib/format";
import { useI18n } from "../lib/i18n";

const VISIBLE = 8;

/** Grid of the game's Steam screenshots; the last tile says how many more there are. */
export function ShotGrid({
  shots, focus, onOpen,
}: { shots: Screenshot[]; /** focused tile, or null when the grid isn't the active zone */ focus: number | null; onOpen: (i: number) => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const shown = shots.slice(0, VISIBLE);
  const more = shots.length - shown.length;

  useEffect(() => {
    if (focus == null) return;
    ref.current?.children[Math.min(focus, shown.length - 1)]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focus, shown.length]);

  return (
    <div className="shots" ref={ref}>
      {shown.map((s, i) => (
        <button
          key={s.path}
          className={`shot ${focus === i ? "is-focus" : ""}`}
          onClick={() => onOpen(i)}
          tabIndex={-1}
          title={shortDate(new Date(s.time * 1000))}
        >
          <img src={localFile(s.thumb ?? s.path)} alt="" loading="lazy" decoding="async" draggable={false} />
          {i === shown.length - 1 && more > 0 && <span className="shot-more">{t("shots.more", { n: more })}</span>}
        </button>
      ))}
    </div>
  );
}

/** Full-window viewer; arrows step through, Esc closes (driven by the page's nav). */
export function Lightbox({ shots, index, onClose }: { shots: Screenshot[]; index: number; onClose: () => void }) {
  const { t } = useI18n();
  const s = shots[index];
  return (
    <motion.div
      className="lightbox"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22 }}
      onClick={onClose}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.img
          key={s.path}
          className="lightbox-img"
          src={localFile(s.path)}
          alt=""
          draggable={false}
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.01 }}
          transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
        />
      </AnimatePresence>
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span>{shortDate(new Date(s.time * 1000), true)}</span>
        <span>{t("shots.count", { i: index + 1, n: shots.length })}</span>
      </div>
    </motion.div>
  );
}
