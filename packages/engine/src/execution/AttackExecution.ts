import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  MessageType,
  PlayerID,
  PlayerType,
  Relation,
  TerrainType,
  TerraNullius,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { FRONTS_MOST, STALL_SECONDS } from "@sovnation/engine-lib/game/Balance";
import {
  frontSegment,
  nearestSharedBorderTile,
} from "@sovnation/engine-lib/game/Front";
import { ClosedBy } from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  SnapshotError,
  zFinite,
  zInt,
  zPlayerRef,
  zRandom,
  zRef,
  zTile,
  zTiles,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { assertNever } from "@sovnation/engine-lib/Util";
import { z } from "zod";
import type { Column, Plan } from "../game/ArmyColumns";
import {
  ArmyField,
  armyField,
  type FieldOrder,
  returnTroopsAt,
} from "../game/ArmyField";
import { attackLogicInput } from "../game/AttackInput";
import {
  type BattleSave,
  FrontBattle,
  PUSH_BACK_TICKS,
} from "../game/FrontBattle";
import { Attack, Execution, Game, Player } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { ArmyFieldExecution } from "./ArmyFieldExecution";
import { FlatBinaryHeap } from "./utils/FlatBinaryHeap"; // adjust path if needed

/** A player under this many tiles falls whole to the first tile an attack takes from it */
export const INSTANT_CONQUEST_TILES = 100;

/** How far (in tiles) a front press may land from an attack's front line and
 * still reinforce it rather than open a new front. */
const FRONT_MERGE_DISTANCE = 12;

/** How far (tiles) from an attack's front the ground that stopped it lies. */
const CLOSED_FRONT_REACH = 30;
/** The end of the message about it, under events_display. */
const CLOSED_KEYS: Readonly<Record<ClosedBy, string>> = {
  [ClosedBy.Flood]: "events_display.attack_closed_flood",
  [ClosedBy.Sandstorm]: "events_display.attack_closed_sandstorm",
  [ClosedBy.Fire]: "events_display.attack_closed_fire",
};

/** An attack whose line has not moved for so long, with nobody on the way. */
const STALL_TICKS = STALL_SECONDS * 10;
/** Cut off on the way: told from this share of the attack on. */
const CUT_OFF_SHARE = 0.05;
/** Fewer than this share of an attack on the way: they are all there. */
const STRAGGLERS = 0.05;
/** A landing that got nowhere for so long can lose its beach. */
const BEACH_TICKS = 50;

/** How often the troops of an attack that crosses the ice are told (2 s). */
const CROSSING_NEWS_TICKS = 20;

export class AttackExecution implements Execution {
  private active: boolean = true;
  private toConquer = new FlatBinaryHeap();

  private random = new PseudoRandom(123);

  private target: Player | TerraNullius;

  private mg: Game;
  // Direct GameMap reference to skip the Game delegation hop in hot loops.
  private map: GameMap;

  private attack: Attack | null = null;

  // Cached smallIDs for integer owner comparisons in hot loops.
  private ownerSmallID: number;
  private targetSmallID: number;
  // Reusable neighbor buffers to avoid closures/allocation in hot loops.
  private nbuf: TileRef[] = [0, 0, 0, 0];
  private nbuf2: TileRef[] = [0, 0, 0, 0];
  /** The last tile taken: survivors stand there when the attack ends. */
  private lastTile: TileRef | null = null;
  /** Against a country or a tribe: the places where it is fought. */
  private battle: FrontBattle | null = null;
  /** The same in a restored game, until its first tick. */
  private battleSaved: BattleSave | null = null;
  /** Over: until this tick what it took can still be taken back (0: no). */
  private afterUntil = 0;
  /** The banks it goes over the ice between, for the screens to show. */
  private crossing: readonly [from: TileRef, to: TileRef] | null = null;

  constructor(
    private startTroops: number | null = null,
    private _owner: Player,
    private _targetID: PlayerID | null,
    private sourceTile: TileRef | null = null,
    private removeTroops: boolean = true,
    private frontTile: TileRef | null = null,
    /**
     * An AI's attack along the whole border: where its army strikes. Its
     * border may also touch a beach overseas, where no army walks.
     */
    private musterTile: TileRef | null = null,
    /** Let go by G: the order of the crowd that attacks (ArmyPull). */
    private crowd: number | null = null,
  ) {}

