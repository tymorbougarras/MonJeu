import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Cell,
  Difficulty,
  GameMode,
  GameType,
  HumansVsNations,
  PlayerID,
  PlayerType,
  Relation,
  Structures,
  TerraNullius,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { MILITIA } from "@sovnation/engine-lib/game/Balance";
import {
  contactRatio,
  garrisonOf,
  tileCost,
} from "@sovnation/engine-lib/game/Contact";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { Versioned } from "@sovnation/engine-lib/snapshot/SnapshotType";
import {
  assertNever,
  boundingBoxCenter,
  calculateBoundingBoxCenter,
} from "@sovnation/engine-lib/Util";
import type { Column } from "../../game/ArmyColumns";
import { armyField, type Landmasses } from "../../game/ArmyField";
import { bridges } from "../../game/Bridges";
import { contactsOf } from "../../game/Contacts";
import { Attack, Game, Player, Unit } from "../../game/Game";
import {
  atOnePlace,
  heldAt,
  placeSlowness,
  placeWeight,
} from "../../game/PlaceForecast";
import { type SeaFire, seaFire } from "../../game/SeaFire";
import { shoresTowards } from "../../game/Shores";
import {
  canBuildTransportShip,
  mainlandBoatsOut,
  targetTransportTile,
} from "../../game/TransportShipUtils";
import { PathFinding } from "../../pathfinding/PathFinder";
import type {
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import { AttackExecution, INSTANT_CONQUEST_TILES } from "../AttackExecution";
import { DonateTroopsExecution } from "../DonateTroopExecution";
import { RetreatExecution } from "../RetreatExecution";
import { TransportShipExecution } from "../TransportShipExecution";
import {
  AiAttackBehavior,
  type BoatCrossing,
  type BoatRoute,
} from "../utils/AiAttackBehavior";
import { planBotAttacks, walledInBots } from "./BotAnnexation";
import type { NationBridges } from "./NationBridges";
import { NationEmojiBehavior } from "./NationEmojiBehavior";
import type { Assault } from "./NationEmp";
import { bountyLure, hiredAgainstOther } from "./NationInfluence";
import {
  groundSlowness,
  isBadCrossing,
  isFrontOpen,
  openTheIce,
} from "./NationSeasons";
import { NationStance, preyBoldness, sailsAt } from "./NationStance";
import {
  borderBoundingBox,
  findJuiciestTarget,
  findRunawayLeader,
  startsInTeamSpawnArea,
} from "./NationUtils";
import type { NationWarshipBehavior } from "./NationWarshipBehavior";
import { wonderPull } from "./NationWonders";

// Reusable neighbor buffer for hot loops; the simulation is single-threaded.
const NEIGHBOR_SCRATCH: TileRef[] = [0, 0, 0, 0];

/** Most troops, as a share of ours at home, a bordering enemy may have for us to attack it below our troop ratios, keyed by difficulty */
const CRUSH_TARGET_TROOP_SHARE: Partial<Record<Difficulty, number>> = {
  [Difficulty.Medium]: 0.05,
  [Difficulty.Hard]: 0.1,
  [Difficulty.Impossible]: 0.15,
};

/** Such an attack sends this many times the most troops such an enemy may have */
const CRUSH_STACK = 2;

/** Seconds after spawn a bordering enemy may sit on its spawn without expanding before we take it, keyed by difficulty */
const IDLE_SPAWN_GRACE_SECONDS: Partial<Record<Difficulty, number>> = {
  [Difficulty.Medium]: 6,
  [Difficulty.Hard]: 4,
  [Difficulty.Impossible]: 2,
};

/** Seconds after spawn until which we watch for such enemies */
const IDLE_SPAWN_WATCH_SECONDS = 30;

/**
 * Share of the troops it would send that a nation sends at a person, keyed by
 * difficulty. Since nations' boats carry a real army and each war counts once
 * in their weariness, a person took almost twice the troops on Hard and
 * Impossible. One who idles (isPrey) gets them all.
 */
const TROOPS_AT_PERSON: Record<Difficulty, number> = {
  [Difficulty.Easy]: 1,
  [Difficulty.Medium]: 1,
  [Difficulty.Hard]: 0.8,
  [Difficulty.Impossible]: 0.8,
};

/**
 * The same on Impossible once the armies are grown: a person then took up to
 * five times the troops they used to, for as many attacks. Not before: the
 * first minutes are meant to be that hard.
 */
const TROOPS_AT_PERSON_LATER = 0.5;
const LATER_SECONDS = 20 * 60;

/** Players already pressing a target that keep us from joining a crown, victim or rich-target attack on it */
const MAX_PILE_ON_ATTACKERS = 2;

/**
 * A peace must not turn on a person. For this long after they sign one, the
 * nation they signed it with still counts among those at war with them:
 * otherwise it would only make room for a stronger one, and small wars would
 * protect them better than peace. And for this long after two nations make
 * peace, neither starts a war on a person with the army it freed.
 */
const PEACE_RESPITE_TICKS = 2 * 600;

/** Tiles deep a neighbour's army is counted along a shared border (the defence window, DEFENSE_RADIUS cells) */
const FRONT_DEPTH = 16;

/** Most contact tiles sampled along each shared border, spread over all of it */
const FRONT_SAMPLES = 12;

/** Places of a shared border looked at before it strikes the weakest, keyed by difficulty: most of what sets the levels apart */
const PLACES_COMPARED: Record<Difficulty, number> = {
  [Difficulty.Easy]: 1,
  [Difficulty.Medium]: 3,
  [Difficulty.Hard]: 6,
  [Difficulty.Impossible]: 10,
};

/** It sends the smallest of these shares of its troops at home that is ATTACK_ODDS against one there; if none is, nobody */
const ATTACK_SHARES = [0.2, 0.3, 0.4, 0.5];
const ATTACK_ODDS = 2;

/** A front that neither moves nor breaks, between these odds, gets another wave: up to so many, keyed by difficulty */
const STUCK_ODDS: readonly [number, number] = [0.8, 1.5];
const MORE_WAVES: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0,
  [Difficulty.Medium]: 1,
  [Difficulty.Hard]: 3,
  [Difficulty.Impossible]: 3,
};

/** Outnumbered beyond this, with nobody more to come, an attack is called off */
const LOST_ODDS = 0.5;

/** Fewer than this share of an attack still on the way: they are all there */
const STRAGGLERS = 0.05;

/** Share of the troops at home one boat to a country carries, keyed by difficulty */
const BOAT_LOAD: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0.2,
  [Difficulty.Medium]: 0.2,
  [Difficulty.Hard]: 0.2,
  [Difficulty.Impossible]: 0.25,
};

/** 1 in N decisions a nation looks at how its attacks fare, keyed by difficulty */
const RECALL_ODDS: Record<Difficulty, number> = {
  [Difficulty.Easy]: 6,
  [Difficulty.Medium]: 3,
  [Difficulty.Hard]: 2,
  [Difficulty.Impossible]: 1,
};

/** Least share of a neighbour's army counted as facing us, however short the border: armies move */
const MIN_FRONT_SHARE = 0.2;

/** Share of a neighbour across the water counted as facing us */
const OVERSEAS_FRONT_SHARE = 0.25;

/** Land across the water counts for this share of its worth: boats carry little and land slowly */
const OVERSEAS_GAIN_SHARE = 0.6;

/** Share of the other neighbours' threats kept home on top of the biggest one */
const OTHER_THREATS_SHARE = 0.25;

/** Others' attack troops on the feared conqueror, as a share of its troops, that make a coalition */
const COALITION_PRESSURE = 0.1;

/** Odds a nation needs to join a coalition */
const COALITION_MIN_ODDS = 0.25;

/** A shared border: contact pairs along it, one in `every` sampled: the neighbour's tile, and ours facing it */
interface Contact {
  length: number;
  every: number;
  samples: TileRef[];
  ours: TileRef[];
}

/** Hydrogen bombs' worth of gold, and at least as much as ours, that makes a much smaller enemy worth conquering for it, keyed by difficulty */
const RICH_TARGET_HYDROS: Partial<Record<Difficulty, number>> = {
  [Difficulty.Hard]: 2,
  [Difficulty.Impossible]: 1,
};

/** Most troops and land, as a share of ours, a rich enemy may have for us to go after it */
const RICH_TARGET_SHARE = 0.5;

/** Best wars a decision tries to start before it lets go; the ones no boat sails to don't count */
const MAX_WAR_TRIES = 3;

/** The island search gives up after this many nearest players: a blockaded nation planned a boat to every one */
const MAX_ISLAND_TARGETS = 20;

/** Hard & Impossible take a bot with so many against one */
const BOT_ODDS = 3;

/** Tiles of theirs in what a place counts, on a straight border: half of 24 by 24 */
const WINDOW_TILES = 288;

type Box = { min: Cell; max: Cell } | null | undefined;

/** Everyone sent is at the front, or nearly. */
function allThere(col: Column): boolean {
  return col.coming() <= col.total() * STRAGGLERS;
}

// Fewest tiles between two boxes (unknown boxes count as touching)
function boxGap(a: Box, b: Box): number {
  if (!a || !b) return 0;
  const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x);
  const dy = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y);
  return dx + dy;
}

export class NationAttackBehavior extends AiAttackBehavior {
  private botAttackTroopsSent: number = 0;
  // Our boat attacks (landed beachheads) already followed up by land, while they last
  private followedLandings: Attack[] = [];
  // Waves added to each running attack, by its id
  private waves = new Map<string, number>();
  // Only set during a maybeAttack call: our land neighbors
  private landNeighbors: Set<Player> | null = null;
  /** During a decision: the neighbours a peace holds it back from for now. */
  private heldBack: Player[] = [];
  // Only set during a maybeAttack call: our shared borders, by neighbor
  private borders: Map<Player, Contact> | null = null;
  // Only set during a maybeAttack call: our landmasses, once asked for
  private landmasses: Landmasses | null = null;
  // The land a war we are starting expects to take with so many troops (for NationStance's lessons)
  private planned: { tiles: number; troops: number } | null = null;
  // Only set during a maybeAttack call: the attack on a country it ordered
  private assault: Assault | null = null;
  // Only set during a maybeAttack call: how it throws bridges
  private bridges: NationBridges | null = null;

  constructor(
    random: PseudoRandom,
    game: Game,
    player: Player,
    triggerRatio: number,
    reserveRatio: number,
    expandRatio: number,
    private stance: NationStance,
    private emojiBehavior: NationEmojiBehavior,
    private warshipBehavior: NationWarshipBehavior,
  ) {
    super(random, game, player, triggerRatio, reserveRatio, expandRatio);
  }

  snapshot(w: SnapshotWriter): Versioned {
    return this.writeRecord(
      w,
      this.botAttackTroopsSent,
      this.followedLandings,
      [...this.waves],
    );
  }

  /** Fills a prototype-only shell; only assigns (see README). */
  restoreSnapshot(
    raw: unknown,
    r: SnapshotReader,
    random: PseudoRandom,
    player: Player,
    stance: NationStance,
    emojiBehavior: NationEmojiBehavior,
    warshipBehavior: NationWarshipBehavior,
  ): void {
    const s = this.restoreRecord(raw, r, random, player);
    this.stance = stance;
    this.emojiBehavior = emojiBehavior;
    this.warshipBehavior = warshipBehavior;
    // Only set during a maybeAttack call, so always null between ticks.
    this.landNeighbors = null;
    this.heldBack = [];
    this.borders = null;
    this.landmasses = null;
    this.planned = null;
    this.assault = null;
    this.bridges = null;
    this.botAttackTroopsSent = s.botAttackTroopsSent;
    this.followedLandings = s.followedLandings.map((i) => r.attack(i));
    this.waves = new Map(s.waves);
  }

