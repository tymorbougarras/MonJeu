/**
 * Key G's sounds, made on the spot instead of played from a file, because
 * the hum has to follow the charge: a low note that rises and opens up with
 * the share of the army absorbed, and a soft thud when the troops arrive.
 * Both sit well under the cues, on the "effects" channel (AudioMixer).
 */
import { audioControls } from "./CuePlayer";

/** The hum's note (Hz) with nobody absorbed, and what a full army adds. */
const HUM_HZ = 82;
const HUM_RISE_HZ = 82;
/** How open the sound is (low-pass, Hz), empty and full. */
const HUM_DARK_HZ = 210;
const HUM_OPEN_HZ = 760;
const HUM_LOUD = 0.11;
const THUD_LOUD = 0.34;
/** Seconds the hum takes to follow the charge, and to die down. */
const FOLLOW_S = 0.12;
const FADE_S = 0.09;

interface Hum {
  ctx: AudioContext;
  body: OscillatorNode;
  fifth: OscillatorNode;
  tone: BiquadFilterNode;
  out: GainNode;
}

let hum: Hum | null = null;

/** The hum at a charge of `share` (0–1), or null to let it die down. */
export function chargeHum(share: number | null): void {
  try {
    if (share === null) stopHum();
    else followCharge(share);
  } catch {
    // No sound is better than no game.
    hum = null;
  }
}

function followCharge(share: number): void {
  const bus = audioControls()?.synth?.("effects") ?? null;
  if (bus === null) {
    stopHum();
    return;
  }
  const { ctx } = bus;
  if (hum === null) {
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = HUM_DARK_HZ;
    tone.Q.value = 1.5;
    const out = ctx.createGain();
    out.gain.value = 0;
    tone.connect(out).connect(bus.out);
    const voice = (type: OscillatorType, hz: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz;
      o.connect(tone);
      o.start();
      return o;
    };
    hum = {
      ctx,
      body: voice("triangle", HUM_HZ),
      fifth: voice("sawtooth", HUM_HZ * 1.5),
      tone,
      out,
    };
  }
  const now = ctx.currentTime;
  const s = Math.max(0, Math.min(1, share));
  const hz = HUM_HZ + HUM_RISE_HZ * s;
  hum.body.frequency.setTargetAtTime(hz, now, FOLLOW_S);
  hum.fifth.frequency.setTargetAtTime(hz * 1.5, now, FOLLOW_S);
  const open = HUM_DARK_HZ + (HUM_OPEN_HZ - HUM_DARK_HZ) * s;
  hum.tone.frequency.setTargetAtTime(open, now, FOLLOW_S);
  hum.out.gain.setTargetAtTime(
    HUM_LOUD * bus.gain * (0.35 + 0.65 * s),
    now,
    FOLLOW_S,
  );
}

function stopHum(): void {
  const h = hum;
  hum = null;
  if (h === null) return;
  const now = h.ctx.currentTime;
  h.out.gain.setTargetAtTime(0, now, FADE_S);
  h.body.onended = () => h.out.disconnect();
  for (const o of [h.body, h.fifth]) o.stop(now + FADE_S * 8);
}

/** Troops arrived: a soft low knock, deeper for a bigger share (0–1). */
export function landingThud(share: number): void {
  try {
    const bus = audioControls()?.synth?.("effects") ?? null;
    if (bus === null) return;
    const { ctx } = bus;
    const now = ctx.currentTime;
    const s = Math.max(0, Math.min(1, share));
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(190 - 50 * s, now);
    o.frequency.exponentialRampToValueAtTime(55, now + 0.16);
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(
      THUD_LOUD * bus.gain * (0.4 + 0.6 * s) + 0.0001,
      now + 0.008,
    );
    out.gain.exponentialRampToValueAtTime(0.0001, now + 0.3 + 0.25 * s);
    o.connect(out).connect(bus.out);
    o.onended = () => out.disconnect();
    o.start(now);
    o.stop(now + 0.6);
  } catch {
    // As above.
  }
}
