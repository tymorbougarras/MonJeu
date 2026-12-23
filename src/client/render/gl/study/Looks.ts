/**
 * The ground of the study view (the Space key) in each of the three styles:
 * only what is needed to tell the countries apart.
 */

import type { Da } from "../../../sovnation/Da";

type Rgb = readonly [number, number, number];

export interface StudyLook {
  sea: Rgb;
  /** The sea along a coast. */
  shallows: Rgb;
  /** Land nobody owns, and land nobody can. */
  land: Rgb;
  rock: Rgb;
  /** The line between two countries, and round the land. */
  ink: Rgb;
  /** What the others fade into while one country is looked at. */
  veil: Rgb;
  /** How much of the countries' own colours is left, and how light they are. */
  colour: number;
  light: number;
}

const rgb = (hex: number): Rgb => [
  ((hex >> 16) & 255) / 255,
  ((hex >> 8) & 255) / 255,
  (hex & 255) / 255,
];

export const STUDY_LOOKS: Record<Da, StudyLook> = {
  atlas: {
    ...{ sea: rgb(0xc4d8e8), shallows: rgb(0xd9e7f1) },
    ...{ land: rgb(0xf1efe8), rock: rgb(0xd8d6cf) },
    ...{ ink: rgb(0x1f2a3c), veil: rgb(0xe9edf0) },
    ...{ colour: 1, light: 1 },
  },
  dossier: {
    ...{ sea: rgb(0xd3c7ab), shallows: rgb(0xe0d6bd) },
    ...{ land: rgb(0xf3ebd8), rock: rgb(0xdccfb4) },
    ...{ ink: rgb(0x2e211b), veil: rgb(0xeee4ce) },
    ...{ colour: 0.88, light: 1 },
  },
  crise: {
    ...{ sea: rgb(0x0d141d), shallows: rgb(0x16212e) },
    ...{ land: rgb(0x2a3542), rock: rgb(0x1b242e) },
    ...{ ink: rgb(0x05080c), veil: rgb(0x1f2935) },
    ...{ colour: 0.95, light: 0.86 },
  },
};

/** The line inside a country's border: what it is to the player. */
export const TIES = {
  mine: rgb(0xf2c14e),
  war: rgb(0xe0322b),
  ally: rgb(0x2fa85a),
} as const;