  /** Attacks if it wants to; returns the attack on a country it ordered, if any. */
  maybeAttack(bridges: NationBridges | null = null): Assault | null {
    const routes = new Map<Player, BoatRoute | null>();
    this.boatRoutes = routes;
    this.bridges = bridges;
    this.assault = null;
    let landFront = false;
    try {
      this.recallAttacks();
      this.sendWaves();
      this.chooseAttack();
      landFront = this.hasLandFront();
    } finally {
      this.landNeighbors = null;
      this.heldBack = [];
      this.borders = null;
      this.landmasses = null;
      this.boatRoutes = null;
      this.bridges = null;
    }
    this.clearBlockedLane(routes, landFront);
    const assault = this.assault;
    this.assault = null;
    return assault;
  }

  /**
   * Calls back the attacks on countries that are lost (outnumbered twice over
   * with nobody more to come), and, except on Easy, the biggest one when
   * those who attack us outnumber what is left at home.
   * A landing has nowhere to go back to: it fights to the end.
   */
  private recallAttacks(): void {
    const { difficulty } = this.game.config().gameConfig();
    if (!this.random.chance(RECALL_ODDS[difficulty])) return;
    const attacks = this.player
      .outgoingAttacks()
      .filter(
        (a) =>
          a.sourceTile() === null &&
          !a.retreating() &&
          a.target().isPlayer() &&
          (a.target() as Player).type() !== PlayerType.Bot,
      );
    if (attacks.length === 0) return;
    const recall = (attack: Attack) =>
      this.game.addExecution(new RetreatExecution(this.player, attack.id()));

    let incoming = 0;
    const attackers = new Set<Player>();
    for (const attack of this.player.incomingAttacks()) {
      if (this.ignoresAttacksFrom(attack.attacker())) continue;
      incoming += attack.troops();
      attackers.add(attack.attacker());
    }
    let away: Attack | null = null;
    for (const attack of attacks) {
      const col = this.columnOf(attack);
      if (
        col !== null &&
        allThere(col) &&
        col.strong >= 0 &&
        col.strong < LOST_ODDS
      ) {
        recall(attack);
      } else if (
        !attackers.has(attack.target() as Player) &&
        attack.troops() > (away?.troops() ?? 0)
      ) {
        away = attack;
      }
    }
    if (
      difficulty !== Difficulty.Easy &&
      away !== null &&
      incoming > this.homeTroops()
    ) {
      recall(away);
    }
  }

  private columnOf(attack: Attack): Column | null {
    const field = armyField(this.game);
    return field?.columns.of(this.player.smallID(), attack.id()) ?? null;
  }

  /**
   * A front that neither moves nor breaks once everyone is there gets
   * another wave: what it takes to be ATTACK_ODDS against one.
   */
  private sendWaves(): void {
    const { difficulty } = this.game.config().gameConfig();
    const attacks = this.player.outgoingAttacks();
    const running = new Set(attacks.map((a) => a.id()));
    for (const id of this.waves.keys()) {
      if (!running.has(id)) this.waves.delete(id);
    }
    for (const attack of attacks) {
      const target = attack.target();
      if (
        attack.retreating() ||
        !target.isPlayer() ||
        target.type() === PlayerType.Bot
      ) {
        continue;
      }
      const sent = this.waves.get(attack.id()) ?? 0;
      const col = this.columnOf(attack);
      if (sent >= MORE_WAVES[difficulty] || col === null || !allThere(col)) {
        continue;
      }
      const [least, most] = STUCK_ODDS;
      if (col.strong < least || col.strong >= most) continue;
      const wave = col.atFront() * (ATTACK_ODDS / col.strong - 1);
      if (wave > this.strikeTroops(target)) continue;
      if (this.sendLandAttack(target, () => wave, target, col.front)) {
        this.waves.set(attack.id(), sent + 1);
      }
    }
  }

  // Called every tick. Hard & Impossible boats to free land and tribes are beachheads: the
  // moment one lands (its attack starts at the landing tile), attack its target by land from
  // there, once. If someone else holds that coast by now, the tile just stays for later attacks.
  followUpLandings(): void {
    if (!this.landsBeachheads()) return;
    const attacks = this.player.outgoingAttacks();
    this.followedLandings = this.followedLandings.filter((a) =>
      attacks.includes(a),
    );
    for (const attack of attacks) {
      const landing = attack.sourceTile();
      if (landing === null || this.followedLandings.includes(attack)) continue;
      this.followedLandings.push(attack);
      const target = attack.target();
      // A boat to a country brought all it had: the army doesn't walk over the sea
      if (target.isPlayer() && target.type() !== PlayerType.Bot) continue;
      if (!this.holdsLandNextTo(target, landing)) continue;
      this.sendLandAttack(
        target,
        undefined,
        target.isPlayer() ? target : undefined,
      );
    }
  }

  private holdsLandNextTo(
    owner: Player | TerraNullius,
    tile: TileRef,
  ): boolean {
    const n = this.game.neighbors4(tile, this.nbuf);
    for (let i = 0; i < n; i++) {
      const t = this.nbuf[i];
      if (
        this.game.isLand(t) &&
        !this.game.isImpassable(t) &&
        this.game.owner(t) === owner
      ) {
        return true;
      }
    }
    return false;
  }

  private chooseAttack() {
    // Neighbor visit order matters here: the map's insertion order feeds the
    // stable troop-count sort below, so ties keep border-discovery order.
    const scan = this.scanBorders();
    const borderingPlayerSet = new Set<Player>(scan.borders.keys());
    const borderHasNonNukedTerraNullius = scan.freeLand;
    this.borders = scan.borders;
    this.landNeighbors = new Set(borderingPlayerSet);
    const playerNeighbors = this.player.nearby();
    for (const n of playerNeighbors) {
      if (n.isPlayer()) borderingPlayerSet.add(n);
    }
    const borderingPlayers = [...borderingPlayerSet].sort(
      (a, b) => a.troops() - b.troops(),
    );
    const borderingEnemies = borderingPlayers.filter(
      (o) => this.player?.isPeacefulWith(o) === false,
    );
    this.heldBack = borderingPlayers.filter(
      (o) => this.player.isPeacefulWith(o) && !this.player.isFriendly(o),
    );

    if (this.crossNewBridge()) return;

    // Attack TerraNullius but not nuked territory (direct border or across a river)
    const hasNonNukedTerraNullius =
      borderHasNonNukedTerraNullius ||
      playerNeighbors.some((n) => !n.isPlayer());
    if (hasNonNukedTerraNullius) {
      if (this.sendAttack(this.game.terraNullius())) return;
    }

    const holdBoats = this.holdsBoatsUnderAttack();
    if (borderingEnemies.length + this.heldBack.length === 0) {
      if (!holdBoats && this.random.chance(5)) {
        this.attackWithRandomBoat();
      }
    } else {
      if (!holdBoats && this.random.chance(10)) {
        this.attackWithRandomBoat(borderingEnemies);
        return;
      }
    }

    this.attackBestTarget(borderingEnemies);
  }

  // The bridge we threw is open: the attack it was for goes over it
  private crossNewBridge(): boolean {
    if (this.bridges === null) return false;
    for (const target of this.bridges.justOpenedTo()) {
      if (
        this.player.isPeacefulWith(target) ||
        !(this.stance.atWarWith(target) || this.shouldAttack(target))
      ) {
        continue;
      }
      if (this.sendLandAttack(target, () => this.warTroops(target), target)) {
        return true;
      }
    }
    return false;
  }

  // Our land neighbors with the borders we share, and whether we border free land that isn't nuked
  private scanBorders(): { borders: Map<Player, Contact>; freeLand: boolean } {
    const borders = new Map<Player, Contact>();
    let freeLand = false;
    const { count, ours, theirs } = contactsOf(this.game, this.player);
    // Contacts come in long runs with the same neighbour.
    let ownerID = -1;
    let contact: Contact | null = null;
    for (let i = 0; i < count; i++) {
      const t = theirs[i];
      const id = this.game.ownerID(t);
      if (id !== ownerID) {
        ownerID = id;
        const owner = this.game.playerBySmallID(id);
        contact = null;
        if (owner.isPlayer()) {
          contact = borders.get(owner as Player) ?? null;
          if (contact === null) {
            contact = { length: 0, every: 1, samples: [], ours: [] };
            borders.set(owner as Player, contact);
          }
        }
      }
      if (contact !== null) {
        if (contact.length % contact.every === 0) {
          if (contact.samples.length === FRONT_SAMPLES) {
            // Full: every other sample goes, and the next ones come half as often
            contact.samples = contact.samples.filter((_, i) => i % 2 === 0);
            contact.ours = contact.ours.filter((_, i) => i % 2 === 0);
            contact.every *= 2;
          }
          contact.samples.push(t);
          contact.ours.push(ours[i]);
        }
        contact.length++;
      } else if (
        !freeLand &&
        !this.game.hasFallout(t) &&
        // Under water or on fire, it is for later.
        this.canStep(ours[i], t)
      ) {
        freeLand = true;
      }
    }
    // A bridge is few tiles of a long border, and may be all of it that a
    // flood leaves open.
    for (const { lanes } of bridges(this.game).open()) {
      const [near, far] = lanes[0];
      for (const [here, there] of [lanes[0], [far, near]]) {
        if (this.game.owner(here) !== this.player) continue;
        const across = this.game.owner(there);
        const contact = across.isPlayer() ? borders.get(across) : undefined;
        if (contact === undefined || contact.every === 1) continue;
        contact.samples.push(there);
        contact.ours.push(here);
      }
    }
    return { borders, freeLand };
  }

  // Our shared borders: this decision's scan, or a fresh one between decisions
  private sharedBorders(): Map<Player, Contact> {
    return this.borders ?? this.scanBorders().borders;
  }

  private attackWithRandomBoat(borderingEnemies: Player[] = []) {
    if (this.player === null) throw new Error("not initialized");

    if (this.game.config().isUnitDisabled(UnitType.TransportShip)) {
      return;
    }

    // Check if we've already sent out the maximum number of transport ships
    if (mainlandBoatsOut(this.game, this.player)) {
      return;
    }

    // Check if we have any shore tiles to launch from
    const shore = this.shoreTiles(this.player);
    if (shore.length === 0) {
      return;
    }

    const src = this.random.randElement(shore as TileRef[]);

    // First look for high-interest targets (unowned or bot-owned). Mainly relevant for earlygame
    let found = this.findRandomBoatTarget(src, borderingEnemies, true);
    if (found === null) {
      // None found? Then look for players
      found = this.findRandomBoatTarget(src, borderingEnemies, false);
      if (found === null) {
        return;
      }
    }
    const { tile: dst, launch } = found;
    const owner = this.game.owner(dst);
    if (owner.isPlayer() && this.bridgesTo(owner)) return;
    const crossing = this.sail(launch, dst);
    if (crossing.blocker !== null || crossing.bad === true) return;

    if (this.landsBeachheads()) {
      if (owner.isPlayer() && owner.type() !== PlayerType.Bot) {
        this.sendInvasion(owner, dst);
      } else {
        this.sendBeachhead(owner, dst);
      }
      return;
    }
    const cap = owner.isPlayer()
      ? this.troopSendCap()
      : this.expansionTroopCap();
    const troops = Math.min(this.homeTroops() / 5, cap);
    if (troops < 1) return;

    // Hard & Impossible: don't attack if we'd send less than 20% of target's troops
    if (owner.isPlayer() && this.isAttackTooWeak(troops, owner)) {
      return;
    }

    if (owner.isPlayer()) this.stance.noteWar(owner, troops, 0);
    this.send(new TransportShipExecution(this.player, dst, troops), troops);
  }

