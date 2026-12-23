import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  PASSAGE_RANGE,
  PASSAGES,
  passageTiles,
  TOLL_SHARE,
  TOLL_TICKS,
  tollOf,
} from "@sovnation/engine-lib/game/Passages";
import { shipWeight } from "@sovnation/engine-lib/game/SeaRules";
import type { FleetMission } from "../../game/Fleet";
import type { Game, Player, Unit } from "../../game/Game";
import { areFoesAtSea } from "../utils/NavalCombat";
import { isFit } from "./Crew";

/** Missions are looked at this often: a ship's weight checks a merchant in
 *  TOLL_TICKS, spread evenly over them. */
const CHECK_INTERVAL = 10;
const TURNS = TOLL_TICKS / CHECK_INTERVAL;
/** Someone who pays is told so once in this many ticks (90 s). */
const NOTICE_TICKS = 900;

/**
 * SovNation: the ships that hold a passage take a share of what each merchant
 * that sails through it carries, once per voyage. The merchants of their own
 * side pass for free, and those of a country at war are captured instead.
 */
export function collectTolls(
  mg: Game,
  owner: Player,
  mission: FleetMission,
  crew: readonly Unit[],
  ticks: number,
): void {
  const passage = mission.passage;
  if (passage === null) return;
  const at = passageTiles(mg)[passage] ?? null;
  if (at === null) return;
  let weight = 0;
  for (const ship of crew) {
    if (
      isFit(ship) &&
      mg.euclideanDistSquared(ship.tile(), at) <= PASSAGE_RANGE * PASSAGE_RANGE
    ) {
      weight += shipWeight(ship.type());
    }
  }
  if (weight === 0) return;
  const turn = Math.floor(ticks / CHECK_INTERVAL) % TURNS;
  let checks =
    Math.floor((weight * (turn + 1)) / TURNS) -
    Math.floor((weight * turn) / TURNS);
  if (checks === 0) return;
  const bit = 1 << passage;
  const merchants = mg
    .nearbyUnits(at, PASSAGE_RANGE, UnitType.TradeShip)
    .filter(
      ({ unit }) =>
        unit.isActive() &&
        (unit.tollsPaid() & bit) === 0 &&
        unit.owner() !== owner &&
        !unit.owner().isFriendly(owner) &&
        !areFoesAtSea(mg, owner, unit.owner()),
    )
    .sort((a, b) => a.distSquared - b.distSquared || a.unit.id() - b.unit.id());
  for (const { unit } of merchants) {
    if (checks-- === 0) return;
    const carried =
      (Number(mg.config().tradeShipGold(unit.voyage(), unit.owner())) *
        unit.cargoLeft()) /
      1000;
    const toll = tollOf(carried);
    unit.payToll(passage, TOLL_SHARE);
    if (toll <= 0) continue;
    owner.addGold(BigInt(toll), unit.tile());
    mission.gold += toll;
    tell(mg, owner, unit.owner(), passage, unit);
  }
}

/** When each payer was last told of each holder. Messages only, so not part of
 *  the state. */
const told = new WeakMap<Player, Map<number, number>>();

function tell(
  mg: Game,
  holder: Player,
  payer: Player,
  passage: number,
  merchant: Unit,
): void {
  if (payer.type() !== PlayerType.Human) return;
  const last = told.get(payer) ?? new Map<number, number>();
  told.set(payer, last);
  const now = mg.ticks();
  if (now - (last.get(holder.smallID()) ?? -Infinity) < NOTICE_TICKS) return;
  last.set(holder.smallID(), now);
  mg.displayMessage(
    "events_display.passage_toll",
    MessageType.UNIT_DESTROYED,
    payer.id(),
    undefined,
    { name: holder.displayName(), passage: PASSAGES[passage].id },
    merchant.id(),
    holder.id(),
    merchant.tile(),
  );
}
