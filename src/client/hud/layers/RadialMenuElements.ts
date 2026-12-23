import {
  PlayerType,
  UnitType,
  BuildableAttacks,
  Structures,
} from "@sovnation/engine-api/game/GameTypes";
import { PEACE_TICKS } from "@sovnation/engine-lib/game/Balance";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { uiIconUrl } from "../../sovnation/DaIcons";
import { SendArmyIntentEvent } from "../../Transport";
import { renderClock, renderDuration } from "../../Utils";
import type { PlayerView, UnitView } from "../../view";
import { stageName } from "../BuildingGrowth";
import { ticksToSeconds } from "../GameTicks";
import { buyAction, placeOrder, readOrder } from "../MapOrders";
import { nationAttitude } from "../NationAttitude";
import { isIslet, reachedOnFoot } from "../Overseas";
import { closedRefusal, giftRefusal, refusalText } from "../Refusal";
import {
  airBases,
  lineText,
  orderStatus,
  ownCoastNear,
  shareOfTroops,
} from "../Strikes";
import {
  airItem,
  allyItem,
  armyShare,
  attackItem,
  boatItem,
  bombItem,
  bordersItem,
  bridgeItem,
  buildingNear,
  buildItems,
  clamp01,
  context,
  defendItem,
  drawing,
  fleetShare,
  growth,
  influenceItem,
  influenceOf,
  peaceItem,
  protectItem,
  razeItem,
  Ring,
  roundTime,
  sheetItem,
  soldiers,
  text,
  type WheelHead,
  type WheelItem,
  type WheelModel,
  type WheelParams,
} from "./WheelItems";
import {
  nowAtHome,
  nowOnCountry,
  nowOnFriend,
  nowOnFreeLand,
} from "./WheelNow";
import type { Way } from "./WheelSpot";

/**
 * SovNation: what a right click offers, decided by what was clicked. The
 * wheel holds the orders that go to that very spot, always at the same place
 * for the same kind of land: the way in or the main order in its middle, eight
 * others around it at most. The list beside it (WheelNow.ts) holds what the
 * moment calls for: an attack to repel, a silo under the cursor.
 *
 * buildWheel() is a plain reading of the game: MainRadialMenu calls it again
 * while the wheel is open and RadialMenu redraws what changed.
 */
export function buildWheel(p: WheelParams): WheelModel {
  if (p.game.inSpawnPhase()) return spawnWheel(p);
  const model = wheelOf(p);
  // Clicked on its deck, my bridge can be pulled down whatever it leads to.
  const deck = p.spot?.deck;
  if (deck?.owner() === p.myPlayer && deck.isActive()) {
    const raze = razeItem(p, deck);
    if (!model.items.some((item) => item.id === raze.id)) {
      model.items.push(raze);
    }
  }
  return model;
}

function wheelOf(p: WheelParams): WheelModel {
  if (!p.game.isLand(p.tile)) return seaWheel(p);
  const owner = p.selected;
  if (owner === null) return freeLandWheel(p);
  if (owner === p.myPlayer) return homeWheel(p);
  if (owner.isFriendly(p.myPlayer) && !owner.isDisconnected()) {
    return friendWheel(p, owner);
  }
  return countryWheel(p, owner);
}

// ---- The places a click can land on --------------------------------------

function spawnWheel(p: WheelParams): WheelModel {
  const taken =
    !p.game.isLand(p.tile) ||
    p.game.hasOwner(p.tile) ||
    p.game.config().isRandomSpawn();
  return {
    head: { name: text("free_land"), state: text("state_free"), tone: "info" },
    centre: {
      id: "spawn",
      icon: uiIconUrl("flag"),
      tone: "peace",
      label: text("spawn"),
      title: text("spawn_title"),
      ...(taken ? { off: text("spawn_off") } : {}),
      run: () => p.playerActionHandler.handleSpawn(p.tile),
    },
    items: [],
  };
}

function freeLandWheel(p: WheelParams): WheelModel {
  return {
    head: { name: text("free_land"), state: text("state_free"), tone: "info" },
    centre: attackItem(p, text("take"), text("take_title")),
    items: [boatItem(p), airItem(p, "airlift")],
    now: nowOnFreeLand(p),
    share: armyShare(p, "war"),
  };
}

const SHIPS: readonly UnitType[] = [
  UnitType.Warship,
  UnitType.Submarine,
  UnitType.AircraftCarrier,
];

function seaWheel(p: WheelParams): WheelModel {
  const { game, myPlayer: me } = p;
  const items = [...bridgeItem(p), shipyardItem(p)];
  // Bombs fall at sea too: on ships, and on the ice that bars the way.
  items.push(bombItem(p));
  if (ownCoastNear(game, me, p.tile) !== null) items.push(defendItem(p));
  const ice = game.isSolidIce(p.tile);
  const centre = fleetItem(p);
  return {
    head: {
      name: text("sea"),
      state: text(ice ? "state_ice" : "state_sea"),
      tone: "sea",
    },
    centre,
    items,
    share: centre.off === undefined ? fleetShare(p) : undefined,
  };
}