  private findRandomBoatTarget(
    tile: TileRef,
    borderingEnemies: Player[],
    highInterestOnly: boolean = false,
  ): { tile: TileRef; launch: TileRef } | null {
    if (this.player === null) throw new Error("not initialized");
    const x = this.game.x(tile);
    const y = this.game.y(tile);
    const unreachablePlayers = new Set<PlayerID>();
    for (let i = 0; i < 500; i++) {
      const randX = this.random.nextInt(x - 150, x + 150);
      const randY = this.random.nextInt(y - 150, y + 150);
      if (!this.game.isValidCoord(randX, randY)) {
        continue;
      }
      const randTile = this.game.ref(randX, randY);
      if (!this.game.isLand(randTile)) {
        continue;
      }
      if (this.game.isImpassable(randTile)) {
        continue;
      }
      const owner = this.game.owner(randTile);
      if (owner === this.player) {
        continue;
      }
      // Skip players we already know are unreachable (Performance optimization)
      if (owner.isPlayer() && unreachablePlayers.has(owner.id())) {
        continue;
      }
      // Don't send boats to players with which we share a border, that usually looks stupid
      if (owner.isPlayer() && borderingEnemies.includes(owner)) {
        continue;
      }
      // Don't spam boats into players which are stronger than us (FFA only)
      if (
        this.isFFA() &&
        owner.isPlayer() &&
        owner.troops() > this.player.troops()
      ) {
        continue;
      }
      // SovNation: a random landing is a war too, so it keeps the rapport
      // de force's rules (grace, pack, lessons, fatigue)
      if (
        owner.isPlayer() &&
        owner.type() !== PlayerType.Bot &&
        (this.stance.tired() ||
          !this.stance.mayWage(owner) ||
          !this.shouldAttack(owner))
      ) {
        if (!highInterestOnly) unreachablePlayers.add(owner.id());
        continue;
      }

      let matchesCriteria: boolean;
      if (highInterestOnly) {
        // High-interest targeting: prioritize unowned tiles or tiles owned by bots
        matchesCriteria = !owner.isPlayer() || owner.type() === PlayerType.Bot;
      } else {
        // Normal targeting: return unowned tiles or tiles owned by non-friendly players
        matchesCriteria =
          !owner.isPlayer() || !owner.isPeacefulWith(this.player);
      }
      if (!matchesCriteria) {
        continue;
      }

      // Validate that we can actually build a transport ship to this target
      const launch = canBuildTransportShip(this.game, this.player, randTile);
      if (launch === false) {
        if (owner.isPlayer()) {
          unreachablePlayers.add(owner.id());
        }
        continue;
      }

      return { tile: randTile, launch };
    }
    return null;
  }

  // attackBestTarget is called with borderingEnemies sorted by troops (ascending)
  private attackBestTarget(borderingEnemies: Player[]) {
    const { difficulty } = this.game.config().gameConfig();
    this.stance.refresh();

    // Hard & Impossible: answer attacks right away, even below the reserve and trigger ratios
    if (
      (difficulty === Difficulty.Hard ||
        difficulty === Difficulty.Impossible) &&
      this.retaliate()
    ) {
      return;
    }

    // A walled-in bot costs next to nothing to annex, so don't save up for it
    this.annexWalledInBots();

    // Attack bots before the ratio checks when they hold structures, which we need back,
    // and with high starting gold, as those checks count the troops of cities built in a rush
    if (
      this.hasNeighboringBotWithStructures() ||
      (this.expandsPastCityTroops() && this.hasTriggerRatioTroops(true))
    ) {
      if (this.attackBots()) return;
    }

    // Save up troops until we reach the reserve ratio; a neighbor with next to no troops is free land anyway
    if (!this.hasReserveRatioTroops()) {
      this.crushWeakNeighbor(borderingEnemies);
      return;
    }

    // Medium: answer attacks without saving up to the trigger ratio first
    if (difficulty === Difficulty.Medium && this.retaliate()) return;

    // Maybe save up troops until we reach the trigger ratio
    if (!this.hasTriggerRatioTroops() && !this.random.chance(10)) {
      this.crushWeakNeighbor(borderingEnemies);
      return;
    }

    if (!this.isFFA()) {
      for (const strategy of this.getTeamStrategies(borderingEnemies)) {
        if (strategy()) return;
      }
      return;
    }

    // SovNation: the rapport de force. Free land first, then tribes, then
    // the neighbour most worth a war, if any is (see NationStance).
    if (
      this.isBorderingNukedTerritory() &&
      this.sendAttack(this.game.terraNullius())
    ) {
      return;
    }
    if (this.attackBots()) return;
    // Easy answers attacks only once it has troops to spare
    if (difficulty === Difficulty.Easy && this.retaliate()) return;
    if (this.weighNeighbours(borderingEnemies)) return;
    // With no land front and nobody worth a war in boat range, Medium and up
    // sail to the nearest enemy, however far (Hard & Impossible as a beachhead)
    if (
      difficulty !== Difficulty.Easy &&
      !this.stance.tired() &&
      ![...borderingEnemies, ...this.heldBack].some(
        (e) => e.type() !== PlayerType.Bot && this.bordersByLand(e),
      )
    ) {
      const enemy = this.findNearestIslandEnemy();
      if (enemy !== null) this.sendAttack(enemy);
    }
  }

  /**
   * The rapport de force: scores each neighbour (and those farther across
   * the water, on Hard when there is no land front, on Impossible always;
   * Medium only sails to the nearest one) by the land a war would
   * take, as a share of ours, times what makes it worth more: a grudge,
   * the feared conqueror, a neighbour in trouble. A war needs a place where
   * it would be ATTACK_ODDS against one, enough troops against what the
   * neighbour holds on that border (minOdds) and enough land (appetite),
   * both set by the temperament and the difficulty. Of those worth it, one
   * with a wonder comes before its like (NationWonders). One war at a time,
   * two for the clearly stronger (NationStance.mayWage).
   */
  private weighNeighbours(borderingEnemies: Player[]): boolean {
    const stance = this.stance;
    if (stance.tired()) return false;
    const { difficulty } = this.game.config().gameConfig();
    const traits = stance.traits();
    const dials = stance.dials();

    let candidates = [...borderingEnemies, ...this.heldBack].filter(
      (e) => e.type() !== PlayerType.Bot,
    );
    const landFront = candidates.some((e) => this.bordersByLand(e));
    if (
      (difficulty === Difficulty.Hard && !landFront) ||
      difficulty === Difficulty.Impossible
    ) {
      candidates = [...candidates, ...this.overseasTargets(borderingEnemies)];
    }

    const ourTiles = Math.max(300, this.player.numTilesOwned());
    const scored: {
      target: Player;
      score: number;
      troops: number;
      tiles: number;
    }[] = [];
    let eyed: Player | null = null;
    let eyedScore = 0;
    for (const target of candidates) {
      if (!stance.mayWage(target) || this.isWinning(target)) continue;
      const most = this.warTroops(target);
      if (most < 1) continue;
      const byLand = this.bordersByLand(target);
      const place = byLand ? this.strikePlace(target) : null;
      const troops =
        place === null ? most : this.enoughFor(target, place.theirs, most);
      if (troops < 1) continue;
      const grudge = Math.min(2, stance.grudge(target));
      const fear = Math.min(2, stance.fear(target));
      const tiles = Math.min(
        target.numTilesOwned(),
        troops / this.tileCost(target, troops, place?.theirs),
      );
      const lure = bountyLure(this.game, this.player, target, tiles);
      let score =
        (tiles / ourTiles / groundSlowness(this.game, this.halfWay(target))) *
        (byLand ? 1 : OVERSEAS_GAIN_SHARE) *
        (1 +
          traits.revenge * grudge +
          traits.coalition * fear +
          traits.opportunity * this.opportunity(target) +
          lure);
      // Easy and Medium misjudge now and then: the openings a player can use
      if (dials.carelessness > 0 && this.random.chance(dials.carelessness)) {
        score *= this.random.nextFloat(0.5, 1.8);
      }
      // Others already at war with it count on our side: in full against
      // the feared conqueror (a coalition), by half otherwise, more against
      // a person the harder the difficulty hunts people
      const hunt = target.type() === PlayerType.Human ? dials.hunt : 0;
      let pressure = 0;
      for (const attack of target.incomingAttacks()) {
        if (attack.attacker() !== this.player) pressure += attack.troops();
      }
      const odds =
        (most + pressure * Math.min(1, (fear >= 1 ? 1 : 0.5) + hunt)) /
        Math.max(1, this.frontForce(target));
      // A person at rest is an army at full strength: each tile of theirs costs
      // dear, so the bar for what a war must bring falls with the odds
      const boldness = preyBoldness(this.game, target);
      const appetite = traits.appetite / boldness;
      // A coalition: once others press the feared conqueror, anyone near
      // it joins in with what it can spare
      const coalition =
        fear >= 1 && pressure >= target.troops() * COALITION_PRESSURE;
      const minOdds = coalition
        ? COALITION_MIN_ODDS
        : (traits.minOdds * dials.oddsScale) /
          ((1 + 0.25 * (grudge + fear + lure)) * (1 + hunt) * boldness);
      if (
        target.type() === PlayerType.Human &&
        !this.heldBack.includes(target) &&
        score > eyedScore &&
        score >= appetite / 2
      ) {
        eyed = target;
        eyedScore = score;
      }
      if (
        odds < minOdds ||
        score < appetite ||
        !this.mayStartWar(target, grudge, fear, lure) ||
        this.isFrontShut(target)
      ) {
        continue;
      }
      score *= wonderPull(this.game, this.player, target);
      scored.push({ target, score, troops, tiles });
    }
    stance.eye(eyed);

    scored.sort((a, b) => b.score - a.score);
    let waits = false;
    let iced: Player | null = null;
    let tries = MAX_WAR_TRIES;
    for (const { target, troops, tiles } of scored) {
      if (tries === 0) break;
      // The war it would rather have is on hold: it waits, and does not take
      // it out on a person instead, who would pay for everyone's peaces.
      if (this.heldBack.includes(target)) {
        waits = true;
        continue;
      }
      if (waits && target.type() === PlayerType.Human) continue;
      if (!this.bordersByLand(target)) {
        // No way there at all (another continent, a shore no boat leaves): it costs no try
        if (this.boatRoute(target) === null) {
          iced ??= target;
          continue;
        }
        if (difficulty !== Difficulty.Easy && !this.canReach(target)) {
          tries--;
          continue;
        }
      }
      tries--;
      if (this.startWar(target, troops, tiles)) return true;
    }
    // Only the ice in the way, maybe: a ship opens it, the boats follow
    if (iced !== null) openTheIce(this.game, this.player, iced, this.random);
    return false;
  }

  // Whether the season closes our whole border with target: under water, in a storm, or ice about to break
  private isFrontShut(target: Player): boolean {
    const contact = this.sharedBorders().get(target);
    return (
      contact !== undefined &&
      !contact.ours.some((t, i) => this.isOpen(contact, i))
    );
  }

  private isOpen(contact: Contact, i: number): boolean {
    return isFrontOpen(this.game, contact.ours[i], contact.samples[i]);
  }

  // Whether we may start (or keep up) a war on target: lessons, grace, packs, pile-ons
  private mayStartWar(
    target: Player,
    grudge: number,
    fear: number,
    lure: number,
  ): boolean {
    if (this.stance.atWarWith(target)) return true;
    if (!this.shouldAttack(target)) return false;
    // Nobody joins once two others press it, unless it wronged us, is the
    // conqueror, has a price worth it on its head, or sits on its land (the
    // pack then has its own limit)
    return !(
      this.isPiledOn(target) &&
      grudge < 1 &&
      fear < 1 &&
      lure < 1 &&
      preyBoldness(this.game, target) === 1
    );
  }

  private startWar(target: Player, troops: number, tiles: number): boolean {
    this.planned = { tiles, troops };
    try {
      if (
        this.player.sharesBorderWith(target) &&
        !this.armyIsOverseas(target)
      ) {
        return this.sendLandAttack(target, () => troops, target);
      }
      return this.sendBoatAttack(target);
    } finally {
      this.planned = null;
    }
  }

  // Troops a war on target may send: above the reserve, what the other borders don't need,
  // and against a person no more than the difficulty allows
  private warTroops(target: Player): number {
    const maxTroops = this.game.config().maxTroops(this.player);
    const troops = Math.min(
      this.homeTroops() - maxTroops * this.reserveRatio,
      this.troopSendCap(target),
      this.homeTroops() * ATTACK_SHARES[ATTACK_SHARES.length - 1],
    );
    return Math.min(troops, this.leftFor(target));
  }

