import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  BuildableAttacks,
  BuildableUnit,
  PeaceInfo,
  PlayerActions,
  PlayerBuildableUnitType,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { InfluenceKind } from "@sovnation/engine-api/game/Influences";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import { ENDGAME_UNITS, PEACE_TICKS } from "@sovnation/engine-lib/game/Balance";
import { isFarmland } from "@sovnation/engine-lib/game/Climate";
import { isResourceType } from "@sovnation/engine-lib/game/Resources";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { EventBus } from "@sovnation/shared/EventBus";
import { SpreadArmyEvent } from "../../InputHandler";
import { uiIconUrl } from "../../sovnation/DaIcons";
import {
  BuildUnitIntentEvent,
  SendArmyIntentEvent,
  SendPeaceOfferIntentEvent,
  SendPeaceReplyIntentEvent,
  SendUpgradeStructureIntentEvent,
} from "../../Transport";
import { UIState } from "../../UIState";
import {
  renderClock,
  renderDuration,
  renderPercent,
  type ToastAction,
  translateText,
} from "../../Utils";
import { GameView, PlayerView, UnitView } from "../../view";
import { breaksAlliance, ownLandInBlast } from "../Blast";
import {
  BUILD_CATEGORIES,
  type BuildItem,
  influenceIcon,
  isBulkBuyable,
  unitTypeName,
} from "../BuildCategories";
import { buildFact } from "../BuildFacts";
import { withFront } from "../FrontTile";
import { ticksToSeconds } from "../GameTicks";
import {
  aimDetail,
  armInfluence,
  giveInfluence,
  influenceDesk,
  influenceOrder,
  influenceRefusal,
} from "../Influence";
import {
  buyAction,
  type ClickOrder,
  type OrderContext,
  placeOrder,
  readOrder,
  refusalAction,
} from "../MapOrders";
import { peaceReason } from "../PeaceText";
import {
  attackRefusal,
  beingBuilt,
  boatsOutRefusal,
  buildRefusal,
  continentRefusal,
  giftRefusal,
  iceRefusal,
  type Refusal,
  refusalText,
  siteRefusal,
  truceRefusal,
  upgradeRefusal,
} from "../Refusal";
import {
  airBases,
  lineText,
  orderStatus,
  ownCoastNear,
  shareOfTroops,
} from "../Strikes";
import { PlayerActionHandler } from "./PlayerActionHandler";
import { PlayerPanel } from "./PlayerPanel";

/**
 * SovNation: what a right click offers, decided by what was clicked. Only
 * what can be decided about that very spot: an order that goes there now
 * (attack, gather, bomb, land, drop), and the one question worth asking its
 * owner (peace, or an alliance between people). Everything else lives in the
 * bars and the country's sheet.
 *
 * buildWheel() is a plain reading of the game: MainRadialMenu calls it again
 * while the wheel is open and RadialMenu redraws what changed.
 */
export interface WheelParams {
  myPlayer: PlayerView;
  /** The owner of the tile, if any. */
  selected: PlayerView | null;
  tile: TileRef;
  playerActions: PlayerActions;
  game: GameView;
  playerActionHandler: PlayerActionHandler;
  playerPanel: PlayerPanel;
  eventBus: EventBus;
  uiState: UIState;
  /** A click this close to one of my buildings (tiles) means it. */
  reach: number;
}

/** What an item is about: its colour in each art direction. */
export type WheelTone =
  | "war"
  | "peace"
  | "build"
  | "sea"
  | "air"
  | "gold"
  | "info";

