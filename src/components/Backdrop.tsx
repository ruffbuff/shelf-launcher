import { memo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Game } from "../types";
import { Art } from "./Art";
import { TrailerVideo } from "./TrailerVideo";

interface Props {
  game?: Game;
  /** blurred, quiet backdrop (library, stats) */
  dim?: boolean;
  video: boolean;
  muted: boolean;
  onVideo?: (ready: boolean) => void;
  trailers: boolean;
}

/** Full-bleed hero art of the focused game, cross-fading on change; a trailer fades in on top. */
export const Backdrop = memo(function Backdrop({ game, dim = false, video, muted, onVideo, trailers }: Props) {
  return (
    <div className={`backdrop ${dim ? "backdrop--dim" : ""}`} aria-hidden>
      <AnimatePresence initial={false}>
        {game && (
          <motion.div
            key={game.appid}
            className="backdrop-layer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: "easeOut" }}
          >
            <div className="kenburns">
              <Art
                game={game}
                kind="hero"
                eager
                className="backdrop-img"
                fallback={<Art game={game} kind="header" eager className="backdrop-img backdrop-img--soft" />}
              />
            </div>
            {!dim && trailers && <TrailerVideo appid={game.appid} localVideo={game.art.video} playing={video} muted={muted} onReady={onVideo} />}
          </motion.div>
        )}
      </AnimatePresence>
      {dim && (
        <div className="aurora">
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      <div className="backdrop-shade" />
      <div className="backdrop-tint" />
    </div>
  );
});