  /**
   * How many more it may send at `target`: a person never faces more than a
   * part of its army at once (DifficultyDials.atPerson), prey excepted.
   */
  private leftFor(target: Player): number {
    if (
      target.type() !== PlayerType.Human ||
      preyBoldness(this.game, target) !== 1
    ) {
      return Infinity;
    }
    const out = this.sentAt(target);
    const most = (this.homeTroops() + out) * this.stance.dials().atPerson;
    return Math.max(0, most - out);
  }

  /** Our soldiers at grips with `target`, or on their way there. */
  private sentAt(target: Player): number {
    let sent = 0;
    for (const attack of this.player.outgoingAttacks()) {
      if (attack.target() === target && !attack.retreating()) {
        sent += attack.troops();
      }
    }
    return sent;
  }

  // What makes a neighbour in trouble worth more: attacked by others, nearly
  // out of troops, gone, a traitor, or (Hard & Impossible) rich
  private opportunity(target: Player): number {
    let opportunity = 0;
    if (this.incomingTroops(target) > target.troops() * 0.5) opportunity += 1;
    if (target.troops() < this.game.config().maxTroops(target) * 0.15) {
      opportunity += 1;
    }
    if (target.isDisconnected()) opportunity += 1;
    if (target.isTraitor()) opportunity += 0.5;
    if (
      RICH_TARGET_HYDROS[this.game.config().gameConfig().difficulty] !==
        undefined &&
      target.gold() > this.player.gold() * 2n
    ) {
      opportunity += 0.3;
    }
    return opportunity;
  }

  /** Troops `other` holds along our shared border (its whole army facing us for a small neighbour). */
  frontForce(other: Player): number {
    const contact = this.sharedBorders().get(other);
    if (contact === undefined || contact.samples.length === 0) {
      return other.troops() * OVERSEAS_FRONT_SHARE;
    }
    const field = armyField(this.game);
    if (field === null) return other.troops() * this.frontShare(other);
    let density = 0;
    for (const t of contact.samples) density += field.localDensity(other, t);
    density /= contact.samples.length;
    const band = Math.min(other.numTilesOwned(), contact.length * FRONT_DEPTH);
    return Math.min(other.troops(), density * band);
  }

  // Share of other's border that faces us, its army spread along all of it
  private frontShare(other: Player): number {
    const contact = this.sharedBorders().get(other);
    if (contact === undefined) return OVERSEAS_FRONT_SHARE;
    return Math.min(
      1,
      Math.max(
        MIN_FRONT_SHARE,
        contact.length / Math.max(1, other.borderTiles().size),
      ),
    );
  }

  // What other could throw at us: what it holds on our border, or its share of its army
  private threatFrom(other: Player): number {
    return Math.max(
      this.frontForce(other),
      other.troops() * this.frontShare(other),
    );
  }

  /** The ships that weigh in our attack on `target`. */
  private ships(target: Player): SeaFire | null {
    return seaFire(this.game, this.player, target);
  }

  /**
   * What each tile of target's costs an attack of that many: at `tile`, one
   * of its tiles on our border, or half-way along it.
   */
  private tileCost(
    target: Player,
    troops: number,
    tile: TileRef | null = this.halfWay(target),
  ): number {
    const field = armyField(this.game);
    const ours = Math.max(1, this.player.numTilesOwned());
    const tiles = Math.max(1, target.numTilesOwned());
    const garrison = garrisonOf(this.player.troops(), ours);
    const there = atOnePlace(this.player, troops);
    if (field === null || tile === null) {
      // Across the water: as thick there as anywhere on its land.
      const held =
        (target.troops() / tiles + MILITIA) * Math.min(WINDOW_TILES, tiles);
      return Math.max(1, tileCost(there, held, 1, garrison));
    }
    return Math.max(
      1,
      tileCost(
        there,
        heldAt(this.game, field, target, tile, this.ships(target)),
        placeSlowness(this.game, tile),
        garrison,
      ),
    );
  }

  private halfWay(target: Player): TileRef | null {
    const samples = this.sharedBorders().get(target)?.samples ?? [];
    return samples[Math.floor(samples.length / 2)] ?? null;
  }

  // Team games keep the old strategy lists: teammates are the only friends
  private getTeamStrategies(borderingEnemies: Player[]): Array<() => boolean> {
    const { difficulty } = this.game.config().gameConfig();

    // Target groups, tried in order and each sorted by troops (ascending). Hard & Impossible
    // without a land front weigh every enemy within boat range across the water alongside
    // the bordering ones; Impossible with a land front turns to them once it finds nothing there.
    let groups: Player[][] | null = null;
    const targetGroups = (): Player[][] => {
      if (groups !== null) return groups;
      const byTroops = (a: Player, b: Player) => a.troops() - b.troops();
      const landFront = borderingEnemies.some((enemy) =>
        this.bordersByLand(enemy),
      );
      if (difficulty === Difficulty.Impossible && landFront) {
        groups = [
          borderingEnemies,
          this.overseasTargets(borderingEnemies).sort(byTroops),
        ];
      } else if (
        (difficulty === Difficulty.Hard ||
          difficulty === Difficulty.Impossible) &&
        !landFront
      ) {
        groups = [
          [...borderingEnemies, ...this.overseasTargets(borderingEnemies)].sort(
            byTroops,
          ),
        ];
      } else {
        groups = [borderingEnemies];
      }
      return groups;
    };

    // What `find` picks among the targets we can reach right now, from the first group
    // where it picks anything (Easy doesn't check). Only its picks get a boat route planned.
    const pick = (
      find: (enemies: Player[]) => Player | null,
    ): Player | null => {
      for (const group of targetGroups()) {
        let pool = group;
        for (;;) {
          const target = find(pool);
          if (target === null) break;
          if (difficulty === Difficulty.Easy || this.canReach(target)) {
            return target;
          }
          pool = pool.filter((enemy) => enemy !== target);
        }
      }
      return null;
    };

    // Define all strategies as functions that return true if they attacked
    const retaliate = (): boolean => this.retaliate();

    const bots = (): boolean => this.attackBots();

    const traitor = (): boolean => {
      const traitor = pick((enemies) => this.findTraitor(enemies));
      if (traitor) {
        return this.sendAttack(traitor);
      }
      return false;
    };

    const afk = (): boolean => {
      // Groups are sorted by troops (ascending), so the first match is the weakest afk enemy
      const afk = pick(
        (enemies) =>
          enemies.find(
            (enemy) =>
              enemy.isDisconnected() &&
              (!this.isFFA() || enemy.troops() < this.player.troops() * 3),
          ) ?? null,
      );
      if (afk) {
        return this.sendAttack(afk);
      }
      return false;
    };

    const nuked = (): boolean => {
      if (this.isBorderingNukedTerritory()) {
        return this.sendAttack(this.game.terraNullius());
      }
      return false;
    };

    const victim = (): boolean => {
      const victim = pick((enemies) => this.findVictim(enemies));
      if (victim) {
        return this.sendAttack(victim);
      }
      return false;
    };

    const juicy = (): boolean => {
      const target = pick((enemies) => this.findJuicyTarget(enemies));
      return target !== null ? this.sendAttack(target) : false;
    };

    const rich = (): boolean => {
      const target = this.findRichTarget(borderingEnemies);
      return target !== null ? this.sendAttack(target) : false;
    };

    const hated = (): boolean => {
      for (const relation of this.player.allRelationsSorted()) {
        if (relation.relation !== Relation.Hostile) continue;
        const other = relation.player;
        if (this.player.isPeacefulWith(other)) continue;
        if (this.isFFA() && other.troops() > this.player.troops() * 3) continue;
        if (difficulty !== Difficulty.Easy && !this.canReach(other)) continue;
        return this.sendAttack(other);
      }
      return false;
    };

    const veryWeak = (): boolean => {
      const veryWeak = pick((enemies) => this.findVeryWeakEnemy(enemies));
      if (veryWeak) {
        return this.sendAttack(veryWeak);
      }
      return false;
    };

    const weakest = (): boolean => {
      // Groups are sorted by troops (ascending), so the first match is the weakest.
      // In FFA, don't attack if they have more troops than us
      const weakest = pick(
        (enemies) =>
          enemies.find(
            (enemy) => !this.isFFA() || enemy.troops() < this.player.troops(),
          ) ?? null,
      );
      return weakest !== null ? this.sendAttack(weakest) : false;
    };

    const island = (): boolean => {
      if (pick((enemies) => enemies[0] ?? null) === null) {
        const enemy = this.findNearestIslandEnemy();
        if (enemy) {
          return this.sendAttack(enemy);
        }
      }
      return false;
    };

    const donate = (): boolean => this.donateTroops();

    const crown = (): boolean => {
      const leader = this.findCrownTarget(borderingEnemies);
      return (
        leader !== null &&
        this.shouldAttack(leader) &&
        this.stance.mayWage(leader) &&
        this.sendLandAttack(leader, undefined, leader)
      );
    };

    // Return strategies in order based on difficulty
    // Easy nations get the dumbest order, impossible nations get the smartest order
    // Medium and up retaliate in attackBestTarget, ahead of the ratio checks
    switch (difficulty) {
      case Difficulty.Easy:
        // So dumb, they cant even find islanders
        // prettier-ignore
        return [nuked, bots, retaliate, hated, weakest];
      case Difficulty.Medium:
        // prettier-ignore
        return [bots, nuked, hated, afk, traitor, crown, weakest, island, donate];
      case Difficulty.Hard:
        // Strong veryWeak and juicy strats after the distracting hated strat, to make the nations weaker than impossible
        // prettier-ignore
        return [bots, nuked, traitor, afk, hated, veryWeak, rich, juicy, victim, crown, weakest, island, donate];
      case Difficulty.Impossible:
        // prettier-ignore
        return [bots, veryWeak, victim, crown, traitor, rich, juicy, afk, nuked, hated, weakest, island, donate];
      default:
        assertNever(difficulty);
    }
  }

  private hasNeighboringBotWithStructures(): boolean {
    return this.player
      .nearby()
      .some(
        (n) =>
          n.isPlayer() &&
          n.type() === PlayerType.Bot &&
          !this.player.isPeacefulWith(n) &&
          n.units().some((u) => Structures.has(u.type())),
      );
  }

  private hasReserveRatioTroops(): boolean {
    const maxTroops = this.game.config().maxTroops(this.player);
    const ratio = this.homeTroops() / maxTroops;
    return ratio >= this.reserveRatio;
  }

  private retaliate(): boolean {
    const attacker = this.findIncomingAttackPlayer();
    // Struck back already, and with enough: no more until that front needs it.
    if (attacker === null || this.isWinning(attacker)) return false;
    const { difficulty } = this.game.config().gameConfig();
    if (
      (difficulty === Difficulty.Hard ||
        difficulty === Difficulty.Impossible) &&
      this.isFFA() &&
      this.player.sharesBorderWith(attacker)
    ) {
      return this.sendRetaliation(attacker);
    }
    return this.sendAttack(attacker, true);
  }

  // Hard & Impossible keep their troops home while under attack, Medium only sometimes
  private holdsBoatsUnderAttack(): boolean {
    if (this.findIncomingAttackPlayer() === null) return false;
    const { difficulty } = this.game.config().gameConfig();
    switch (difficulty) {
      case Difficulty.Easy:
        return false;
      case Difficulty.Medium:
        return this.random.chance(2);
      case Difficulty.Hard:
      case Difficulty.Impossible:
        return true;
      default:
        assertNever(difficulty);
    }
  }

  /**
   * Strikes back at the attacker where it is weakest: whoever sends much has
   * a thin border left. As many as come at us stay home, and what holds back
   * every other neighbour; it never dips below the expand ratio, as growth
   * nearly stops near zero.
   */
  private sendRetaliation(attacker: Player): boolean {
    let incoming = 0;
    for (const attack of this.player.incomingAttacks()) {
      if (!this.ignoresAttacksFrom(attack.attacker())) {
        incoming += attack.troops();
      }
    }
    const troops = this.homeTroops();
    const maxTroops = this.game.config().maxTroops(this.player);
    const spare = Math.min(
      troops - Math.max(maxTroops * this.expandRatio, incoming),
      this.neighborTroopCap(attacker),
    );
    // A colony overseas defends itself: the army at home goes on with its own wars
    return (
      this.strikeWeakSpot(attacker, spare) && !this.armyIsOverseas(attacker)
    );
  }

