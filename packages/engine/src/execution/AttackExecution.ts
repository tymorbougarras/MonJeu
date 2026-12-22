import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  MessageType,
  PlayerID,
  PlayerType,
  Relation,
  TerrainType,
  TerraNullius,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { isMercenary } from "@sovnation/engine-api/game/Influences";
import { renderTroops } from "@sovnation/engine-lib/Format";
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
import { AttackLogicInput } from "../configuration/EngineConfig";
import {
  armyField,
  DEFENSE_RADIUS,
  ATTACK_FOLLOW_RADIUS,
  LOCAL_RADIUS,
  returnTroopsAt,
  takeTroopsNear,
} from "../game/ArmyField";
import { Attack, Execution, Game, Player } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { isGreatPower } from "./nation/GreatPowers";
import { FlatBinaryHeap } from "./utils/FlatBinaryHeap"; // adjust path if needed

const malusForRetreat = 25;
/**
 * An AI strikes a country at once only with this share of the troops it
 * wants already near that front; otherwise it gathers them first.
 */
export const STRIKE_READY = 0.6;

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
  /** The banks it goes over the ice between, for the screens to show. */
  private crossing: readonly [from: TileRef, to: TileRef] | null = null;

  constructor(
    private startTroops: number | null = null,
    private _owner: Player,
    private _targetID: PlayerID | null,
    private sourceTile: TileRef | null = null,
    private removeTroops: boolean = true,
    private frontTile: TileRef | null = null,
    /** SovNation: what the local mass lacks comes as reinforcements. */
    private pullReinforcements: boolean = true,
    /**
     * An AI's attack along the whole border: where its army gathers. Its
     * border may also touch a beach overseas, where no army walks.
     */
    private musterTile: TileRef | null = null,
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

    // SovNation: before the embargo below. An attack the opening truce
    // refuses is no attack: it must not cut the trade between the two.
    if (this.target.isPlayer() && !this._owner.canAttackPlayer(this.target)) {
      this.active = false;
      return;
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
    if (this.removeTroops) {
      const pool = this._owner.troops();
      const wanted = Math.min(pool, this.startTroops);
      const field = armyField(this.mg);
      // The troops leave from our side of the border, where it was clicked.
      const front =
        this.sourceTile !== null
          ? null
          : (sharedStart ?? this.musterPoint() ?? this.nearestOwnBorderTile());
      if (field !== null && front !== null) {
        const targetPlayer = this.target.isPlayer()
          ? (this.target as Player)
          : null;
        const versusCountry =
          targetPlayer !== null && targetPlayer.type() !== PlayerType.Bot;
        if (versusCountry && this._owner.type() === PlayerType.Human) {
          // SovNation living army: a player's attack on a country leaves
          // with the troops standing on that front, and only them. Bring
          // the army there first (G) for a strong blow.
          this.startTroops = takeTroopsNear(
            this.mg,
            this._owner,
            front,
            wanted,
            LOCAL_RADIUS,
          );
          this.lastTile = front;
          // The rest of the group G brought to this front follows the
          // attack and feeds it (no need to send it again).
          // Troops let go over the enemy (G) attack as they are, no more.
          const following = this.pullReinforcements
            ? field.followAttack(
                this._owner,
                front,
                this.targetSmallID,
                ATTACK_FOLLOW_RADIUS,
                this.startTroops < 1,
              )
            : 0;
          // What the click asked for and this front lacks marches in from
          // the nearest troops and joins the attack (the first to arrive
          // open it when nobody stood here): one click commits the share
          // shown by the slider, wherever the army stands.
          const lacking = wanted - this.startTroops - following;
          const coming =
            lacking >= 1 && this.pullReinforcements
              ? field.reinforce(
                  this._owner,
                  front,
                  this.targetSmallID,
                  lacking,
                  this.startTroops < 1 && following < 1,
                  true,
                )
              : 0;
          if (this.startTroops < 1) {
            if (this.startTroops > 0) {
              returnTroopsAt(this.mg, this._owner, front, this.startTroops);
            }
            if (following < 1 && coming < 1) {
              this.mg.displayMessage(
                "events_display.attack_no_troops_here",
                MessageType.ATTACK_FAILED,
                this._owner.id(),
              );
            } else if (coming >= 1) {
              this.mg.displayMessage(
                "events_display.attack_troops_marching",
                MessageType.ATTACK_REQUEST,
                this._owner.id(),
                undefined,
                { troops: renderTroops(coming) },
              );
            }
            this.active = false;
            return;
          }
          if (coming >= 1 && this.startTroops < wanted * 0.9) {
            this.mg.displayMessage(
              "events_display.attack_reinforcements_coming",
              MessageType.ATTACK_REQUEST,
              this._owner.id(),
              undefined,
              {
                troops: renderTroops(this.startTroops),
                coming: renderTroops(coming),
              },
            );
          }
        } else if (versusCountry && this.pullReinforcements) {
          // An AI's attack on a country. Not massed on that front yet: the
          // nearest troops gather there in forced march and strike in one
          // blow once most have arrived (see ArmyField.handOver); sending
          // the few at hand first only nibbled and died. Massed: the mass
          // near the front leaves at once, what it lacks runs in and joins.
          if (
            field.restNear(this._owner, front, LOCAL_RADIUS) <
            wanted * STRIKE_READY
          ) {
            if (!field.gathering(this._owner, this.targetSmallID)) {
              const massing = field.reinforce(
                this._owner,
                front,
                this.targetSmallID,
                wanted,
                true,
              );
              if (massing >= 1 && targetPlayer.type() === PlayerType.Human) {
                // The player sees the blow coming, and where: time to
                // bring troops there, or to strike first.
                this.mg.displayMessage(
                  "events_display.army_massing",
                  MessageType.UNDER_ATTACK,
                  targetPlayer.id(),
                  undefined,
                  { name: this._owner.displayName() },
                  undefined,
                  this._owner.id(),
                  front,
                );
              }
            }
            this.active = false;
            return;
          }
          this.startTroops = takeTroopsNear(
            this.mg,
            this._owner,
            front,
            wanted,
            LOCAL_RADIUS,
          );
          this.lastTile = front;
          const missing = wanted - this.startTroops;
          if (missing >= 1) {
            field.reinforce(
              this._owner,
              front,
              this.targetSmallID,
              missing,
              this.startTroops < 1,
            );
          }
          if (this.startTroops < 1) {
            // Nothing here yet: the reinforcements open the attack.
            if (this.startTroops > 0) {
              returnTroopsAt(this.mg, this._owner, front, this.startTroops);
            }
            this.active = false;
            return;
          }
        } else {
          // Free land, tribes (and reinforcements that arrived): the
          // nearest troops leave at once, without a column.
          this.startTroops = takeTroopsNear(
            this.mg,
            this._owner,
            front,
            wanted,
            Infinity,
          );
          this.lastTile = front;
          if (this.startTroops < 1) {
            if (this.startTroops > 0) {
              returnTroopsAt(this.mg, this._owner, front, this.startTroops);
            }
            this.active = false;
            return;
          }
        }
      } else {
        // Take the amount that was actually deducted, not the amount asked
        // for. removeTroops() floors, so a fractional request leaves the
        // attack holding troops the owner never paid for — and retreat
        // refunds the combined total, turning the leftover fractions into
        // free troops.
        this.startTroops = this._owner.removeTroops(wanted);
      }
    }
    this.attack = this._owner.createAttack(
      this.target,
      this.startTroops,
      this.sourceTile,
      new Set<TileRef>(),
      this.sourceTile === null ? this.frontTile : null,
    );

    if (this.sourceTile !== null) {
      this.addNeighbors(this.sourceTile);
    } else if (this.frontTile !== null) {
      this.seedFront(sharedStart);
    } else {
      this.refreshToConquer();
    }

    // Record stats
    this.mg.stats().attack(this._owner, this.target, this.startTroops);

    for (const incoming of this._owner.incomingAttacks()) {
      if (incoming.attacker() === this.target && this.clashesWith(incoming)) {
        // Target has opposing attack, cancel them out
        const fallen = Math.min(incoming.troops(), this.attack.troops());
        this.reportLosses(fallen, fallen);
        if (incoming.troops() > this.attack.troops()) {
          incoming.setTroops(incoming.troops() - this.attack.troops());
          this.attack.delete();
          this.active = false;
          return;
        } else {
          this.attack.setTroops(this.attack.troops() - incoming.troops());
          incoming.delete();
        }
      }
    }
    for (const outgoing of this._owner.outgoingAttacks()) {
      if (
        outgoing !== this.attack &&
        outgoing.target() === this.attack.target() &&
        // Boat attacks (sourceTile is not null) are not combined with other attacks
        this.attack.sourceTile() === null &&
        this.sameFront(outgoing)
      ) {
        this.attack.setTroops(this.attack.troops() + outgoing.troops());
        outgoing.delete();
      }
    }

    // Nothing next to the owner to conquer (no wilderness around them, or a
    // target they don't border): the attack doesn't happen. Held until the
    // next tick, the troops would sit out the regen step and come back free,
    // so one such attack per tick kept regen at its peak rate and refunded
    // past maxTroops.
    if (this.toConquer.size() === 0) {
      this.tellClosedGround();
      this.retreat();
      return;
    }

    // Only now is it known how large the attack the defender actually faces
    // is: a big assault is built by clicking repeatedly, and each click's
    // execution absorbs the earlier ones above. Recorded before the loops it
    // would measure one click, and would count an attack that cancelled out
    // and never landed.
    this.mg.stats().attackMaxIncoming(this.target, this.attack.troops());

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

  /**
   * Whether an attack the target is making on us meets this one, so the two
   * cancel out. A landing from the sea meets nothing, and two fronts far
   * apart on the border don't meet either: each goes its own way.
   * Mercenaries have no country behind them: whoever strikes meets them all.
   */
  private clashesWith(other: Attack): boolean {
    if (isMercenary(this._owner.id()) || isMercenary(other.attacker().id())) {
      return true;
    }
    if (this.attack?.sourceTile() !== null || other.sourceTile() !== null) {
      return false;
    }
    const mine = this.attack?.frontTile() ?? null;
    const theirs = other.frontTile();
    // An attack along the whole border meets every other one.
    if (mine === null || theirs === null) return true;
    return this.sameFront(other);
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
   * The own border tile next to the target nearest the target's land (for
   * an attack along the whole border): where its troops are taken from.
   */
  private nearestOwnBorderTile(): TileRef | null {
    for (const t of this._owner.borderTiles()) {
      const n = this.map.neighbors4(t, this.nbuf);
      for (let i = 0; i < n; i++) {
        if (
          this.map.ownerID(this.nbuf[i]) === this.targetSmallID &&
          this.map.isLand(this.nbuf[i])
        ) {
          return t;
        }
      }
      for (const far of this.map.frontsAcross(t)) {
        if (this.map.ownerID(far) === this.targetSmallID) return t;
      }
    }
    return null;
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

  private retreat(malusPercent = 0) {
    if (this.attack === null) {
      throw new Error("Attack not initialized");
    }

    const deaths = this.attack.troops() * (malusPercent / 100);
    if (deaths) {
      this.reportLosses(deaths, 0);
      this.mg.displayMessage(
        "events_display.attack_cancelled_retreat",
        MessageType.ATTACK_CANCELLED,
        this._owner.id(),
        undefined,
        { troops: renderTroops(deaths) },
      );
    }
    if (this.removeTroops === false && this.sourceTile === null) {
      // startTroops are always added to attack troops at init but not always removed from owner troops
      // subtract startTroops from attack troops so we don't give back startTroops to owner that were never removed
      // boat attacks (sourceTile !== null) are the exception: troops were removed at departure and must be returned after attack still
      this.attack.setTroops(this.attack.troops() - (this.startTroops ?? 0));
    }

    const survivors = this.attack.troops() - deaths;
    // Survivors stand where the attack ended (the beachhead for a landing).
    returnTroopsAt(
      this.mg,
      this._owner,
      this.lastTile ?? this.sourceTile ?? this.frontTile,
      survivors,
    );
    this.attack.delete();
    this.active = false;

    // Not all retreats are canceled attacks
    if (this.attack.retreated()) {
      // Called off: the reinforcements on their way stop too.
      armyField(this.mg)?.cancelReinforcements(this._owner, this.targetSmallID);
      // Record stats
      this.mg.stats().attackCancel(this._owner, this.target, survivors);
    }
  }

  tick(ticks: number) {
    this.fight();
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

  private fight() {
    if (this.attack === null) {
      throw new Error("Attack not initialized");
    }
    let troopCount = this.attack.troops(); // cache troop count
    const targetIsPlayer = this.target.isPlayer(); // cache target type
    const targetPlayer = targetIsPlayer ? (this.target as Player) : null; // cache target player

    // Must come before the retreat refund: another attack's init can absorb or
    // cancel this one on the tick its retreat completes, and refunding troops
    // that were already handed over duplicates them.
    if (!this.attack.isActive()) {
      this.active = false;
      return;
    }

    if (this.attack.retreated()) {
      if (targetIsPlayer) {
        this.retreat(malusForRetreat);
      } else {
        this.retreat();
      }
      this.active = false;
      return;
    }

    if (this.attack.retreating()) {
      return;
    }

    if (targetPlayer && this._owner.isPeacefulWith(targetPlayer)) {
      // A new alliance or a peace was made AFTER the attack started.
      this.retreat();
      return;
    }

    const borderSize = this.attack.borderSize() + this.random.nextInt(0, 5);
    // Each tile consumes a fraction of the tick; conquer until it is spent.
    let tickBudget = 1;
    // Losses of the defender no troops stood near enough to take: the
    // militia that held the tile is levied from the whole country.
    let levied = 0;
    // What this tick costs both sides, for the story of the game.
    const sent = troopCount;
    let killed = 0;
    const payLevy = () => {
      if (targetPlayer === null || levied <= 0) return;
      const whole = Math.floor(levied);
      // The fraction is paid by lot, so thin militias are not free.
      const extra = this.random.next() < levied - whole ? 1 : 0;
      if (whole + extra >= 1) {
        killed += targetPlayer.removeTroops(whole + extra);
      }
      levied = 0;
    };

    while (tickBudget > 0) {
      if (troopCount < 1) {
        payLevy();
        this.reportLosses(sent - troopCount, killed);
        this.attack.delete();
        this.active = false;
        return;
      }

      if (this.toConquer.size() === 0) {
        payLevy();
        this.reportLosses(sent - troopCount, killed);
        this.tellClosedGround();
        this.refreshToConquer();
        this.retreat();
        return;
      }

      const tileToConquer = this.toConquer.dequeue();
      this.attack.removeBorderTile(tileToConquer);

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
      const { attackerTroopLoss, defenderTroopLoss, tickFraction } = this.mg
        .config()
        .attackLogic(
          this.attackLogicInput(troopCount, tileToConquer, borderSize),
        );
      tickBudget -= tickFraction;
      troopCount -= attackerTroopLoss;
      this.attack.setTroops(troopCount);
      if (targetPlayer) {
        // The defender's losses come out of its mass around the tile.
        const paid = takeTroopsNear(
          this.mg,
          targetPlayer,
          tileToConquer,
          defenderTroopLoss,
          DEFENSE_RADIUS,
        );
        killed += paid;
        if (
          armyField(this.mg) !== null &&
          targetPlayer.type() !== PlayerType.Bot
        ) {
          levied += Math.max(0, defenderTroopLoss - paid);
        }
      }
      this._owner.conquer(tileToConquer);
      if (over !== undefined) this.showCrossing(over, tileToConquer);
      this.lastTile = tileToConquer;
      this.handleDeadDefender();
    }
    payLevy();
    this.reportLosses(sent - troopCount, killed);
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

  private attackLogicInput(
    attackTroops: number,
    tile: TileRef,
    borderSize: number,
  ): AttackLogicInput {
    const defender = this.target.isPlayer() ? this.target : null;
    // SovNation living army: the defence is the defender's mass around the
    // tile (with a small militia where it has none), counted as if its whole
    // country were that dense.
    const field = armyField(this.mg);
    const defenderTroops =
      defender === null
        ? 0
        : field === null
          ? defender.troops()
          : field.localDensity(defender, tile) *
            Math.max(1, defender.numTilesOwned());
    // Same test as scanning nearbyUnits() for a post owned by the defender
    // (active, not under construction, within range), without building a
    // result array per conquered tile — this runs for every tile of every
    // attack on the map.
    const defenderHasDefensePost =
      defender !== null &&
      this.mg.hasUnitNearby(
        tile,
        this.mg.config().defensePostRange(),
        UnitType.DefensePost,
        defender.id(),
      );
    return {
      terrain: this.map.terrainType(tile),
      attackTroops,
      attacker: {
        type: this._owner.type(),
        numTiles: this._owner.numTilesOwned(),
        elite: isGreatPower(this.mg, this._owner),
        hired: isMercenary(this._owner.id()),
      },
      defender:
        defender === null
          ? null
          : {
              type: defender.type(),
              numTiles: defender.numTilesOwned(),
              troops: defenderTroops,
              isTraitor: defender.isTraitor(),
              isDisconnectedTeammate:
                defender.isDisconnected() && this._owner.isOnSameTeam(defender),
              hired: isMercenary(defender.id()),
            },
      defenderHasDefensePost,
      ground: this.mg.config().groundAt(this.map, tile, this.mg.ticks()),
      falloutRatio: this.mg.hasFallout(tile)
        ? this.mg.numTilesWithFallout() / this.mg.numLandTiles()
        : null,
      borderSize,
    };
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
      pullReinforcements: this.pullReinforcements,
      lastTile: this.lastTile,
      musterTile: this.musterTile,
      crossing: this.crossing === null ? null : [...this.crossing],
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
    this.pullReinforcements = s.pullReinforcements ?? true;
    this.lastTile = s.lastTile ?? null;
    this.musterTile = s.musterTile ?? null;
    this.crossing = s.crossing ?? null;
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
  // Optional: snapshots from before the living army have neither.
  pullReinforcements: z.boolean().optional(),
  lastTile: zTile().nullable().optional(),
  // Optional: snapshots from before attacks chose where to gather have none.
  musterTile: zTile().nullable().optional(),
  // Optional: snapshots from before armies walked over the ice have none.
  crossing: z.tuple([zTile(), zTile()]).nullable().optional(),
});
type AttackExecutionState = z.infer<typeof AttackExecutionStateSchema>;

export const AttackExecutionSnapshot = execSnapshotType({
  name: "Attack",
  version: 1,
  schema: AttackExecutionStateSchema,
  cls: () => AttackExecution,
});
