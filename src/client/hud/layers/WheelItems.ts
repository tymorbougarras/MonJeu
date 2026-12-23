import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  BuildableAttacks,
  BuildableUnit,
  bulkCost,
  maxBulkAmount,
  PeaceInfo,
  PlayerActions,
  PlayerBuildableUnitType,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  type InfluenceKind,
  isOwnInfluence,
} from "@sovnation/engine-api/game/Influences";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import { ENDGAME_UNITS, PEACE_TICKS } from "@sovnation/engine-lib/game/Balance";
import { isFarmland } from "@sovnation/engine-lib/game/Climate";
import { isResourceType } from "@sovnation/engine-lib/game/Resources";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { EventBus } from "@sovnation/shared/EventBus";
import { AttackRatioEvent, SpreadArmyEvent } from "../../InputHandler";
import { uiIconUrl } from "../../sovnation/DaIcons";
import {
  BuildUnitIntentEvent,
  SendArmyIntentEvent,
  SendPeaceOfferIntentEvent,
  SendPeaceReplyIntentEvent,
  SendUpgradeStructureIntentEvent,
} from "../../Transport";
import { DEFAULT_FLEET_ORDER, UIState } from "../../UIState";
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
  BuildBarChangedEvent,
  type BuildItem,
  influenceIcon,
  unitTypeName,
} from "../BuildCategories";
import { buildFact } from "../BuildFacts";
import { canGrow, growthGain, nextStage, stageName } from "../BuildingGrowth";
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
  closedRefusal,
  continentRefusal,
  iceRefusal,
  type Refusal,
  refusalText,
  siteRefusal,
  truceRefusal,
  upgradeRefusal,
} from "../Refusal";
import { lineText, orderStatus, ownCoastNear, shareOfTroops } from "../Strikes";
import { PlayerActionHandler } from "./PlayerActionHandler";
import { PlayerPanel } from "./PlayerPanel";
import { type Guard, nearestBuilding, type WheelSpot } from "./WheelSpot";

/**
 * SovNation: the orders a right click can offer on a spot, one function each,
 * for the wheel (RadialMenuElements.ts) and the list beside it (WheelNow.ts).
 * Each says what it would do there and what it costs, or why it can't be done
 * and what puts that right, by the same rules as the bars and the board.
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
  /** A click this close to a building (tiles) means it. */
  reach: number;
  /** What was found out around the click; the wheel does without at first. */
  spot?: WheelSpot;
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
  /** Off for want of gold only. */
  poor?: boolean;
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
  /** Between two notches of the rim, 5 unless told. */
  step?: number;
  /** What the bead says, instead of the percentage. */
  label?: string;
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
  Protect: "protect",
  Ships: "ships",
} as const;

export const drawing = (name: string) => assetUrl(`images/sov/${name}.svg`);
/** The same click, aimed at `tile` instead, where `sales` can be built. */
export function aimedAt(
  p: WheelParams,
  tile: TileRef,
  sales = p.playerActions.buildableUnits,
): WheelParams {
  const owner = p.game.owner(tile);
  return {
    ...p,
    tile,
    selected: owner.isPlayer() ? (owner as PlayerView) : null,
    playerActions: { ...p.playerActions, buildableUnits: sales },
  };
}

export const text = (key: string, params?: Record<string, string | number>) =>
  translateText(`radial_menu.${key}`, params);

export function context(p: WheelParams): OrderContext {
  // The price of atom bombs, as the engine gave it for this very spot.
  p.uiState.bombPrice = buildable(p, UnitType.AtomBomb) ?? p.uiState.bombPrice;
  return {
    game: p.game,
    me: p.myPlayer,
    ui: p.uiState,
    eventBus: p.eventBus,
  };
}

export function buildable(
  p: WheelParams,
  type: UnitType,
): BuildableUnit | undefined {
  return p.playerActions.buildableUnits.find((u) => u.type === type);
}

/** Why an item is off, and the button that puts it right. */
export function refused(
  p: WheelParams,
  refusal: Refusal,
): Pick<WheelItem, "off" | "fix"> {
  return {
    off: refusalText(refusal),
    fix: refusalAction(context(p), refusal, p.tile),
  };
}

export function soldiers(p: WheelParams): string {
  return text("soldiers", {
    troops: renderTroops(shareOfTroops(p.myPlayer, p.uiState)),
    percent: renderPercent(p.uiState.attackRatio * 100),
  });
}

export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export const roundTime = (s: number) => (s < 60 ? s : Math.floor(s / 60) * 60);

/** The rim: the part of my army that the orders of the wheel take. */
export function armyShare(p: WheelParams, tone: WheelTone): WheelShare {
  const percent = p.uiState.attackRatio * 100;
  return {
    percent: Math.round(percent),
    title: text("share_troops"),
    tone,
    set: (next) => p.eventBus.emit(new AttackRatioEvent(next - percent)),
  };
}

