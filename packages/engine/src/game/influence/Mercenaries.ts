import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { MERCENARY_IDS } from "@sovnation/engine-api/game/Influences";
import {
  INFLUENCE_TICKS,
  influencePrice,
  MERCENARY_AIM_RADIUS,
  MERCENARY_MAX_COMPANIES,
  MERCENARY_NOTICE_TICKS,
  mercenaryPay,
  mercenariesAgainst,
} from "@sovnation/engine-lib/game/InfluenceRules";
import { AttackExecution } from "../../execution/AttackExecution";
import { seizeZone } from "../../execution/Bridgehead";
import { PlayerExecution } from "../../execution/PlayerExecution";
import type { Game, Player } from "../Game";
import {
  endInfluence,
  InfluenceRules,
  refund,
  say,
  takeGold,
  tell,
} from "./Influence";
import type { InfluenceOf } from "./InfluenceBook";

/**
 * SovNation "Mercenaires": a grey army without a flag lands on a border or a
 * coast of a country and fights its way in. Whoever hired it pays as long as
 * it fights; it stops when the gold does, when it is beaten, or when it is
 * sent away. The land it took stays grey and empty, for whoever comes first.
 *
 * The army is a player of the simulation like a tribe is (a Bot: it wages no
 * war, signs nothing, earns nothing), so it attacks, loses and holds land by
 * the rules of everyone. It never says who pays: not even its victim's own
 * strike back leads to them. A few such players serve in turn.
 */

/** How often they are counted and paid (ticks). */
const PAY_TICKS = 10;
/** Tiles around the landing they seize at once, and who stays there. */
const LANDING_RADIUS = 10;
const LANDING_HOLD = 0.15;
/**
 * The landing itself meets nobody, so it takes a foothold, not a country:
 * at most this share of its land, and always a few tiles to stand on.
 */
const LANDING_SHARE = 0.08;
const LANDING_LEAST = 20;
/** Under this share of them left they are beaten. */
const BEATEN_SHARE = 0.06;
/** Going home with fewer than this share, they were beaten too. */
const ROUTED_SHARE = 0.4;
/** With nobody left to fight for this long, they go (ticks). */
const IDLE_TICKS = 50;

export const mercenariesKind: InfluenceRules<"mercenaries"> = {
  aim({ mg, target, tile, factor }) {
    const spot = tile === null ? null : landingSpot(mg, target, tile);
    const closed = spot !== null && mg.closedGround(spot) !== null;
    const companies = mg
      .influences()
      .on(target.smallID())
      .filter((i) => i.kind === "mercenaries").length;
    return {
      block:
        companies >= MERCENARY_MAX_COMPANIES || freeArmy(mg) === null
          ? "too_many"
          : spot === null
            ? "not_a_border"
            : closed
              ? "closed_ground"
              : null,
      price: influencePrice("mercenaries", target, factor),
      tile: spot,
      size: mercenariesAgainst(target),
      perSecond: mercenaryPay(target, factor),
    };
  },

  begin({ mg, author, target, free }, { tile, size, perSecond = 0 }, paid) {
    if (tile === null) return;
    const now = mg.ticks();
    const company: InfluenceOf<"mercenaries"> = {
      kind: "mercenaries",
      id: mg.influences().newID(),
      author: author.smallID(),
      target: target.smallID(),
      since: now,
      until: now + MERCENARY_NOTICE_TICKS + INFLUENCE_TICKS.mercenaries,
      paid,
      tile,
      army: 0,
      soldiers: size,
      left: size,
      perSecond: free ? 0 : perSecond,
      idle: 0,
    };
    mg.influences().add(company);
    tell(mg, company, "began");
    say(
      mg,
      target,
      "mercenaries_on_you",
      { seconds: MERCENARY_NOTICE_TICKS / 10 },
      undefined,
      tile,
    );
  },

  tick(mg, company) {
    const now = mg.ticks();
    if (company.army === 0) {
      if (now - company.since >= MERCENARY_NOTICE_TICKS) land(mg, company);
      return;
    }
    if ((now - company.since) % PAY_TICKS !== 0) return;
    const army = mg.playerBySmallID(company.army) as Player;
    let left = army.troops();
    let fighting = false;
    for (const attack of army.outgoingAttacks()) {
      left += attack.troops();
      if (attack.isActive()) fighting = true;
    }
    company.left = Math.min(company.soldiers, Math.floor(left));
    // A storm of sand or a fire stops them like anybody: they wait for it to
    // pass, and nobody pays them for that.
    const waits =
      !fighting && mg.shutFront(army.borderTiles(), company.target) !== null;
    if (fighting) company.idle = 0;
    else if (!waits) {
      company.idle += PAY_TICKS;
      strike(mg, army, company);
    }
    mg.influences().changed(company);
    if (company.left < company.soldiers * BEATEN_SHARE || !army.isAlive()) {
      endInfluence(mg, company, true);
    } else if (company.idle >= IDLE_TICKS) {
      const routed = company.left < company.soldiers * ROUTED_SHARE;
      endInfluence(mg, company, routed);
    } else if (!waits) {
      pay(mg, company);
    }
  },

  finish(mg, company, broken) {
    const target = mg.playerBySmallID(company.target) as Player;
    const author = mg.playerBySmallID(company.author) as Player;
    if (company.army !== 0) {
      const army = mg.playerBySmallID(company.army) as Player;
      for (const attack of [...army.outgoingAttacks()]) attack.delete();
      army.setTroops(0);
      army.setGold(0n);
    }
    if (company.army === 0) {
      // Sent away before they came, or with nowhere left to land.
      say(mg, target, "mercenaries_never_came");
      return;
    }
    const { tile } = company;
    say(mg, target, broken ? "mercenaries_beaten" : "mercenaries_left");
    const key = broken ? "mercenaries_lost" : "mercenaries_done";
    say(mg, author, key, {}, target, tile);
  },
};