export interface WheelItem {
  id: string;
  /** Address of the drawing, painted in the item's colour. */
  icon: string;
  tone: WheelTone;
  /** One word under the icon. */
  label: string;
  /** What to know before picking it: a price, a wait, an answer to expect. */
  note?: string;
  /** What picking it does, in a line under the wheel, and its details. */
  title: string;
  detail?: string;
  /** Why it can't be picked now, instead of the details. */
  off?: string;
  /** Off, but nothing is wrong: it isn't told as a refusal. */
  calm?: boolean;
  /** What puts that right, as a button by the reason. */
  fix?: ToastAction | null;
  /** Something is missing (a building, a ship, the hour), not a wait. */
  locked?: boolean;
  /** Something that runs out, from 1 to 0, drawn around the item. */
  left?: number;
  /** Worth being seen first: they wait for an answer. */
  urgent?: boolean;
  run?: () => void;
  /** Can be picked several times in a row: the wheel stays open. */
  stay?: boolean;
  /** The items behind this one, instead of an order. */
  ring?: () => WheelItem[];
  /** In the list beside the wheel: what makes it worth doing now. */
  why?: string;
}

/** How much of my forces the orders of the wheel take, set on its rim. */
export interface WheelShare {
  /** From 0 to 100. */
  percent: number;
  title: string;
  tone: WheelTone;
  set: (percent: number) => void;
}

export interface WheelHead {
  name: string;
  flag?: string;
  /** The country's colour on the map. */
  color?: string;
  state: string;
  tone: WheelTone;
}

export interface WheelModel {
  head: WheelHead;
  centre: WheelItem;
  items: WheelItem[];
  /** What the moment calls for, the most pressing first. */
  now?: WheelItem[];
  share?: WheelShare;
}

export const Ring = {
  Build: "build",
  Bomb: "bomb",
  Influence: "influence",
} as const;

const drawing = (name: string) => assetUrl(`images/sov/${name}.svg`);
const text = (key: string, params?: Record<string, string | number>) =>
  translateText(`radial_menu.${key}`, params);

export function buildWheel(p: WheelParams): WheelModel {
  if (p.game.inSpawnPhase()) return spawnWheel(p);
  if (!p.game.isLand(p.tile)) return seaWheel(p);
  const owner = p.selected;
  if (owner === null) return freeLandWheel(p);
  if (owner === p.myPlayer) return homeWheel(p);
  if (owner.isFriendly(p.myPlayer) && !owner.isDisconnected()) {
    return friendWheel(p, owner);
  }
  return countryWheel(p, owner);
}

function context(p: WheelParams): OrderContext {
  // The price of atom bombs, as the engine gave it for this very spot.
  p.uiState.bombPrice = buildable(p, UnitType.AtomBomb) ?? p.uiState.bombPrice;
  return {
    game: p.game,
    me: p.myPlayer,
    ui: p.uiState,
    eventBus: p.eventBus,
  };
}

function buildable(p: WheelParams, type: UnitType): BuildableUnit | undefined {
  return p.playerActions.buildableUnits.find((u) => u.type === type);
}

/** Why an item is off, and the button that puts it right. */
function refused(
  p: WheelParams,
  refusal: Refusal,
): Pick<WheelItem, "off" | "fix"> {
  return {
    off: refusalText(refusal),
    fix: refusalAction(context(p), refusal, p.tile),
  };
}

function soldiers(p: WheelParams): string {
  return text("soldiers", {
    troops: renderTroops(shareOfTroops(p.myPlayer, p.uiState)),
    percent: renderPercent(p.uiState.attackRatio * 100),
  });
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
    items: [...bridgeItem(p), boatItem(p), airItem(p, "airlift")],
  };
}

