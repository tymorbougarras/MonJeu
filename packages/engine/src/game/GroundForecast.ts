import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type ClickForecast,
  type GroundForecast,
  type Hardship,
  PlayerType,
  TerrainType,
} from "@sovnation/engine-api/game/GameTypes";
import { POST_WEIGHT } from "@sovnation/engine-lib/game/Balance";
import { CLOSED_NAMES } from "@sovnation/engine-lib/game/ClosedGround";
import {
  contactLosses,
  contactRatio,
  groundSlowness,
  groundWeight,
  type HeldGround,
  lineSpeed,
} from "@sovnation/engine-lib/game/Contact";
import {
  frontSegment,
  nearestSharedBorderTile,
} from "@sovnation/engine-lib/game/Front";
import { Ground } from "@sovnation/engine-lib/game/Seasons";
import type { Aim, Column } from "./ArmyColumns";
import { type ArmyField, armyField, FIELD_STEP } from "./ArmyField";
import { attackLogicInput } from "./AttackInput";
import { borderWith } from "./Contacts";
import { type Around, rankOf, Sides, standingFor } from "./FrontBattle";
import type { Game, Player } from "./Game";
import { heldGround } from "./PlaceForecast";
import { seaFire } from "./SeaFire";

/**
 * SovNation: what a click would do, told before the click. It goes through
 * the steps of the attack itself, on paper: the same place of the border, the
 * same soldiers, the same march (ArmyColumns), the same count of both sides
 * (FrontBattle). So it says what will happen, as long as nobody else moves.
 *
 * Asked by a screen, between two ticks: nothing here changes the game.
 */

const TICKS_PER_SECOND = 10;

/** One place of the front, once those sent are there. */
interface Place extends Around {
  ground: Required<HeldGround>;
  weight: number;
  /** Attackers for each defender. */
  ratio: number;
}

interface Front {
  places: Place[];
  sides: Sides;
}

interface Foreseen {
  click: ClickForecast;
  front: Front | null;
}

/** What a click at `tile` on `target` (0: free land) with `troops` would do. */
export function clickForecast(
  mg: Game,
  p: Player,
  target: number,
  tile: TileRef,
  troops: number,
): ClickForecast | null {
  return foresee(mg, p, target, tile, troops)?.click ?? null;
}

/** Null: the click would do nothing, there is no way there for now. */
function foresee(
  mg: Game,
  p: Player,
  target: number,
  tile: TileRef,
  troops: number,
): Foreseen | null {
  const field = armyField(mg);
  if (field?.knowsLand() !== true) return null;
  const { columns } = field;
  const owner = mg.playerBySmallID(target);
  const foe = owner.isPlayer() ? (owner as Player) : null;
  if (foe !== null && !p.canAttackPlayer(foe)) return null;
  const map = mg.map();
  const from =
    nearestSharedBorderTile(map, p.smallID(), target, tile) ??
    borderWith(map, p, target, tile);
  if (from === null) return null;
  const want = Math.floor(Math.min(p.troops(), troops));
  const plan = columns.plan(p, target, from, want, foe === null);
  if (plan === null || plan.total < 1) {
    const nobody = { sent: 0, joined: 0, seconds: 0, full: false };
    return { click: { ...nobody, battle: null }, front: null };
  }
  const { column, steps } = columns.foresee(p, plan);
  const front = foe === null ? null : frontOf(mg, field, p, foe, plan, column);
  if (foe !== null && front === null) return null;
  return {
    click: {
      sent: plan.total,
      joined: plan.joins?.total() ?? 0,
      seconds: (steps * FIELD_STEP) / TICKS_PER_SECOND,
      full:
        foe !== null &&
        foe.type() !== PlayerType.Bot &&
        plan.joins === null &&
        columns.full(p),
      battle: front === null ? null : battleOf(front),
    },
    front,
  };
}

/**
 * The places where `column` would fight, from the stretch of `aim`. Null:
 * they all lie on ground closed to every attack.
 */
function frontOf(
  mg: Game,
  field: ArmyField,
  p: Player,
  foe: Player,
  aim: Aim,
  column: Column,
): Front | null {
  const map = mg.map();
  const me = p.smallID();
  const { touch } = field.columns;
  /** The tile that would go first at each place, and the cell it falls to. */
  const first = new Map<
    number,
    { tile: TileRef; from: number; rank: number }
  >();
  for (const at of aim.stretch) {
    const n = touch.read(at, me, aim.target);
    for (let i = 0; i < n; i++) {
      const tile = touch.theirs[i];
      if (mg.closedGround(tile) !== null) continue;
      // Nobody walks out of closed ground either.
      if (mg.closedGround(touch.ours[i]) !== null) continue;
      const rank = rankOf(map, tile, me);
      const cell = field.cellOf(tile);
      const had = first.get(cell);
      if (had !== undefined && had.rank <= rank) continue;
      first.set(cell, { tile, from: field.cellOf(touch.ours[i]), rank });
    }
  }
  if (first.size === 0) return null;
  const sent = field
    .field(p)
    .columns.filter((c) => c.target === aim.target && c !== aim.joins);
  sent.push(column);
  const banks = new Map<number, number>();
  for (const c of first.keys()) banks.set(c, standingFor(field, c, column));
  const cells = [...first.keys(), ...banks.values()];
  const sides = new Sides(field, p, foe, cells, sent, null);
  const ships = seaFire(mg, p, foe, true);
  const places: Place[] = [];
  for (const [cell, { tile, from }] of first) {
    const near = sides.around(cell, from, banks.get(cell)!);
    const ground = heldGround(mg, tile, foe, ships);
    const weight = groundWeight(ground);
    const ratio = contactRatio(near.a, weight, near.d + near.militia);
    places.push({ ...near, ground, weight, ratio });
  }
  return { places, sides };
}