  /** Troops a strike on target could send now: above the reserve, and within troopSendCap without target. */
  strikeTroops(target: Player): number {
    const maxTroops = this.game.config().maxTroops(this.player);
    return Math.min(
      this.homeTroops() - maxTroops * this.reserveRatio,
      this.troopSendCap(target),
    );
  }

  /** Attacks a player our nuke just hit, through the `hole`, while its troops are down. Skips the trigger ratio. */
  strike(target: Player, hole?: TileRef): boolean {
    if (
      this.player.isPeacefulWith(target) ||
      !this.stance.mayWage(target) ||
      !this.player.sharesBorderWith(target)
    ) {
      return false;
    }
    return this.sendLandAttack(target, undefined, target, hole);
  }

  // A bordering runaway leader. Hard & Impossible always consider it: the
  // too-weak check in calculateAttackTroops decides whether our stack, plus
  // the troops already attacking it, is worth it. Medium only joins attacks
  // already under way. Nobody joins once two others press it.
  private findCrownTarget(borderingEnemies: Player[]): Player | null {
    const leader = findRunawayLeader(this.game);
    if (
      leader === null ||
      !borderingEnemies.includes(leader) ||
      !this.player.sharesBorderWith(leader) ||
      this.isPiledOn(leader)
    ) {
      return null;
    }
    const { difficulty } = this.game.config().gameConfig();
    if (
      difficulty === Difficulty.Hard ||
      difficulty === Difficulty.Impossible
    ) {
      return leader;
    }
    return this.incomingTroops(leader) >= leader.troops() * 0.1 ? leader : null;
  }

  private incomingTroops(target: Player): number {
    return target.incomingAttacks().reduce((sum, a) => sum + a.troops(), 0);
  }

  // Whether enough others already press target, counter-attacks included
  private isPiledOn(target: Player): boolean {
    const attackers = new Set<Player>();
    for (const attack of target.incomingAttacks()) {
      const attacker = attack.attacker();
      if (attacker === this.player || attacker.type() === PlayerType.Bot) {
        continue;
      }
      attackers.add(attacker);
    }
    return attackers.size >= MAX_PILE_ON_ATTACKERS;
  }

  // Sort neighboring bots by density (troops / tiles) and attempt to attack many of them (Parallel attacks)
  // sendAttack will do nothing if we don't have enough reserve troops left
  // Bots that own structures are prioritized as targets (they might have stolen our structures and they will delete them!)
  // Hard & Impossible order them to wall in other bots instead (see planBotAttacks)
  private attackBots(): boolean {
    this.botAttackTroopsSent = 0;
    const bots = this.neighboringBots();
    if (bots.length === 0) {
      if (this.hasLandFront()) return false;
      return this.overseasBots().some(
        (bot) => this.canReach(bot) && this.sendAttack(bot),
      );
    }

    let ordered: Player[];
    if (this.annexesBots()) {
      ordered = planBotAttacks(this.game, this.player, bots);
    } else {
      const density = (p: Player) => p.troops() / p.numTilesOwned();
      ordered = bots.slice().sort((a, b) => density(a) - density(b));
    }
    const ownsStructures = (p: Player) =>
      p.units().some((u) => Structures.has(u.type()));
    const sortedBots = ordered.sort(
      (a, b) => Number(ownsStructures(b)) - Number(ownsStructures(a)),
    );
    const reducedBots = sortedBots.slice(0, this.getBotAttackMaxParallelism());

    for (const bot of reducedBots) {
      this.sendAttack(bot);
    }

    // Only short-circuit the rest of the targeting pipeline if we actually
    // allocated some troops to bot attacks. Hard & Impossible only top up
    // running attacks, so those count as well.
    return (
      this.botAttackTroopsSent > 0 ||
      (this.annexesBots() &&
        this.player
          .outgoingAttacks()
          .some((attack) => reducedBots.some((bot) => bot === attack.target())))
    );
  }

  private neighboringBots(): Player[] {
    return this.player
      .nearby()
      .filter(
        (n): n is Player =>
          n.isPlayer() &&
          this.player.isPeacefulWith(n) === false &&
          n.type() === PlayerType.Bot &&
          !hiredAgainstOther(this.game, this.player, n),
      );
  }

  // The 3 nearest bots within boat range (not on Easy), skipping those our boats already sail to
  private overseasBots(): Player[] {
    if (
      this.game.config().gameConfig().difficulty === Difficulty.Easy ||
      this.game.config().isUnitDisabled(UnitType.TransportShip) ||
      mainlandBoatsOut(this.game, this.player)
    ) {
      return [];
    }
    const boarded = this.boatTargets();
    const range = this.maxBoatRoute();
    const ours = this.player.largestClusterBoundingBox;
    const candidates: { bot: Player; gap: number }[] = [];
    for (const p of this.game.players()) {
      if (
        p.type() !== PlayerType.Bot ||
        this.player.isPeacefulWith(p) ||
        boarded.has(p)
      ) {
        continue;
      }
      const gap = boxGap(ours, p.largestClusterBoundingBox);
      if (gap <= range) candidates.push({ bot: p, gap });
    }
    candidates.sort((a, b) => a.gap - b.gap);
    return candidates.slice(0, 3).map((c) => c.bot);
  }

  // Whoever owns the tiles our boats sail to
  private boatTargets(): Set<Player | TerraNullius> {
    const targets = new Set<Player | TerraNullius>();
    for (const boat of this.player.units(UnitType.TransportShip)) {
      const dst = boat.targetTile();
      if (dst !== undefined) targets.add(this.game.owner(dst));
    }
    return targets;
  }

  private hasLandFront(): boolean {
    for (const neighbor of this.landNeighbors ?? []) {
      if (!this.player.isFriendly(neighbor) && this.bordersByLand(neighbor)) {
        return true;
      }
    }
    return false;
  }

  // Hard & Impossible take bots in an order that walls others in, annexing them for free
  private annexesBots(): boolean {
    const { difficulty } = this.game.config().gameConfig();
    return (
      difficulty === Difficulty.Hard || difficulty === Difficulty.Impossible
    );
  }

  // The engine only checks a bot for annexation when its land changes,
  // so a 1% attack makes it hand over a bot only we border
  private annexWalledInBots(): void {
    if (!this.annexesBots()) return;
    const bots = this.neighboringBots();
    if (bots.length === 0) return;
    const troops = Math.floor(this.homeTroops() / 100);
    if (troops < 1) return;
    for (const bot of walledInBots(this.game, this.player, bots)) {
      this.send(new AttackExecution(troops, this.player, bot.id()), troops);
    }
  }

  private getBotAttackMaxParallelism(): number {
    const { difficulty } = this.game.config().gameConfig();
    switch (difficulty) {
      case Difficulty.Easy:
        return 1;
      case Difficulty.Medium:
        return this.random.chance(2) ? 1 : 2;
      case Difficulty.Hard:
        return 3;
      // On impossible difficulty, attack as much bots as possible in parallel
      case Difficulty.Impossible: {
        return 100;
      }
      default:
        assertNever(difficulty);
    }
  }

  // Find a traitor who isn't significantly stronger than us
  private findTraitor(enemies: Player[]): Player | null {
    if (this.game.config().disableAlliances()) return null;

    // enemies is already sorted by troops (ascending), so first match is weakest traitor
    return (
      enemies.find(
        (enemy) =>
          enemy.isTraitor() &&
          (!this.isFFA() || enemy.troops() < this.player.troops() * 1.2),
      ) ?? null
    );
  }

  private isBorderingNukedTerritory(): boolean {
    if (this.game.config().isUnitDisabled(UnitType.MissileSilo)) {
      return false;
    }

    // Boolean result, so neighbor order doesn't matter; a reused scratch
    // buffer keeps this allocation-free and allows early exit.
    const nbuf = NEIGHBOR_SCRATCH;
    for (const tile of this.player.borderTiles()) {
      const n = this.game.neighbors4(tile, nbuf);
      for (let i = 0; i < n; i++) {
        const neighbor = nbuf[i];
        if (
          this.game.isLand(neighbor) &&
          !this.game.hasOwner(neighbor) &&
          this.game.hasFallout(neighbor) &&
          this.game.closedGround(neighbor) === null
        ) {
          return true;
        }
      }
    }
    return false;
  }

  // Find someone who isn't significantly stronger than us and is under big attack from others (50%+ of their troops incoming),
  // in FFA only while fewer than two others press it
  private findVictim(enemies: Player[]): Player | null {
    // enemies is already sorted by troops (ascending), so first match is weakest victim
    return (
      enemies.find((enemy) => {
        if (this.isFFA() && enemy.troops() > this.player.troops() * 1.2) {
          return false;
        }

        const totalIncomingTroops = enemy
          .incomingAttacks()
          .reduce((sum, attack) => sum + attack.troops(), 0);

        return (
          totalIncomingTroops > enemy.troops() * 0.5 &&
          !(this.isFFA() && this.isPiledOn(enemy))
        );
      }) ?? null
    );
  }

  // Find very weak (less than 15% of their maxTroops) enemies
  // which also don't have significantly more troops than us (to target MIRVed players)
  private findVeryWeakEnemy(enemies: Player[]): Player | null {
    const veryWeakEnemies = enemies.filter((enemy) => {
      const enemyMaxTroops = this.game.config().maxTroops(enemy);
      return (
        enemy.troops() < enemyMaxTroops * 0.15 &&
        (!this.isFFA() || enemy.troops() < this.player.troops() * 1.2)
      );
    });

    // enemies is already sorted by troops (ascending), so first match is weakest very weak enemy
    return veryWeakEnemies.length > 0 ? veryWeakEnemies[0] : null;
  }

  // Juiciest enemy (Hard & Impossible only) we could plausibly beat (troops <= 75% of ours)
  private findJuicyTarget(enemies: Player[]): Player | null {
    const candidates = enemies.filter(
      (enemy) => enemy.troops() <= this.player.troops() * 0.75,
    );
    return findJuiciestTarget(this.game, candidates);
  }

  // The richest much smaller enemy in reach holding more gold than us and a few hydrogen bombs' worth (Hard & Impossible)
  private findRichTarget(borderingEnemies: Player[]): Player | null {
    const { difficulty } = this.game.config().gameConfig();
    const hydros = RICH_TARGET_HYDROS[difficulty];
    if (hydros === undefined) return null;
    const hydroCost = this.game
      .unitInfo(UnitType.HydrogenBomb)
      .cost(this.game, this.player);
    const ourGold = this.player.gold();
    const minGold = hydroCost * BigInt(hydros);
    const minTargetGold = ourGold > minGold ? ourGold : minGold;
    const maxTroops = this.player.troops() * RICH_TARGET_SHARE;
    const maxTiles = this.player.numTilesOwned() * RICH_TARGET_SHARE;
    const range = this.maxBoatRoute();
    const ours = this.player.largestClusterBoundingBox;
    let boarded: Set<Player | TerraNullius> | null = null;
    const candidates = this.game.players().filter((p) => {
      if (
        p === this.player ||
        p.type() === PlayerType.Bot ||
        this.player.isPeacefulWith(p) ||
        p.gold() < minTargetGold ||
        p.troops() > maxTroops ||
        p.numTilesOwned() > maxTiles ||
        (this.isFFA() && this.isPiledOn(p))
      ) {
        return false;
      }
      if (this.bordersByLand(p)) return true;
      if (
        !borderingEnemies.includes(p) &&
        boxGap(ours, p.largestClusterBoundingBox) > range
      ) {
        return false;
      }
      // One boat at a time: it lands as a beachhead or attack of its own
      boarded ??= this.boatTargets();
      return !boarded.has(p);
    });
    candidates.sort((a, b) =>
      a.gold() < b.gold() ? 1 : a.gold() > b.gold() ? -1 : 0,
    );
    return candidates.find((p) => this.canReach(p)) ?? null;
  }