function seaWheel(p: WheelParams): WheelModel {
  const { game, myPlayer: me } = p;
  const ctx = context(p);
  const status = orderStatus(game, me, "fleet");
  const reading = readOrder(ctx, "fleet", p.tile);
  const ships = [
    UnitType.Warship,
    UnitType.Submarine,
    UnitType.AircraftCarrier,
  ];
  const items = [
    ...bridgeItem(p),
    ...buildItems(p, (type) => ships.includes(type)),
  ];
  // Bombs fall at sea too: on ships, and on the ice that bars the way.
  items.push(bombItem(p));
  if (ownCoastNear(game, me, p.tile) !== null) items.push(defendItem(p));
  const ice = game.isSolidIce(p.tile);
  return {
    head: {
      name: text("sea"),
      state: text(ice ? "state_ice" : "state_sea"),
      tone: "sea",
    },
    centre: {
      id: "fleet",
      icon: drawing("fleet-order"),
      tone: "sea",
      label: text("fleet"),
      title:
        status.state === "ready" && reading.refusal === null
          ? lineText("strikes.aim", reading.title)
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
    },
    items,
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
  if (building !== null) items.push(...buildingItems(p, building));
  if (ownCoastNear(game, me, p.tile) !== null) items.push(defendItem(p));
  items.push({
    id: "borders",
    icon: uiIconUrl("shield"),
    tone: "sea",
    label: text("borders"),
    title: text("borders_title"),
    detail: translateText("operations.how_borders"),
    run: () => p.eventBus.emit(new SpreadArmyEvent()),
  });
  if (airBases(me).length > 0) items.push(airItem(p, "airlift"));
  return {
    head: {
      ...country(me),
      state:
        building === null
          ? text("state_home")
          : translateText("radial_menu.building", {
              unit: unitTypeName(building.type()),
              level: building.level(),
            }),
      tone: "peace",
    },
    centre: {
      id: "gather",
      icon: drawing("army"),
      tone: "peace",
      label: text("gather"),
      title: text("gather_title"),
      detail: soldiers(p),
      ...(troops < 10 ? { off: refusalText({ key: "no_troops" }) } : {}),
      run: () => p.eventBus.emit(new SendArmyIntentEvent(troops, p.tile)),
    },
    items,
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
  };
}

function countryWheel(p: WheelParams, other: PlayerView): WheelModel {
  const { game } = p;
  const peace = p.playerActions.interaction?.peace;
  const now = game.ticks();
  if (peace !== undefined && peace.peaceUntil > now) {
    const time = renderClock(ticksToSeconds(peace.peaceUntil - now));
    const items = [...influenceItem(p, other), sheetItem(p, other)];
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
        left: clamp01((peace.peaceUntil - now) / PEACE_TICKS),
      },
      items,
    };
  }

  const items: WheelItem[] = [];
  const war = peace?.war ?? null;
  if (war === null && other.type() === PlayerType.Human) {
    items.push(allyItem(p, other));
  } else if (peace !== undefined) {
    items.push(peaceItem(p, other, peace));
  }
  items.push(
    bombItem(p),
    ...bridgeItem(p),
    boatItem(p),
    airItem(p, "assault"),
    ...influenceItem(p, other),
    sheetItem(p, other),
  );
  return {
    head: {
      ...country(other),
      state:
        war === null
          ? text("state_calm")
          : text("state_war", {
              time: renderDuration(
                // To the minute once there is one: it isn't a stopwatch.
                roundTime(ticksToSeconds(now - war.since)),
              ),
            }),
      tone: war === null ? "info" : "war",
    },
    centre: attackItem(p, text("attack"), text("attack_title")),
    items,
  };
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

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const roundTime = (s: number) => (s < 60 ? s : Math.floor(s / 60) * 60);

// ---- War and peace -------------------------------------------------------

function attackItem(p: WheelParams, label: string, title: string): WheelItem {
  const refusal = p.playerActions.canAttack
    ? null
    : (attackRefusal(p.game, p.myPlayer, p.tile) ?? { key: "out_of_reach" });
  return {
    id: "attack",
    icon: uiIconUrl("sword"),
    tone: "war",
    label,
    title,
    detail: soldiers(p),
    ...(refusal === null ? {} : refused(p, refusal)),
    run: () =>
      withFront(p.game, p.myPlayer, p.selected, p.tile, (front) =>
        p.playerActionHandler.handleAttack(
          p.myPlayer,
          p.selected?.id() ?? null,
          front,
        ),
      ),
  };
}

