import { isOff, pressed } from "../../sound/DeskSounds";
import { prefersReducedMotion } from "../../utilities/ReducedMotion";
import { currentDa, type Da } from "../Da";
import { UI_FX_MS, type UiFxKind } from "./UiFxTimes";

/**
 * The small effects of the interface, in the material of each art direction:
 * light on glass (Atlas), ink on paper (Dossier), a screen that scans (Salle
 * de crise). They answer something that has just happened and are gone within
 * a second or so; nothing stays, nothing loops, and with "Reduce motion" none
 * is drawn.
 *
 * Each one is drawn on a layer of its own, over the element it belongs to:
 * the panels keep their markup, nothing moves in the page, and only the
 * opacity and the transform of a few boxes change. styles/da/effects.css
 * draws them.
 */

/** Effects at once; past that, the page is busy enough. */
const MOST = 10;
/** The same button doesn't catch the light again before this. */
const GLINT_AGAIN_MS = 1400;

/** What opens with an effect: panels and windows, no bubble of help. */
const PANELS = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  ".hud-modal",
  ".sov-nation",
  ".sov-dock",
  ".sov-rank",
  ".sov-fly",
  ".sov-goal-panel",
  ".ops-board",
  ".fronts-panel",
  ".fleet-panel:not(.is-closed)",
].join(",");
const NO_PANELS =
  ".unit-display-tooltip, player-info-overlay *, [data-fx=none]";
/** The movements a panel opens with (styles/da/motion.css). */
const OPENS = /^da-\w+-(in|pop|page)$/;
/** A threat in the news feed. */
const THREATS =
  "[data-event-row]:is([data-threat], [data-alarm]):not([data-leaving])";
const ARRIVES = /^da-\w+-toast$/;

export interface UiFxOptions {
  /** The point it starts from, in window pixels; the middle by default. */
  x?: number;
  y?: number;
  /** What it says, for the ones that do. */
  text?: string;
  /** What it is laid on is dark: it is drawn in a light ink. */
  dark?: boolean;
}

