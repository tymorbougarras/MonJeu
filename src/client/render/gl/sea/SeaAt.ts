/**
 * SeaAt — what there is at a point of the water, and what the war did to it,
 * for the card in the corner. The words are the ones of `sea.*` in the
 * languages.
 */

import { PX } from "../places/PlaceAtlas";
import { Kin, roundsAt, type SeaThing, Way } from "./SeaThing";
import type { Harm } from "./SeaWar";

export type SeaKind = "beast" | "reef" | "plant" | "work" | "wreck" | "thing";
export type SeaState = "bleached" | "dead" | "healing" | "torn" | "regrowing";

export interface SeaSeen {
  kind: SeaKind;
  /** Key of its name: `sea.turtle`, `sea.wreck.titanic`. */
  name: string;
  /** `sea.state.*` says it; null when all is well. */
  state: SeaState | null;
  /** It lies on the ice, and only shows there; the rest only shows in open
   *  water. */
  onIce: boolean;
}

const KINDS: Record<Kin, SeaKind> = {
  [Kin.Reef]: "reef",
  [Kin.Plant]: "plant",
  [Kin.Beast]: "beast",
  [Kin.Work]: "work",
  [Kin.Thing]: "thing",
};

/** A beast is small, and moves: this near it is the one meant, tiles. */
const NEAR = 1.6;
/** Less harm than that is not worth a word. */
const HURT = 0.12;

/** Where it is then, as sea.vert.glsl moves it; null when it does not
 *  show. */
export function whereIs(t: SeaThing, now: number): [number, number] | null {
  if (t.way === Way.Marks || t.way === Way.Follows) {
    const since = (((now - t.start) % t.every) + t.every) % t.every;
    if (since > t.picture.frames / t.picture.rate) return null;
    return around(t, t.way === Way.Marks ? now - since : now);
  }
  return t.rx > 0 ? around(t, now) : [t.x, t.y];
}

function around(t: SeaThing, now: number): [number, number] {
  const a = t.phase + t.pace * now;
  const [x, y] = roundsAt(t.rx, t.ry, t.luck, a);
  const [u, v] = roundsAt(t.rx, t.ry, t.luck, a + Math.sign(t.pace) * 0.01);
  const long = Math.hypot(u - x, v - y) || 1;
  return [
    t.x + x - (t.side * (v - y)) / long,
    t.y + y + (t.side * (u - x)) / long,
  ];
}

function stateOf({ kin }: SeaThing, { hurt, dying }: Harm): SeaState | null {
  if (hurt < HURT) return null;
  if (kin === Kin.Plant) return hurt > 0.6 ? "torn" : "regrowing";
  if (kin !== Kin.Reef) return null;
  if (dying) return "bleached";
  return hurt > 1.2 ? "dead" : "healing";
}

/** What is meant by who points there: a beast before what lies under it, then
 *  whatever has its middle the nearest. */
export function seaAt(
  things: Iterable<SeaThing>,
  harmOf: (t: SeaThing) => Harm | null,
  x: number,
  y: number,
  now: number,
): SeaSeen | null {
  let best: SeaSeen | null = null;
  let least = Infinity;
  for (const t of things) {
    const beast = t.kin === Kin.Beast;
    const reach = Math.max(NEAR, t.picture.w / PX / 2);
    const roam = 1.4 * Math.max(t.rx, t.ry) + Math.abs(t.side) + reach;
    if (Math.abs(t.x - x) > roam || Math.abs(t.y - y) > roam) continue;
    const at = whereIs(t, now);
    if (at === null) continue;
    const far = Math.hypot(at[0] - x, at[1] - y) / reach;
    const cost = far + (beast ? 0 : 1);
    if (far > 1 || cost >= least) continue;
    const harm = harmOf(t);
    // It fled, or is no more.
    if (harm === null || harm.fled > 0) continue;
    least = cost;
    const kind = t.name.startsWith("wreck.") ? "wreck" : KINDS[t.kin];
    best = {
      ...{ kind, name: `sea.${t.name}`, state: stateOf(t, harm) },
      onIce: t.way === Way.OnIce,
    };
  }
  return best;
}
