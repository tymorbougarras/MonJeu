import type {
  BattleMoment,
  BombMoment,
  Chronicle,
  Moment,
} from "../../../../src/client/story/Chronicle";
import type { Rgb } from "../../../../src/client/story/film/FilmLand";
import type {
  Letters,
  Mask,
} from "../../../../src/client/story/film/FilmLetters";
import { PICTURE } from "../../../../src/client/story/film/FilmTimes";
import {
  LAND_COLS,
  LAND_ROWS,
  LandLog,
} from "../../../../src/client/story/LandLog";

/** A made-up game of the Earth for the film and the front page. */

export const W = 4120;
export const H = 2060;
export const LAND = 2_500_000;
export const NAMES = ["", "Tymor", "France", "United States", "Poland"];
export const nameOf = (id: number) => NAMES[id] ?? "?";

const tileOf = (col: number, row: number): [x: number, y: number] => [
  Math.floor(((col + 0.5) * W) / LAND_COLS),
  Math.floor(((row + 0.5) * H) / LAND_ROWS),
];

export const battle = (
  t: number,
  of: Partial<BattleMoment> = {},
): BattleMoment => {
  const [x, y] = tileOf(500, 110);
  return {
    k: "battle",
    t: t - 200,
    end: t + 300,
    x,
    y,
    place: "Warsaw",
    sea: false,
    nth: 1,
    attacker: 2,
    defender: 4,
    lostByAttacker: 9_000_000,
    lostByDefender: 12_000_000,
    shipsOfAttacker: 0,
    shipsOfDefender: 0,
    gained: 40,
    named: t,
    weight: 2,
    ...of,
  };
};

export const bomb = (t: number, of: Partial<BombMoment> = {}): BombMoment => {
  const [x, y] = tileOf(260, 140);
  return { k: "bomb", t, x, y, kind: "atom", by: 2, on: [3], ...of };
};

export const fall = (t: number, who: number, by: number): Moment => {
  const [x, y] = tileOf(505, 112);
  return { k: "fall", t, x, y, who, by };
};

/** Four countries that grow from a square each; the last one is eaten by the
 *  second from the middle of the game on. */
export function chronicle(minutes: number, moments: Moment[] = []): Chronicle {
  const land = new LandLog(W, H);
  const until = 100 + minutes * 600;
  const homes = [
    [440, 120],
    [470, 105],
    [250, 130],
    [505, 105],
  ];
  const square = (id: number, half: number) => {
    const [col, row] = homes[id - 1];
    for (let r = row - half; r <= row + half; r++) {
      for (let c = col - half; c <= col + half; c++) {
        land.see(r * LAND_COLS + c, id);
      }
    }
  };
  for (let t = 100, n = 0; t <= until; t += Math.max(50, minutes * 6), n++) {
    const part = (t - 100) / (until - 100);
    for (let id = 1; id <= 4; id++) square(id, 3 + Math.floor(part * 10));
    if (part > 0.5) {
      const [col, row] = homes[3];
      for (let r = row - 13; r <= row + 13; r++) {
        for (let c = col - 13; c < col - 13 + (part - 0.5) * 54; c++) {
          land.see(r * LAND_COLS + c, 2);
        }
      }
    }
    land.step(t);
  }
  return {
    since: 100,
    until,
    moments: [...moments].sort((a, b) => a.t - b.t),
    heroes: [],
    countries: [1, 2, 3, 4].map((id) => ({
      id,
      name: nameOf(id),
      flag: null,
      fill: ["#d7b46a", "#605dc4", "#8e2f3c", "#c94f6d"][id - 1],
      edge: "#efe6d2",
      human: id === 1,
    })),
    open: [],
    dead: [],
    land,
  };
}

/** Letters are bricks here: a page's fonts are its own business. */
export const bricks: Letters = {
  mask(text: string): Mask {
    const [w, h] = [Math.max(1, text.length * 9), 14];
    return { w, h, base: h, on: new Uint8Array(w * h).fill(1) };
  },
};

export function ground(wide: number) {
  const data = new Uint8ClampedArray(wide * wide * 2).fill(90);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width: wide, height: wide / 2, data };
}

export const sheet = () => ({
  data: new Uint8ClampedArray(PICTURE.w * PICTURE.h * 4),
});

export const rgbOf = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