function peaceItem(
  p: WheelParams,
  other: PlayerView,
  peace: PeaceInfo,
): WheelItem {
  const { game, eventBus } = p;
  const time = renderDuration(ticksToSeconds(PEACE_TICKS));
  const item: WheelItem = {
    id: "peace",
    icon: uiIconUrl("peace"),
    tone: "peace",
    label: text("peace"),
    title: text("peace_title"),
    detail: text("peace_detail", { time }),
    run: () => eventBus.emit(new SendPeaceOfferIntentEvent(other)),
  };
  if (peace.offered) {
    return {
      ...item,
      label: text("peace_accept"),
      title: text("peace_accept_title"),
      urgent: true,
      run: () => eventBus.emit(new SendPeaceReplyIntentEvent(other, true)),
    };
  }
  const wait = renderDuration(
    Math.ceil(ticksToSeconds(Math.max(0, peace.blockUntil - game.ticks()))),
  );
  switch (peace.block) {
    case "not_at_war":
      return { ...item, off: text("peace_no_war") };
    case "waiting":
      return { ...item, note: wait, off: text("peace_waiting"), calm: true };
    case "refused":
      return {
        ...item,
        note: wait,
        off: text("peace_refused", { time: wait }),
      };
  }
  if (peace.lean === undefined || peace.reason === undefined) return item;
  return {
    ...item,
    note: text(`lean_${peace.lean}`),
    detail: text(`answer_${peace.lean}`, {
      reason: peaceReason(peace.reason),
    }),
  };
}

function allyItem(p: WheelParams, other: PlayerView): WheelItem {
  const may = p.playerActions.interaction?.canSendAllianceRequest ?? false;
  return {
    id: "ally",
    icon: uiIconUrl("alliance"),
    tone: "peace",
    label: text("ally"),
    title: text("ally_title"),
    ...(may ? {} : { off: text("ally_off") }),
    run: () => p.playerActionHandler.handleAllianceRequest(p.myPlayer, other),
  };
}

function sheetItem(p: WheelParams, other: PlayerView): WheelItem {
  return {
    id: "info",
    icon: uiIconUrl("info-mark"),
    tone: "info",
    label: text("info"),
    title: text("info_title"),
    run: () => p.playerPanel.show(p.playerActions, p.tile),
  };
}

// ---- Troops from the sea and the sky -------------------------------------

function boatItem(p: WheelParams): WheelItem {
  const ctx = context(p);
  const item: WheelItem = {
    id: "boat",
    icon: drawing("boat"),
    tone: "sea",
    label: text("boat"),
    title: text("boat_title"),
    detail: soldiers(p),
    run: () => p.playerActionHandler.handleBoatAttack(p.myPlayer, p.tile),
  };
  if (buildable(p, UnitType.TransportShip)?.canBuild) return item;
  // Out of the boats' own reach: a carrier can still take them there.
  if (p.selected !== null) {
    const reading = readOrder(ctx, "landing", p.tile);
    if (
      reading.refusal === null &&
      continentRefusal(p.game, p.myPlayer, p.tile) !== null
    ) {
      return {
        ...item,
        icon: drawing("landing"),
        title: lineText("strikes.aim", reading.title),
        detail: text("boat_carrier"),
        run: () => placeOrder(ctx, "landing", p.tile),
      };
    }
  }
  const owned = p.selected !== null ? truceRefusal(p.game) : null;
  return {
    ...item,
    ...refused(
      p,
      owned ??
        continentRefusal(p.game, p.myPlayer, p.tile) ??
        boatsOutRefusal(p.myPlayer) ??
        iceRefusal(p.game, p.tile) ?? { key: "no_boat" },
    ),
  };
}

function airItem(p: WheelParams, order: "airlift" | "assault"): WheelItem {
  return {
    ...orderItem(p, order),
    id: "air",
    icon: drawing(order),
    tone: "air",
    label: text(p.selected === p.myPlayer ? "fly" : "drop"),
  };
}

function defendItem(p: WheelParams): WheelItem {
  return {
    ...orderItem(p, "defend"),
    icon: drawing("coastal-battery"),
    tone: "sea",
    label: text("defend"),
  };
}

