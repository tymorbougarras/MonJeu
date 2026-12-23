import {
  FLEET_TYPES,
  type FleetAsk,
  type FleetCount,
  type FleetForecast,
  type FleetMissionStatus,
  type FleetOrder,
  type FleetRefusal,
} from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import { canLandOn } from "@sovnation/engine-lib/game/Continents";
import {
  PASSAGES,
  passageAt,
  passageTiles,
} from "@sovnation/engine-lib/game/Passages";
import { SendFleetIntentEvent } from "../Transport";
import { DEFAULT_FLEET_ORDER, UIState } from "../UIState";
import { renderDecimal, renderDuration, translateText } from "../Utils";
import type { GameView, PlayerView } from "../view";
import { EngineDesk } from "./EngineDesk";
import { apportion, changeEvent, CREWS, fleetOf, shipsIn } from "./FleetShares";
import { ticksToSeconds } from "./GameTicks";
import type { OrderContext } from "./MapOrders";
import type { Refusal } from "./Refusal";
import { shareOfTroops } from "./Strikes";

/**
 * SovNation: the orders to the fleet (engine-api/game/Fleets.ts) as the screen
 * gives them: how many ships each takes, what it would do or why it can't be
 * given, in the player's words, and the order itself. The engine answers those
 * questions (its fleet/Forecast.ts), by the rules that carry the order out.
 */

// ---- Who goes ------------------------------------------------------------

const CARRIER = FLEET_TYPES.indexOf(UnitType.AircraftCarrier);

/** How many ships the share picked is, one at least. */
export function shipsPicked(me: PlayerView, ui: UIState): number {
  const { percent } = ui.fleetOrder ?? DEFAULT_FLEET_ORDER;
  const all = fleetOf(me).length;
  return Math.min(all, Math.max(1, Math.round((all * percent) / 100)));
}

/** The ships `order` asks for: that many, of each kind as many as its due. */
function crewFor(me: PlayerView, ui: UIState, order: FleetOrder): FleetCount {
  const fleet = fleetOf(me);
  const has = FLEET_TYPES.map((type, i) =>
    CREWS[order][i] ? fleet.filter((ship) => ship.type() === type).length : 0,
  );
  return apportion(has, shipsPicked(me, ui));
}

/** `order` at `tile`, with the share of the fleet in hand. */
export function fleetAsk(
  { game, me, ui }: Pick<OrderContext, "game" | "me" | "ui">,
  order: FleetOrder,
  tile: TileRef,
): FleetAsk {
  const ships = crewFor(me, ui, order);
  // Across an ocean, the boats need a carrier: it goes, whatever the share.
  if (
    order === "land" &&
    ships[CARRIER] === 0 &&
    fleetOf(me).some((ship) => ship.type() === UnitType.AircraftCarrier) &&
    !canLandOn(game, me, tile)
  ) {
    ships[CARRIER] = 1;
    ships[0] = Math.max(0, ships[0] - 1);
  }
  return { order, tile, ships };
}

// ---- What the engine says ------------------------------------------------

export type FleetDesk = EngineDesk<FleetAsk, FleetForecast>;
const desks = new WeakMap<GameView, FleetDesk>();

/** Where this game asks what an order to the fleet would do. */
export function fleetDesk(game: GameView): FleetDesk {
  let desk = desks.get(game);
  if (desk === undefined) {
    // A ship moves: to sink it is the same order wherever it has gone.
    const alike = ({ order, tile, prey }: FleetAsk) =>
      prey === undefined ? `${order}|${tile}` : `sink|${prey}`;
    desk = new EngineDesk<FleetAsk, FleetForecast>(
      game,
      (me, asks) => game.worker.fleetForecasts(me, asks),
      { alike, exact: (o) => `${alike(o)}|${o.ships.join()}` },
    );
    desks.set(game, desk);
  }
  return desk;
}

/** Why that order can't be given there, and what would put it right. */
export function fleetRefusal(
  game: GameView,
  why: FleetRefusal,
  tile: TileRef,
): Refusal {
  switch (why) {
    case "no_ships":
      return { key: "fleet_no_ships", buy: UnitType.Warship };
    case "no_carrier":
      return { key: "needs_carrier_none", buy: UnitType.AircraftCarrier };
    case "no_passage": {
      const near = nearestPassage(game, tile);
      const passage = near === null ? "" : passageName(near.i);
      return { key: "fleet_no_passage", params: { passage } };
    }
    default:
      return { key: `fleet_${why}` };
  }
}

export function passageName(i: number): string {
  return translateText(`passage.${PASSAGES[i].id}`);
}

/** The great passage nearest `tile`, and how far; null on a map without. */
export function nearestPassage(
  game: GameView,
  tile: TileRef,
): { i: number; at: TileRef; tiles: number } | null {
  let best: { i: number; at: TileRef; tiles: number } | null = null;
  for (const [i, at] of passageTiles(game).entries()) {
    if (at === null) continue;
    const tiles = Math.sqrt(game.euclideanDistSquared(at, tile));
    if (best === null || tiles < best.tiles) best = { i, at, tiles };
  }
  return best;
}

// ---- In words ------------------------------------------------------------

const say = (key: string, params?: Record<string, string | number>) =>
  translateText(`fleet_forecast.${key}`, params);

/** What `order` is for, as long as nobody knows what it would do there. */
export const aboutOrder = (order: FleetOrder | "sink") => say(`about_${order}`);

/** What `order` brings, then who goes and how long it takes: two lines. */
export function forecastText(
  { me, ui }: Pick<OrderContext, "me" | "ui">,
  order: FleetOrder,
  forecast: FleetForecast,
): string {
  return `${effect(me, ui, order, forecast)}\n${trip(forecast)}`;
}

