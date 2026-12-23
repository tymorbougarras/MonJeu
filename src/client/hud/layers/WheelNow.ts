import {
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { AttackUpdate } from "@sovnation/engine-api/game/GameUpdates";
import type { InfluenceKind } from "@sovnation/engine-api/game/Influences";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import { EMP_OFF_TICKS } from "@sovnation/engine-lib/game/EmpRules";
import { uiIconUrl } from "../../sovnation/DaIcons";
import {
  BuildUnitIntentEvent,
  CancelAttackIntentEvent,
  CancelBoatIntentEvent,
} from "../../Transport";
import { armOrder } from "../../UIState";
import { renderClock, renderPercent, translateText } from "../../Utils";
import type { PlayerView, UnitView } from "../../view";
import {
  BuildBarChangedEvent,
  influenceIcon,
  unitTypeName,
} from "../BuildCategories";
import { growthGain, stageName } from "../BuildingGrowth";
import { repelAttack } from "../CounterAttack";
import { withFront } from "../FrontTile";
import { ticksToSeconds } from "../GameTicks";
import { influenceDesk } from "../Influence";
import { buyAction } from "../MapOrders";
import { hasOtherPeople, lockedRefusal, refusalText } from "../Refusal";
import { lineText, orderStatus, seaNear } from "../Strikes";
import {
  aimedAt,
  bridgeItem,
  buildable,
  buildingNear,
  buildItems,
  context,
  drawing,
  growth,
  guardItems,
  influenceOf,
  massItem,
  orderHere,
  orderItem,
  type WheelItem,
  type WheelParams,
  type WheelTone,
} from "./WheelItems";
import { missionLines, otherLanding, passageNear } from "./WheelSea";
import { nearestBuilding } from "./WheelSpot";

/**
 * SovNation: "Right now", the list beside the wheel: what the moment calls
 * for with the land clicked, the most pressing first. Each line is a whole
 * order, given in one click, and says in a few words why it is there. Only
 * orders that can be given are, or those that lack nothing but gold.
 */
type Params = Record<string, string | number>;

function line(
  id: string,
  icon: string,
  tone: WheelTone,
  params: Params,
  run: () => void,
  more: Partial<WheelItem> = {},
): WheelItem {
  return {
    id: `now_${id}`,
    icon,
    tone,
    label: "",
    title: translateText(`wheel_now.${id}`, params),
    why: translateText(`wheel_now.${id}_why`, params),
    run,
    ...more,
  };
}

/** An order of the wheel as a line, if it can be given or only lacks gold. */
function given(
  item: WheelItem | Omit<WheelItem, "icon" | "label"> | undefined,
  id: string,
  icon: string,
  params: Params = {},
): WheelItem[] {
  if (item === undefined) return [];
  if (item.off !== undefined && item.poor !== true) return [];
  const { note, off, fix, poor, detail, tone, run } = item;
  const more = { note, off, fix, poor, detail };
  return [line(id, icon, tone, params, () => run?.(), more)];
}

const troopsOf = (n: number) => ({ troops: renderTroops(n) });

// ---- Attacks and boats, theirs and mine ----------------------------------

function biggest(attacks: AttackUpdate[]): AttackUpdate | undefined {
  return attacks
    .filter((a) => !a.retreating)
    .sort((a, b) => b.troops - a.troops)[0];
}

/** The strongest attack on me, of `from` only when it is given. */
function repelLine(p: WheelParams, from?: PlayerView): WheelItem[] {
  const { game, myPlayer: me } = p;
  if (me.troops() < 10) return [];
  const attack = biggest(
    me.incomingAttacks().filter((a) => {
      const by = game.playerBySmallID(a.attackerID) as PlayerView;
      if (from !== undefined) return by === from;
      return by.type() !== PlayerType.Bot || by.isMercenary();
    }),
  );
  if (attack === undefined) return [];
  const by = game.playerBySmallID(attack.attackerID) as PlayerView;
  return [
    line(
      from === undefined ? "repel_name" : "repel",
      uiIconUrl("sword"),
      "war",
      { ...troopsOf(attack.troops), name: by.displayName() },
      () => repelAttack(context(p), attack),
    ),
  ];
}

/** Soldiers on their way to one of my coasts by sea: that coast is held. */
function coastLine(p: WheelParams, from?: PlayerView): WheelItem[] {
  const { game, myPlayer: me } = p;
  const boats = (from ?? game).units(UnitType.TransportShip).filter((boat) => {
    const to = boat.targetTile();
    return (
      boat.isActive() &&
      to !== undefined &&
      !boat.transportShipState().isRetreating &&
      game.ownerID(to) === me.smallID() &&
      boat.owner() !== me &&
      !me.isFriendly(boat.owner())
    );
  });
  if (boats.length === 0) return [];
  const first = boats.reduce((a, b) => (b.troops() > a.troops() ? b : a));
  const troops = boats.reduce((sum, boat) => sum + boat.troops(), 0);
  return given(
    orderItem(aimedAt(p, first.targetTile()!), "defend"),
    "coast",
    drawing("coastal-battery"),
    { ...troopsOf(troops), count: boats.length },
  );
}

/** My soldiers fighting there, or on their way: they can come back. */
function recallLines(p: WheelParams, other: PlayerView): WheelItem[] {
  const { game, myPlayer: me, eventBus } = p;
  const out = me
    .outgoingAttacks()
    .filter((a) => a.targetID === other.smallID() && !a.retreating);
  const boats = me.units(UnitType.TransportShip).filter((boat) => {
    const to = boat.targetTile();
    return (
      to !== undefined &&
      !boat.transportShipState().isRetreating &&
      game.ownerID(to) === other.smallID()
    );
  });
  const lines: WheelItem[] = [];
  if (out.length > 0) {
    const troops = out.reduce((sum, a) => sum + a.troops, 0);
    lines.push(
      line("recall", drawing("army"), "info", troopsOf(troops), () => {
        for (const { id } of out)
          eventBus.emit(new CancelAttackIntentEvent(id));
      }),
    );
  }
  if (boats.length > 0) {
    const troops = boats.reduce((sum, boat) => sum + boat.troops(), 0);
    const params = { ...troopsOf(troops), count: boats.length };
    lines.push(
      line("recall_boat", drawing("boat"), "info", params, () => {
        for (const boat of boats) {
          eventBus.emit(new CancelBoatIntentEvent(boat.id()));
        }
      }),
    );
  }
  return lines;
}

// ---- The building under the cursor, in another country -------------------

/** What each kind of building is best struck with, the best first. */
type Shot = "saturation" | "salvo" | "emp" | "bombers" | "atom";
const INLAND: readonly Shot[] = ["emp", "bombers", "atom"];
const COASTAL: readonly Shot[] = ["salvo", "emp", "bombers", "atom"];
const SHOTS: Partial<Record<UnitType, readonly Shot[]>> = {
  [UnitType.SAMLauncher]: ["saturation", "emp"],
  [UnitType.Port]: COASTAL,
  [UnitType.CoastalBattery]: COASTAL,
};

function shotLines(p: WheelParams, other: PlayerView): WheelItem[] {
  const building = buildingNear(p, other);
  if (building === null) return [];
  const there = aimedAt(p, building.tile());
  const unit = unitTypeName(building.type());
  return (SHOTS[building.type()] ?? INLAND)
    .flatMap((shot) => shotLine(there, building, shot, unit))
    .slice(0, 3);
}

function shotLine(
  p: WheelParams,
  building: UnitView,
  shot: Shot,
  unit: string,
): WheelItem[] {
  switch (shot) {
    case "emp": {
      const target = buildable(p, UnitType.EmpMissile)?.emp?.target;
      if (target !== building.tile()) return [];
      const [emp] = buildItems(p, (type) => type === UnitType.EmpMissile);
      const seconds = EMP_OFF_TICKS / 10;
      return given(emp, "emp", drawing("emp-missile"), { unit, seconds });
    }
    case "atom": {
      const [atom] = buildItems(p, (type) => type === UnitType.AtomBomb);
      return given(atom, "atom", drawing("atom-bomb"), { unit });
    }
    default:
      return given(
        orderItem(p, shot),
        `shot_${shot}`,
        drawing(shot === "bombers" ? "bomber" : shot),
        { unit },
      );
  }
}

// ---- Influence, trade, the border ----------------------------------------

/** An Influence, once the engine said that it can be used there. */
function influenceLine(
  p: WheelParams,
  other: PlayerView,
  kind: InfluenceKind,
  params: Params,
): WheelItem[] {
  return given(
    influenceOf(p, other, kind),
    kind,
    drawing(influenceIcon(kind)),
    params,
  );
}

/** Land they took a moment ago can rise against them. */
function risingLine(p: WheelParams, other: PlayerView): WheelItem[] {
  const lost = influenceDesk(p.game).read(orderHere(p, other, "guerrilla"));
  if (lost === null || lost.size === 0) return [];
  if (lost.target !== other.smallID()) return [];
  return influenceLine(p, other, "guerrilla", {
    tiles: renderNumber(lost.size),
  });
}

/** From this share of the way to victory, a country is everyone's problem. */
const ALARMING = 0.7;

function bountyLine(p: WheelParams, other: PlayerView): WheelItem[] {
  const { game } = p;
  const land = Math.max(1, game.numLandTiles() - game.numTilesWithFallout());
  const percent = (100 * other.numTilesOwned()) / land;
  const win = game
    .config()
    .percentageTilesOwnedToWin(game.elapsedGameSeconds());
  if (percent < win * ALARMING) return [];
  if (influenceDesk(game).read(orderHere(p, other, "bounty")) === null) {
    return [];
  }
  return influenceLine(p, other, "bounty", {
    percent: renderPercent(percent),
    win: renderPercent(win),
  });
}

function tradeLine(
  p: WheelParams,
  other: PlayerView,
  action: "start" | "stop",
): WheelItem {
  const id = action === "start" ? "stop_trade" : "trade";
  return line(
    id,
    uiIconUrl(action === "start" ? "embargo" : "trade"),
    "gold",
    {},
    () => p.playerActionHandler.handleEmbargo(other, action),
  );
}

/** The border with them: soldiers behind it, then a post where none stands. */
function guardLines(p: WheelParams, why?: string): WheelItem[] {
  const { game, myPlayer: me } = p;
  const guard = p.spot?.guard ?? null;
  if (guard === null || guard.across === null) return [];
  const { odds } = guard;
  const lines = given(massItem(p, guard), "mass", drawing("army"), {
    mine: renderTroops(odds?.mine ?? 0),
    theirs: renderTroops(odds?.theirs ?? 0),
  });
  const range = game.config().defensePostRange() ** 2;
  const held = me
    .units(UnitType.DefensePost)
    .some((u) => game.euclideanDistSquared(u.tile(), guard.line) <= range);
  if (!held) {
    const [post] = guardItems(p, guard, UnitType.DefensePost);
    lines.push(...given(post, "fortify", drawing("defense-post")));
  }
  const weak = odds === null || odds.theirs > odds.mine;
  // Where they are the fewer, a wall is worth more than still more soldiers.
  if (!weak) lines.reverse();
  return why === undefined ? lines : lines.map((l) => ({ ...l, why }));
}

/** What people can tell one another. */
function talkLines(p: WheelParams, other: PlayerView): WheelItem[] {
  if (other.type() !== PlayerType.Human) return [];
  const { myPlayer: me } = p;
  const params = { name: other.displayName() };
  const lines = [
    line("write", uiIconUrl("chat"), "info", params, () =>
      p.playerPanel.openChat(me, other),
    ),
  ];
  const canTarget = p.playerActions.interaction?.canTarget ?? false;
  if (canTarget && !me.isFriendly(other) && hasOtherPeople(p.game)) {
    lines.push(
      line("point", uiIconUrl("target"), "war", params, () =>
        p.playerActionHandler.handleTargetPlayer(other.id()),
      ),
    );
  }
  return lines;
}

/** The way to land there that the wheel itself doesn't take. */
function landingLine(p: WheelParams): WheelItem[] {
  const other = otherLanding(p);
  return other === null ? [] : given(other.item, other.id, other.icon);
}

/** Clicked on the banks of a canal or on a cape. */
function passageLine(p: WheelParams): WheelItem[] {
  const hold = passageNear(p);
  if (hold === null) return [];
  const { item, passage } = hold;
  return given(item, "hold", item.icon, { passage });
}

function bridgeLine(p: WheelParams): WheelItem[] {
  return given(bridgeItem(p)[0], "bridge", drawing("military-bridge"));
}

// ---- The lists -----------------------------------------------------------

/** A peace this close to its end (ticks) is time to get ready. */
const PEACE_ENDS = 1200;

export function nowOnCountry(p: WheelParams, other: PlayerView): WheelItem[] {
  const { game, myPlayer: me } = p;
  const peace = p.playerActions.interaction?.peace;
  const left = (peace?.peaceUntil ?? 0) - game.ticks();
  const trades = me.hasEmbargoAgainst(other)
    ? [tradeLine(p, other, "stop")]
    : [];
  if (left > 0) {
    const time = renderClock(ticksToSeconds(left));
    const soon = translateText("wheel_now.peace_ends", { time });
    return [
      ...(left <= PEACE_ENDS ? guardLines(p, soon) : []),
      ...trades,
      ...talkLines(p, other),
    ];
  }
  const atWar = peace?.war !== undefined && peace.war !== null;
  const urgent = [
    ...shotLines(p, other),
    ...repelLine(p, other),
    ...coastLine(p, other),
    ...(atWar ? risingLine(p, other) : []),
    ...recallLines(p, other),
    ...missionLines(p),
  ];
  // The lines keep the place they are given first: the others wait for what
  // is around the click to be known.
  if (p.spot?.looked === false) return urgent;
  const meets = p.spot?.fronts.has(other.smallID()) ?? false;
  return [
    ...urgent,
    ...bountyLine(p, other),
    ...(atWar || !meets ? landingLine(p) : []),
    // A way across the water, where there is none on foot.
    ...(meets ? [] : bridgeLine(p)),
    ...guardLines(p),
    ...(atWar
      ? me.hasEmbargo(other)
        ? []
        : [tradeLine(p, other, "start")]
      : trades),
    ...(meets ? bridgeLine(p) : []),
    ...passageLine(p),
    ...talkLines(p, other),
  ];
}

export function nowAtSea(p: WheelParams): WheelItem[] {
  return [...coastLine(p), ...missionLines(p), ...bridgeLine(p)];
}

export function nowOnFreeLand(p: WheelParams): WheelItem[] {
  return bridgeLine(p);
}

export function nowOnFriend(p: WheelParams, friend: PlayerView): WheelItem[] {
  const { game, myPlayer: me } = p;
  const foes = friend
    .incomingAttacks()
    .filter((a) => !a.retreating)
    .map((a) => game.playerBySmallID(a.attackerID) as PlayerView)
    .filter((by) => !me.isFriendly(by) && me.peaceUntil(by) <= game.ticks());
  const lines: WheelItem[] = [];
  for (const foe of new Set(foes)) {
    const front = p.spot?.fronts.get(foe.smallID());
    if (front === undefined) continue;
    const params = { name: foe.displayName() };
    lines.push(
      line("help", uiIconUrl("sword"), "war", params, () =>
        p.playerActionHandler.handleAttack(me, foe.id(), front),
      ),
    );
    break;
  }
  return [...lines, ...talkLines(p, friend)];
}

export function nowAtHome(
  p: WheelParams,
  building: UnitView | null,
): WheelItem[] {
  return [
    ...repelLine(p),
    ...coastLine(p),
    ...(building === null
      ? [...borderLines(p), ...passageLine(p), ...growLine(p)]
      : ownBuildingLines(p, building)),
  ];
}

/** Further than the click means a building, but still around it (tiles). */
const AROUND = 60;

/** The nearest building around that my gold can make larger now. */
function growLine(p: WheelParams): WheelItem[] {
  const { game, myPlayer: me, tile } = p;
  // One step of it: what the rim says is for a building clicked.
  const step = (building: UnitView) =>
    growth({ ...p, spot: undefined }, building)?.item;
  const near = nearestBuilding(game, me, tile, AROUND, (building) => {
    const item = step(building);
    return item !== undefined && item.off === undefined;
  });
  if (near === null) return [];
  const unit = stageName(near.type(), near.level());
  const gain = growthGain(game, me, near, 1);
  return given(step(near), "grow", uiIconUrl("upgrade"), { unit, gain });
}

/** Near a border: the neighbour across it, attacked or held off from here. */
function borderLines(p: WheelParams): WheelItem[] {
  const { game, myPlayer: me } = p;
  const guard = p.spot?.guard ?? null;
  if (guard === null || guard.across === null) return [];
  const other = game.playerBySmallID(guard.across) as PlayerView;
  if (me.peaceUntil(other) > game.ticks()) return guardLines(p);
  const params = {
    name: other.displayName(),
    mine: renderTroops(guard.odds?.mine ?? 0),
    theirs: renderTroops(guard.odds?.theirs ?? 0),
  };
  return [
    line("from_here", uiIconUrl("sword"), "war", params, () =>
      withFront(game, me, other, guard.line, (front) =>
        p.playerActionHandler.handleAttack(me, other.id(), front),
      ),
    ),
    ...guardLines(p),
  ];
}

/** What one of my buildings can send out or fire. */
function ownBuildingLines(p: WheelParams, building: UnitView): WheelItem[] {
  if (!Structures.has(building.type()) || building.isUnderConstruction()) {
    return [];
  }
  switch (building.type()) {
    case UnitType.Port:
      return warshipLine(p, building);
    case UnitType.Airport: {
      const [bomber] = buildItems(p, (type) => type === UnitType.Bomber);
      return [
        ...armLine(p, "bombers", "bomber"),
        ...armLine(p, "airlift", "airlift"),
        ...given(bomber, "buy_bomber", drawing("bomber")),
      ];
    }
    case UnitType.MissileSilo:
      return [...bombLine(p), ...armLine(p, "saturation", "saturation")];
    default:
      return [];
  }
}

/** A warship out of this very port, as many times as wanted. */
function warshipLine(p: WheelParams, port: UnitView): WheelItem[] {
  const { game, myPlayer: me, eventBus } = p;
  const type = UnitType.Warship;
  const sale = buildable(p, type);
  if (sale === undefined || lockedRefusal(game, me, type) !== null) return [];
  const sea = seaNear(game, port.tile(), 3, PORT_EXIT);
  if (sea === null) return [];
  const missing = sale.cost - me.gold();
  return [
    line(
      "buy_warship",
      drawing("warship"),
      "sea",
      {},
      () => eventBus.emit(new BuildUnitIntentEvent(type, sea)),
      {
        note: renderNumber(sale.cost),
        stay: true,
        ...(missing <= 0n
          ? {}
          : {
              poor: true,
              off: refusalText({
                key: "gold",
                params: { missing: renderNumber(missing) },
              }),
            }),
      },
    ),
  ];
}

/** How far from its port a new warship can wait (tiles). */
const PORT_EXIT = 24;

/** A bomb in hand: the next click on the map says where it falls. */
function bombLine(p: WheelParams): WheelItem[] {
  const { game, myPlayer: me } = p;
  const type = UnitType.AtomBomb;
  const sale = buildable(p, type);
  if (sale === undefined || me.gold() < sale.cost) return [];
  if (lockedRefusal(game, me, type) !== null) return [];
  if (me.readyMissileCount() === 0) return [];
  const { run } = buyAction(p, type);
  const more = { note: renderNumber(sale.cost) };
  return [line("aim_atom", drawing("atom-bomb"), "war", {}, run, more)];
}

/** An order of the Operations board in hand, once it can be given. */
function armLine(
  p: WheelParams,
  order: "bombers" | "airlift" | "saturation",
  icon: string,
): WheelItem[] {
  const { game, myPlayer: me, uiState: ui, eventBus } = p;
  const status = orderStatus(game, me, order, ui.bombPrice ?? null);
  if (status.state !== "ready") return [];
  const why = lineText("strikes.status", status.note);
  return [
    line(
      `aim_${order}`,
      drawing(icon),
      order === "airlift" ? "air" : "war",
      {},
      () => {
        armOrder(ui, order);
        eventBus.emit(new BuildBarChangedEvent());
      },
      { why },
    ),
  ];
}
