import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type PlayerBuildableUnitType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  INFLUENCE_KINDS,
  InfluenceKind,
  isOwnInfluence,
} from "@sovnation/engine-api/game/Influences";
import { renderTroops } from "@sovnation/engine-lib/Format";
import type { EventBus } from "@sovnation/shared/EventBus";
import { OpenBuildEvent } from "../InputHandler";
import { GoToPositionEvent } from "../TransformHandler";
import {
  MoveWarshipIntentEvent,
  SendAirliftIntentEvent,
  SendArmyIntentEvent,
  SendStrikeIntentEvent,
} from "../Transport";
import {
  ArmedOrder,
  armOrder,
  DEFAULT_FLEET_ORDER,
  DEFAULT_STRIKE_OPTIONS,
  StrikeKind,
  UIState,
} from "../UIState";
import { showToast, type ToastAction, translateText } from "../Utils";
import type { GameView, PlayerView } from "../view";
import { deckAt } from "./BridgeAt";
import {
  BuildBarChangedEvent,
  FLEET_KIND_TYPES,
  pickFleet,
} from "./BuildCategories";
import {
  giveInfluence,
  influenceOrder,
  movesTarget,
  readInfluence,
} from "./Influence";
import { noFuel, planAirlift, Refusal, showRefusal } from "./Refusal";
import {
  aimAirlift,
  aimDefence,
  AimReading,
  aimStrike,
  bombsReady,
  carrierTrip,
  defenceShips,
  defenceTroops,
  lineText,
  ownCoastNear,
  seaNear,
  shareOfTroops,
  supportFor,
  unitNameKey,
} from "./Strikes";

/**
 * SovNation: the orders that wait for a spot of the map (the Operations
 * board arms them): what a click there would do, and the click itself. A
 * refused click says why, with a button when something can be done about it,
 * and leaves the order armed: the next click can be a better one.
 */
export interface OrderContext {
  game: GameView;
  me: PlayerView;
  ui: UIState;
  eventBus: EventBus;
}

/** The army's march is a press held on the map, not a click. */
export type ClickOrder = Exclude<ArmedOrder, "march">;

export function isInfluence(order: ArmedOrder): order is InfluenceKind {
  return (INFLUENCE_KINDS as readonly string[]).includes(order);
}

/** A click at sea this close to a coast means that coast (tiles). */
const COAST_SNAP = 12;

/**
 * The spot an order pointed at `tile` is for: coasts are thin and their
 * edge ragged, so a click just off one still means it.
 */
export function aimedTile(
  { game, me }: Pick<OrderContext, "game" | "me">,
  order: ClickOrder,
  tile: TileRef,
): TileRef {
  if (order === "salvo" || order === "bombers" || order === "saturation") {
    // On the deck of a bridge, they are for the bridge: it is hit at the bank
    // it is held from.
    const bridge = deckAt(game, tile);
    const holder = bridge?.owner();
    if (holder !== undefined && holder !== me && !holder.isFriendly(me)) {
      return bridge!.tile();
    }
  }
  if (order !== "landing" && order !== "salvo" && order !== "mercenaries") {
    return tile;
  }
  if (game.isLand(tile)) return tile;
  // On a frozen sea, a salvo is for the ice.
  if (order === "salvo" && game.isSolidIce(tile)) return tile;
  const x0 = game.x(tile);
  const y0 = game.y(tile);
  let best = tile;
  let bestD = COAST_SNAP * COAST_SNAP + 1;
  for (let dy = -COAST_SNAP; dy <= COAST_SNAP; dy++) {
    for (let dx = -COAST_SNAP; dx <= COAST_SNAP; dx++) {
      const d = dx * dx + dy * dy;
      if (d >= bestD || !game.isValidCoord(x0 + dx, y0 + dy)) continue;
      const t = game.ref(x0 + dx, y0 + dy);
      if (!game.isOceanShore(t)) continue;
      const owner = game.owner(t);
      if (!owner.isPlayer() || owner === me) continue;
      best = t;
      bestD = d;
    }
  }
  return best;
}

