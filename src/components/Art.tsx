import { useState } from "react";
import type { Game } from "../types";
import { artSources, type ArtKind } from "../lib/steam";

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
  if (sources.length === 0) return <>{fallback}</>;
  const src = sources[0];
  const loaded = loadedSrc === src;
  return (
    <img
      key={src}
      src={src}
      className={className}
      data-loaded={loaded}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      draggable={false}
      alt=""
      onLoad={() => { loadedArtSources.add(src); setLoadedSrc(src); }}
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