/** The ships that go, and how long they take. */
export function trip(forecast: FleetForecast): string {
  const { mending, leaving } = forecast;
  const count = shipsIn(forecast.ships);
  const time = tripTime(forecast.ticks);
  const said = [
    count === 0
      ? say("mend_first")
      : time === null
        ? say("there", { count })
        : say("there_in", { count, time }),
  ];
  if (count > 0 && mending > 0) said.push(say("mending", { count: mending }));
  if (leaving > 0) said.push(say("leaving", { count: leaving }));
  return said.join(" ");
}

/** Closer than that (s), they are there already. */
const ALREADY_THERE = 3;

/** To the five seconds: an estimate isn't a stopwatch. Null for no time. */
export function tripTime(ticks: number): string | null {
  const seconds = ticksToSeconds(ticks);
  if (seconds < ALREADY_THERE) return null;
  return renderDuration(Math.ceil(seconds / 5) * 5);
}

function effect(
  me: PlayerView,
  ui: UIState,
  order: FleetOrder,
  forecast: FleetForecast,
): string {
  const { fire, guns = 0, boats = 0, merchants = 0, enemies = 0 } = forecast;
  const { silenced = 0, closed = 0 } = forecast;
  switch (order) {
    case "send":
      return aboutOrder(order);
    case "support": {
      const said = [fireText(fire)];
      if (silenced > 0) said.unshift(say("subs_guns", { count: silenced }));
      if (closed > 0) said.push(say("subs_ports", { count: closed }));
      return said.join(" ");
    }
    case "land": {
      const troops = renderTroops(shareOfTroops(me, ui));
      const said = [
        guns === 0
          ? say("cover", { boats, troops })
          : guns > silenced
            ? say("silence", { guns: guns - silenced, boats, troops })
            : say("ashore", { boats, troops }),
      ];
      if (silenced > 0) said.unshift(say("subs_guns", { count: silenced }));
      if (closed > 0) said.push(say("subs_ports", { count: closed }));
      return said.join(" ");
    }
    case "hold": {
      if (merchants === 0) return aboutOrder(order);
      const gold = renderNumber(forecast.toll ?? 0);
      return `${aboutOrder(order)} ${say("traffic", { count: merchants, gold })}`;
    }
    case "hunt":
      return enemies === 0 ? say("no_prey") : say("prey", { count: enemies });
  }
}

/** What the ships change to the fighting on land. */
function fireText(fire: FleetForecast["fire"]): string {
  if (fire === undefined) return say("shell");
  const { percent, defending } = fire;
  const times = defending ? percent / 100 : 100 / percent;
  if (times < 1.05) return say("outgunned");
  return say(defending ? "holds" : "faster", { times: decimal(times) });
}

/** One digit after the point, and none when it is round. */
const decimal = (n: number) =>
  renderDecimal(n, Math.abs(n - Math.round(n)) < 0.05 ? 0 : 1);

/** The drawing of each order and its colour (WheelTone), the same in the wheel
 *  and in "Ma flotte". */
export const FLEET_LOOKS = {
  send: { icon: "fleet-order", tone: "sail" },
  support: { icon: "war-support", tone: "war" },
  land: { icon: "landing", tone: "build" },
  hold: { icon: "strait", tone: "air" },
  hunt: { icon: "hunt", tone: "sea" },
} as const satisfies Record<FleetOrder, { icon: string; tone: string }>;

/** The name of a mission: what for, and against whom or where. */
export function missionTitle(
  game: GameView,
  { order, place, target }: FleetMissionStatus,
): string {
  const foe = target === 0 ? null : game.playerBySmallID(target);
  const name = foe?.isPlayer() ? (foe as PlayerView).displayName() : undefined;
  const passage = order === "hold" ? passageAt(game, place) : null;
  const about = passage !== null ? passageName(passage) : name;
  const what = translateText(`fleet_panel.${order}`);
  return about === undefined ? what : `${what} · ${about}`;
}

/** What the ships of a mission are doing. */
export function missionText(
  game: GameView,
  { order, place, gold, stage, holding = [] }: FleetMissionStatus,
): string {
  const now = (key: string, count = 0) =>
    translateText(`fleet_mission.${key}`, { count });
  if (stage === "waiting" || stage === "silencing" || stage === "boats") {
    return now(stage);
  }
  const shut = holding.filter((id) => game.unit(id)?.type() === UnitType.Port);
  if (shut.length > 0) return now("ports", shut.length);
  if (holding.length > 0) return now("guns", holding.length);
  if (stage === "sailing") return now(stage);
  const passage = order === "hold" ? passageAt(game, place) : null;
  return translateText(
    `fleet_mission.${order}${passage !== null && gold > 0 ? "_gold" : ""}`,
    {
      passage: passage === null ? "" : passageName(passage),
      gold: renderNumber(gold),
    },
  );
}

// ---- Given ---------------------------------------------------------------

/** Gives that order, as it was asked about. */
export function orderFleet({ ui, eventBus }: OrderContext, ask: FleetAsk) {
  const { order, tile, ships, prey } = ask;
  if (prey !== undefined) {
    eventBus.emit(
      new SendFleetIntentEvent({ type: "sink_ship", unitID: prey }),
    );
    return;
  }
  const [warships, submarines, carriers] = ships;
  eventBus.emit(
    new SendFleetIntentEvent({
      type: "fleet_order",
      order,
      tile,
      warships,
      submarines,
      carriers,
      ...(order === "land" ? { share: ui.attackRatio } : {}),
    }),
  );
}

/** Calls the ships of a mission off: they are free again. */
export function callOff(
  { eventBus }: Pick<OrderContext, "eventBus">,
  id: number,
) {
  eventBus.emit(changeEvent({ id, ships: [0, 0, 0] }));
}
