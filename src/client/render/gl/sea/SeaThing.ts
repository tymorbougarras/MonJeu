/**
 * What a thing of the seas is, for its plan (SeaPlan.ts) and for the pass that
 * draws it (passes/SeaPass.ts).
 */

import { PX } from "../places/PlaceAtlas";
import type { SeaPicture } from "./SeaAtlas";

/** Tiles to the side of a square of the plan. */
export const SEA_CELL = 32;

/** How a thing moves (sea.vert.glsl). */
export enum Way {
  /** It lies there, turned as `phase` says, */
  Still = 0,
  /** goes round its home, */
  Roams = 1,
  /** and jumps out now and then, */
  Leaps = 2,
  /** or comes up to breathe and goes down again. */
  Dives = 3,
  /** Shows once in a while where its parent then was, */
  Marks = 4,
  /** or with it. */
  Follows = 5,
  /** Over the water, its shadow far below. */
  Flies = 6,
  /** One picture of several, for good. */
  Aged = 7,
  /** Spreads and goes pixel by pixel, in `every` seconds from `start` on. */
  Spreads = 8,
  /** Lies on the ice, there only when the sea is frozen. */
  OnIce = 9,
  /** A wreck: older and older for `every` seconds from `start` on, then
   *  buried. */
  Sinks = 10,
}

/** What a bomb does to it. */
export enum Kin {
  /** Bleaches, then grows back. */
  Reef,
  /** Is torn away, then grows back. */
  Plant,
  /** Flees, then comes back. */
  Beast,
  /** Is destroyed, then put back. */
  Work,
  /** Nothing. */
  Thing,
}

export interface SeaThing {
  readonly picture: SeaPicture;
  readonly kin: Kin;
  /** The middle of it, or of its rounds, tiles. */
  readonly x: number;
  readonly y: number;
  /** Colours: a realm of SeaColors. */
  readonly realm: number;
  readonly near: number;
  readonly way: Way;
  /** Its rounds: half their width and height, tiles; radians a second; where
   *  it starts, radians. */
  readonly rx: number;
  readonly ry: number;
  readonly pace: number;
  readonly phase: number;
  /** How far to the right of the way it keeps, tiles. */
  readonly side: number;
  /** 0..1: the shape of its rounds, shared by a herd. */
  readonly luck: number;
  /** Seconds between two times it does what it does, and when. For what is
   *  `Aged`, which picture. */
  readonly every: number;
  readonly start: number;
  /** Only there from this time of the year to that, 0 in January, 1 at the
   *  end of December. */
  readonly when?: readonly [number, number];
  /** What to call it, for the player: a key of `sea` in en.json. */
  readonly name: string;
}

export interface SeaCell {
  /** What lies on the bottom, then what swims, then what floats and flies. */
  readonly things: readonly SeaThing[];
}

/** The rounds of a beast: x and y at this angle, for this luck. The same is
 *  in sea.vert.glsl. */
export function roundsAt(
  rx: number,
  ry: number,
  luck: number,
  a: number,
): [number, number] {
  return [
    rx * (Math.cos(a) + 0.34 * Math.cos(2 * a + luck * 6.2832)),
    ry * (Math.sin(a) + 0.34 * Math.sin(2 * a + luck * 11.7)),
  ];
}

/** Seconds a dolphin is out of the water. */
export const LEAP = 0.9;

/** One that lies there. */
export function lying(
  picture: SeaPicture,
  x: number,
  y: number,
  realm: number,
  name: string,
  kin: Kin,
  near: number,
  luck: number,
): SeaThing {
  return {
    picture,
    kin,
    // On whole pixels of the drawing.
    x: Math.round(x * PX) / PX,
    y: Math.round(y * PX) / PX,
    realm,
    near,
    way: Way.Still,
    rx: 0,
    ry: 0,
    pace: 0,
    phase: 0,
    side: 0,
    luck,
    every: 0,
    start: 0,
    name,
  };
}
