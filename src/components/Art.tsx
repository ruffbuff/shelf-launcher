import { useEffect, useRef, useState } from "react";
import type { Game } from "../types";
import { artSources, type ArtKind } from "../lib/steam";
import { cachedMediaSource, memoryMediaSource, persistMediaSource } from "../lib/media-cache";

// Keep failed artwork out of the retry loop when cards remount during
// filtering, navigation, or a library refresh. The browser still owns the
// successful HTTP/file cache; this only remembers definite failures.
const failedArtSources = new Set<string>();
const loadedArtSources = new Set<string>();

interface Props {
  game: Game;
  kind: ArtKind;
  className?: string;
  /** Rendered when every source failed. */
  fallback?: React.ReactNode;
  eager?: boolean;
}

/** Image that walks through local cache → CDN, then shows a fallback. */
export function Art({ game, kind, className, fallback = null, eager }: Props) {
  const [retry, setRetry] = useState(0);
  void retry;
  const sources = artSources(game, kind).filter((src) => !failedArtSources.has(src));
  const [loadedSrc, setLoadedSrc] = useState(() => sources[0] && loadedArtSources.has(sources[0]) ? sources[0] : "");
  const src = sources[0] ?? "";
  const [swap, setSwap] = useState({ src: "", url: "" });
  const displaySrc = swap.src === src ? swap.url : memoryMediaSource(src) ?? src;
  const shownSrc = useRef("");
  const seen = loadedArtSources.has(src);

  useEffect(() => {
    let alive = true;
    void cachedMediaSource(src).then((cached) => {
      // a picture already on screen is not swapped: that would blink
      if (alive && cached && shownSrc.current !== src) setSwap({ src, url: cached });
    });
    return () => { alive = false; };
  }, [src]);

  if (!src) return <>{fallback}</>;
  const loaded = loadedSrc === src;
  return (
    <img
      key={src}
      src={displaySrc}
      className={className}
      data-loaded={loaded}
      // a picture seen before must not wait for the lazy-load check after a remount
      loading={eager || seen ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      draggable={false}
      alt=""
      onLoad={(e) => {
        shownSrc.current = src;
        loadedArtSources.add(src);
        persistMediaSource(src);
        // start the fade only once the bitmap is decoded
        void e.currentTarget.decode().catch(() => {}).then(() => setLoadedSrc(src));
      }}
      onError={() => { failedArtSources.add(src); setRetry((n) => n + 1); }}
    />
  );
}

/** Cover art with a typographic placeholder when nothing exists. */
export function Cover({ game, eager }: { game: Game; eager?: boolean }) {
  return (
    <Art
      game={game}
      kind="cover"
      className="cover-img"
      eager={eager}
      fallback={
        <Art
          game={game}
          kind="header"
          className="cover-img cover-img--header"
          fallback={<div className="cover-ph"><span>{game.name}</span></div>}
        />
      }
    />
  );
}