/** An order of the Operations board, given to this very spot. */
function orderItem(
  p: WheelParams,
  order: Exclude<ClickOrder, "fleet" | InfluenceKind>,
): Omit<WheelItem, "icon" | "label"> {
  const ctx = context(p);
  const status = orderStatus(
    p.game,
    p.myPlayer,
    order,
    p.uiState.bombPrice ?? null,
  );
  const reading = readOrder(ctx, order, p.tile);
  const run = () => placeOrder(ctx, order, p.tile);
  if (reading.refusal !== null) {
    return {
      id: order,
      tone: "war",
      title: translateText(`strikes.name.${order}`),
      ...(status.state === "wait" && status.note.params?.seconds !== undefined
        ? { note: renderClock(Number(status.note.params.seconds)) }
        : status.state === "poor"
          ? { note: renderNumber(status.price) }
          : {}),
      locked: status.state === "locked",
      ...refused(p, reading.refusal),
      run,
    };
  }
  const detail = reading.warning ?? reading.detail;
  return {
    id: order,
    tone: "war",
    title: lineText("strikes.aim", reading.title),
    ...(detail ? { detail: lineText("strikes.aim", detail) } : {}),
    ...(status.price > 0n ? { note: renderNumber(status.price) } : {}),
    run,
  };
}

// ---- Influence -----------------------------------------------------------

/**
 * What can be done to this country in the shadows, a peace or an alliance
 * notwithstanding: nobody learns who it was.
 */
function influenceItem(p: WheelParams, other: PlayerView): WheelItem[] {
  if (other.type() === PlayerType.Bot || other.isMercenary()) return [];
  if (other.isOnSameTeam(p.myPlayer)) return [];
  const truce = truceRefusal(p.game);
  return [
    {
      id: Ring.Influence,
      icon: drawing("cat-influence"),
      tone: "gold",
      label: text("influence"),
      title: text("influence_title"),
      detail: text("influence_detail"),
      ...(truce === null
        ? { ring: () => influenceRing(p, other) }
        : refused(p, truce)),
    },
  ];
}

function influenceRing(p: WheelParams, other: PlayerView): WheelItem[] {
  const items: WheelItem[] = [];
  // Only where there is land to take back, and from this very country.
  const rising = influenceOf(p, other, "guerrilla");
  const lost = influenceDesk(p.game).read(orderHere(p, other, "guerrilla"));
  if (lost !== null && lost.size > 0 && lost.target === other.smallID()) {
    items.push(rising);
  }
  for (const kind of [
    "bounty",
    "mercenaries",
    "embargo",
    "cyberattack",
  ] as const) {
    items.push(influenceOf(p, other, kind));
  }
  return items;
}

function orderHere(p: WheelParams, other: PlayerView, kind: InfluenceKind) {
  return influenceOrder(p.myPlayer, p.uiState, kind, other.id(), p.tile);
}

function influenceOf(
  p: WheelParams,
  other: PlayerView,
  kind: InfluenceKind,
): WheelItem {
  const ctx = context(p);
  const item: WheelItem = {
    id: `influence_${kind}`,
    icon: drawing(influenceIcon(kind)),
    tone: "gold",
    label: translateText(`influence.brief.${kind}`),
    title: translateText(`strikes.aim.${kind}`, { name: other.displayName() }),
    // The sum of a bounty is picked over the bar.
    run:
      kind === "bounty"
        ? () => armInfluence(ctx, kind, other.id())
        : () => void giveInfluence(ctx, orderHere(p, other, kind)),
  };
  const aim = influenceDesk(p.game).read(orderHere(p, other, kind));
  if (aim === null) return { ...item, detail: text("influence_detail") };
  if (aim.block === "not_a_border") {
    // The spot is picked on the map, then.
    return {
      ...item,
      note: renderNumber(aim.price),
      detail: translateText(`influence.click.${kind}`),
      run: () => armInfluence(ctx, kind),
    };
  }
  if (aim.block !== null) {
    const refusal = influenceRefusal(p.game, p.myPlayer, aim);
    return {
      ...item,
      ...(aim.price > 0 ? { note: renderNumber(aim.price) } : {}),
      off: refusalText(refusal),
    };
  }
  return {
    ...item,
    note: kind === "bounty" ? undefined : renderNumber(aim.price),
    detail: lineText("strikes.aim", aimDetail(p.game, kind, aim)),
  };
}

// ---- Bombs ---------------------------------------------------------------

