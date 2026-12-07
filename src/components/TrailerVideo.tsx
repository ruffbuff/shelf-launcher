import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { getTrailer, localFile } from "../lib/steam";

interface Props {
  appid: number;
  /** true when the store may have a trailer (Steam games only) */
  fromStore: boolean;
  localVideo?: string;
  /** false pauses playback (window idle, overlay open) */
  playing: boolean;
  muted: boolean;
  delay?: number;
  className?: string;
  onReady?: (ready: boolean) => void;
}

/**
 * Streams a game's store trailer (HLS) after a short delay, fading in only
 * once frames are actually playing. Nothing is downloaded to disk.
 */
export function TrailerVideo({ appid, fromStore, localVideo, playing, muted, delay = 1600, className = "", onReady }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  useEffect(() => {
    setReady(false);
    onReady?.(false);
    const video = videoRef.current;
    if (!video) return;
    let hls: Hls | null = null;
    let dead = false;

    const timer = window.setTimeout(async () => {
      if (localVideo) {
        video.src = localFile(localVideo) ?? "";
        video.loop = true;
        if (playingRef.current) video.play().catch(() => {});
        return;
      }
      if (!fromStore || !Hls.isSupported()) return;
      const t = await getTrailer(appid);
      if (dead || !t?.hls) return;
      hls = new Hls({
        startPosition: 2,
        // full-screen backdrop: always allow the best rendition (1080p on Steam)
        capLevelToPlayerSize: false,
        // assume a fast line so ABR does not settle on 480p/720p at the start
        abrEwmaDefaultEstimate: 12_000_000,
        abrBandWidthFactor: 0.9,
        abrBandWidthUpFactor: 0.8,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        enableWorker: true,
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data.fatal) { hls?.destroy(); hls = null; setReady(false); onReady?.(false); }
      });
      hls.attachMedia(video);
      hls.loadSource(t.hls);
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        // start straight at the top rendition; ABR may still step down on a slow line
        const top = data.levels.reduce((best, l, i) => (l.height > (data.levels[best]?.height ?? 0) ? i : best), 0);
        if (hls) { hls.startLevel = top; hls.nextLevel = top; }
        if (playingRef.current) video.play().catch(() => {});
      });
    }, delay);

    const onPlaying = () => { if (!dead) { setReady(true); onReady?.(true); } };
    const onEnded = () => { video.currentTime = 2; video.play().catch(() => {}); };
    video.addEventListener("playing", onPlaying);
    video.addEventListener("ended", onEnded);

    return () => {
      dead = true;
      clearTimeout(timer);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("ended", onEnded);
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appid, fromStore, localVideo]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (playing) { if (v.readyState > 1) v.play().catch(() => {}); }
    else v.pause();
  }, [playing]);

  return (
    <video
      ref={videoRef}
      className={`trailer ${ready ? "is-ready" : ""} ${className}`}
      muted={muted}
      playsInline
      disablePictureInPicture
      aria-hidden
    />
  );
}