  private findNearestIslandEnemy(): Player | null {
    if (this.game.config().isUnitDisabled(UnitType.TransportShip)) {
      return null;
    }

    // Check if we've already sent out the maximum number of transport ships
    if (mainlandBoatsOut(this.game, this.player)) {
      return null;
    }

    // Check if we have any shore tiles to launch from
    if (this.shoreTiles(this.player).length === 0) return null;

    const filteredPlayers = this.game.players().filter((p) => {
      if (p === this.player) return false;
      if (this.player.isPeacefulWith(p)) return false;
      // In FFA, don't spam boats into players with more troops
      return !this.isFFA() || p.troops() < this.player.troops();
    });

    if (filteredPlayers.length === 0) return null;

    const playerCenter = this.getPlayerCenter(this.player);

    const sortedPlayers = filteredPlayers
      .map((filteredPlayer) => {
        const filteredPlayerCenter = this.getPlayerCenter(filteredPlayer);

        const playerCenterTile = this.game.ref(playerCenter.x, playerCenter.y);
        const filteredPlayerCenterTile = this.game.ref(
          filteredPlayerCenter.x,
          filteredPlayerCenter.y,
        );

        const distance = this.game.manhattanDist(
          playerCenterTile,
          filteredPlayerCenterTile,
        );
        return { player: filteredPlayer, distance };
      })
      .sort((a, b) => a.distance - b.distance); // Sort by distance (ascending)

    // Try the nearest players in order of distance until we find reachable candidates.
    // Hard & Impossible sail any distance, as nothing nearer is left to attack; a beachhead
    // boat (to a tribe) even past a warship.
    const reachablePlayers: Player[] = [];
    for (const entry of sortedPlayers.slice(0, MAX_ISLAND_TARGETS)) {
      const reachable = this.landsBeachheads()
        ? this.bordersByLand(entry.player) || this.sailsTo(entry.player)
        : this.canReach(entry.player);
      if (reachable) {
        reachablePlayers.push(entry.player);
        // We only need up to 2 reachable candidates
        if (reachablePlayers.length >= 2) break;
      }
    }

    if (reachablePlayers.length === 0) return null;

    // 33% chance to pick the second-nearest player if available
    if (reachablePlayers.length >= 2 && this.random.chance(3)) {
      return reachablePlayers[1];
    }

    return reachablePlayers[0];
  }

  private sailsTo(target: Player): boolean {
    const route = this.boatRoute(target);
    return (
      route !== null &&
      (route.blocker === null || target.type() === PlayerType.Bot)
    );
  }

  // In team games, nations should be willing to attack/boat into stronger
  // enemies - they can rely on teammates to donate. In FFA, going after
  // someone significantly stronger is usually a losing proposition.
  private isFFA(): boolean {
    return this.game.config().gameConfig().gameMode === GameMode.FFA;
  }

  private getPlayerCenter(player: Player) {
    if (player.largestClusterBoundingBox) {
      return boundingBoxCenter(player.largestClusterBoundingBox);
    }
    return calculateBoundingBoxCenter(this.game, player.borderTiles());
  }

  forceSendAttack(target: Player | TerraNullius) {
    this.game.addExecution(
      new AttackExecution(
        this.player.troops() / 2,
        this.player,
        target.isPlayer() ? target.id() : this.game.terraNullius().id(),
      ),
    );
  }

  override shouldAttack(other: Player | TerraNullius): boolean {
    if (
      // Always attack Terra Nullius and tribes
      other.isPlayer() === false ||
      other.type() === PlayerType.Bot ||
      // Always attack in an HvN game
      this.game.config().gameConfig().playerTeams === HumansVsNations
    ) {
      return true;
    }
    // The opening truce: refused by the engine, it would only pass for a lost war
    if (other.isImmune()) return false;
    const stance = this.stance;
    // Whoever attacks us is always answered
    if (stance.attackedBy(other)) return true;
    // A lost war keeps us off them a while (NationStance lessons)
    if (stance.inLesson(other)) return false;
    if (other.type() !== PlayerType.Human || other.isTraitor()) return true;
    // SovNation: a person gets a grace period, then a pack of at most a
    // few nations at war with them at once (one more if they are the
    // conqueror everyone fears); no coin flips.
    if (stance.inGrace(other)) return false;
    return (
      stance.atWarWith(other) ||
      (!this.justMadePeace() &&
        this.nationsAtWarWith(other) < stance.packSize(other))
    );
  }

  private justMadePeace(): boolean {
    return this.game
      .wars()
      .peacesOf(this.player)
      .some((id) =>
        this.signedLately(this.player, this.game.playerBySmallID(id) as Player),
      );
  }

  private signedLately(a: Player, b: Player): boolean {
    const since = this.game.wars().peaceSince(a, b);
    return since !== null && this.game.ticks() - since < PEACE_RESPITE_TICKS;
  }

  /** Other nations attacking `human`, sailing or gathering a column to, or that just made peace with them. */
  private nationsAtWarWith(human: Player): number {
    const field = armyField(this.game);
    let count = 0;
    for (const p of this.game.players()) {
      if (p === this.player || p.type() !== PlayerType.Nation) continue;
      if (
        p.outgoingAttacks().some((a) => a.target() === human) ||
        (field?.gathering(p, human.smallID()) ?? false) ||
        sailsAt(this.game, p, human) ||
        this.signedLately(p, human)
      ) {
        count++;
      }
    }
    return count;
  }

  // Bot attacks don't count as threats
  protected override ignoresAttacksFrom(attacker: Player): boolean {
    return attacker.type() === PlayerType.Bot;
  }

  protected override bordersFallout(): boolean {
    return this.isBorderingNukedTerritory();
  }

  /**
   * For Hard & Impossible nations in FFA: returns true if `troops` is less
   * than 20% of the target's troop count, meaning the attack is too weak to
   * be worthwhile; less against prey, which a handful of small neighbours
   * dares attack together (see preyBoldness).  Team games are exempt, and so
   * is an attack by land: it counts who holds the place it strikes.
   */
  private isAttackTooWeak(troops: number, target: Player): boolean {
    if (this.game.config().gameConfig().gameMode === GameMode.Team)
      return false;
    // Nations under attack may retaliate freely
    if (this.player.incomingAttacks().length > 0) return false;
    const { difficulty } = this.game.config().gameConfig();
    return (
      (difficulty === Difficulty.Hard ||
        difficulty === Difficulty.Impossible) &&
      troops < (target.troops() * 0.2) / preyBoldness(this.game, target)
    );
  }

  /**
   * For Hard & Impossible nations in FFA: computes the max troops this nation
   * can send in an attack without letting its troop count drop below a
   * fraction of its strongest non-allied neighbor's troop count (Hard: 75%,
   * Impossible: 90%). Allied players and bot neighbors are not considered
   * threats. Team games are entirely exempt. Returns Infinity when
   * no cap applies.
   *
   * Nations under attack may retaliate with at least the total incoming
   * attack troops, even if that exceeds the neighbor-based cap. `ignore` is
   * left out of the neighbor threat (the player being retaliated against).
   */
  private troopSendCap(ignore?: Player): number {
    let cap = this.neighborTroopCap(ignore);

    // Nations under attack may retaliate with at least the incoming troops
    const incoming = this.player.incomingAttacks();
    if (incoming.length > 0) {
      const totalIncoming = incoming.reduce((sum, a) => sum + a.troops(), 0);
      cap = Math.max(cap, totalIncoming);
    }

    return cap;
  }

  // troopSendCap() without the allowance for nations under attack. SovNation
  // rapport de force: keeps home what the biggest threat on our other borders
  // holds there (plus a little of the others'), scaled by the difficulty's
  // and temperament's caution; more if that neighbour is the feared conqueror.
  // One at peace counts too: its army is still there when the peace ends.
  private neighborTroopCap(ignore?: Player): number {
    if (this.game.config().gameConfig().gameMode === GameMode.Team)
      return Infinity;

    let biggest = 0;
    let others = 0;
    for (const n of this.player.nearby()) {
      if (
        !n.isPlayer() ||
        n === ignore ||
        this.player.isFriendly(n) ||
        n.type() === PlayerType.Bot
      ) {
        continue;
      }
      let threat = this.threatFrom(n);
      if (this.stance.fear(n) >= 1) threat *= 1.3;
      if (threat > biggest) {
        others += biggest;
        biggest = threat;
      } else {
        others += threat;
      }
    }

    if (biggest === 0) return Infinity;
    const caution = this.stance.traits().caution * this.stance.dials().caution;
    const keep = Math.ceil(caution * (biggest + OTHER_THREATS_SHARE * others));
    return Math.max(0, this.homeTroops() - keep);
  }

  // Our PlayerExecution ticks after us and cuts troops above max back first
  protected override troopsAtInit(): number {
    return Math.min(
      this.player.troops(),
      this.game.config().maxTroops(this.player),
    );
  }

  // Like troopSendCap(), but floored above 0 — TerraNullius can't fight back, so it's throttled, not frozen.
  // Easy and Medium grow into free land with all they have.
  protected override expansionTroopCap(): number {
    const { difficulty } = this.game.config().gameConfig();
    if (difficulty === Difficulty.Easy || difficulty === Difficulty.Medium) {
      return Infinity;
    }
    const cap = this.troopSendCap();
    if (cap > 0) return cap;
    return Math.ceil(this.homeTroops() * 0.05);
  }

  // `opponent` is a player we take on on purpose (retaliation, runaway leader):
  // it doesn't count toward troopSendCap's threats, and troops already
  // attacking it count toward the too-weak check
  protected override calculateAttackTroops(
    target: Player | TerraNullius,
    nonBotTroops: (reserveTroops: number) => number,
    opponent?: Player,
  ): number | null {
    const reserveTroops = this.reserveTroops(target);

    let troops;
    const isBotAttack = target.isPlayer() && target.type() === PlayerType.Bot;
    if (target.isPlayer() && !isBotAttack && !this.stance.mayWage(target)) {
      return null;
    }
    if (isBotAttack) {
      troops = this.calculateBotAttackTroops(
        target,
        Math.min(
          this.player.troops() - this.botAttackTroopsSent,
          this.homeTroops(),
        ) - reserveTroops,
      );
    } else {
      troops = nonBotTroops(reserveTroops);
    }

    // Hard & Impossible: don't drop below neighbor troop threshold (also applies to TerraNullius/fallout).
    troops = Math.min(
      troops,
      target.isPlayer()
        ? this.troopSendCap(opponent)
        : this.expansionTroopCap(),
    );
    if (
      target.isPlayer() &&
      target.type() === PlayerType.Human &&
      preyBoldness(this.game, target) === 1
    ) {
      troops = Math.min(troops * this.shareAtPerson(), this.leftFor(target));
    }

    if (troops < 1) {
      return null;
    }

    // Hard & Impossible: don't attack if we'd send less than 20% of target's troops
    const pileOn =
      target.isPlayer() && target === opponent
        ? this.incomingTroops(target)
        : 0;
    if (
      target.isPlayer() &&
      !this.bordersByLand(target) &&
      this.isAttackTooWeak(troops + pileOn, target)
    ) {
      return null;
    }

    if (target.isPlayer()) {
      this.emojiBehavior.maybeSendAttackEmoji(target);
      // Its column is on its way already: the same blow, counted when it set off
      const field = armyField(this.game);
      if (!(field?.gathering(this.player, target.smallID()) ?? false)) {
        this.stance.noteWar(target, troops, this.plannedLand(troops));
        // A beachhead that pushes on comes between two decisions: it opens nothing.
        if (this.boatRoutes !== null) this.assault = { target, troops };
      }
    }

    // Only count troops that will actually be sent, post-cap.
    if (isBotAttack) {
      this.botAttackTroopsSent += troops;
    }

    return troops;
  }

  private shareAtPerson(): number {
    const { difficulty } = this.game.config().gameConfig();
    return difficulty === Difficulty.Impossible &&
      this.game.elapsedGameSeconds() >= LATER_SECONDS
      ? TROOPS_AT_PERSON_LATER
      : TROOPS_AT_PERSON[difficulty];
  }