function bombItem(p: WheelParams): WheelItem {
  const truce = truceRefusal(p.game);
  return {
    id: Ring.Bomb,
    icon: drawing("atom-bomb"),
    tone: "war",
    label: text("bomb"),
    title: text("bomb_title"),
    detail: text("bomb_detail"),
    ...(truce === null ? { ring: () => bombRing(p) } : refused(p, truce)),
  };
}

function bombRing(p: WheelParams): WheelItem[] {
  // At sea there is nobody for an EMP missile, a MIRV or a saturation.
  const atSea = !p.game.isLand(p.tile);
  const orders = (["salvo", "bombers", "saturation"] as const).filter(
    (order) => !atSea || order !== "saturation",
  );
  const strikes = orders.map((order): WheelItem => ({
    ...orderItem(p, order),
    icon: drawing(order === "bombers" ? "bomber" : order),
    label: text(`order_${order}`),
  }));
  return [
    ...buildItems(p, (type) => !atSea && type === UnitType.EmpMissile),
    ...buildItems(
      p,
      (type) => NUKES.includes(type) && !(atSea && type === UnitType.MIRV),
    ),
    ...strikes,
  ];
}

const NUKES: readonly UnitType[] = [
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRV,
];

// ---- What is bought and built here ---------------------------------------

/** Everything on sale that `wanted` keeps and this ground can hold. */
function buildItems(
  p: WheelParams,
  wanted: (type: PlayerBuildableUnitType) => boolean,
): WheelItem[] {
  const config = p.game.config();
  return BUILD_CATEGORIES.flatMap((c) => c.items)
    .filter(
      ({ type }) =>
        wanted(type) && !config.isUnitDisabled(type) && fits(p, type),
    )
    .map((item) => buildItem(p, item));
}

/** Whether this very ground can hold a `type`, whatever it costs. */
function fits(p: WheelParams, type: UnitType): boolean {
  if (isResourceType(type)) {
    return siteRefusal(p.game, p.myPlayer, type, p.tile) === null;
  }
  if (type === UnitType.Port || type === UnitType.CoastalBattery) {
    return ownCoastNear(p.game, p.myPlayer, p.tile, COAST_BUILD_REACH) !== null;
  }
  if (type === UnitType.MilitaryBridge) {
    return buildable(p, type)?.bridge?.block === null;
  }
  if (type === UnitType.Farm) {
    return isFarmland(p.game, p.tile, p.game.config().polarClimate());
  }
  return true;
}

/** A military bridge, where the water nearby is narrow enough for one. */
function bridgeItem(p: WheelParams): WheelItem[] {
  return buildItems(p, (type) => type === UnitType.MilitaryBridge);
}

/** Ports and batteries snap to a coast this close (tiles). */
const COAST_BUILD_REACH = 15;

function buildItem(p: WheelParams, { type, icon, key }: BuildItem): WheelItem {
  const { game, myPlayer: me } = p;
  const nuke = NUKES.includes(type);
  const missile = type === UnitType.EmpMissile;
  const unit = buildable(p, type);
  const item: WheelItem = {
    id: `build_${type}`,
    icon: drawing(icon),
    tone:
      nuke || missile ? "war" : BuildableAttacks.has(type) ? "sea" : "build",
    label: translateText(`unit_type.${key}`),
    title: missile
      ? missileTitle(p, unit?.emp?.target ?? null)
      : translateText(`unit_type.${key}`),
    detail: buildFact(game, me, type, key),
    ...(unit === undefined ? {} : { note: renderNumber(unit.cost) }),
    run: () =>
      p.eventBus.emit(
        new BuildUnitIntentEvent(
          type,
          (missile ? unit?.emp?.target : null) ?? p.tile,
          nuke && type !== UnitType.MIRV
            ? p.uiState.rocketDirectionUp
            : undefined,
          undefined,
          // An alliance is only broken from the build bar, which warns of it.
          nuke ? false : undefined,
        ),
      ),
  };
  const opens = ENDGAME_UNITS.has(type)
    ? game.config().endgameOpensAtSeconds(me, type)
    : 0;
  if (game.elapsedGameSeconds() < opens) {
    const time = renderClock(opens);
    return {
      ...item,
      note: time,
      locked: true,
      off: translateText("build_menu.endgame_locked", { time }),
    };
  }
  if (unit === undefined) return { ...item, off: text("not_now") };
  if (unit.canBuild !== false) {
    return type === UnitType.AtomBomb || type === UnitType.HydrogenBomb
      ? { ...item, ...blastNote(p, type) }
      : item;
  }
  const refusal = buildRefusal(game, me, unit, p.tile);
  return {
    ...item,
    locked: refusal.key.startsWith("no_"),
    ...refused(p, refusal),
  };
}