  public targetID(): PlayerID | null {
    return this._targetID;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  init(mg: Game, ticks: number) {
    if (!this.active) {
      return;
    }
    this.mg = mg;
    this.map = mg.map();

    if (this._targetID !== null && !mg.hasPlayer(this._targetID)) {
      console.warn(`target ${this._targetID} not found`);
      this.active = false;
      return;
    }

    this.target =
      this._targetID === this.mg.terraNullius().id()
        ? mg.terraNullius()
        : mg.player(this._targetID);
    this.ownerSmallID = this._owner.smallID();
    this.targetSmallID = this.target.smallID();

    if (this._owner === this.target) {
      console.error(`Player ${this._owner} cannot attack itself`);
      this.active = false;
      return;
    }

    // ALLIANCE CHECK — block attacks on friendly (ally or same team)
    if (this.target.isPlayer()) {
      const targetPlayer = this.target as Player;
      if (this._owner.isFriendly(targetPlayer)) {
        console.warn(
          `${this._owner.displayName()} cannot attack ${targetPlayer.displayName()} because they are friendly (allied or same team)`,
        );
        this.active = false;
        return;
      }
    }

    // SovNation: before the embargo below, like every refusal. An attack that
    // doesn't leave must not cut the trade between the two.
    if (this.target.isPlayer() && !this._owner.canAttackPlayer(this.target)) {
      this.active = false;
      return;
    }

    this.startTroops ??= this.mg
      .config()
      .attackAmount(this._owner, this.target);
    // The shared border nearest the press, looked up once (seedFront too).
    const sharedStart =
      this.sourceTile === null && this.frontTile !== null
        ? nearestSharedBorderTile(
            this.map,
            this.ownerSmallID,
            this.targetSmallID,
            this.frontTile,
          )
        : null;
    const foe = this.target.isPlayer() ? (this.target as Player) : null;
    let field = armyField(this.mg);
    if (field === null) {
      field = new ArmyField(this.mg);
      this.mg.addExecution(new ArmyFieldExecution());
    }
    const { columns } = field;
    const front =
      this.sourceTile ??
      sharedStart ??
      (this.frontTile !== null
        ? this.nearestOwnBorderTile(this.frontTile)
        : null) ??
      this.musterPoint() ??
      this.nearestOwnBorderTile();
    if (front === null) {
      this.tellClosedGround();
      this.giveUp();
      return;
    }
    this.lastTile = front;
    // From our side of the border, where it was clicked: those of the guard
    // nearest there who can walk to it.
    const plan =
      this.removeTroops && this.sourceTile === null
        ? this.reserve(field, front, foe)
        : null;
    if (plan !== null) {
      this.startTroops = plan.total;
      if (plan.joins !== null) {
        // The same front: they strengthen the attack that runs there.
        columns.send(this._owner, plan, plan.joins.attack);
        this.active = false;
      }
    } else if (this.removeTroops) {
      if (this.sourceTile === null) {
        this.active = false;
        return;
      }
      // Take the amount that was actually deducted, not the amount asked for:
      // removeTroops() floors.
      this.startTroops = this._owner.removeTroops(
        Math.min(this._owner.troops(), this.startTroops),
      );
    }
    if (this.target && this.target.isPlayer()) {
      const targetPlayer = this.target as Player;
      if (
        targetPlayer.type() !== PlayerType.Bot &&
        this._owner.type() !== PlayerType.Bot
      ) {
        // Don't let bots embargo since they can't trade anyway.
        targetPlayer.addEmbargo(this._owner, true);
        this.rejectIncomingAllianceRequests(targetPlayer);
      }
    }

    if (this.active) {
      this.attack = this._owner.createAttack(
        this.target,
        this.startTroops,
        this.sourceTile,
        new Set<TileRef>(),
        this.sourceTile === null ? this.frontTile : null,
      );
      const column =
        plan !== null
          ? columns.send(this._owner, plan, this.attack.id())
          : columns.land(
              this._owner,
              this.targetSmallID,
              front,
              this.startTroops,
              this.attack.id(),
              true,
            );
      if (column === null) {
        this.tellClosedGround();
        this.retreat();
        return;
      }
      if (foe !== null) {
        this.battle = this.newBattle(field);
        this.battle.moved = ticks;
        this.battle.gather(this.attack, column, ticks);
        if (this.battle.shut()) {
          this.tellClosedGround();
          this.retreat();
          return;
        }
        if (plan !== null) this.warn(foe, front);
        foe.stirLand();
      } else {
        if (this.sourceTile !== null) this.addNeighbors(this.sourceTile);
        else if (this.frontTile !== null) this.seedFront(sharedStart);
        else this.refreshToConquer();
        this.mergeOnFreeLand(column);
        // Nothing next to the owner to conquer: the attack doesn't happen.
        // Held until the next tick, the troops would sit out the regen step
        // and come back free, so one such attack per tick kept regen at its
        // peak rate and refunded past maxTroops.
        if (this.toConquer.size() === 0) {
          this.tellClosedGround();
          this.retreat();
          return;
        }
      }
    }

    // Record stats
    this.mg.stats().attack(this._owner, this.target, this.startTroops);

    // Only now is it known how large the attack the defender actually faces
    // is: a big assault is built by clicking repeatedly, and each click's
    // execution absorbs the earlier ones above. Recorded before the loops it
    // would measure one click, and would count an attack that cancelled out
    // and never landed.
    const all =
      this.attack?.troops() ?? plan?.joins?.total() ?? this.startTroops;
    this.mg.stats().attackMaxIncoming(this.target, all);

    if (!this.target.isPlayer()) return;
    const difficulty = this.mg.config().gameConfig().difficulty;
    // Hitting back at whoever just attacked us doesn't anger them, except on Easy
    if (
      difficulty !== Difficulty.Easy &&
      this._owner.relation(this.target) === Relation.Hostile
    ) {
      return;
    }
    let relationChange: number;
    switch (difficulty) {
      case Difficulty.Easy:
        relationChange = -60;
        break;
      case Difficulty.Medium:
        relationChange = -70;
        break;
      case Difficulty.Hard:
        relationChange = -80;
        break;
      case Difficulty.Impossible:
        relationChange = -100;
        break;
      default:
        assertNever(difficulty);
    }
    this.target.updateRelation(this._owner, relationChange);
  }

  /** Whom this attack takes with it, and to which front. Null: nobody. */
  private reserve(
    field: ArmyField,
    front: TileRef,
    foe: Player | null,
  ): Plan | null {
    const p = this._owner;
    const f = field.field(p);
    field.settle(p, f);
    let crowd: FieldOrder | null = null;
    if (this.crowd !== null) {
      crowd = f.orders.find((o) => o.id === this.crowd) ?? null;
      if (crowd === null) return null;
    }
    const plan = field.columns.plan(
      p,
      this.targetSmallID,
      front,
      Math.floor(Math.min(p.troops(), this.startTroops!)),
      foe === null,
      crowd,
    );
    const say = (key: string, params?: Record<string, number>) => {
      const type = MessageType.ATTACK_FAILED;
      if (p.type() !== PlayerType.Human) return;
      this.mg.displayMessage(key, type, p.id(), undefined, params);
    };
    if (plan === null || plan.total < 1) {
      if (foe !== null) say("events_display.attack_no_troops_here");
      return null;
    }
    if (
      foe !== null &&
      foe.type() !== PlayerType.Bot &&
      plan.joins === null &&
      field.columns.full(p)
    ) {
      say("events_display.attack_too_many_fronts", { fronts: FRONTS_MOST });
      return null;
    }
    return plan;
  }

  /** The player sees the blow coming, and where. */
  private warn(foe: Player, front: TileRef): void {
    if (
      foe.type() !== PlayerType.Human ||
      this._owner.type() !== PlayerType.Nation
    ) {
      return;
    }
    this.mg.displayMessage(
      "events_display.army_massing",
      MessageType.UNDER_ATTACK,
      foe.id(),
      undefined,
      { name: this._owner.displayName() },
      undefined,
      this._owner.id(),
      front,
    );
  }

  private newBattle(field: ArmyField): FrontBattle {
    return new FrontBattle(
      this.mg,
      field,
      this._owner,
      this.target as Player,
      this.random,
      {
        isShut: (tile) => this.isShut(tile),
        took: (tile, over) => {
          if (over !== undefined) this.showCrossing(over, tile);
          this.lastTile = tile;
          this.handleDeadDefender();
        },
      },
    );
  }

  /** On free land, attacks on the same front are one. */
  private mergeOnFreeLand(column: Column): void {
    const field = armyField(this.mg)!;
    for (const outgoing of [...this._owner.outgoingAttacks()]) {
      if (
        outgoing === this.attack ||
        outgoing.target() !== this.target ||
        outgoing.retreating() ||
        // Boat attacks (sourceTile is not null) are not combined.
        this.sourceTile !== null ||
        !this.sameFront(outgoing)
      ) {
        continue;
      }
      const other = outgoing.column();
      if (other !== null) field.columns.merge(this._owner, other, column);
      outgoing.delete();
    }
  }

  /** It never started: whoever came for it (a landing) stays there. */
  private giveUp(): void {
    this.active = false;
    if (this.removeTroops || this.sourceTile === null) return;
    returnTroopsAt(
      this.mg,
      this._owner,
      this.sourceTile,
      this.startTroops ?? 0,
    );
  }

  /**
   * Whether `other` fights on the same front as this attack: both along the
   * whole border, or both single-front attacks whose fronts touch (the new
   * front tile lies near the other attack's current front line).
   */
  private sameFront(other: Attack): boolean {
    const mine = this.attack?.frontTile() ?? null;
    const theirs = other.frontTile();
    if (mine === null || theirs === null) return mine === theirs;
    const mx = this.map.x(mine);
    const my = this.map.y(mine);
    const near = (t: TileRef) =>
      Math.abs(this.map.x(t) - mx) + Math.abs(this.map.y(t) - my) <=
      FRONT_MERGE_DISTANCE;
    if (near(theirs)) return true;
    for (const t of other.borderTiles()) {
      if (near(t)) return true;
    }
    return false;
  }

  /**
   * Single-front attack: queue only the target tiles along the segment of
   * the shared border from `start`, the shared-border tile nearest the
   * press (null: none within reach). The segment
   * ends where the border does: at the sea or at a third country. It then
   * advances from the tiles it conquers, never elsewhere.
   */
  private seedFront(start: TileRef | null) {
    const segment =
      start === null
        ? []
        : frontSegment(
            this.map,
            this.ownerSmallID,
            this.targetSmallID,
            start,
            !this.target.isPlayer(),
          );
    if (segment.length === 0) {
      // Pressed far from any shared border: attack along all of it.
      this.refreshToConquer();
      return;
    }
    for (const t of segment) this.addNeighbors(t);
  }

  /** The shared border nearest where this attack is to gather, if it was told where. */
  private musterPoint(): TileRef | null {
    if (this.musterTile === null) return null;
    return nearestSharedBorderTile(
      this.map,
      this.ownerSmallID,
      this.targetSmallID,
      this.musterTile,
    );
  }

  /**
   * An own border tile that touches the target, by land or across a bridge:
   * the nearest to `near`, or the first when nowhere was pointed at.
   */
  private nearestOwnBorderTile(near: TileRef | null = null): TileRef | null {
    let best: TileRef | null = null;
    let least = Infinity;
    for (const t of this._owner.borderTiles()) {
      const d = near === null ? 0 : this.map.euclideanDistSquared(t, near);
      if (d >= least || !this.touchesTarget(t)) continue;
      if (near === null) return t;
      best = t;
      least = d;
    }
    return best;
  }

  private touchesTarget(t: TileRef): boolean {
    const n = this.map.neighbors4(t, this.nbuf);
    for (let i = 0; i < n; i++) {
      const to = this.nbuf[i];
      if (this.map.ownerID(to) === this.targetSmallID && this.map.isLand(to)) {
        return true;
      }
    }
    for (const far of this.map.frontsAcross(t)) {
      if (this.map.ownerID(far) === this.targetSmallID) return true;
    }
    return false;
  }

  private refreshToConquer() {
    if (this.attack === null) {
      throw new Error("Attack not initialized");
    }

    this.toConquer.clear();
    this.attack.clearBorder();
    // forEach over the dense storage — the values() generator showed up in long-game profiles
    this._owner.borderTiles().forEach((tile) => this.addNeighbors(tile));
  }

  /** It is over: those left stay where they stand, as guards. */
  private retreat() {
    if (this.attack === null) {
      throw new Error("Attack not initialized");
    }
    const { attack } = this;
    const column = attack.column();
    let survivors = attack.troops();
    if (this.removeTroops === false && this.sourceTile === null) {
      // Those it was given at the start were never the owner's.
      survivors = Math.max(0, survivors - (this.startTroops ?? 0));
      attack.setTroops(survivors);
    }
    if (column !== null) armyField(this.mg)!.columns.stop(this._owner, column);
    else {
      const at = this.lastTile ?? this.sourceTile ?? this.frontTile;
      returnTroopsAt(this.mg, this._owner, at, survivors);
    }
    // Not all retreats are canceled attacks
    if (attack.retreated()) {
      this.mg.stats().attackCancel(this._owner, this.target, survivors);
    }
    this.end();
  }

  /** The attack is no more. What it took can be taken back for a while. */
  private end(): void {
    this.attack!.delete();
    if (this.battle === null || this.battle.won.size === 0) {
      this.active = false;
    } else {
      this.battle.over();
      this.afterUntil = this.mg.ticks() + PUSH_BACK_TICKS;
    }
  }

  tick(ticks: number) {
    if (this.attack === null) throw new Error("Attack not initialized");
    if (this.battleSaved !== null) {
      this.battle = this.newBattle(armyField(this.mg)!);
      this.battle.fromState(this.battleSaved);
      this.battleSaved = null;
    }
    if (this.afterUntil > 0) {
      this.pushBack(ticks);
      return;
    }
    if (this.goesOn()) {
      if (this.target.isPlayer()) this.fight(ticks);
      else this.expand();
    }
    if (this.crossing !== null) this.followCrossing(ticks);
  }

  /** It takes its first land beyond the ice: shown until it no longer goes
   *  that way. */
  private showCrossing(from: TileRef, to: TileRef): void {
    if (this.crossing !== null) return;
    if (this.mg.footWays()?.across(from).includes(to) !== true) return;
    this.crossing = [from, to];
    this.tellCrossing(true);
  }

  private followCrossing(ticks: number): void {
    const [from, to] = this.crossing!;
    const open =
      this.active &&
      this.attack!.isActive() &&
      this.map.crossings(from).includes(to);
    if (open && ticks % CROSSING_NEWS_TICKS !== 0) return;
    this.tellCrossing(open);
    if (!open) this.crossing = null;
  }

  private tellCrossing(open: boolean): void {
    const [from, to] = this.crossing!;
    const attack = this.attack!;
    let broke = false;
    if (!open) {
      const step = this.map.y(from) === this.map.y(to) ? 1 : this.map.width();
      const last = Math.max(from, to);
      for (let t = Math.min(from, to) + step; t < last; t += step) {
        broke ||= this.mg.isBrokenIce(t);
      }
    }
    this.mg.addUpdate({
      type: GameUpdateType.IceCrossing,
      attack: attack.id(),
      owner: this.ownerSmallID,
      from,
      to,
      troops: Math.floor(attack.troops()),
      open,
      broke,
    });
  }

  /** False when it is over, called off, or waits. */
  private goesOn(): boolean {
    const attack = this.attack!;
    // Must come first: another attack's init can absorb this one on the tick
    // its retreat completes, and refunding troops that were already handed
    // over duplicates them.
    if (!attack.isActive()) {
      this.active = false;
      return false;
    }
    const foe = this.target.isPlayer() ? (this.target as Player) : null;
    // An alliance or a peace was made after the attack started.
    const peace = foe !== null && this._owner.isPeacefulWith(foe);
    if (attack.retreated() || peace) {
      if (peace) {
        this.tellEnd("events_display.attack_front_gone", attack.troops());
      }
      this.retreat();
      return false;
    }
    if (attack.retreating()) return false;
    if (attack.column() === null && !this.adopt()) {
      this.retreat();
      return false;
    }
    return true;
  }

  /** An attack of an older save gets its column, there where it fights. */
  private adopt(): boolean {
    const attack = this.attack!;
    let field = armyField(this.mg);
    if (field === null) {
      field = new ArmyField(this.mg);
      this.mg.addExecution(new ArmyFieldExecution());
    }
    let front = attack.frontTile() ?? this.lastTile ?? this.sourceTile;
    for (const t of attack.borderTiles()) {
      front = t;
      break;
    }
    front ??= this.nearestOwnBorderTile();
    if (front === null) return false;
    const column = field.columns.land(
      this._owner,
      this.targetSmallID,
      front,
      attack.troops(),
      attack.id(),
      false,
    );
    return column !== null;
  }

  // ---- against a country or a tribe: the law of the front ----------------

  private fight(ticks: number): void {
    const attack = this.attack!;
    const column = attack.column()!;
    if (this.battle === null) {
      this.battle = this.newBattle(armyField(this.mg)!);
      this.battle.moved = ticks;
    }
    const { battle } = this;
    battle.lost += column.trapped;
    column.trapped = 0;
    this.tellCutOff(column);
    if (battle.counts(ticks)) {
      battle.count(attack, column, ticks);
      this.reportLosses(battle.lost, battle.killed);
      battle.lost = battle.killed = 0;
      if (column.coming() > STRAGGLERS * column.total()) battle.moved = ticks;
    }
    if (column.total() < 1) {
      // They fell, or stay on the land they took.
      const key = battle.won.size > 0 ? "attack_spent" : "attack_crushed";
      this.tell(`events_display.${key}`, 0, column.dead);
      this.end();
      return;
    }
    if (battle.shut()) {
      this.tellClosedGround();
      this.retreat();
      return;
    }
    if (column.gone) {
      this.tellEnd("events_display.attack_front_gone", column.total());
      this.retreat();
      return;
    }
    battle.advance(attack);
    const still = ticks - battle.moved;
    if (this.sourceTile !== null && still === BEACH_TICKS) {
      battle.exposeBeach(this.sourceTile);
    }
    if (still < STALL_TICKS) return;
    this.tellEnd("events_display.attack_stopped", column.total(), column.dead);
    this.retreat();
  }

  /** The attack is over; the defender may still take his land back. */
  private pushBack(ticks: number): void {
    const battle = this.battle!;
    if (
      ticks >= this.afterUntil ||
      battle.won.size === 0 ||
      !this.target.isPlayer() ||
      !(this.target as Player).isAlive() ||
      !this._owner.isAlive() ||
      this._owner.isPeacefulWith(this.target as Player)
    ) {
      this.active = false;
      return;
    }
    if (battle.counts(ticks)) battle.count(this.attack!, null, ticks);
    battle.advance(this.attack!);
  }

  /** Tells the player how their attack ended. */
  private tellEnd(key: string, troops: number, dead = 0): void {
    if (troops >= 1) this.tell(key, troops, dead);
  }

  private tell(key: string, troops: number, dead: number): void {
    if (this._owner.type() !== PlayerType.Human) return;
    this.mg.displayMessage(
      key,
      MessageType.ATTACK_CANCELLED,
      this._owner.id(),
      undefined,
      { troops: renderTroops(troops), dead: renderTroops(dead) },
      undefined,
      undefined,
      this.lastTile ?? undefined,
    );
  }

  private tellCutOff(column: Column): void {
    if (column.cut < Math.max(1, CUT_OFF_SHARE * column.total())) return;
    this.tellEnd("events_display.attack_cut_off", column.cut);
    column.cut = 0;
  }

  // ---- on free land: as in OpenFront -------------------------------------

  private expand(): void {
    const attack = this.attack!;
    const column = attack.column()!;
    this.tellCutOff(column);
    if (column.trapped >= Math.max(1, CUT_OFF_SHARE * column.total())) {
      this.tell("events_display.troops_trapped", column.trapped, 0);
      column.trapped = 0;
    }
    const sent = column.atFront();
    if (sent < 1) {
      // Nobody there yet, or nobody left.
      if (column.total() < 1) this.end();
      else if (column.gone) this.retreat();
      return;
    }
    let troopCount = sent;
    const borderSize = attack.borderSize() + this.random.nextInt(0, 5);
    // Each tile consumes a fraction of the tick; conquer until it is spent.
    let tickBudget = 1;
    while (tickBudget > 0) {
      if (troopCount < 1) break;
      if (this.toConquer.size() === 0) {
        column.lose(sent - troopCount);
        this.tellClosedGround();
        this.refreshToConquer();
        this.retreat();
        return;
      }

      const tileToConquer = this.toConquer.dequeue();
      attack.removeBorderTile(tileToConquer);

      let onBorder = false;
      const numNeighbors = this.map.neighbors4(tileToConquer, this.nbuf);
      for (let i = 0; i < numNeighbors; i++) {
        if (this.map.ownerID(this.nbuf[i]) === this.ownerSmallID) {
          onBorder = true;
          break;
        }
      }
      // Over a bridge: the other bank is a neighbor for as long as it is open.
      const over = onBorder
        ? undefined
        : this.map
            .frontsAcross(tileToConquer)
            .find((near) => this.map.ownerID(near) === this.ownerSmallID);
      onBorder ||= over !== undefined;
      if (this.map.ownerID(tileToConquer) !== this.targetSmallID || !onBorder) {
        continue;
      }
      if (
        !this.map.isLand(tileToConquer) ||
        this.map.isImpassable(tileToConquer) ||
        this.isShut(tileToConquer)
      ) {
        continue;
      }
      this.addNeighbors(tileToConquer);
      const { attackerTroopLoss, tickFraction } = this.mg
        .config()
        .attackLogic(
          attackLogicInput(
            this.mg,
            this._owner,
            null,
            troopCount,
            tileToConquer,
            borderSize,
          ),
        );
      tickBudget -= tickFraction;
      troopCount -= attackerTroopLoss;
      this._owner.conquer(tileToConquer);
      if (over !== undefined) this.showCrossing(over, tileToConquer);
      this.lastTile = tileToConquer;
    }
    column.lose(sent - troopCount);
    if (column.total() < 1) this.end();
  }

  /** Tells the client what a blow cost both sides. */
  private reportLosses(lost: number, killed: number): void {
    if (!this.target.isPlayer() || (lost < 1 && killed < 1)) return;
    this.mg.addUpdate({
      type: GameUpdateType.Losses,
      attacker: this._owner.smallID(),
      defender: this.target.smallID(),
      lost: Math.round(lost),
      killed: Math.round(killed),
    });
  }

  private rejectIncomingAllianceRequests(target: Player) {
    const request = this._owner
      .incomingAllianceRequests()
      .find((ar) => ar.requestor() === target);
    if (request !== undefined) {
      request.reject();
    }
  }

  private addNeighbors(tile: TileRef) {
    if (this.attack === null) {
      throw new Error("Attack not initialized");
    }

    const numNeighbors = this.map.neighbors4(tile, this.nbuf);
    for (let i = 0; i < numNeighbors; i++) this.queueTile(this.nbuf[i]);
    // A bridge from here: the attack walks over it. `tile` may still be the
    // target's, about to be taken.
    for (const far of this.map.crossings(tile)) this.queueTile(far);
  }

  /** Whether a flood, a sandstorm or a fire keeps this attack off that land
   *  for now. Those who came by boat don't mind the water. */
  private isShut(tile: TileRef): boolean {
    const by = this.mg.closedGround(tile);
    return by !== null && (by !== ClosedBy.Flood || this.sourceTile === null);
  }

  /**
   * Nothing is left to take: tells whose attack it is when that is because
   * of closed ground, where this attack was or anywhere along the border for
   * one that had no front of its own.
   */
  private tellClosedGround(): void {
    if (this._owner.type() !== PlayerType.Human) return;
    const at = this.lastTile ?? this.sourceTile ?? this.frontTile;
    const near = (tile: TileRef) =>
      this.frontTile === null ||
      at === null ||
      this.map.manhattanDist(at, tile) <= CLOSED_FRONT_REACH;
    let shut: TileRef | null = null;
    const look = (tile: TileRef) => {
      if (this.map.ownerID(tile) !== this.targetSmallID) return;
      if (this.map.isLand(tile) && this.isShut(tile)) shut = tile;
    };
    this._owner.borderTiles().forEach((tile) => {
      if (shut !== null || !near(tile)) return;
      this.map.forEachNeighbor(tile, look);
      for (const far of this.map.crossings(tile)) look(far);
    });
    if (shut === null) return;
    const by = this.mg.closedGround(shut)!;
    this.mg.displayMessage(
      CLOSED_KEYS[by],
      MessageType.ATTACK_CANCELLED,
      this._owner.id(),
      undefined,
      undefined,
      undefined,
      undefined,
      shut,
    );
  }

  /** Queues `neighbor`, next to a tile of ours, if it is the target's land. */
  private queueTile(neighbor: TileRef) {
    if (
      this.map.isWater(neighbor) ||
      this.map.isImpassable(neighbor) ||
      this.map.ownerID(neighbor) !== this.targetSmallID ||
      this.isShut(neighbor)
    ) {
      return;
    }
    this.attack!.addBorderTile(neighbor);
    let numOwnedByMe = 0;
    const numInner = this.map.neighbors4(neighbor, this.nbuf2);
    for (let j = 0; j < numInner; j++) {
      if (this.map.ownerID(this.nbuf2[j]) === this.ownerSmallID) {
        numOwnedByMe++;
      }
    }

    let mag: number;
    switch (this.map.terrainType(neighbor)) {
      case TerrainType.Plains:
        mag = 1;
        break;
      case TerrainType.Highland:
        mag = 1.5;
        break;
      case TerrainType.Mountain:
        mag = 2;
        break;
      default:
        mag = 0;
        break;
    }

    const priority =
      (this.random.nextInt(0, 7) + 10) * (1 - numOwnedByMe * 0.5 + mag / 2) +
      this.mg.ticks();

    this.toConquer.enqueue(neighbor, priority);
  }

  private handleDeadDefender() {
    if (
      !(
        this.target.isPlayer() &&
        this.target.numTilesOwned() < INSTANT_CONQUEST_TILES
      )
    ) {
      return;
    }
    const target: Player = this.target;

    this.mg.conquerPlayer(this._owner, target);

    const MAX_PASSES = 100;
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let progressed = false;
      for (const tile of target.tiles()) {
        let borders = false;
        this.mg.forEachNeighbor(tile, (t) => {
          if (!borders && this.mg.owner(t) === this._owner) {
            borders = true;
          }
        });
        if (borders) {
          this._owner.conquer(tile);
          progressed = true;
        } else {
          let captured = false;
          this.mg.forEachNeighbor(tile, (neighbor) => {
            if (captured) return;
            const no = this.mg.owner(neighbor);
            if (no.isPlayer() && no !== target && !no.isFriendly(target)) {
              this.mg.player(no.id()).conquer(tile);
              captured = true;
            }
          });
          if (captured) progressed = true;
        }
      }
      if (!progressed) break;
    }
  }

