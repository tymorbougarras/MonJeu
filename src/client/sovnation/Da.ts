import { prefersReducedMotion } from "../utilities/ReducedMotion";

/**
 * SovNation's three art directions ("DA", direction artistique), picked by
 * the player on first launch and changeable in the settings (Tymor, 15 Dec
 * 2026). Each one is a whole look AND a whole way of moving:
 *
 *  - atlas: light liquid glass, Inter, one blue accent; iOS-like springs.
 *  - dossier: an aged paper file, Fraunces + typewriter faces, ink and
 *    bordeaux; sheets that slide and settle, stamps.
 *  - crise: a crisis room, smoked glass, Space Grotesk + JetBrains Mono,
 *    amber brackets; scans, unfolding corners, a flicker.
 *
 * The choice sits on <html data-da="…"> (set before the first paint by
 * index.html); every colour, font, radius and animation of the interface
 * follows from the tokens styles/da/tokens.css defines for it. The map and
 * the countries never change.
 */
export type Da = "atlas" | "dossier" | "crise";
export const DAS: readonly Da[] = ["atlas", "dossier", "crise"];
export const DEFAULT_DA: Da = "atlas";

const KEY = "sovnation:da";
export const DA_CHANGE_EVENT = "sov-da-change";

function isDa(v: unknown): v is Da {
  return v === "atlas" || v === "dossier" || v === "crise";
}

/** The player's saved choice, or null before they made one. */
export function savedDa(): Da | null {
  try {
    const v = localStorage.getItem(KEY);
    return isDa(v) ? v : null;
  } catch {
    return null;
  }
}

export function hasChosenDa(): boolean {
  return savedDa() !== null;
}

/** The art direction on screen now. */
export function currentDa(): Da {
  if (typeof document === "undefined") return DEFAULT_DA;
  const v = document.documentElement.dataset.da;
  return isDa(v) ? v : (savedDa() ?? DEFAULT_DA);
}

/** Puts an art direction on <html> without saving it (a live preview). */
export function applyDa(da: Da = savedDa() ?? DEFAULT_DA): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root.dataset.da === da) return;
  root.dataset.da = da;
  document.dispatchEvent(new CustomEvent(DA_CHANGE_EVENT, { detail: da }));
}

export function saveDa(da: Da): void {
  try {
    localStorage.setItem(KEY, da);
  } catch {
    // Private mode: the choice lasts for this page only.
  }
  applyDa(da);
}

export function onDaChange(fn: (da: Da) => void): () => void {
  const listener = (e: Event) => fn((e as CustomEvent<Da>).detail);
  document.addEventListener(DA_CHANGE_EVENT, listener);
  return () => document.removeEventListener(DA_CHANGE_EVENT, listener);
}

/* ------------------------------------------------------------- motion */

export interface DaMotion {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
}

/**
 * How something leaves the screen in each art direction, for exits that
 * script code plays (a closing card's ghost, a toast that goes). Entrances
 * are CSS (styles/da/motion.css).
 */
const LEAVE: Record<Da, DaMotion> = {
  // iOS: shrinks a little and blurs away, quick and soft.
  atlas: {
    keyframes: [
      { opacity: 1, transform: "none", filter: "blur(0px)" },
      { opacity: 0, transform: "scale(0.94)", filter: "blur(6px)" },
    ],
    options: { duration: 200, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
  },
  // A sheet taken off the desk: slides down and tilts as it goes.
  dossier: {
    keyframes: [
      { opacity: 1, transform: "none" },
      { opacity: 0, transform: "translate(-6px, 16px) rotate(-2.2deg)" },
    ],
    options: { duration: 210, easing: "cubic-bezier(0.5, 0, 0.75, 0)" },
  },
  // A screen switched off: folds to a line and blinks out.
  crise: {
    keyframes: [
      { opacity: 1, clipPath: "inset(-60px)" },
      { opacity: 1, clipPath: "inset(47% -60px 47% -60px)", offset: 0.7 },
      { opacity: 0, clipPath: "inset(50% -60px 50% -60px)" },
    ],
    options: { duration: 200, easing: "cubic-bezier(0.7, 0, 0.84, 0)" },
  },
};

/** A toast that goes: each art direction sends it its own way. */
const TOAST_LEAVE: Record<Da, DaMotion> = {
  atlas: {
    keyframes: [
      { opacity: 1, transform: "none", filter: "blur(0px)" },
      {
        opacity: 0,
        transform: "translateY(-10px) scale(0.92)",
        filter: "blur(6px)",
      },
    ],
    options: { duration: 210, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
  },
  dossier: {
    keyframes: [
      { opacity: 1, transform: "none" },
      { opacity: 0, transform: "translateX(60px) rotate(4deg)" },
    ],
    options: { duration: 230, easing: "cubic-bezier(0.5, 0, 0.75, 0)" },
  },
  crise: {
    keyframes: [
      { opacity: 1, clipPath: "inset(-60px)" },
      { opacity: 0.8, clipPath: "inset(-60px -60px -60px 96%)", offset: 0.8 },
      { opacity: 0, clipPath: "inset(-60px -60px -60px 100%)" },
    ],
    options: { duration: 200, easing: "cubic-bezier(0.7, 0, 0.84, 0)" },
  },
};

function motionReduced(): boolean {
  return (
    typeof document !== "undefined" &&
    (document.documentElement.classList.contains("reduce-motion") ||
      prefersReducedMotion())
  );
}

export function daLeave(kind: "panel" | "toast" = "panel"): DaMotion | null {
  if (motionReduced()) return null;
  return (kind === "toast" ? TOAST_LEAVE : LEAVE)[currentDa()];
}

/**
 * Plays the current art direction's exit on `el` and resolves when it ends
 * (at once when motion is reduced). The element stays where it is: remove
 * it afterwards.
 */
export async function playDaLeave(
  el: Element,
  kind: "panel" | "toast" = "panel",
): Promise<void> {
  const m = daLeave(kind);
  if (m === null || typeof (el as HTMLElement).animate !== "function") return;
  const a = (el as HTMLElement).animate(m.keyframes, {
    ...m.options,
    fill: "forwards",
  });
  await Promise.resolve(a.finished).catch(() => {});
}
