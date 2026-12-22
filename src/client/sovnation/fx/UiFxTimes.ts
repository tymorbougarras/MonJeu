import type { Da } from "../Da";

/**
 * The small effects of the interface: what sets one off, and how long it
 * lasts in each art direction, in milliseconds. Sounds start on the same
 * frame (onUiFx) and last no longer.
 */
export type UiFxKind =
  /** A button is pressed: a drop of light, a spot of ink, a lock. */
  | "press"
  /** Atlas only: the pointer comes over a button, light runs across it. */
  | "glint"
  /** A panel or a window opens. */
  | "open"
  /** Something was paid for: over what was bought. */
  | "bought"
  /** A sum of gold comes in, or goes. */
  | "gain"
  | "spend"
  /** A threat is announced in the news. */
  | "alert"
  /** The end screen opens. */
  | "end";

export const UI_FX_MS: Readonly<
  Record<UiFxKind, Readonly<Record<Da, number>>>
> = {
  press: { atlas: 420, dossier: 480, crise: 280 },
  glint: { atlas: 620, dossier: 0, crise: 0 },
  open: { atlas: 900, dossier: 820, crise: 560 },
  bought: { atlas: 760, dossier: 1100, crise: 640 },
  gain: { atlas: 1500, dossier: 1500, crise: 1500 },
  spend: { atlas: 1100, dossier: 1100, crise: 1100 },
  alert: { atlas: 1300, dossier: 1400, crise: 1500 },
  end: { atlas: 1600, dossier: 1500, crise: 1900 },
};