/** What else that bomb would hit: an ally stops it, my own land is told. */
function blastNote(
  p: WheelParams,
  type: UnitType.AtomBomb | UnitType.HydrogenBomb,
): Partial<WheelItem> {
  if (breaksAlliance(p.game, p.myPlayer, type, p.tile)) {
    return refused(p, { key: "ally_in_blast" });
  }
  const { outer } = p.game.config().nukeMagnitudes(type);
  const own = ownLandInBlast(p.game, p.tile, outer);
  if (own.tiles === 0) return {};
  return {
    detail: translateText("refusal.bomb_hits_you", {
      tiles: renderNumber(own.tiles),
      buildings: own.buildings,
    }),
  };
}

/** An EMP missile's title names the building it would switch off. */
function missileTitle(p: WheelParams, target: TileRef | null): string {
  const building =
    target === null
      ? undefined
      : p.game.nearbyUnits(target, 0, Structures.types, undefined, true)[0];
  return building === undefined
    ? translateText("unit_type.emp_missile")
    : text("emp_title", { unit: unitTypeName(building.unit.type()) });
}

/** My building the click means: the nearest one, close enough. */
function buildingNear(p: WheelParams): UnitView | null {
  let best: UnitView | null = null;
  let bestD = p.reach + 1;
  for (const unit of p.myPlayer.units()) {
    if (!Structures.has(unit.type()) || unit.markedForDeletion() !== false) {
      continue;
    }
    const d = p.game.manhattanDist(unit.tile(), p.tile);
    if (d < bestD) {
      best = unit;
      bestD = d;
    }
  }
  return best;
}

/** One more level for the building clicked, and the hammer that razes it. */
function buildingItems(p: WheelParams, building: UnitView): WheelItem[] {
  const { myPlayer: me } = p;
  const type = building.type();
  const unit = unitTypeName(type);
  const items: WheelItem[] = [];
  const sale = buildable(p, type);
  if (
    sale !== undefined &&
    isBulkBuyable(type) &&
    !building.isUnderConstruction()
  ) {
    // Asked of the building itself: seen from afar, the click can be too far
    // from it for the engine to link the two.
    const price = sale.upgradeCosts?.[0] ?? sale.cost;
    const refusal = upgradeRefusal(p.game, me, building, price);
    items.push({
      id: "upgrade",
      icon: uiIconUrl("upgrade"),
      tone: "build",
      label: text("upgrade"),
      note: renderNumber(price),
      title: text("upgrade_title", { unit, level: building.level() + 1 }),
      stay: true,
      ...(refusal === null ? {} : { off: refusalText(refusal) }),
      run: () =>
        p.eventBus.emit(
          new SendUpgradeStructureIntentEvent(building.id(), type),
        ),
    });
  }
  const wait = Math.ceil(me.deleteUnitCooldown());
  items.push({
    id: "raze",
    icon: uiIconUrl("trash"),
    tone: "war",
    label: text("raze"),
    title: text("raze_title", { unit }),
    detail: text("raze_detail", {
      time: renderDuration(
        ticksToSeconds(p.game.config().deletionMarkDuration()),
      ),
    }),
    ...(beingBuilt(building)
      ? { off: text("raze_building") }
      : wait > 0
        ? {
            note: renderDuration(wait),
            off: text("raze_wait", { time: renderDuration(wait) }),
          }
        : {}),
    run: () => p.playerActionHandler.handleDeleteUnit(building.id()),
  });
  return items;
}