/**
 * How a front would go: as at its middle place, half of the others doing
 * better and half worse. On real saves that was right more often than all the
 * soldiers together, where one crowd at the end of the line hides the rest.
 */
function battleOf({ places, sides }: Front) {
  const ratios = places.map((x) => x.ratio).sort((a, b) => a - b);
  return {
    /** All the defenders around them, each once. */
    theirs: sides.facing(places),
    post: places.some((x) => x.ground.post),
    ratio: ratios[ratios.length >> 1],
  };
}

/**
 * What the `troops` G holds would find at the front they attack if let go.
 * They are counted as if they stood there already, evenly.
 */
export function crowdForecast(
  mg: Game,
  p: Player,
  foe: Player,
  at: TileRef,
  troops: number,
): { theirs: number; ratio: number } | null {
  const field = armyField(mg)!;
  const { columns } = field;
  const aim = columns.aim(p, foe.smallID(), at);
  if (aim === null) return null;
  const column = columns.lined(p, aim, troops);
  const front = frontOf(mg, field, p, foe, aim, column);
  return front === null ? null : battleOf(front);
}

/**
 * What an attack of `p` with `troops` would cost on `tile`, for the card of
 * the corner. Null where nobody can fight.
 */
export function groundForecast(
  mg: Game,
  p: Player,
  tile: TileRef,
  troops: number,
): GroundForecast | null {
  if (!mg.isLand(tile) || mg.isImpassable(tile)) return null;
  const owner = mg.owner(tile);
  const foe = owner.isPlayer() ? (owner as Player) : null;
  const ground = heldGround(mg, tile, foe, seaFire(mg, p, foe, true));
  const out: GroundForecast = {
    ...{ open: false, shut: null, troops: 0, loss: 0, kill: 0, pace: 0 },
    hardships: hardshipsOf(ground),
  };
  if (!p.canAttack(tile)) return out;
  out.shut = closedAt(mg, p, owner.smallID(), tile);
  const seen =
    out.shut === null ? foresee(mg, p, owner.smallID(), tile, troops) : null;
  if (seen === null || !(seen.click.sent > 0)) return out;
  out.open = true;
  out.troops = seen.click.sent + seen.click.joined;
  if (foe === null) return { ...out, ...freeLand(mg, p, tile, out.troops) };
  const { places, sides } = seen.front!;
  const here = sides.mark(places.filter((x) => x.a > 0));
  for (const { at, a, d, militia, weight, ground, ratio } of places) {
    out.pace +=
      lineSpeed(ratio) /
      groundSlowness(ground.terrain, ground.ground, ground.fallout) /
      places.length;
    if (!(a > 0)) continue;
    const { attacker, defender } = contactLosses(a, d, militia, weight);
    const shared = sides.shared(at, here);
    out.loss += attacker / shared;
    out.kill += defender / shared;
  }
  return out;
}

/** What closes all of the border an attack clicked at `tile` sets out from,
 *  as the attack itself looks at it (AttackExecution.frontFrom). */
function closedAt(
  mg: Game,
  p: Player,
  target: number,
  tile: TileRef,
): GroundForecast["shut"] {
  const map = mg.map();
  const me = p.smallID();
  const start = nearestSharedBorderTile(map, me, target, tile);
  const front =
    start === null ? [] : frontSegment(map, me, target, start, target === 0);
  const barred = mg.shutFront(
    front.length > 0 ? front : p.borderTiles(),
    target,
  );
  return barred === null ? null : CLOSED_NAMES[mg.closedGround(barred)!];
}

/** On free land the rule of the expansion: so many soldiers for each tile. */
function freeLand(
  mg: Game,
  p: Player,
  tile: TileRef,
  troops: number,
): { loss: number; pace: number } {
  const wide = 100;
  const { attackerTroopLoss, tickFraction } = mg
    .config()
    .attackLogic(attackLogicInput(mg, p, troops, tile, wide));
  // Tiles in a tick, over those of its front: how far the line moves.
  const pace = TICKS_PER_SECOND / (tickFraction * wide);
  return { loss: attackerTroopLoss, pace };
}

/** What makes the defenders of a tile worth more than on a plain, or less. */
function hardshipsOf(ground: Required<HeldGround>): Hardship[] {
  const { terrain, post, traitor, ships } = ground;
  const out: Hardship[] = [];
  if (terrain !== TerrainType.Plains) {
    out.push({
      what: terrain === TerrainType.Mountain ? "mountain" : "highland",
      worth: groundWeight({ terrain, post: false, fallout: 1, traitor: 1 }),
      slow: groundSlowness(terrain, Ground.Firm, 1),
    });
  }
  if (post) out.push({ what: "post", worth: POST_WEIGHT, slow: 1 });
  if (traitor !== 1) out.push({ what: "traitor", worth: traitor, slow: 1 });
  if (ships !== 1) {
    const what = ships < 1 ? "ships" : "held_ships";
    out.push({ what, worth: ships, slow: 1 });
  }
  return out;
}