/** The same at sea: the part of my fleet they take. */
export function fleetShare(p: WheelParams): WheelShare {
  const order = p.uiState.fleetOrder ?? DEFAULT_FLEET_ORDER;
  return {
    percent: order.percent,
    title: text("share_ships"),
    tone: "sea",
    set: (percent) => {
      p.uiState.fleetOrder = { ...order, percent };
      p.eventBus.emit(new BuildBarChangedEvent());
    },
  };
}

// ---- War and peace -------------------------------------------------------

export function attackItem(
  p: WheelParams,
  label: string,
  title: string,
): WheelItem {
  const refusal = p.playerActions.canAttack
    ? closedRefusal(p.game, p.myPlayer, p.tile)
    : (attackRefusal(p.game, p.myPlayer, p.tile) ?? { key: "out_of_reach" });
  return {
    id: "attack",
    icon: uiIconUrl("sword"),
    tone: "war",
    label,
    title,
    detail: odds(p),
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

/** The soldiers that leave, and those who wait for them where it is known. */
function odds(p: WheelParams): string {
  const theirs = p.spot?.guard?.odds?.theirs ?? 0;
  if (theirs < 10 || p.selected === null) return soldiers(p);
  return text("soldiers_against", {
    troops: renderTroops(shareOfTroops(p.myPlayer, p.uiState)),
    theirs: renderTroops(theirs),
  });
}

export function peaceItem(
  p: Pick<WheelParams, "game" | "eventBus">,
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

export function allyItem(p: WheelParams, other: PlayerView): WheelItem {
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

export function sheetItem(p: WheelParams, other: PlayerView): WheelItem {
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

export function boatItem(p: WheelParams): WheelItem {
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
        boatsOutRefusal(p.game, p.myPlayer, p.tile) ??
        iceRefusal(p.game, p.tile) ?? { key: "no_boat" },
    ),
  };
}

export function airItem(
  p: WheelParams,
  order: "airlift" | "assault",
): WheelItem {
  return {
    ...orderItem(p, order),
    id: "air",
    icon: drawing(order),
    tone: "air",
    label: text(p.selected === p.myPlayer ? "fly" : "drop"),
  };
}

export function defendItem(p: WheelParams): WheelItem {
  return {
    ...orderItem(p, "defend"),
    icon: drawing("coastal-battery"),
    tone: "sea",
    label: text("defend"),
  };
}

/** An order of the Operations board, given to this very spot. */
export function orderItem(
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
          ? { note: renderNumber(status.price), poor: true }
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

// ---- Holding a border -----------------------------------------------------

export function bordersItem(p: WheelParams): WheelItem {
  return {
    id: "borders",
    icon: uiIconUrl("shield"),
    tone: "sea",
    label: text("borders"),
    title: text("borders_title"),
    detail: translateText("operations.how_borders"),
    run: () => p.eventBus.emit(new SpreadArmyEvent()),
  };
}

/** Everything that holds the border with this country, or my coast. */
export function protectItem(p: WheelParams): WheelItem {
  return {
    id: Ring.Protect,
    icon: uiIconUrl("shield"),
    tone: "sea",
    label: text("protect"),
    title: text("protect_title"),
    detail: text("protect_detail"),
    ring: () => protectRing(p),
  };
}

function protectRing(p: WheelParams): WheelItem[] {
  const guard = p.spot?.guard ?? null;
  if (guard === null) return [bordersItem(p)];
  const coast =
    guard.across === null
      ? guard.line
      : ownCoastNear(p.game, p.myPlayer, guard.line);
  return [
    massItem(p, guard),
    ...guardItems(p, guard),
    ...(coast === null ? [] : [defendItem(aimedAt(p, coast))]),
    bordersItem(p),
  ];
}

/** Gathers part of the army where this country is waited for. */
export function massItem(p: WheelParams, guard: Guard): WheelItem {
  const troops = shareOfTroops(p.myPlayer, p.uiState);
  return {
    id: "mass",
    icon: drawing("army"),
    tone: "peace",
    label: text("gather"),
    title: text("mass_title"),
    detail: soldiers(p),
    ...(troops < 10 ? { off: refusalText({ key: "no_troops" }) } : {}),
    run: () => p.eventBus.emit(new SendArmyIntentEvent(troops, guard.line)),
  };
}

/** What can be built behind that line, or only `type` of it. */
export function guardItems(
  p: WheelParams,
  { post, sales }: Guard,
  type?: UnitType,
): WheelItem[] {
  return buildItems(
    aimedAt(p, post, sales),
    (t) =>
      sales.some((u) => u.type === t) && (type === undefined || t === type),
  );
}

// ---- Influence -----------------------------------------------------------

/**
 * What can be done to this country in the shadows, a peace or an alliance
 * notwithstanding: nobody learns who it was.
 */
export function influenceItem(p: WheelParams, other: PlayerView): WheelItem[] {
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

export function influenceRing(p: WheelParams, other: PlayerView): WheelItem[] {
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

export function orderHere(
  p: WheelParams,
  other: PlayerView,
  kind: InfluenceKind,
) {
  return influenceOrder(p.myPlayer, p.uiState, kind, other.id(), p.tile);
}

export function influenceOf(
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
  if (aim === null) {
    return {
      ...item,
      detail: isOwnInfluence(kind)
        ? translateText(`influence.click.${kind}`)
        : text("influence_detail"),
    };
  }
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
      poor: aim.block === "gold",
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

export function bombItem(p: WheelParams): WheelItem {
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

export function bombRing(p: WheelParams): WheelItem[] {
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
export function buildItems(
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
export function fits(p: WheelParams, type: UnitType): boolean {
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
export function bridgeItem(p: WheelParams): WheelItem[] {
  return buildItems(p, (type) => type === UnitType.MilitaryBridge);
}

/** Ports and batteries snap to a coast this close (tiles). */
const COAST_BUILD_REACH = 15;

export function buildItem(
  p: WheelParams,
  { type, icon, key }: BuildItem,
): WheelItem {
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
    poor: refusal.key === "gold",
    ...refused(p, refusal),
  };
}

/** What else that bomb would hit: an ally stops it, my own land is told. */
export function blastNote(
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
export function missileTitle(p: WheelParams, target: TileRef | null): string {
  const building =
    target === null
      ? undefined
      : p.game.nearbyUnits(target, 0, Structures.types, undefined, true)[0];
  return building === undefined
    ? translateText("unit_type.emp_missile")
    : text("emp_title", { unit: unitTypeName(building.unit.type()) });
}

/** The building of `owner` the click means: the nearest one, close enough. */
export function buildingNear(
  p: WheelParams,
  owner: PlayerView = p.myPlayer,
): UnitView | null {
  return nearestBuilding(p.game, owner, p.tile, p.reach);
}

/** At most this many steps in one click. */
const MOST_STEPS = 10;

/**
 * The building clicked grows, by as many steps as the rim says: its price and
 * what it brings, in full. Null for one that can't grow, now or ever.
 */
export function growth(
  p: WheelParams,
  building: UnitView,
): { item: WheelItem; share?: WheelShare } | null {
  const { game, myPlayer: me, spot } = p;
  const type = building.type();
  const known = buildable(p, type);
  if (known === undefined || !canGrow(building)) return null;
  // The engine lists the prices of what my gold buys, near the click: seen
  // from afar the wheel asks at the building itself, and it goes by the last
  // list when the gold runs out.
  const sale =
    [known, spot?.growth?.sale, spot?.steps?.sale].find(
      (s) => s?.upgradeCosts !== undefined,
    ) ?? known;
  const priced = sale.upgradeCosts !== undefined;
  // The rim keeps its notches while the wheel is open.
  const steps = spot?.steps ?? {
    n: 1,
    of: priced
      ? Math.max(1, Math.min(MOST_STEPS, maxBulkAmount(sale, me.gold())))
      : 1,
    sale,
  };
  steps.sale = sale;
  if (priced && spot !== undefined) spot.steps = steps;
  const price = bulkCost(sale, steps.n);
  const refusal = upgradeRefusal(game, me, building, price);
  const next = nextStage(type, building.level());
  const poor = refusal?.key === "gold";
  // Short of gold, what one saves up for is still told.
  let detail = [
    poor
      ? text("upgrade_missing", { gold: renderNumber(price - me.gold()) })
      : text("upgrade_price", { price: renderNumber(price) }),
    growthGain(game, me, building, steps.n),
  ].join(" · ");
  if (next !== null) {
    const name = stageName(type, building.level() + steps.n);
    detail += `\n${
      steps.n < next.steps
        ? text("upgrade_soon", { name: next.name, n: next.steps })
        : text("upgrade_becomes", { name })
    }`;
  }
  const item: WheelItem = {
    id: "upgrade",
    icon: uiIconUrl("upgrade"),
    tone: "peace",
    label: text("upgrade"),
    note: renderNumber(price),
    title: text("upgrade_title", {
      unit: stageName(type, building.level()),
      n: steps.n,
    }),
    detail,
    ...(refusal === null
      ? {}
      : { off: poor ? detail : refusalText(refusal), poor }),
    run: () =>
      p.eventBus.emit(
        new SendUpgradeStructureIntentEvent(building.id(), type, steps.n),
      ),
  };
  if (steps.of < 2) return { item };
  const step = 100 / steps.of;
  return {
    item,
    share: {
      percent: steps.n * step,
      step,
      label: text("steps", { n: steps.n }),
      title: text("share_steps"),
      tone: "peace",
      set: (percent) => {
        steps.n = Math.round(percent / step);
      },
    },
  };
}

/** The hammer that razes the building clicked. */
export function razeItem(p: WheelParams, building: UnitView): WheelItem {
  const unit = stageName(building.type(), building.level());
  const wait = Math.ceil(p.myPlayer.deleteUnitCooldown());
  return {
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
  };
}
