import { useState } from "react";
import type { Game } from "../types";
import { artSources } from "../lib/steam";

/** Game logo, or the name set large when there is no logo. */
export function GameTitle({ game, className = "" }: { game: Game; className?: string }) {
  const srcs = artSources(game, "logo");
  const [state, setState] = useState({ id: game.appid, i: 0 });
  const i = state.id === game.appid ? state.i : 0;
  if (i >= srcs.length) return <h1 className={`title-text ${className}`}>{game.name}</h1>;
  return (
    <img
      key={srcs[i]}
      className={`title-logo ${className}`}
      src={srcs[i]}
      alt={game.name}
      draggable={false}
      onError={() => setState({ id: game.appid, i: i + 1 })}
    />
  );
}
