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
/** The mouse has to stay on a button that long for it to answer: crossing the
 *  bar from end to end is one breath, not twenty. */
const HOVER_AFTER_MS = 45;
const HOVER_GAP_MS = 90;
/** Nor does what comes up under the mouse after a click. */
const HOVER_QUIET_MS = 250;
const KEY_GAP_MS = 35;
/** A list goes by with a notch every so many pixels of the wheel. */
const NOTCH = 110;
const NOTCH_GAP_MS = 70;
/** A window opening longer than this after a touch wasn't opened by it. */
const BY_HAND_MS = 1_500;

let touchedAt = -Infinity;
/** Cues asked for before the touch. */
let askedBefore = 0;
let tickedAt = -Infinity;
let keyedAt = -Infinity;
let hoveredAt = -Infinity;
let notchedAt = -Infinity;
let rolled = 0;
let under: Element | null = null;

/** Whether the player has just touched something: what follows is their own
 *  doing. */
export function byHand(): boolean {
  return performance.now() - touchedAt <= BY_HAND_MS;
}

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
 * A window, a card or a fold the player has just opened or closed, with a
 * button, a key or a click beside it. One that opens by itself (a link
 * followed, the end of the game) makes no noise of its own; one that takes the
 * place of another is only heard opening; and one that comes or goes with an
 * order, or with a slice of the wheel, leaves the word to them.
 */
export function drawerCue(which: "open" | "close"): void {
  if (!byHand()) return;
  if (heardFor.touch === touchedAt && heardFor.which === which) return;
  if (drawer === null) {
    setTimeout(() => {
      const heard = drawer!;
      drawer = null;
      if (cuesAsked() !== askedBefore) return;
      heardFor = { touch: touchedAt, which: heard };
      playCue(`ui/${heard}`);
    }, 0);
  }
  if (drawer !== "open") drawer = which;
}

/** Fields one writes in: a slider or a box to tick is something else. */
const WRITTEN =
  "textarea, input:not([type=range], [type=checkbox], [type=radio], [type=color], [type=file])";

/** Whether a turn of the wheel by `dy` moves something of this page. */
function scrolls(path: readonly EventTarget[], dy: number): boolean {
  for (const el of path) {
    if (!(el instanceof HTMLElement)) continue;
    const room = el.scrollHeight - el.clientHeight;
    if (room <= 1) continue;
    if (dy < 0 ? el.scrollTop <= 0 : el.scrollTop >= room - 1) continue;
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
  }
  return false;
}

/** Listens to the whole page. Returns what takes the listeners off. */
export function installDeskSounds(): () => void {
  const touch = () => {
    touchedAt = performance.now();
    askedBefore = cuesAsked();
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
  const over = (e: PointerEvent) => {
    const el = pressed(e.composedPath());
    if (el === under) return;
    under = el;
    if (el === null || e.pointerType !== "mouse" || isOff(el)) return;
    if (el.closest("[data-sound=none]") !== null) return;
    setTimeout(() => {
      const now = performance.now();
      if (under !== el || now - hoveredAt < HOVER_GAP_MS) return;
      if (now - touchedAt < HOVER_QUIET_MS) return;
      hoveredAt = now;
      playCue("ui/hover");
    }, HOVER_AFTER_MS);
  };
  const roll = (e: WheelEvent) => {
    const now = performance.now();
    if (Math.sign(e.deltaY) !== Math.sign(rolled)) rolled = 0;
    // Some mice count in lines.
    rolled += e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 36);
    if (Math.abs(rolled) < NOTCH || now - notchedAt < NOTCH_GAP_MS) return;
    rolled = 0;
    notchedAt = now;
    if (scrolls(e.composedPath(), e.deltaY)) playCue("ui/scroll");
  };
  const enter = (e: Event) => {
    const el = e.composedPath()[0];
    const now = performance.now();
    if (el instanceof Element && el.matches(WRITTEN)) {
      if (now - keyedAt < KEY_GAP_MS) return;
      keyedAt = now;
      playCue("ui/key");
      return;
    }
    if (!(el instanceof HTMLInputElement) || el.type !== "range") return;
    if (now - tickedAt < TICK_GAP_MS) return;
    tickedAt = now;
    playCue("ui/tick");
  };
  const told = (e: Event) => {
    const detail = (e as CustomEvent<{ color?: string }>).detail;
    playCue(detail?.color === "red" ? "ui/refuse" : "ui/note");
  };
  const turned = (e: Event) =>
    drawerCue(
      (e as CustomEvent<string>).detail === "page-play" ? "close" : "open",
    );
  const all = { capture: true, passive: true } as const;
  window.addEventListener("pointerdown", touch, all);
  window.addEventListener("keydown", touch, all);
  window.addEventListener("click", click, all);
  window.addEventListener("pointerover", over, all);
  window.addEventListener("wheel", roll, all);
  window.addEventListener("input", enter, all);
  window.addEventListener("show-message", told);
  window.addEventListener("showPage", turned);
  return () => {
    window.removeEventListener("pointerdown", touch, all);
    window.removeEventListener("keydown", touch, all);
    window.removeEventListener("click", click, all);
    window.removeEventListener("pointerover", over, all);
    window.removeEventListener("wheel", roll, all);
    window.removeEventListener("input", enter, all);
    window.removeEventListener("show-message", told);
    window.removeEventListener("showPage", turned);
  };
}
