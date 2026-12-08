import { useEffect, useState } from "react";
import { uiSoundState } from "../lib/sound";

/** Dev-only frame counter, to check the 60 fps cap. */
export function FpsMeter() {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0, raf = 0, last = performance.now();
    const tick = (t: number) => {
      frames++;
      if (t - last >= 1000) { setFps(Math.round((frames * 1000) / (t - last))); frames = 0; last = t; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const snd = uiSoundState();
  return (
    <div style={{ position: "fixed", left: 8, bottom: 8, zIndex: 99, font: "600 12px var(--font)", color: "#9f9", background: "#000a", padding: "2px 6px", borderRadius: 4 }}>
      {fps} fps · audio {snd.ctx} {snd.level}{snd.blocked ? " blocked" : ""} · {snd.played}
    </div>
  );
}