/** My ships come and hold that water; without any, what it takes to. */
function fleetItem(p: WheelParams): WheelItem {
  const { game, myPlayer: me } = p;
  const ctx = context(p);
  const status = orderStatus(game, me, "fleet");
  const reading = readOrder(ctx, "fleet", p.tile);
  return {
    id: "fleet",
    icon: drawing("fleet-order"),
    tone: "sea",
    label: text("fleet"),
    title:
      status.state === "ready" && reading.refusal === null
        ? text("fleet_count", reading.title.params)
        : text("fleet_title"),
    detail: text("fleet_detail"),
    ...(status.state === "ready"
      ? {}
      : {
          off: lineText("strikes.status", status.note),
          locked: true,
          fix: status.buy === undefined ? null : buyAction(ctx, status.buy),
        }),
    run: () => placeOrder(ctx, "fleet", p.tile),
  };
}

/** The ships for sale, one step away: the first ring is for orders. */
function shipyardItem(p: WheelParams): WheelItem {
  return {
    id: Ring.Ships,
    icon: drawing("warship"),
    tone: "sea",
    label: text("buy_ships"),
    title: text("buy_ships_title"),
    detail: text("buy_ships_detail"),
    ring: () =>
      buildItems(p, (type) => SHIPS.includes(type)).map((ship) => ({
        ...ship,
        stay: true,
      })),
  };
}

function homeWheel(p: WheelParams): WheelModel {
  const { game, myPlayer: me } = p;
  const building = buildingNear(p);
  const troops = shareOfTroops(me, p.uiState);
  const items: WheelItem[] = [
    {
      id: Ring.Build,
      icon: uiIconUrl("build"),
      tone: "build",
      label: text("build"),
      title: text("build_title"),
      detail: text("build_detail"),
      ring: () => buildItems(p, (type) => Structures.has(type)),
    },
  ];
  const gather: WheelItem = {
    id: "gather",
    icon: drawing("army"),
    tone: "peace",
    label: text("gather"),
    title: text("gather_title"),
    detail: soldiers(p),
    ...(troops < 10 ? { off: refusalText({ key: "no_troops" }) } : {}),
    run: () => p.eventBus.emit(new SendArmyIntentEvent(troops, p.tile)),
  };
  // On a building that can grow, that is what the click is for.
  const grows = building === null ? null : growth(p, building);
  if (grows !== null) items.push(gather);
  if (building !== null) items.push(razeItem(p, building));
  if (ownCoastNear(game, me, p.tile) !== null) items.push(defendItem(p));
  items.push(bordersItem(p));
  if (airBases(me).length > 0) items.push(airItem(p, "airlift"));
  items.push(influenceOf(p, me, "mobilization"));
  return {
    head: {
      ...country(me),
      state: building === null ? text("state_home") : buildingState(building),
      tone: "peace",
    },
    centre: grows?.item ?? gather,
    items,
    now: nowAtHome(p, building),
    share: grows === null ? armyShare(p, "peace") : grows.share,
  };
}

function friendWheel(p: WheelParams, friend: PlayerView): WheelModel {
  const { myPlayer: me, playerActionHandler: handler } = p;
  const may = p.playerActions.interaction;
  const giftOff = (gift: "gold" | "troops") => {
    const refusal = giftRefusal(p.game, friend, may, gift);
    return refusal === null ? {} : { off: refusalText(refusal) };
  };
  const items: WheelItem[] = [
    {
      id: "gold",
      icon: uiIconUrl("donate-gold"),
      tone: "gold",
      label: text("gold"),
      title: text("gold_title"),
      ...giftOff("gold"),
      run: () =>
        p.playerPanel.openSendGoldModal(p.playerActions, p.tile, friend),
    },
  ];
  const alliance = may?.allianceInfo;
  if (alliance?.inExtensionWindow) {
    const window = Math.max(1, p.game.config().allianceExtensionPromptOffset());
    items.push({
      id: "renew",
      icon: uiIconUrl("alliance"),
      tone: "peace",
      label: text("renew"),
      title: text("renew_title"),
      urgent: alliance.canExtend,
      left: clamp01((alliance.expiresAt - p.game.ticks()) / window),
      ...(alliance.canExtend ? {} : { off: text("renew_off") }),
      run: () => handler.handleExtendAlliance(friend),
    });
  }
  if (may?.canBreakAlliance) {
    items.push({
      id: "betray",
      icon: uiIconUrl("break-alliance"),
      tone: "war",
      label: text("betray"),
      title: text("betray_title"),
      detail: friend.isTraitor() ? undefined : text("betray_detail"),
      run: () => handler.handleBreakAlliance(me, friend),
    });
  }
  // Once a game with several people is won, bombs may fall on teammates too.
  const aftergame = p.playerActions.buildableUnits.some(
    (u) => BuildableAttacks.has(u.type) && u.canBuild !== false,
  );
  if (aftergame) items.push(bombItem(p));
  items.push(...influenceItem(p, friend), sheetItem(p, friend));
  const troops = shareOfTroops(me, p.uiState);
  return {
    head: {
      ...country(friend),
      state: text(friend.isAlliedWith(me) ? "state_ally" : "state_team"),
      tone: "peace",
    },
    centre: {
      id: "troops",
      icon: uiIconUrl("donate-troops"),
      tone: "peace",
      label: text("troops"),
      title: text("troops_title"),
      detail: soldiers(p),
      ...giftOff("troops"),
      run: () => handler.handleDonateTroops(friend, troops),
    },
    items,
    now: nowOnFriend(p, friend),
    share: armyShare(p, "peace"),
  };
}

