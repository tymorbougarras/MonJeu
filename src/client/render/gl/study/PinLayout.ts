/**
 * Where the large pins of the study view stand. Late in a game there are over
 * a thousand buildings: pins never lie on each other nor on a name. Those of
 * one kind and one country that would are one pin that tells how many it
 * stands for; any other steps aside, and is left to the country's tally when
 * there is no room beside it either.
 */

/** A building, or the pin that stands for several. */
export interface Building {
  /** Its place among all buildings, or that of the first of several. */
  slot: number;
  x: number;
  y: number;
  owner: number;
  /** Its column in the icon atlas. */
  kind: number;
  stage: number;
  /** Its ring (StructureRings.ts), and how much of it is lit. */
  state: number;
}

export interface Pin extends Building {
  /** How many buildings it stands for. */
  count: number;
}

/** What no pin may lie on, tiles: the middle and half the size. */
export interface Box {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
}

/** Of one kind and country, pins less than so many widths apart are one. */
const TOGETHER = 1.5;
/** How far a building left without room looks for a pin that can count it. */
const FAR = 4;
/** Where a pin looks for room, in widths from its building. */
const ASIDE: readonly (readonly [number, number])[] = [
  ...([1, 1.6] as const).flatMap((r) =>
    [0, 2, 4, 6, 1, 3, 5, 7].map((i) => {
      const a = (i * Math.PI) / 4;
      return [r * Math.cos(a), r * Math.sin(a)] as const;
    }),
  ),
];

/**
 * `buildings`: what matters most first. `wide`: how wide the ground of a pin
 * is, tiles.
 */
export function layPins(
  buildings: readonly Building[],
  wide: number,
  taken: readonly Box[] = [],
): Pin[] {
  const pins: Pin[] = [];
  // No two pins are nearer than `wide`: a square of that side holds only one.
  const squares = new Map<number, Pin>();
  /** Those that count the same kind for the same country. */
  const kin = new Map<number, Pin[]>();
  const kinOf = (b: Building) => b.owner * 256 + b.kind;
  const side = wide * FAR;
  const boxes = new Map<number, Box[]>();
  const square = (x: number, y: number) => (y + 8) * 0x10000 + x + 8;
  for (const box of taken) {
    const [x0, x1] = [
      box.x - box.halfW - wide / 2,
      box.x + box.halfW + wide / 2,
    ];
    const [y0, y1] = [
      box.y - box.halfH - wide / 2,
      box.y + box.halfH + wide / 2,
    ];
    for (let sy = Math.floor(y0 / side); sy <= Math.floor(y1 / side); sy++) {
      for (let sx = Math.floor(x0 / side); sx <= Math.floor(x1 / side); sx++) {
        push(boxes, square(sx, sy), box);
      }
    }
  }
  /** The nearest pin that can count this building too, within `reach`. */
  const mate = (b: Building, reach: number): Pin | null => {
    let best: Pin | null = null;
    let least = reach * reach;
    for (const pin of kin.get(kinOf(b)) ?? []) {
      const far = (pin.x - b.x) ** 2 + (pin.y - b.y) ** 2;
      if (far > least) continue;
      least = far;
      best = pin;
    }
    return best;
  };
  const free = (x: number, y: number): boolean => {
    const [cx, cy] = [Math.floor(x / wide), Math.floor(y / wide)];
    for (let sy = cy - 1; sy <= cy + 1; sy++) {
      for (let sx = cx - 1; sx <= cx + 1; sx++) {
        const pin = squares.get(square(sx, sy));
        if (pin === undefined) continue;
        if (Math.max(Math.abs(pin.x - x), Math.abs(pin.y - y)) < wide) {
          return false;
        }
      }
    }
    const here = boxes.get(square(Math.floor(x / side), Math.floor(y / side)));
    return !here?.some(
      (box) =>
        Math.abs(box.x - x) < box.halfW + wide / 2 &&
        Math.abs(box.y - y) < box.halfH + wide / 2,
    );
  };
  for (const b of buildings) {
    const near = mate(b, wide * TOGETHER);
    if (near !== null) {
      join(near, b);
      continue;
    }
    const at = free(b.x, b.y)
      ? ([0, 0] as const)
      : ASIDE.find(([dx, dy]) => free(b.x + dx * wide, b.y + dy * wide));
    if (at === undefined) {
      const far = mate(b, wide * FAR);
      if (far !== null) join(far, b);
      continue;
    }
    const pin = {
      ...b,
      ...{ x: b.x + at[0] * wide, y: b.y + at[1] * wide, count: 1 },
    };
    pins.push(pin);
    push(kin, kinOf(pin), pin);
    squares.set(
      square(Math.floor(pin.x / wide), Math.floor(pin.y / wide)),
      pin,
    );
  }
  return pins;
}

/** It tells the most grown of its buildings, and one that is whole. */
function join(pin: Pin, b: Building): void {
  pin.count++;
  pin.stage = Math.max(pin.stage, b.stage);
  if (pin.state !== 0) pin.state = b.state === 0 ? 0 : pin.state;
}

function push<T>(into: Map<number, T[]>, key: number, item: T): void {
  const there = into.get(key);
  if (there === undefined) into.set(key, [item]);
  else there.push(item);
}
