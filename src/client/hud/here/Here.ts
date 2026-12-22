import type { PlayerView } from "../../view";
import { attackHere } from "./Attack";
import { buildingAt } from "./Buildings";
import { groundAt } from "./Ground";
import { MOST_LINES, type Line, type Look, type Sheet } from "./Look";
import { moverAt } from "./Movers";
import { pastLines } from "./Past";
import { beastAt, standingAt, traceLines } from "./Scenery";

/** What the card says of a point of the map. */
export interface Told {
  /** What is under the cursor; null when the country itself is the subject. */
  subject: Sheet | null;
  /** The country whose land it is. */
  country: PlayerView | null;
  /** Said at once, and once the cursor rests. */
  lines: Line[];
  more: Line[];
  /** The cost of an attack there is worth asking the engine. */
  asks: boolean;
}

/** From farther than this (CSS pixels a tile) only countries are told. */
const NEAR = 1;
/** Lines under the block of a country, which is tall already. */
const UNDER_A_COUNTRY = 2;

/**
 * Looks at the point under the cursor. What was put on the map comes first
 * (a unit, a building, a wonder), then what lives there, then the ground. On
 * another country's land that country stays the subject unless something of
 * the game is pointed at: who holds the land is what matters there, and the
 * scenery is told below it.
 */
export function tell(look: Look, wonder: () => Sheet | null): Told | null {
  const { game, me, tile, scale, wide } = look;
  const owner = game.owner(tile);
  const country = owner.isPlayer() ? (owner as PlayerView) : null;
  // The replay viewer knows its units and its countries, and no more.
  if (game.nearbyUnits === undefined) {
    const subject = moverAt(look);
    return subject === null && country === null
      ? null
      : {
          ...{ subject, country, asks: false },
          lines: subject?.lines ?? [],
          more: subject?.more ?? [],
        };
  }
  if (scale > 0) {
    const thing = moverAt(look) ?? buildingAt(look) ?? wonder();
    if (thing !== null) {
      return { subject: thing, country, ...around(thing, look), asks: false };
    }
  }
  if (!(scale >= NEAR)) {
    // From up there a tile is less than a pixel: the country, or the sea.
    return country === null
      ? null
      : { subject: null, country, lines: [], more: [], asks: false };
  }
  const alive = beastAt(look) ?? standingAt(look);
  const ground = groundAt(look);
  const past = pastLines(look);
  const attack = attackHere(look);
  const facts = [...past.lines, ...ground.lines, ...traceLines(look)];
  const deep = [...(attack?.more ?? []), ...ground.more, ...past.more];
  const first = attack === null ? [] : [attack.line];
  const asks = attack !== null && attack.asks;
  if (country !== null && (country !== me || !wide)) {
    const all = [...first, ...facts, ...(alive === null ? [] : [brief(alive)])];
    const place: Line = {
      icon: ground.icon,
      text: ground.where ? `${ground.title}, ${ground.where}` : ground.title,
    };
    return {
      ...{ subject: null, country, asks },
      ...split(all, UNDER_A_COUNTRY, [
        ...(attack?.more ?? []),
        place,
        ...ground.more,
        ...past.more,
      ]),
    };
  }
  const subject = alive ?? ground;
  return {
    ...{ subject: { ...subject, owner: country }, country, asks },
    ...split([...(alive?.lines ?? []), ...first, ...facts], MOST_LINES, [
      ...(alive?.more ?? []),
      ...deep,
    ]),
  };
}

const split = (all: Line[], room: number, more: Line[]) => ({
  lines: all.slice(0, room),
  more: [...all.slice(room), ...more],
});

/** A unit or a building: its own lines, then the gravest thing around it. */
function around(sheet: Sheet, look: Look): Pick<Told, "lines" | "more"> {
  const grave =
    look.scale < NEAR
      ? []
      : groundAt(look).lines.filter(({ tone }) => tone === "bad");
  return split([...sheet.lines, ...grave], MOST_LINES, sheet.more);
}

/** What is under the cursor in one line, under the country it is in. */
const brief = ({ icon, title, lines: [state] }: Sheet): Line => ({
  icon,
  text: state === undefined ? title : `${title} · ${state.text}`,
  tone: state?.tone,
  left: state?.left,
});