  // The share of the land the war should bring that falls to `troops`: one boat takes its part
  private plannedLand(troops: number): number {
    if (this.planned === null) return 0;
    return this.planned.tiles * Math.min(1, troops / this.planned.troops);
  }

  // Over a narrow water, a bridge now and then: the attack follows once it is open
  private bridgesTo(target: Player): boolean {
    return (
      this.bridges?.throwTo(target, () => ({
        ours: this.shoreTiles(this.player),
        theirs: this.shoreTiles(target),
      })) ?? false
    );
  }

  // A beachhead boat is cheap enough to risk past a warship, one at a time; one that carries
  // a share of the army is not
  protected override sendBoatAttack(target: Player): boolean {
    if (this.bridgesTo(target)) return true;
    if (!this.landsBeachheads()) return super.sendBoatAttack(target);
    const route = this.boatRoute(target);
    if (route === null) return false;
    if (target.type() !== PlayerType.Bot) {
      return route.blocker === null && this.sendInvasion(target, route.landing);
    }
    if (
      route.blocker !== null &&
      this.player.unitCount(UnitType.TransportShip) > 0
    ) {
      return false;
    }
    return this.sendBeachhead(target, route.landing);
  }

  // A country across the water. Nothing marches over the sea to follow the boat, so it carries
  // the blow itself; the next ones follow while the war lasts
  private sendInvasion(target: Player, landing: TileRef): boolean {
    const troops = this.calculateAttackTroops(
      target,
      (reserveTroops) =>
        Math.min(this.boatLoad(), this.homeTroops() - reserveTroops),
      target,
    );
    if (troops === null) return false;
    this.send(new TransportShipExecution(this.player, landing, troops), troops);
    return true;
  }

  protected override boatLoad(): number {
    return (
      this.homeTroops() * BOAT_LOAD[this.game.config().gameConfig().difficulty]
    );
  }

  protected override sendExpansionBoat(tile: TileRef): boolean {
    if (this.landsBeachheads()) {
      return this.sendBeachhead(this.game.terraNullius(), tile);
    }
    return super.sendExpansionBoat(tile);
  }

  // Hard & Impossible boat a tiny force to free land and tribes and attack by land as soon as
  // it lands: the troops nearest the beach follow at once there, without a column
  private landsBeachheads(): boolean {
    const { difficulty } = this.game.config().gameConfig();
    return (
      difficulty === Difficulty.Hard || difficulty === Difficulty.Impossible
    );
  }

  // A 1% boat, if the land attack following its landing would be worth making now
  private sendBeachhead(
    target: Player | TerraNullius,
    landing: TileRef,
  ): boolean {
    const troops = this.calculateAttackTroops(
      target,
      (targetTroops) => this.homeTroops() - targetTroops,
      target.isPlayer() ? target : undefined,
    );
    if (troops === null) return false;
    const boatTroops = Math.max(1, Math.floor(this.homeTroops() / 100));
    // Only the boat leaves now: the land attack is budgeted once it lands
    if (target.isPlayer() && target.type() === PlayerType.Bot) {
      this.botAttackTroopsSent += boatTroops - troops;
    }
    this.send(
      new TransportShipExecution(this.player, landing, boatTroops),
      boatTroops,
    );
    return true;
  }

  /** Attacks the weakest bordering enemy we vastly outnumber and aren't attacking yet; enemies come sorted by troops. */
  private crushWeakNeighbor(borderingEnemies: Player[]): boolean {
    const share =
      CRUSH_TARGET_TROOP_SHARE[this.game.config().gameConfig().difficulty];
    if (share === undefined) return false;
    const maxTargetTroops = this.homeTroops() * share;
    const attacking = new Set(
      this.player.outgoingAttacks().map((a) => a.target()),
    );
    for (const enemy of borderingEnemies) {
      if (enemy.troops() > maxTargetTroops) return false;
      if (
        enemy.type() === PlayerType.Bot ||
        attacking.has(enemy) ||
        !this.bordersByLand(enemy) ||
        !this.shouldAttack(enemy)
      ) {
        continue;
      }
      return this.sendLandAttack(enemy, () => maxTargetTroops * CRUSH_STACK);
    }
    return false;
  }

  /** Team games: takes a bordering enemy still idle on its spawn past the grace, if it can: its land falls whole with its first tile (INSTANT_CONQUEST_TILES). */
  strikeIdleSpawn(): boolean {
    const { difficulty, gameMode } = this.game.config().gameConfig();
    const grace = IDLE_SPAWN_GRACE_SECONDS[difficulty];
    if (grace === undefined || gameMode !== GameMode.Team) return false;
    const elapsed = this.game.elapsedGameSeconds();
    if (elapsed < grace || elapsed > IDLE_SPAWN_WATCH_SECONDS) return false;
    for (const target of this.game.players()) {
      if (
        target === this.player ||
        target.type() === PlayerType.Bot ||
        target.numTilesOwned() >= INSTANT_CONQUEST_TILES ||
        this.player.isPeacefulWith(target) ||
        // Expanding into free land, or attacking us, which our attack would only cancel out
        target
          .outgoingAttacks()
          .some((a) => !a.target().isPlayer() || a.target() === this.player) ||
        this.player.outgoingAttacks().some((a) => a.target() === target) ||
        !target.sharesBorderWith(this.player)
      ) {
        continue;
      }
      return this.strikeWeakSpot(target, this.homeTroops() / 2);
    }
    return false;
  }

  // Whether our army can walk at target: a beach we took overseas borders it, but the army stays home
  private bordersByLand(target: Player): boolean {
    return (
      (this.landNeighbors?.has(target) ??
        this.player.sharesBorderWith(target)) &&
      !this.armyIsOverseas(target)
    );
  }

  protected override armyIsOverseas(target: Player): boolean {
    const front = this.frontOnFoot(target);
    return front !== null && front.troops < this.boatLoad();
  }

  /**
   * The sampled stretches of our border with `target` that most of our army
   * can walk to (by index in the contact), and how many troops that is. Null
   * when it stands nowhere in particular (tribes, no army field).
   */
  private frontOnFoot(
    target: Player | TerraNullius,
  ): { contact: Contact; stretches: number[]; troops: number } | null {
    const field = armyField(this.game);
    if (
      field === null ||
      !target.isPlayer() ||
      target.type() === PlayerType.Bot
    ) {
      return null;
    }
    const contact = this.sharedBorders().get(target);
    if (contact === undefined) return null;
    const land = this.landmasses ?? field.landmasses(this.player);
    if (this.boatRoutes !== null) this.landmasses = land;
    let stretches: number[] = [];
    let most = -1;
    contact.ours.forEach((tile, i) => {
      const k = land.of(tile);
      const troops = k === undefined ? 0 : (land.troops.get(k) ?? 0);
      if (troops > most) {
        most = troops;
        stretches = [];
      }
      if (troops === most) stretches.push(i);
    });
    return { contact, stretches, troops: most };
  }

  /**
   * Where we strike `target`, and the troops that can walk there: near `near`
   * if given, else where our attack on it runs already, else where the
   * fewest hold it for the time its ground takes.
   */
  private strikePlace(
    target: Player | TerraNullius,
    near?: TileRef,
  ): { ours: TileRef; theirs: TileRef; troops: number } | null {
    const front = this.frontOnFoot(target);
    const field = armyField(this.game);
    if (front === null || field === null || !target.isPlayer()) return null;
    const { contact, troops } = front;
    const open = front.stretches.filter((i) => this.isOpen(contact, i));
    const stretches = open.length > 0 ? open : front.stretches;
    const at = near ?? this.runningFront(target);
    const ships = this.ships(target);
    const cost = (i: number) =>
      at !== null
        ? this.game.euclideanDistSquared(contact.ours[i], at)
        : heldAt(this.game, field, target, contact.samples[i], ships) *
          placeSlowness(this.game, contact.samples[i]);
    // Spread along the border: for a single one, half-way
    const compared =
      at !== null
        ? stretches.length
        : Math.min(
            stretches.length,
            PLACES_COMPARED[this.game.config().gameConfig().difficulty],
          );
    let best = -1;
    let least = Infinity;
    let off = Infinity;
    for (let k = 0; k < compared; k++) {
      const i =
        stretches[Math.floor(((k + 0.5) * stretches.length) / compared)];
      const c = compared === 1 ? 0 : cost(i);
      // Of two as weak, the one nearer the middle of the border.
      const away = Math.abs(2 * k + 1 - compared);
      if (best < 0 || c < least || (c === least && away < off)) {
        least = c;
        off = away;
        best = i;
      }
    }
    if (best < 0) return null;
    return { ours: contact.ours[best], theirs: contact.samples[best], troops };
  }

  /** Whether our attack on `target` does without more: on its way, or going well. */
  private isWinning(target: Player): boolean {
    return this.player.outgoingAttacks().some((attack) => {
      if (attack.target() !== target) return false;
      const col = this.columnOf(attack);
      return col !== null && (!allThere(col) || col.strong >= STUCK_ODDS[1]);
    });
  }

  /** Where our attack on `target` fights, if one does. */
  private runningFront(target: Player): TileRef | null {
    for (const attack of this.player.outgoingAttacks()) {
      if (attack.target() !== target || attack.retreating()) continue;
      const col = this.columnOf(attack);
      if (col !== null && !col.gone) return col.front;
    }
    return null;
  }

  /**
   * The fewest it takes to be ATTACK_ODDS against one at `tile` of target's
   * (less against prey, see preyBoldness), those we have there included:
   * one of ATTACK_SHARES of our troops at home, `most` at the most. 0: even
   * that isn't enough.
   */
  private enoughFor(target: Player, tile: TileRef, most: number): number {
    const field = armyField(this.game);
    if (field === null) return most;
    const held = heldAt(this.game, field, target, tile, this.ships(target));
    const need = ATTACK_ODDS / preyBoldness(this.game, target);
    const there = this.sentAt(target);
    const home = this.homeTroops();
    for (const share of ATTACK_SHARES) {
      const troops = Math.min(home * share, most);
      const ratio = contactRatio(
        atOnePlace(this.player, there + troops),
        1,
        held,
      );
      if (ratio >= need) return troops;
    }
    return 0;
  }

  /** Attacks `target` where it is weakest, or near `near`, with `most` troops at the most. */
  private strikeWeakSpot(
    target: Player,
    most: number,
    near?: TileRef,
  ): boolean {
    const place = this.strikePlace(target, near);
    if (place === null || this.isFrontShut(target)) return false;
    const troops = this.enoughFor(
      target,
      place.theirs,
      Math.min(most, place.troops),
    );
    return super.sendLandAttack(target, () => troops, target, place.ours);
  }

  // An attack on a country takes the troops that can walk to it, no others: as many as
  // sendTroops says, else as few as it takes there (enoughFor)
  protected override sendLandAttack(
    target: Player | TerraNullius,
    sendTroops?: (reserveTroops: number) => number,
    opponent?: Player,
    near?: TileRef,
  ): boolean {
    if (target.isPlayer() && this.isFrontShut(target)) return false;
    const place = this.strikePlace(target, near);
    if (place === null || !target.isPlayer()) {
      return super.sendLandAttack(target, sendTroops, opponent);
    }
    const { ours, theirs, troops } = place;
    return super.sendLandAttack(
      target,
      (reserve) =>
        sendTroops !== undefined
          ? Math.min(sendTroops(reserve), troops)
          : this.enoughFor(
              target,
              theirs,
              Math.min(this.homeTroops() - reserve, troops),
            ),
      opponent,
      ours,
    );
  }

  // By land, or by a boat that passes no hostile warship and isn't sailing too far
  private canReach(target: Player): boolean {
    if (this.bordersByLand(target)) return true;
    const route = this.boatRoute(target);
    return (
      route !== null &&
      route.blocker === null &&
      route.length <= this.maxBoatRoute()
    );
  }