/** Their attack was stopped: those left at their foothold try again. */
function strike(
  mg: Game,
  army: Player,
  company: InfluenceOf<"mercenaries">,
): void {
  const target = mg.playerBySmallID(company.target) as Player;
  const holding = company.soldiers * LANDING_HOLD;
  const troops = Math.floor(army.troops() - holding);
  if (troops < holding || !army.sharesBorderWith(target)) return;
  mg.addExecution(new AttackExecution(troops, army, target.id()));
}

/** What they take for a second of fighting; without it, they leave. */
function pay(mg: Game, company: InfluenceOf<"mercenaries">): void {
  if (company.perSecond === 0) return;
  const author = mg.playerBySmallID(company.author) as Player;
  const paid = takeGold(mg, author, company.perSecond);
  company.paid += paid;
  if (paid >= company.perSecond && author.isAlive()) return;
  say(mg, author, "mercenaries_unpaid");
  endInfluence(mg, company);
}

/**
 * The nearest spot of `target`'s border or coast to `tile`, or null: one that
 * a flood, a fire or a sandstorm closes only when they all are.
 */
function landingSpot(mg: Game, target: Player, tile: TileRef): TileRef | null {
  const x0 = mg.x(tile);
  const y0 = mg.y(tile);
  const r = MERCENARY_AIM_RADIUS;
  let best: TileRef | null = null;
  let bestD = Infinity;
  let closed: TileRef | null = null;
  let closedD = Infinity;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d = dx * dx + dy * dy;
      if (d > r * r || d >= bestD) continue;
      if (!mg.isValidCoord(x0 + dx, y0 + dy)) continue;
      const t = mg.ref(x0 + dx, y0 + dy);
      if (mg.owner(t) !== target || !mg.isBorder(t)) continue;
      if (mg.closedGround(t) === null) {
        best = t;
        bestD = d;
      } else if (d < closedD) {
        closed = t;
        closedD = d;
      }
    }
  }
  return best ?? closed;
}

/** One of the grey armies nobody has hired, or null: they all fight. */
function freeArmy(mg: Game): string | null {
  const busy = new Set<number>();
  for (const i of mg.influences().running()) {
    if (i.kind === "mercenaries") busy.add(i.army);
  }
  // Those on their way have none yet: one has to be left for each.
  let waiting = 0;
  for (const i of mg.influences().running()) {
    if (i.kind === "mercenaries" && i.army === 0) waiting++;
  }
  for (const id of MERCENARY_IDS) {
    if (mg.hasPlayer(id) && busy.has(mg.player(id).smallID())) continue;
    if (waiting-- > 0) continue;
    return id;
  }
  return null;
}

function hire(mg: Game): Player | null {
  const busy = new Set<number>();
  for (const i of mg.influences().running()) {
    if (i.kind === "mercenaries") busy.add(i.army);
  }
  const idle = MERCENARY_IDS.filter(
    (m) => !mg.hasPlayer(m) || !busy.has(mg.player(m).smallID()),
  );
  if (idle.length === 0) return null;
  // First one whose last land is all taken: it starts from nothing.
  const id =
    idle.find((m) => !mg.hasPlayer(m) || !mg.player(m).isAlive()) ?? idle[0];
  if (mg.hasPlayer(id)) return mg.player(id);
  return mg.addPlayer(new PlayerInfo("Mercenaries", PlayerType.Bot, null, id));
}

function land(mg: Game, company: InfluenceOf<"mercenaries">): void {
  const target = mg.playerBySmallID(company.target) as Player;
  const spot = landingSpot(mg, target, company.tile);
  const army = spot === null ? null : hire(mg);
  if (spot === null || army === null) {
    // The land was lost in the meantime: nobody fights, nobody is paid.
    const author = mg.playerBySmallID(company.author) as Player;
    refund(mg, author, company.paid);
    say(mg, author, "mercenaries_refunded", {}, target, company.tile);
    endInfluence(mg, company);
    return;
  }
  company.tile = spot;
  company.army = army.smallID();
  army.setTroops(0);
  army.setGold(0n);
  seizeZone(
    mg,
    army,
    target,
    spot,
    company.soldiers,
    LANDING_RADIUS,
    LANDING_HOLD,
    Math.max(LANDING_LEAST, target.numTilesOwned() * LANDING_SHARE),
  );
  army.setSpawnTile(spot);
  const runs = mg
    .executions()
    .some((e) => e instanceof PlayerExecution && e.isFor(army));
  if (!runs) mg.addExecution(new PlayerExecution(army));
  mg.influences().changed(company);
}
