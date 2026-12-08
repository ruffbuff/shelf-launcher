/**
 * Tiny interface sounds, synthesized with WebAudio (no files). One shared
 * AudioContext, created on the first sound (a key press has happened by then,
 * so the autoplay policy lets it run).
 */

export type UiSound = "move" | "select" | "back" | "fav" | "tab" | "tick" | "land";
export type UiSoundLevel = "off" | "quiet" | "medium" | "loud";
export const UI_SOUND_LEVELS: UiSoundLevel[] = ["off", "quiet", "medium", "loud"];

const LEVEL_GAIN: Record<UiSoundLevel, number> = { off: 0, quiet: 0.05, medium: 0.1, loud: 0.18 };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let level: UiSoundLevel = "quiet";
let blocked = false;
let played = 0;

/** Volume from Settings. */
export function setUiSoundLevel(l: UiSoundLevel) {
  level = l;
  if (master) master.gain.value = LEVEL_GAIN[l];
}

/** True while the window is idle or a trailer is playing with sound. */
export function setUiSoundBlocked(b: boolean) {
  blocked = b;
}

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!ctx) {
    try {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = LEVEL_GAIN[level];
      master.connect(ctx.destination);
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended") void ctx.resume();
  return { ctx, out: master! };
}

/** One enveloped oscillator note: quick attack, exponential decay. */
function tone(
  a: { ctx: AudioContext; out: GainNode },
  freq: number,
  at: number,
  dur: number,
  opts: { type?: OscillatorType; gain?: number; to?: number } = {},
) {
  const t = a.ctx.currentTime + at;
  const osc = a.ctx.createOscillator();
  const g = a.ctx.createGain();
  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(freq, t);
  if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(opts.gain ?? 1, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(a.out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

/** A short band-passed noise puff, for tab switches. */
function swish(a: { ctx: AudioContext; out: GainNode }, dur: number, freq: number, gain: number) {
  const t = a.ctx.currentTime;
  const len = Math.ceil(a.ctx.sampleRate * dur);
  const buf = a.ctx.createBuffer(1, len, a.ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.ctx.createBufferSource();
  src.buffer = buf;
  const bp = a.ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(freq, t);
  bp.frequency.exponentialRampToValueAtTime(freq * 2, t + dur);
  bp.Q.value = 1.2;
  const g = a.ctx.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(a.out);
  src.start(t);
}

export function playUi(kind: UiSound) {
  if (level === "off" || blocked) return;
  const a = audio();
  if (!a) return;
  played++;
  switch (kind) {
    case "move":
      tone(a, 760, 0, 0.045, { type: "triangle", gain: 0.55 });
      break;
    case "tick":
      tone(a, 1250, 0, 0.025, { type: "triangle", gain: 0.35 });
      break;
    case "select":
      tone(a, 660, 0, 0.07, { gain: 0.8 });
      tone(a, 990, 0.05, 0.1, { gain: 0.7 });
      break;
    case "back":
      tone(a, 620, 0, 0.07, { gain: 0.7 });
      tone(a, 440, 0.05, 0.1, { gain: 0.6 });
      break;
    case "fav":
      tone(a, 880, 0, 0.08, { gain: 0.6 });
      tone(a, 1175, 0.05, 0.08, { gain: 0.55 });
      tone(a, 1568, 0.1, 0.16, { gain: 0.5 });
      break;
    case "tab":
      swish(a, 0.09, 900, 0.9);
      tone(a, 520, 0, 0.06, { type: "triangle", gain: 0.35 });
      break;
    case "land":
      tone(a, 523, 0, 0.5, { gain: 0.5 });
      tone(a, 659, 0.04, 0.5, { gain: 0.45 });
      tone(a, 784, 0.08, 0.6, { gain: 0.45 });
      tone(a, 1047, 0.12, 0.7, { gain: 0.3 });
      break;
  }
}

/** Debug info for the dev overlay. */
export const uiSoundState = () => ({ level, blocked, ctx: ctx?.state ?? "none", played });
