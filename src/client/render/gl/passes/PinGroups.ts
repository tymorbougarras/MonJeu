/**
 * Where pins are too close to stand side by side, one stands for its group and
 * says how many of its kind it speaks for: here is who speaks for whom.
 */

export interface Grouped {
  x: number;
  y: number;
  kind: number;
  owner: number;
  shown: boolean;
  /** How far it may speak for others, tiles. */
  reach: number;
}

/** How many buildings each speaks for, itself included; 1 when it is alone. */
export function groupCounts(places: readonly Grouped[]): Uint16Array {
  const counts = new Uint16Array(places.length).fill(1);
  const speakers = new Map<number, number[]>();
  const familyOf = ({ kind, owner }: Grouped) => owner * 64 + kind;
  places.forEach((place, i) => {
    if (!place.shown) return;
    const family = familyOf(place);
    const list = speakers.get(family);
    if (list === undefined) speakers.set(family, [i]);
    else list.push(i);
  });
  for (const place of places) {
    if (place.shown) continue;
    let best = -1;
    let least = Infinity;
    for (const i of speakers.get(familyOf(place)) ?? []) {
      const { x, y, reach } = places[i];
      const far = (x - place.x) ** 2 + (y - place.y) ** 2;
      if (far >= least || far > reach * reach) continue;
      least = far;
      best = i;
    }
    if (best >= 0) counts[best]++;
  }
  return counts;
}