function countryWheel(p: WheelParams, other: PlayerView): WheelModel {
  const { game } = p;
  const peace = p.playerActions.interaction?.peace;
  const now = game.ticks();
  if (peace !== undefined && peace.peaceUntil > now) {
    return peaceWheel(p, other, peace.peaceUntil - now);
  }
  const war = peace?.war ?? null;
  const items: WheelItem[] = [];
  if (war === null && other.type() === PlayerType.Human) {
    items.push(allyItem(p, other));
  } else if (peace !== undefined) {
    items.push(peaceItem(p, other, peace));
  }
  const { way, centre } = wayIn(p);
  items.push(bombItem(p));
  if (way !== "boat") items.push(boatItem(p));
  if (way !== "air") items.push(airItem(p, "assault"));
  items.push(protectItem(p), ...influenceItem(p, other), sheetItem(p, other));
  return {
    head: {
      ...country(other),
      state: countryState(p, other, war === null ? null : now - war.since),
      tone: war === null ? "info" : "war",
    },
    centre,
    items,
    now: nowOnCountry(p, other),
    share: armyShare(p, centre.tone),
  };
}

function peaceWheel(
  p: WheelParams,
  other: PlayerView,
  left: number,
): WheelModel {
  const time = renderClock(ticksToSeconds(left));
  const items = [
    protectItem(p),
    ...influenceItem(p, other),
    sheetItem(p, other),
  ];
  if (other.type() === PlayerType.Human) items.unshift(allyItem(p, other));
  return {
    head: {
      ...country(other),
      state: text("state_peace", { time }),
      tone: "peace",
    },
    centre: {
      id: "at_peace",
      icon: uiIconUrl("peace"),
      tone: "peace",
      label: time,
      title: text("at_peace_title"),
      off: text("at_peace_detail", { time }),
      calm: true,
      left: clamp01(left / PEACE_TICKS),
    },
    items,
    now: nowOnCountry(p, other),
  };
}

/**
 * The middle of a country's wheel: the first way in that works, on foot, by
 * boat, then by plane. With none, the one that would be tried, and why not.
 */
function wayIn(p: WheelParams): { way: Way; centre: WheelItem } {
  const items: Record<Way, () => WheelItem> = {
    attack: () => attackItem(p, text("attack"), text("attack_title")),
    boat: () => boatItem(p),
    air: () => airItem(p, "assault"),
  };
  const way = p.spot?.way ?? firstWay(p, items);
  if (p.spot !== undefined) p.spot.way = way;
  const centre = items[way]();
  // A border under the water or the fire: that is why one doesn't walk in.
  const closed =
    way !== "attack" && p.playerActions.canAttack && centre.off === undefined
      ? closedRefusal(p.game, p.myPlayer, p.tile)
      : null;
  if (closed !== null) {
    centre.detail = `${refusalText(closed)}\n${centre.detail ?? ""}`;
  }
  return { way, centre };
}

function firstWay(p: WheelParams, items: Record<Way, () => WheelItem>): Way {
  const works = (way: Way) => items[way]().off === undefined;
  // An island of a country that borders me elsewhere: an attack would open
  // at the other end of that border, not here.
  const { game, myPlayer: me, tile } = p;
  const onFoot = works("attack") && reachedOnFoot(game, me.smallID(), tile);
  if (onFoot) return "attack";
  if (works("boat")) return "boat";
  if (works("air")) return "air";
  return works("attack") && isIslet(game, tile) ? "boat" : "attack";
}

/** What is under the cursor, else how we stand. */
function countryState(
  p: WheelParams,
  other: PlayerView,
  warTicks: number | null,
): string {
  const building = buildingNear(p, other);
  if (building !== null) return buildingState(building);
  if (warTicks === null) {
    const mood = nationAttitude(p.game, other, p.spot?.profile ?? null);
    return mood === null
      ? text("state_calm")
      : text("state_mood", { mood: mood.word });
  }
  const attacked = p.myPlayer
    .incomingAttacks()
    .some((a) => a.attackerID === other.smallID() && !a.retreating);
  // To the minute once there is one: it isn't a stopwatch.
  const time = renderDuration(roundTime(ticksToSeconds(warTicks)));
  return text(attacked ? "state_attacking" : "state_war", { time });
}

function buildingState(building: UnitView): string {
  return stageName(building.type(), building.level());
}

function country(
  player: PlayerView,
): Pick<WheelHead, "name" | "flag" | "color"> {
  const flag = player.cosmetics.flag;
  return {
    name: player.displayName(),
    ...(flag ? { flag: assetUrl(flag) } : {}),
    color: player.territoryColor().toHex(),
  };
}