  // Tiles a boat sails from launch to the shore at target, and the hostile warship that sinks it.
  // A warship fires once the boat comes in range; the shell covers 3 tiles a tick (the boat 1),
  // so a boat landing before the shell can catch it is safe.
  // Easy doesn't look, Medium checks both shores, Hard & Impossible pathfind.
  protected override sail(
    launch: TileRef,
    target: TileRef,
    warships: Unit[] = this.hostileWarships(),
  ): BoatCrossing {
    const landing =
      targetTransportTile(this.game, this.player, target) ?? target;
    const direct = this.game.manhattanDist(launch, landing);
    const { difficulty } = this.game.config().gameConfig();
    if (difficulty === Difficulty.Easy) {
      return { length: direct, blocker: null };
    }

    const path =
      difficulty === Difficulty.Medium || direct <= 20
        ? null
        : PathFinding.Water(this.game).findPath(launch, landing);
    const length = path?.length ?? direct;
    return {
      length,
      bad: isBadCrossing(this.game, path ?? [launch, landing]),
      blocker: this.blockerOn(
        path ?? [launch, landing],
        length,
        path !== null,
        warships,
      ),
    };
  }

  // The hostile warship that sinks a boat sailing route, length tiles long
  private blockerOn(
    route: TileRef[],
    length: number,
    pathed: boolean,
    warships: Unit[],
  ): Unit | null {
    // Without a path, assume the warship can fire as soon as we launch
    const sailed = (i: number) => (pathed ? i : 0);

    const range = this.dangerRange();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const t of route) {
      minX = Math.min(minX, this.game.x(t));
      maxX = Math.max(maxX, this.game.x(t));
      minY = Math.min(minY, this.game.y(t));
      maxY = Math.max(maxY, this.game.y(t));
    }
    for (const w of warships) {
      const wx = this.game.x(w.tile());
      const wy = this.game.y(w.tile());
      if (
        wx < minX - range ||
        wx > maxX + range ||
        wy < minY - range ||
        wy > maxY + range
      ) {
        continue;
      }
      for (let i = 0; i < route.length; i++) {
        if (
          this.game.euclideanDistSquared(w.tile(), route[i]) >
          range * range
        ) {
          continue;
        }
        // Shell and boat close in by at most 4 tiles a tick; 10 tiles spare for its reaction
        const ticksLeft = length - sailed(i);
        if (4 * ticksLeft >= this.game.manhattanDist(w.tile(), route[i]) - 10) {
          return w;
        }
        break;
      }
    }
    return null;
  }

  // Medium sails the straight line from launch to landing, so a blocked launch is cheap to
  // spot. A nation blockaded in port checked each of its shores by pathfinding, for every
  // overseas enemy on every attack decision. Hard & Impossible pathfind the crossing, and
  // clear what blocks it, so they look for the launch.
  protected override everyLaunchBlocked(
    landing: TileRef,
    warships: Unit[],
  ): boolean {
    if (
      warships.length === 0 ||
      this.game.config().gameConfig().difficulty !== Difficulty.Medium
    ) {
      return false;
    }
    const dst = targetTransportTile(this.game, this.player, landing);
    if (dst === null) return false;
    if (this.game.getWaterComponent(dst) === null) return false;
    // Only the ships near enough to our land or the landing can block a route
    const { min, max } = borderBoundingBox(this.game, this.player);
    const range = this.dangerRange();
    const dx = this.game.x(dst);
    const dy = this.game.y(dst);
    const near = warships.filter((w) => {
      const x = this.game.x(w.tile());
      const y = this.game.y(w.tile());
      return (
        x >= Math.min(min.x, dx) - range &&
        x <= Math.max(max.x, dx) + range &&
        y >= Math.min(min.y, dy) - range &&
        y <= Math.max(max.y, dy) + range
      );
    });
    // The shores closestShoreByWater launches from
    for (const t of shoresTowards(this.game, this.player, dst)) {
      const direct = this.game.manhattanDist(t, dst);
      if (this.blockerOn([t, dst], direct, false, near) === null) {
        return false;
      }
    }
    return true;
  }

  // Hard & Impossible don't sail further than this to attack someone
  private maxBoatRoute(): number {
    const { difficulty } = this.game.config().gameConfig();
    switch (difficulty) {
      case Difficulty.Easy:
      case Difficulty.Medium:
        return Infinity;
      case Difficulty.Hard:
        return 300;
      case Difficulty.Impossible:
        return 500;
      default:
        assertNever(difficulty);
    }
  }

  // Enemies across the water (not bordering us) whose main territory is within boat range
  // of ours; whether a boat really gets there is left to canReach
  private overseasTargets(borderingEnemies: Player[]): Player[] {
    if (mainlandBoatsOut(this.game, this.player)) {
      return [];
    }
    const range = this.maxBoatRoute();
    const ours = this.player.largestClusterBoundingBox;
    return this.game
      .players()
      .filter(
        (p) =>
          p !== this.player &&
          p.type() !== PlayerType.Bot &&
          !this.player.isPeacefulWith(p) &&
          !borderingEnemies.includes(p) &&
          (!this.isFFA() || p.troops() < this.player.troops()) &&
          boxGap(ours, p.largestClusterBoundingBox) <= range,
      );
  }

  // Hard & Impossible send warships at whatever blocks the juiciest target they couldn't reach.
  // Without a land front any distance counts: the sea is the only way to attack.
  private clearBlockedLane(
    routes: Map<Player, BoatRoute | null>,
    landFront: boolean,
  ): void {
    const { difficulty } = this.game.config().gameConfig();
    if (
      difficulty !== Difficulty.Hard &&
      difficulty !== Difficulty.Impossible
    ) {
      return;
    }
    const maxRoute = this.maxBoatRoute();
    const blocked = new Map<Player, Unit>();
    for (const [target, route] of routes) {
      if (
        route?.blocker &&
        (!landFront || route.length <= maxRoute) &&
        (!this.isFFA() || target.troops() < this.player.troops())
      ) {
        blocked.set(target, route.blocker);
      }
    }
    const target = findJuiciestTarget(this.game, [...blocked.keys()]);
    if (target !== null) {
      this.warshipBehavior.clearSeaLane(blocked.get(target)!);
    }
  }

  private calculateBotAttackTroops(target: Player, maxTroops: number): number {
    const { difficulty } = this.game.config().gameConfig();
    switch (difficulty) {
      case Difficulty.Easy:
        return maxTroops;
      case Difficulty.Medium: {
        let troops = target.troops() * 4;

        // Don't send more troops than maxTroops (Keep reserve)
        if (troops > maxTroops) {
          // If we haven't enough troops left to do a big enough bot attack, skip it
          if (maxTroops < target.troops() * 2) {
            troops = 0;
          } else {
            troops = maxTroops;
          }
        }
        return troops;
      }
      case Difficulty.Hard:
      case Difficulty.Impossible: {
        // Top up what already attacks the bot. Too few for that, but enough to win: all we can
        const needed = this.botAttackTroopsNeeded(target);
        const troops = needed - this.ourStackAgainst(target);
        if (troops <= maxTroops) return troops;
        return (needed * ATTACK_ODDS) / BOT_ODDS <= maxTroops ? maxTroops : 0;
      }
      default:
        assertNever(difficulty);
    }
  }

  // Three against one all along, down to the 100 tiles under which a bot collapses
  private botAttackTroopsNeeded(bot: Player): number {
    const tiles = Math.max(1, bot.numTilesOwned());
    const average = bot.troops() / tiles + MILITIA;
    const left = Math.max(0, tiles - 100);
    let stack = 0;
    let cost = 0;
    const lands = this.botGrounds(bot);
    for (const { weight, slowness } of lands) {
      const held = weight * average * Math.min(WINDOW_TILES, tiles);
      const garrison = garrisonOf(
        this.player.troops(),
        Math.max(1, this.player.numTilesOwned()),
        true,
      );
      stack += (held * BOT_ODDS) / atOnePlace(this.player, 1);
      cost += tileCost(held * BOT_ODDS, held, slowness, garrison);
    }
    return Math.max(stack, left * cost) / lands.length;
  }

  // What the bot's land makes of its defenders: Impossible reads it on a 6x6 grid,
  // Hard assumes highland
  private botGrounds(bot: Player): { weight: number; slowness: number }[] {
    const lands: { weight: number; slowness: number }[] = [];
    const box = bot.largestClusterBoundingBox;
    const { difficulty } = this.game.config().gameConfig();
    if (difficulty === Difficulty.Impossible && box) {
      const width = box.max.x - box.min.x + 1;
      const height = box.max.y - box.min.y + 1;
      for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 6; j++) {
          const tile = this.game.ref(
            box.min.x + Math.floor(((2 * i + 1) * width) / 12),
            box.min.y + Math.floor(((2 * j + 1) * height) / 12),
          );
          if (this.game.ownerID(tile) !== bot.smallID()) continue;
          lands.push({
            weight: placeWeight(this.game, tile, bot),
            slowness: placeSlowness(this.game, tile),
          });
        }
      }
    }
    if (lands.length === 0) lands.push({ weight: 1.25, slowness: 1.5 });
    return lands;
  }

  // Land attacks on the same target merge, so these troops join the next one we send,
  // while the target's attacks on us cancel out against it
  private ourStackAgainst(target: Player): number {
    let troops = 0;
    for (const attack of this.player.outgoingAttacks()) {
      if (attack.target() === target && attack.sourceTile() === null) {
        troops += attack.troops();
      }
    }
    for (const attack of this.player.incomingAttacks()) {
      if (attack.attacker() === target) troops -= attack.troops();
    }
    return troops;
  }

  private donateTroops(): boolean {
    // Only donate in team games
    if (this.game.config().gameConfig().gameMode !== GameMode.Team) {
      return false;
    }

    // Don't donate in public games (To balance HvN), except where teams start apart in their own spawn areas
    if (
      this.game.config().gameConfig().gameType === GameType.Public &&
      !startsInTeamSpawnArea(this.game, this.player)
    ) {
      return false;
    }

    // Check if donating troops is allowed
    if (this.game.config().donateTroops() === false) {
      return false;
    }

    // Skip donating based on difficulty
    const { difficulty } = this.game.config().gameConfig();
    switch (difficulty) {
      case Difficulty.Easy:
        // Easy nations don't donate
        return false;
      case Difficulty.Medium:
        // Medium nations donate 25% of the time
        if (!this.random.chance(4)) {
          return false;
        }
        break;
      case Difficulty.Hard:
        // Hard nations donate 50% of the time
        if (!this.random.chance(2)) {
          return false;
        }
        break;
      case Difficulty.Impossible:
        // Impossible nations always try to donate
        break;
      default:
        assertNever(difficulty);
    }

    // Find teammates who are currently in combat
    const teammates = this.game
      .players()
      .filter((p) => this.player.isOnSameTeam(p))
      .filter(
        (p) => p.incomingAttacks().length > 0 || p.outgoingAttacks().length > 0,
      );

    if (teammates.length === 0) {
      return false;
    }

    // Find teammate with lowest troop percentage (troops / maxTroops)
    const teammatesWithTroopPercentage = teammates
      .map((teammate) => {
        const config = this.game.config();
        const maxTroops = config.maxTroops(teammate);
        const held = config.heldTroops(teammate);
        const troopPercentage = held / Math.max(maxTroops, 1);
        return { teammate, troopPercentage };
      })
      .sort((a, b) => a.troopPercentage - b.troopPercentage);

    // Try to donate to teammates in order of lowest troop percentage
    let selectedTeammate: Player | null = null;
    for (const entry of teammatesWithTroopPercentage) {
      if (this.player.canDonateTroops(entry.teammate)) {
        selectedTeammate = entry.teammate;
        break;
      }
    }

    if (selectedTeammate === null) {
      return false;
    }

    // Donate a portion of our troops (keeping reserve)
    const maxTroops = this.game.config().maxTroops(this.player);
    const troopsToKeep = maxTroops * this.reserveRatio;
    const availableTroops = this.homeTroops() - troopsToKeep;

    if (availableTroops < 1) {
      return false;
    }

    this.send(
      new DonateTroopsExecution(
        this.player,
        selectedTeammate.id(),
        availableTroops,
      ),
      availableTroops,
    );

    return true;
  }
}