/** What a click on `at` would do with `order` armed. */
export function readOrder(
  ctx: OrderContext,
  order: ClickOrder,
  at: TileRef,
): AimReading {
  const { game, me, ui } = ctx;
  const tile = aimedTile(ctx, order, at);
  if (isInfluence(order)) return readInfluence(ctx, order, tile);
  switch (order) {
    case "airlift":
      return aimAirlift(game, me, tile, ui);
    case "defend":
      return aimDefence(game, me, tile);
    case "fleet": {
      if (game.isLand(tile)) return { refusal: { key: "fleet_on_land" } };
      const ships = fleetFor(ctx, tile);
      // The order stands, for when there is fuel again.
      const dry = ships.some((s) => s.type() !== UnitType.Submarine)
        ? noFuel(game, me)
        : null;
      return {
        refusal: null,
        title: { key: "fleet", params: { count: ships.length } },
        detail: game.isSolidIce(tile) ? { key: "fleet_ice" } : null,
        warning:
          dry === null
            ? null
            : { key: "fleet_no_fuel", params: { seconds: dry } },
      };
    }
    default:
      return aimStrike(game, me, order, tile, ui);
  }
}

/** A click on `at` with `order` armed. */
export function placeOrder(
  ctx: OrderContext,
  order: ClickOrder,
  at: TileRef,
): void {
  const tile = aimedTile(ctx, order, at);
  if (isInfluence(order)) {
    placeInfluence(ctx, order, tile);
    return;
  }
  const reading = readOrder(ctx, order, tile);
  if (reading.refusal !== null) {
    showRefusal(reading.refusal, refusalAction(ctx, reading.refusal, tile));
    return;
  }
  const { game, me, ui, eventBus } = ctx;
  switch (order) {
    case "airlift": {
      const plan = planAirlift(game, me, tile, shareOfTroops(me, ui));
      if ("key" in plan) return;
      eventBus.emit(new SendAirliftIntentEvent(plan.troops, tile));
      showToast(
        translateText(plan.full ? "airlift.sent_full" : "airlift.sent", {
          troops: renderTroops(plan.troops),
        }),
        "green",
        2600,
      );
      break;
    }
    case "defend":
      defendCoast(ctx, tile);
      break;
    case "fleet": {
      const ships = fleetFor(ctx, tile).map((ship) => ship.id());
      if (ships.length === 0) return;
      eventBus.emit(new MoveWarshipIntentEvent(ships, tile));
      break;
    }
    default:
      launchStrike(ctx, order, tile);
      // The engine alone knows whether a boat can reach that beach: the line
      // of the landing itself, over the command bar, says that it is on.
      if (order !== "landing") {
        showToast(lineText("strikes.sent", { key: order }), "green", 2600);
      }
  }
  armOrder(ui, null);
  eventBus.emit(new BuildBarChangedEvent());
}

/**
 * An Influence at `tile`: the engine is asked once more about that very
 * spot, since what is under the pointer was known for a place nearby.
 */
function placeInfluence(ctx: OrderContext, kind: InfluenceKind, tile: TileRef) {
  const { game, me, ui } = ctx;
  const owner = game.owner(tile);
  const other = owner.isPlayer() && owner !== me ? (owner as PlayerView) : null;
  const reading = readInfluence(ctx, kind, tile);
  // Nobody to do it to: that much is known without asking.
  if (reading.refusal !== null && other === null && !isOwnInfluence(kind)) {
    showRefusal(reading.refusal);
    return;
  }
  const target = other?.id() ?? null;
  if (reading.refusal === null && target !== null && movesTarget(ui, target)) {
    ui.influenceTarget = target;
    ctx.eventBus.emit(new BuildBarChangedEvent());
    return;
  }
  void giveInfluence(ctx, influenceOrder(me, ui, kind, target, tile));
}

