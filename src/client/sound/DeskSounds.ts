import { cuesAsked, playCue } from "./CuePlayer";
import type { SoundEffect } from "./Sounds";

/**
 * The desk under the hand: every button, tab, switch and slider of the page
 * answers the touch, in the material of the art direction (Sounds.ts picks
 * the set). One listener for the whole page instead of a call in each of its
 * hundred buttons.
 *
 * It is what a click sounds like when it sounds like nothing else: a click
 * that gives an order, opens a drawer or is refused has made its own sound
 * by the time this looks, and gets no second one.
 *
 * An element, or one around it, asks for another one with
 * data-sound="confirm" (or any cue of the "ui" folder), or for silence with
 * data-sound="none".
 */

type DeskCue = SoundEffect extends infer C
  ? C extends `ui/${infer N}`
    ? N
    : never
  : never;

const PRESSABLE = [
  "button",
  "a[href]",
  "summary",
  "select",
  "input[type=checkbox]",
  "input[type=radio]",
  "[role=button]",
  "[role=tab]",
  "[role=option]",
  "[role=menuitem]",
  "[role=radio]",
  "[role=switch]",
  "[role=checkbox]",
].join(",");

const CHOICES = [
  "[role=tab]",
  "[role=option]",
  "[role=radio]",
  "input[type=radio]",
  "select",
].join(",");
const SWITCHES = [
  "[role=switch]",
  "[role=checkbox]",
  "input[type=checkbox]",
  "[aria-pressed]",
].join(",");

/** A drag ticks like a ratchet, it doesn't buzz. */
const TICK_GAP_MS = 60;
/** A window opening longer than this after a touch wasn't opened by it. */
const BY_HAND_MS = 1_500;

let touchedAt = -Infinity;
let tickedAt = -Infinity;

/** What a click on `path` (innermost first) lands on, across shadow roots. */
export function pressed(path: readonly EventTarget[]): Element | null {
  for (const node of path) {
    if (node instanceof Element && node.matches(PRESSABLE)) return node;
  }
  return null;
}

export function isOff(el: Element): boolean {
  return el.matches(":disabled, [aria-disabled=true]");
}

function isOn(el: Element): boolean {
  if (el instanceof HTMLInputElement) return el.checked;
  return (
    el.getAttribute("aria-checked") === "true" ||
    el.getAttribute("aria-pressed") === "true"
  );
}

export function deskCueFor(el: Element): SoundEffect | null {
  const asked = el.closest("[data-sound]")?.getAttribute("data-sound");
  if (asked === "none") return null;
  if (asked) return `ui/${asked as DeskCue}`;
  if (el.matches(SWITCHES)) return isOn(el) ? "ui/on" : "ui/off";
  return el.matches(CHOICES) ? "ui/select" : "ui/tap";
}

/** The window about to be heard, and the last one heard for this touch. */
let drawer: "open" | "close" | null = null;
let heardFor = { touch: -Infinity, which: "" };

/**
 * A window the player has just opened or closed. One that opens by itself (a
 * link followed, the end of the game) makes no noise of its own, and one that
 * takes the place of another is only heard opening.
 */
export function drawerCue(which: "open" | "close"): void {
  if (performance.now() - touchedAt > BY_HAND_MS) return;
  if (heardFor.touch === touchedAt && heardFor.which === which) return;
  if (drawer === null) {
    setTimeout(() => {
      heardFor = { touch: touchedAt, which: drawer! };
      playCue(`ui/${drawer!}`);
      drawer = null;
    }, 0);
  }
  if (drawer !== "open") drawer = which;
}

/** Listens to the whole page. Returns what takes the listeners off. */
export function installDeskSounds(): () => void {
  const touch = () => {
    touchedAt = performance.now();
  };
  const click = (e: MouseEvent) => {
    const el = pressed(e.composedPath());
    if (el === null || isOff(el)) return;
    const before = cuesAsked();
    // After every handler, and after a switch has moved.
    setTimeout(() => {
      if (cuesAsked() !== before || drawer !== null) return;
      const cue = deskCueFor(el);
      if (cue !== null) playCue(cue);
    }, 0);
  };
  const slide = (e: Event) => {
    const el = e.composedPath()[0];
    if (!(el instanceof HTMLInputElement) || el.type !== "range") return;
    const now = performance.now();
    if (now - tickedAt < TICK_GAP_MS) return;
    tickedAt = now;
    playCue("ui/tick");
  };
  const refused = (e: Event) => {
    const detail = (e as CustomEvent<{ color?: string }>).detail;
    if (detail?.color === "red") playCue("ui/refuse");
  };
  const turned = (e: Event) =>
    drawerCue(
      (e as CustomEvent<string>).detail === "page-play" ? "close" : "open",
    );
  const all = { capture: true, passive: true } as const;
  window.addEventListener("pointerdown", touch, all);
  window.addEventListener("keydown", touch, all);
  window.addEventListener("click", click, all);
  window.addEventListener("input", slide, all);
  window.addEventListener("show-message", refused);
  window.addEventListener("showPage", turned);
  return () => {
    window.removeEventListener("pointerdown", touch, all);
    window.removeEventListener("keydown", touch, all);
    window.removeEventListener("click", click, all);
    window.removeEventListener("input", slide, all);
    window.removeEventListener("show-message", refused);
    window.removeEventListener("showPage", turned);
  };
}