  owner(): Player {
    return this._owner;
  }

  isActive(): boolean {
    return this.active;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return AttackExecutionSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      toConquer: this.toConquer.getState(),
      random: w.random(this.random),
      target: this.target === undefined ? null : w.owner(this.target),
      attack: this.attack === null ? null : w.attack(this.attack),
      startTroops: this.startTroops,
      owner: w.player(this._owner),
      targetID: this._targetID,
      sourceTile: this.sourceTile,
      removeTroops: this.removeTroops,
      frontTile: this.frontTile,
      lastTile: this.lastTile,
      musterTile: this.musterTile,
      crossing: this.crossing === null ? null : [...this.crossing],
      battle: this.battle?.toState() ?? this.battleSaved,
      afterUntil: this.afterUntil,
      crowd: this.crowd,
    });
  }

  restoreSnapshot(s: AttackExecutionState, r: SnapshotReader): void {
    // The heap starts at 1024 and doubles as it fills. A tile can be queued
    // once per conquered neighbour, so it stays within a few per map tile;
    // the stored capacity is allocated, so it must stay within that too.
    const heap = s.toConquer;
    const tiles = r.game.width() * r.game.height();
    if (
      heap.capacity < 1024 ||
      (heap.capacity & (heap.capacity - 1)) !== 0 ||
      heap.capacity > Math.max(1024, 8 * tiles) ||
      heap.tiles.length !== heap.pri.length ||
      heap.tiles.length > heap.capacity
    ) {
      throw new SnapshotError(`invalid attack queue of ${heap.capacity}`);
    }
    this.active = s.active;
    this.toConquer = FlatBinaryHeap.fromState(s.toConquer);
    this.random = r.random(s.random);
    if (s.initialized) {
      this.mg = r.game;
      this.map = r.game.map();
    }
    if (s.target !== null) {
      this.target = r.owner(s.target);
      // Set together with target in init(); small ids are the stored refs.
      this.ownerSmallID = s.owner;
      this.targetSmallID = s.target;
    }
    this.attack = s.attack === null ? null : r.attack(s.attack);
    // Scratch buffers, overwritten before every read.
    this.nbuf = [0, 0, 0, 0];
    this.nbuf2 = [0, 0, 0, 0];
    this.startTroops = s.startTroops;
    this._owner = r.player(s.owner);
    this._targetID = s.targetID;
    this.sourceTile = s.sourceTile;
    this.removeTroops = s.removeTroops;
    this.frontTile = s.frontTile ?? null;
    this.lastTile = s.lastTile ?? null;
    this.musterTile = s.musterTile ?? null;
    this.crossing = s.crossing ?? null;
    this.afterUntil = s.afterUntil ?? 0;
    this.crowd = s.crowd ?? null;
    this.battle = null;
    this.battleSaved = s.battle ?? null;
  }
}

const AttackExecutionStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  // Exact heap layout: ties between equal priorities dequeue by position.
  toConquer: z.object({
    pri: z.custom<Float32Array>(
      (v) => v instanceof Float32Array,
      "expected float32s",
    ),
    tiles: zTiles(),
    capacity: zInt(),
  }),
  random: zRandom(),
  /** Null until init() resolves the target. */
  target: zPlayerRef().nullable(),
  attack: zRef().nullable(),
  startTroops: zFinite().nullable(),
  owner: zPlayerRef(),
  targetID: z.string().nullable(),
  sourceTile: zTile().nullable(),
  removeTroops: z.boolean(),
  // Optional: snapshots from before single-front attacks have none.
  frontTile: zTile().nullable().optional(),
  // Optional: snapshots from before the living army have none.
  lastTile: zTile().nullable().optional(),
  // Optional: snapshots from before attacks chose where to gather have none.
  musterTile: zTile().nullable().optional(),
  // Optional: snapshots from before armies walked over the ice have none.
  crossing: z.tuple([zTile(), zTile()]).nullable().optional(),
  // Optional: snapshots from before the law of the front have neither.
  battle: z
    .object({
      looks: zInt(),
      moved: zInt(),
      closed: z.boolean(),
      places: z.array(
        z.object({
          cell: zInt(),
          open: z.boolean(),
          tiles: z.array(zTile()),
          order: z.array(zFinite()),
          credit: zFinite(),
          speed: zFinite(),
          ratio: zFinite(),
          back: zFinite(),
        }),
      ),
      won: zTiles(),
      taken: z.array(zInt()),
    })
    .nullable()
    .optional(),
  afterUntil: zInt().optional(),
  crowd: zInt().nullable().optional(),
});
type AttackExecutionState = z.infer<typeof AttackExecutionStateSchema>;

export const AttackExecutionSnapshot = execSnapshotType({
  name: "Attack",
  version: 1,
  schema: AttackExecutionStateSchema,
  cls: () => AttackExecution,
});