function launchStrike(ctx: OrderContext, kind: StrikeKind, tile: TileRef) {
  const { game, me, ui, eventBus } = ctx;
  const options = ui.strikeOptions ?? DEFAULT_STRIKE_OPTIONS;
  const support = supportFor(game, me, ui);
  const troops = shareOfTroops(me, ui);
  switch (kind) {
    case "salvo":
      eventBus.emit(
        new SendStrikeIntentEvent({ type: "coastal_strike", tile }),
      );
      break;
    case "bombers":
      eventBus.emit(new SendStrikeIntentEvent({ type: "bomb_run", tile }));
      break;
    case "saturation":
      eventBus.emit(
        new SendStrikeIntentEvent({
          type: "saturation",
          tile,
          amount: bombsReady(me, options.bombs, ui.bombPrice ?? null),
        }),
      );
      break;
    case "landing":
      eventBus.emit(
        new SendStrikeIntentEvent({
          type: "landing",
          tile,
          troops,
          ...support,
        }),
      );
      break;
    case "assault":
      eventBus.emit(
        new SendStrikeIntentEvent({
          type: "air_assault",
          tile,
          troops,
          ...support,
        }),
      );
      break;
  }
}

/** The picked share of my ships of the picked kind, the closest first. */
function fleetFor({ game, me, ui }: OrderContext, tile: TileRef) {
  const order = ui.fleetOrder ?? DEFAULT_FLEET_ORDER;
  const ships = me
    .units(...FLEET_KIND_TYPES[order.kind])
    .filter((ship) => ship.isActive());
  return pickFleet(ships, order.percent, (ship) =>
    game.euclideanDistSquared(ship.tile(), tile),
  );
}

/** Off a threatened coast, my ships take station this far from it (tiles). */
const DEFENCE_STATION = { min: 6, max: 45 };

/**
 * One click to defend a coast: the nearest warships take station off it and
 * the nearest troops run to it.
 */
export function defendCoast(ctx: OrderContext, tile: TileRef): void {
  const { game, me, eventBus } = ctx;
  const coast = ownCoastNear(game, me, tile);
  if (coast === null) {
    showRefusal({ key: "defend_where" });
    return;
  }
  const sea = seaNear(game, coast, DEFENCE_STATION.min, DEFENCE_STATION.max);
  const ships = sea === null ? [] : defenceShips(game, me, sea);
  if (sea !== null && ships.length > 0) {
    eventBus.emit(
      new MoveWarshipIntentEvent(
        ships.map((ship) => ship.id()),
        sea,
      ),
    );
  }
  const troops = defenceTroops(me);
  if (troops > 0) eventBus.emit(new SendArmyIntentEvent(troops, coast));
  showToast(
    lineText("strikes.sent", {
      key: "defend",
      params: { count: ships.length, troops: renderTroops(troops) },
    }),
    "green",
    2600,
  );
}

/** What puts a refusal right, as a button in its message, or null. */
export function refusalAction(
  ctx: OrderContext,
  refusal: Refusal,
  tile: TileRef,
): ToastAction | null {
  const { game, me, eventBus } = ctx;
  if (refusal.sendCarrier === true) {
    const trip = carrierTrip(game, me, tile);
    if (trip === null) return null;
    return {
      label: translateText("strikes.send_carrier"),
      run: () => {
        eventBus.emit(
          new MoveWarshipIntentEvent([trip.carrier.id()], trip.sea),
        );
        showToast(translateText("strikes.carrier_sent"), "green", 3200);
      },
    };
  }
  if (refusal.buy !== undefined) return buyAction(ctx, refusal.buy);
  return null;
}

/** Opens the build list on `type`, in hand when there is gold for it. */
export function buyAction(
  { eventBus }: Pick<OrderContext, "eventBus">,
  type: PlayerBuildableUnitType,
): ToastAction {
  return {
    label: translateText("strikes.buy", {
      unit: translateText(unitNameKey(type)),
    }),
    run: () => eventBus.emit(new OpenBuildEvent(type)),
  };
}

/** Takes the camera to `tile`. */
export function lookAt({ game, eventBus }: OrderContext, tile: TileRef): void {
  eventBus.emit(new GoToPositionEvent(game.x(tile), game.y(tile)));
}
