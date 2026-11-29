import { useState } from "react";
import type { Game } from "../types";
import { artSources, type ArtKind } from "../lib/steam";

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
  const sources = artSources(game, kind);
  // failure index and loaded flag are tied to the current game/src, so cached
  // images that fire onLoad immediately are never reset afterwards
  const [fail, setFail] = useState({ key: "", i: 0 });
  const [loadedSrc, setLoadedSrc] = useState("");
  const key = `${game.appid}:${kind}`;
  const i = fail.key === key ? fail.i : 0;
  if (i >= sources.length) return <>{fallback}</>;
  const loaded = loadedSrc === sources[i];
  return (
    <img
      key={sources[i]}
      src={sources[i]}
      className={className}
      data-loaded={loaded}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
      alt=""
      onLoad={() => setLoadedSrc(sources[i])}
      onError={() => setFail({ key, i: i + 1 })}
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