interface Live {
  el: HTMLElement;
  over: Element;
  kind: UiFxKind;
  ends: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

type Listener = (kind: UiFxKind, da: Da, ms: number) => void;

const listeners = new Set<Listener>();
const live: Live[] = [];
let layer: HTMLElement | null = null;
let frame = 0;

/** Told on the frame an effect starts. Returns what stops it. */
export function onUiFx(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function layerEl(): HTMLElement {
  if (layer?.isConnected) return layer;
  layer = document.createElement("div");
  layer.id = "sov-fx";
  layer.setAttribute("aria-hidden", "true");
  document.body.appendChild(layer);
  return layer;
}

/** The corners of `over` as they are on screen (the HUD can be zoomed). */
function corners(over: HTMLElement, width: number): string {
  const radius = getComputedStyle(over).borderRadius;
  const zoom = over.offsetWidth > 0 ? width / over.offsetWidth : 1;
  return radius.replace(
    /([\d.]+)px/g,
    (_, px: string) => `${Math.round(Number(px) * zoom * 10) / 10}px`,
  );
}

/** Keeps an effect on what it belongs to. False once that is gone. */
function follow(fx: Live): boolean {
  if (!fx.over.isConnected) return false;
  const box = fx.over.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return false;
  if (box.left !== fx.left || box.top !== fx.top) {
    fx.left = box.left;
    fx.top = box.top;
    fx.el.style.transform = `translate(${box.left}px, ${box.top}px)`;
  }
  if (box.width !== fx.width || box.height !== fx.height) {
    fx.width = box.width;
    fx.height = box.height;
    fx.el.style.width = `${box.width}px`;
    fx.el.style.height = `${box.height}px`;
  }
  return true;
}

function run(now: number): void {
  frame = 0;
  for (let i = live.length - 1; i >= 0; i--) {
    const fx = live[i];
    if (now < fx.ends && follow(fx)) continue;
    fx.el.remove();
    live.splice(i, 1);
  }
  if (live.length > 0) frame = requestAnimationFrame(run);
}

/** Plays an effect over an element. False when none is drawn. */
export function playUiFx(
  kind: UiFxKind,
  over: Element | null | undefined,
  options: UiFxOptions = {},
): boolean {
  if (!(over instanceof HTMLElement) || prefersReducedMotion()) return false;
  const da = currentDa();
  const ms = UI_FX_MS[kind][da];
  if (ms === 0 || live.length >= MOST) return false;
  // One of each kind on the same element: the new one takes over.
  const same = live.findIndex((fx) => fx.over === over && fx.kind === kind);
  if (same >= 0) live.splice(same, 1)[0].el.remove();

  const el = document.createElement("div");
  el.className = "sov-fx";
  el.dataset.kind = kind;
  if (options.dark === true) el.dataset.dark = "";
  el.append(document.createElement("i"), document.createElement("b"));
  if (options.text !== undefined) {
    const says = document.createElement("span");
    says.textContent = options.text;
    el.replaceChildren(says);
  }
  const fx: Live = {
    el,
    over,
    kind,
    ends: performance.now() + ms,
    left: NaN,
    top: NaN,
    width: NaN,
    height: NaN,
  };
  if (!follow(fx)) return false;
  el.style.borderRadius = corners(over, fx.width);
  el.style.setProperty("--ms", `${ms}ms`);
  el.style.setProperty(
    "--x",
    `${(options.x ?? NaN) - fx.left || fx.width / 2}px`,
  );
  el.style.setProperty(
    "--y",
    `${(options.y ?? NaN) - fx.top || fx.height / 2}px`,
  );
  el.style.setProperty("--w", `${fx.width}px`);
  el.style.setProperty("--h", `${fx.height}px`);
  layerEl().appendChild(el);
  live.push(fx);
  if (frame === 0) frame = requestAnimationFrame(run);
  for (const listener of listeners) listener(kind, da, ms);
  return true;
}

/** Listens to the whole page. Returns what takes the listeners off. */
export function installUiFx(): () => void {
  const lit = new WeakMap<Element, number>();
  let under: Element | null = null;

  const press = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const el = pressed(e.composedPath());
    if (el === null || isOff(el)) return;
    playUiFx("press", el, { x: e.clientX, y: e.clientY });
  };
  const hover = (e: PointerEvent) => {
    const el = pressed(e.composedPath());
    if (el === under) return;
    under = el;
    if (el === null || e.pointerType !== "mouse" || isOff(el)) return;
    if (currentDa() !== "atlas" || e.buttons !== 0) return;
    const now = performance.now();
    if (now - (lit.get(el) ?? -Infinity) < GLINT_AGAIN_MS) return;
    lit.set(el, now);
    playUiFx("glint", el);
  };
  // A panel says by itself that it opens: it starts to move. So none has to
  // know about effects, and one that opens without moving has none.
  const moved = (e: AnimationEvent) => {
    const name = e.animationName;
    if (!name.startsWith("da-")) return;
    const el = e.target;
    if (!(el instanceof HTMLElement)) return;
    if (ARRIVES.test(name)) {
      if (el.matches(THREATS)) playUiFx("alert", el);
    } else if (OPENS.test(name)) {
      if (!el.matches(PANELS) || el.matches(NO_PANELS)) return;
      playUiFx(el.closest("win-modal") === null ? "open" : "end", el);
    }
  };

  const all = { capture: true, passive: true } as const;
  window.addEventListener("pointerdown", press, all);
  window.addEventListener("pointerover", hover, all);
  window.addEventListener("animationstart", moved, all);
  return () => {
    window.removeEventListener("pointerdown", press, all);
    window.removeEventListener("pointerover", hover, all);
    window.removeEventListener("animationstart", moved, all);
    cancelAnimationFrame(frame);
    frame = 0;
    for (const fx of live.splice(0)) fx.el.remove();
    layer?.remove();
    layer = null;
  };
}
