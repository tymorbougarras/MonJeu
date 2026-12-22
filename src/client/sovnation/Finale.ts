/**
 * The last moment of a game, before the end screen: the camera frames the
 * country that won or fell, the interface steps back, and the scene is played
 * over the map (FinalePainter.ts). A click or a key goes straight to the end
 * screen; so does anyone who asked for less motion.
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import type { Colord } from "colord";
import { playCue, stopCue } from "../sound/CuePlayer";
import { prefersReducedMotion } from "../utilities/ReducedMotion";
import type { PlayerView } from "../view";
import {
  CREST,
  FinalePainter,
  FLAG_H,
  FLAG_W,
  type FlagPixels,
  type Rgb,
} from "./FinalePainter";
import { DEFEAT, VICTORY } from "./FinaleTimes";

export interface FinaleScene {
  kind: "victory" | "defeat";
  /** "You won!" */
  title: string;
  /** Over the title: the country it is about. */
  country: string;
  /** Under it: how long, how much land. */
  line: string;
  /** The country's flag, if it has one. */
  flag: string | null;
  /** Its two tones. */
  tones: readonly [Rgb, Rgb];
}

/** The country a scene is about, as it is drawn on the map. */
export function onStage(
  country: PlayerView,
): Pick<FinaleScene, "country" | "flag" | "tones"> {
  const tone = ({ rgba: { r, g, b } }: Colord): Rgb => [r, g, b];
  const flag = country.cosmetics.flag;
  return {
    country: country.displayName(),
    flag: flag ? assetUrl(flag) : null,
    tones: [tone(country.territoryColor()), tone(country.borderColor())],
  };
}

/** Rows of painted pixels on the screen, whatever its size. */
const ROWS = 225;
/** Pictures a second: pixel art moves by steps. */
const FRAME_MS = 1000 / 24;
/** How long the scene takes to leave once the end screen opens. */
const LEAVE_MS = 700;
/** Whoever was still giving orders doesn't skip it by mistake. */
const DEAF_MS = 1200;
const ON = "sov-finale-on";

/** Whether there is a scene to play here and now. */
export function finalePlays(): boolean {
  return (
    document.body.classList.contains("in-game") &&
    !document.hidden &&
    !prefersReducedMotion()
  );
}

/** Plays it; resolves when the end screen may open. */
export async function playFinale(scene: FinaleScene): Promise<void> {
  const root = document.createElement("sov-finale");
  root.dataset.kind = scene.kind;
  root.setAttribute("aria-hidden", "true");
  const canvas = document.createElement("canvas");
  const pixel = Math.max(2, Math.round(window.innerHeight / ROWS));
  canvas.width = Math.ceil(window.innerWidth / pixel);
  canvas.height = Math.ceil(window.innerHeight / pixel);
  root.style.setProperty("--crest", `${CREST * pixel}px`);
  const ctx = canvas.getContext("2d");
  if (ctx === null) return;
  root.append(canvas, words(scene));
  document.body.append(root);
  document.body.classList.add(ON);
  // The music starts now: the picture and its sounds keep to its clock, even
  // if the flag comes late.
  const start = performance.now();
  const cue = `state/${scene.kind}-scene` as const;
  playCue(cue, { from: 0 });

  const painter = new FinalePainter(
    ctx,
    canvas.width,
    canvas.height,
    scene.kind,
    scene.tones,
    await flagPixels(scene.flag),
  );
  const times = scene.kind === "victory" ? VICTORY : DEFEAT;
  let raf = 0;
  let last = -Infinity;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (now - last < FRAME_MS) return;
    last = now;
    painter.paint(Math.max(0, (now - start) / 1000));
  };
  raf = requestAnimationFrame(frame);

  await new Promise<void>((done) => {
    const over = () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", skip, true);
      window.removeEventListener("keydown", skip, true);
      done();
    };
    const skip = (e: Event) => {
      // The click that skips the scene is no order on the map.
      e.stopImmediatePropagation();
      const held = e instanceof KeyboardEvent && e.repeat;
      if (held || performance.now() - start <= DEAF_MS) return;
      // What is no longer seen is no longer heard; the music plays on.
      stopCue(cue);
      over();
    };
    const timer = setTimeout(over, times.opens * 1000);
    window.addEventListener("pointerdown", skip, true);
    window.addEventListener("keydown", skip, true);
  });

  // The confetti go on falling behind the end screen while it opens.
  root.classList.add("sovf-leaving");
  document.body.classList.remove(ON);
  setTimeout(() => {
    cancelAnimationFrame(raf);
    root.remove();
  }, LEAVE_MS);
}

function words({ kind, title, country, line }: FinaleScene): HTMLElement {
  const box = document.createElement("div");
  box.className = "sovf-words";
  const at = kind === "victory" ? VICTORY.title : DEFEAT.title;
  box.style.setProperty("--at", `${at}s`);
  const over = document.createElement("p");
  over.className = "sovf-country";
  over.textContent = country;
  const big = document.createElement("p");
  big.className = "sovf-title";
  // Letter by letter, but never cut inside a word.
  let n = 0;
  for (const word of title.split(" ")) {
    const span = document.createElement("span");
    for (const letter of word) {
      const l = document.createElement("i");
      l.textContent = letter;
      l.style.setProperty("--n", String(n++));
      span.append(l);
    }
    big.append(span, " ");
  }
  const under = document.createElement("p");
  under.className = "sovf-line";
  under.textContent = line;
  box.append(over, big, under);
  return box;
}

/** The flag's picture, brought down to the size it is painted at. */
export async function flagPixels(
  url: string | null,
): Promise<FlagPixels | null> {
  if (url === null) return null;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await Promise.race([
      img.decode(),
      new Promise((_, late) => setTimeout(() => late(new Error("late")), 400)),
    ]);
    const c = document.createElement("canvas");
    c.width = FLAG_W;
    c.height = FLAG_H;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (ctx === null) return null;
    ctx.drawImage(img, 0, 0, FLAG_W, FLAG_H);
    const { data } = ctx.getImageData(0, 0, FLAG_W, FLAG_H);
    return { w: FLAG_W, h: FLAG_H, data };
  } catch {
    return null;
  }
}
