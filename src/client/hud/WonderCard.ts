/**
 * WonderCard — SovNation: what the hover card says of a wonder of the world:
 * its name, who has its land, and what it brings or will bring them.
 */

import {
  WONDER_HOLD_TICKS,
  WONDER_MAX_COUNTED,
  WONDERS,
  wonderTiles,
} from "@sovnation/engine-lib/game/Wonders";
import { goldFor, spell, wonderName } from "../controllers/StoryNewsController";
import { footOf, heightOf } from "../render/gl/places/Landmarks";
import { PX, picture } from "../render/gl/places/PlaceAtlas";
import { capital } from "../story/Countries";
import { chroniclerOf } from "../story/Recorder";
import { translateText } from "../Utils";
import type { GameView, PlayerView } from "../view";
import { TICKS_PER_SECOND } from "./GameTicks";
import type { Sheet } from "./here/Look";

/** The monument itself is drawn from this zoom on (wonder.vert.glsl); a coin
 *  from farther away, this many screen pixels around its middle. */
const NEAR = 2;
const COIN = 12;

interface Spot {
  wonder: number;
  /** Around the monument, tiles. */
  box: { left: number; right: number; top: number; bottom: number };
  coin: { x: number; y: number };
}

/** Where the wonders of a game are. */
export class WonderSpots {
  private readonly spots: Spot[];

  constructor(game: GameView) {
    if (!game.config().wonders()) {
      this.spots = [];
      return;
    }
    this.spots = wonderTiles(game).flatMap((tile, wonder) => {
      if (tile === null) return [];
      const at = { wonder, x: game.x(tile), y: game.y(tile) };
      const foot = footOf(at);
      const high = heightOf(wonder);
      const [wide, deep] = picture(`wonder_${WONDERS[wonder].key}`).plot;
      return {
        wonder,
        box: {
          left: foot.x - wide / PX / 2,
          right: foot.x + wide / PX / 2,
          top: foot.y - Math.max(high, deep / PX),
          bottom: foot.y,
        },
        coin: { x: foot.x, y: foot.y - Math.min(high, 9) / 2 },
      };
    });
  }

  /** The wonder under that point of the map (tiles), or null. */
  under(x: number, y: number, scale: number): number | null {
    for (const { wonder, box, coin } of this.spots) {
      const hit =
        scale >= NEAR
          ? x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
          : Math.hypot(x - coin.x, y - coin.y) * scale <= COIN;
      if (hit) return wonder;
    }
    return null;
  }
}

/** What the corner card says of a wonder. */
export function wonderSheet(game: GameView, wonder: number): Sheet {
  const state = chroniclerOf(game)?.wonder(wonder);
  const found = state?.owner ? game.playerBySmallID(state.owner) : null;
  const owner = found?.isPlayer() ? (found as PlayerView) : null;
  const left =
    state === undefined || state.held
      ? 0
      : Math.max(0, state.since + WONDER_HOLD_TICKS - game.ticks());
  const gold = goldFor(1);
  const text =
    owner === null
      ? translateText("wonder.free", {
          time: spell(WONDER_HOLD_TICKS / TICKS_PER_SECOND),
          gold,
        })
      : left > 0
        ? translateText("wonder.soon", {
            time: spell(Math.ceil(left / TICKS_PER_SECOND)),
            gold,
          })
        : translateText("wonder.pays", { gold, most: WONDER_MAX_COUNTED });
  return {
    key: `w${wonder}`,
    icon: "star",
    title: capital(wonderName(wonder)),
    owner,
    where: owner === null ? translateText("wonder.nobody") : null,
    lines: [{ icon: "gold", text, tone: "gold" }],
    more: [],
  };
}
