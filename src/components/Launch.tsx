import { motion } from "framer-motion";
import type { Game } from "../types";
import { Art } from "./Art";
import { GameTitle } from "./GameTitle";
import { useI18n } from "../lib/i18n";
import { prefersReducedMotion } from "../lib/pick";

/**
 * Full-screen "launching" moment: the game's hero art swells in behind its logo
 * while Steam starts the game. The App removes it after a few seconds.
 */
export function Launch({ game }: { game: Game }) {
  const { t } = useI18n();
  const still = prefersReducedMotion();
  return (
    <motion.div
      className="launch"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.6 } }}
      transition={{ duration: 0.35 }}
      aria-live="polite"
    >
      <motion.div
        className="launch-art"
        initial={still ? false : { scale: 1.18, filter: "blur(18px) brightness(0.6)" }}
        animate={{ scale: 1.02, filter: "blur(0px) brightness(0.85)" }}
        transition={{ duration: 2.4, ease: [0.16, 1, 0.3, 1] }}
      >
        <Art
          game={game}
          kind="hero"
          eager
          className="launch-img"
          fallback={<Art game={game} kind="header" eager className="launch-img launch-img--soft" />}
        />
      </motion.div>
      <div className="launch-shade" />
      <motion.div
        className="launch-center"
        initial={still ? false : { opacity: 0, y: 24, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.9, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
      >
        <GameTitle game={game} className="launch-title" />
        <div className="launch-status">
          <span className="launch-bar" aria-hidden><i /></span>
          {t("launch.via", { source: t(`source.${game.source}`) })}
        </div>
      </motion.div>
    </motion.div>
  );
}
