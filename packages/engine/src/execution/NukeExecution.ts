import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  Structures,
  TerraNullius,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { ReadonlyTileSet } from "@sovnation/engine-api/game/ReadViews";
import { NukeType } from "@sovnation/engine-api/StatsSchemas";
import { atan2 } from "@sovnation/engine-lib/DetMath";
import {
  computeNukeBlastCounts,
  listNukeBreakAlliance,
} from "@sovnation/engine-lib/execution/NukeAlliance";
import { ATOM_LEVELS } from "@sovnation/engine-lib/game/Balance";
import {
  addHit,
  Harm,
  STRIKE_KNOCKOUT_TICKS,
} from "@sovnation/engine-lib/game/StrikeRules";
import { TileSet } from "@sovnation/engine-lib/game/TileSet";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zInt,
  zNum,
  zPlayerRef,
  zRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { armyField } from "../game/ArmyField";
import { nukeHits } from "../game/CancelNukes";
import { Execution, Game, isUnit, Player, Unit } from "../game/Game";
import { UniversalPathFinding } from "../pathfinding/PathFinder";
import { ParabolaUniversalPathFinder } from "../pathfinding/PathFinder.Parabola";
import { PathStatus } from "../pathfinding/types";
import { UnitTypeSchema } from "../snapshot/CommonSchemas";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import {
  ParabolaSchema,
  parabolaState,
  restoreParabola,
} from "../snapshot/PathfinderSnapshots";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { noToll, reportBombs, type StrikeToll } from "./strike/Strike";

const SPRITE_RADIUS = 16;
/** Tiles around a building that outlives the bomb that stay its country's. */
const STANDING_BLOCK = 2;

export class NukeExecution implements Execution {
  private active = true;
  private mg: Game;
  private nuke: Unit | null = null;
  private tilesToDestroyCache: ReadonlyTileSet | undefined;
  private pathFinder: ParabolaUniversalPathFinder;

  constructor(
    private nukeType: NukeType,
    private player: Player,
    private dst: TileRef,
    private src?: TileRef | null,
    private speed: number = -1,
    private waitTicks = 0,
    private rocketDirectionUp: boolean = true,
    // Launched from src with no silo and no cost, as the game's doing rather
    // than the player's: the owner needs no land, and it breaks no alliances
    // and isn't counted as a launch.
    private freeLaunch = false,
    private allowBetrayal: boolean = true,
  ) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    if (this.speed === -1) {
      this.speed = this.mg.config().nukeSpeed(this.nukeType);
    }
    this.pathFinder = UniversalPathFinding.Parabola(mg, {
      increment: this.speed,
      directionUp: this.rocketDirectionUp,
    });
  }

  public target(): Player | TerraNullius {
    return this.mg.owner(this.dst);
  }

  private tilesToDestroy(): ReadonlyTileSet {
    if (this.tilesToDestroyCache !== undefined) {
      return this.tilesToDestroyCache;
    }
    if (this.nuke === null) {
      throw new Error("Not initialized");
    }
    const magnitude = this.mg.config().nukeMagnitudes(this.nuke.type());
    const rand = new PseudoRandom(this.mg.ticks());
    const inner2 = magnitude.inner * magnitude.inner;
    const outer2 = magnitude.outer * magnitude.outer;

    if (this.mg.config().waterNukes()) {
      // Smooth irregular boundary for water nukes.
      // Generate random radii at angular samples, then smooth them so the
      // boundary undulates gently instead of creating spiky flower shapes.
      // This avoids scattered land pixels that players would have to boat
      // to individually in order to reclaim.
      const NUM_SAMPLES = 16;
      const radiiSq: number[] = new Array(NUM_SAMPLES);
      for (let i = 0; i < NUM_SAMPLES; i++) {
        radiiSq[i] = rand.nextFloat(inner2, outer2);
      }
      // Smooth the ring: 1 light pass (60% original, 20% each neighbour)
      const prev = [...radiiSq];
      for (let i = 0; i < NUM_SAMPLES; i++) {
        const l = (i - 1 + NUM_SAMPLES) % NUM_SAMPLES;
        const r = (i + 1) % NUM_SAMPLES;
        radiiSq[i] = prev[i] * 0.6 + prev[l] * 0.2 + prev[r] * 0.2;
      }

      const cx = this.mg.x(this.dst);
      const cy = this.mg.y(this.dst);
      const outer = magnitude.outer;

      const result = new TileSet();
      const x0 = Math.max(0, cx - outer);
      const y0 = Math.max(0, cy - outer);
      const x1 = Math.min(this.mg.width() - 1, cx + outer);
      const y1 = Math.min(this.mg.height() - 1, cy + outer);
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const dx = px - cx;
          const dy = py - cy;
          const d2 = dx * dx + dy * dy;
          if (d2 > outer2) continue;
          if (d2 > inner2) {
            const angle = atan2(dy, dx) + Math.PI; // [0, 2π]
            const t = (angle / (2 * Math.PI)) * NUM_SAMPLES;
            const i0 = Math.floor(t) % NUM_SAMPLES;
            const i1 = (i0 + 1) % NUM_SAMPLES;
            const frac = t - Math.floor(t);
            const threshold = radiiSq[i0] * (1 - frac) + radiiSq[i1] * frac;
            if (d2 > threshold) continue;
          }
          const tile = this.mg.ref(px, py);
          if (this.mg.isImpassable(tile)) continue;
          result.add(tile);
        }
      }
      this.tilesToDestroyCache = result;
    } else {
      this.tilesToDestroyCache = this.mg.bfs(this.dst, (_, n: TileRef) => {
        const d2 = this.mg?.euclideanDistSquared(this.dst, n) ?? 0;
        return (
          d2 <= outer2 &&
          (d2 <= inner2 || rand.chance(2)) &&
          !this.mg.isImpassable(n)
        );
      });
    }
    return this.tilesToDestroyCache;
  }

  /**
   * Break alliances with players significantly affected by the nuke strike.
   * Uses weighted tile counting (inner=1, outer=0.5) OR if any allied structure would be destroyed.
   */
  private maybeBreakAlliances(precomputedBreakSet?: Set<number>) {
    if (this.nuke === null) {
      throw new Error("Not initialized");
    }
    if (this.nuke.type() === UnitType.MIRVWarhead) {
      // MIRV warheads shouldn't break alliances
      return;
    }

    const playersToBreakAllianceWith =
      precomputedBreakSet ??
      listNukeBreakAlliance({
        game: this.mg,
        targetTile: this.dst,
        magnitude: this.mg.config().nukeMagnitudes(this.nuke.type()),
        threshold: this.mg
          .config()
          .nukeAllianceBreakThreshold(this.nuke.type()),
      });

    // Automatically reject incoming alliance requests.
    for (const incoming of this.player.incomingAllianceRequests()) {
      if (playersToBreakAllianceWith.has(incoming.requestor().smallID())) {
        incoming.reject();
      }
    }

    for (const playerSmallId of playersToBreakAllianceWith) {
      const attackedPlayer = this.mg.playerBySmallID(playerSmallId);
      if (!attackedPlayer.isPlayer()) {
        continue;
      }
      // SovNation: whoever the blast really hits is at war with us, not only
      // the country aimed at (PlayerImpl.noteActOfWar).
      if (!this.player.isFriendly(attackedPlayer)) {
        this.mg.wars().hostile(this.player, attackedPlayer, this.mg.ticks());
      }

      // Resolves exploit of alliance breaking in which a pending alliance request
      // was accepted in the middle of a missile attack.
      const outgoingAllianceRequest = attackedPlayer
        .incomingAllianceRequests()
        .find((ar) => ar.requestor() === this.player);
      if (outgoingAllianceRequest) {
        outgoingAllianceRequest.reject();
        continue;
      }

      const alliance = this.player.allianceWith(attackedPlayer);
      if (alliance !== null) {
        this.player.breakAlliance(alliance);
        this.mg.wars().hostile(this.player, attackedPlayer, this.mg.ticks());
      }
      if (attackedPlayer !== this.player) {
        attackedPlayer.updateRelation(this.player, -100);
      }
    }
  }

  /**
   * Announces the bomb to whoever it is aimed at, and to every other person
   * whose land its blast reaches: aimed next door or at sea, it burns there too.
   */
  private warnThoseBelow(nuke: Unit) {
    const atom = this.nukeType === UnitType.AtomBomb;
    if (!atom && this.nukeType !== UnitType.HydrogenBomb) return;
    const target = this.mg.owner(this.dst);
    const warned = new Set<Player>(target.isPlayer() ? [target] : []);
    const blast = computeNukeBlastCounts({
      gm: this.mg,
      targetTile: this.dst,
      magnitude: this.mg.config().nukeMagnitudes(this.nukeType),
    });
    for (const id of blast.keys()) {
      const below = this.mg.playerBySmallID(id);
      if (!below.isPlayer() || below === this.player) continue;
      if (below.type() === PlayerType.Human) warned.add(below);
    }
    for (const player of warned) {
      this.mg.displayIncomingUnit(
        nuke.id(),
        atom
          ? "events_display.atom_bomb_inbound"
          : "events_display.hydrogen_bomb_inbound",
        atom ? MessageType.NUKE_INBOUND : MessageType.HYDROGEN_BOMB_INBOUND,
        player.id(),
      );
    }
  }

  /**
   * SovNation: a peace can't be broken, so no nuke leaves that would do real
   * harm to a country it holds with (the rule that breaks an alliance).
   */
  private wouldBreakPeace(): boolean {
    if (this.freeLaunch || this.nukeType === UnitType.MIRVWarhead) return false;
    for (const id of this.mg.wars().peacesOf(this.player)) {
      const other = this.mg.playerBySmallID(id) as Player;
      if (!other.isAlive()) continue;
      if (!nukeHits(this.mg, other, this.nukeType, this.dst)) continue;
      this.mg.addUpdate({
        type: GameUpdateType.NukeLaunchBlocked,
        playerID: this.player.smallID(),
        tile: this.dst,
      });
      this.mg.displayMessage(
        "events_display.peace_spares",
        MessageType.PEACE,
        this.player.id(),
        undefined,
        { name: other.displayName() },
        undefined,
        other.id(),
      );
      return true;
    }
    return false;
  }

  private checkBetrayalBeforeLaunch(): Set<number> | null | false {
    if (
      this.allowBetrayal ||
      this.freeLaunch ||
      this.nukeType === UnitType.MIRVWarhead
    ) {
      return null;
    }
    const loyalAllyIds = new Set(
      this.player
        .allies()
        .filter((a) => !a.isTraitor() && !a.isDisconnected())
        .map((a) => a.smallID()),
    );
    if (loyalAllyIds.size === 0) return null;
    const breakSet = listNukeBreakAlliance({
      game: this.mg,
      targetTile: this.dst,
      magnitude: this.mg.config().nukeMagnitudes(this.nukeType),
      threshold: this.mg.config().nukeAllianceBreakThreshold(this.nukeType),
    });
    for (const id of loyalAllyIds) {
      if (breakSet.has(id)) {
        this.mg.addUpdate({
          type: GameUpdateType.NukeLaunchBlocked,
          playerID: this.player.smallID(),
          tile: this.dst,
        });
        this.active = false;
        return false;
      }
    }
    return breakSet;
  }

  tick(ticks: number): void {
    if (this.nuke === null) {
      const spawn = this.freeLaunch
        ? this.freeLaunchTile()
        : this.player.canBuild(this.nukeType, this.dst);
      if (spawn === false) {
        console.warn(`cannot build Nuke`);
        this.active = false;
        return;
      }
      if (this.wouldBreakPeace()) {
        this.active = false;
        return;
      }
      const precomputedBreakSet = this.checkBetrayalBeforeLaunch();
      if (precomputedBreakSet === false) {
        return;
      }
      // The launch tile can be overridden by the caller (e.g. MIRV warheads
      // launch from the MIRV separation point, not a silo).
      this.src ??= spawn;
      const silo = this.freeLaunch
        ? undefined
        : this.player
            .units(UnitType.MissileSilo)
            .find((silo) => silo.tile() === spawn);
      // Stacked purchases launch several nukes across ticks; delay each missile
      // so launches from the same silo trail each other instead of overlapping,
      // need to check the entire queue because even if nukes have waitticks,
      // the silo queue will be filled with the same tick.
      if (silo !== undefined) {
        let lastDep = 0;
        for (const launchTick of silo.missileTimerQueue()) {
          lastDep = Math.max(launchTick + 1, lastDep + 1);
        }
        if (lastDep > this.mg.ticks()) {
          this.waitTicks += lastDep - this.mg.ticks();
        }
      }
      this.nuke = this.player.buildUnit(
        this.nukeType,
        this.src,
        {
          targetTile: this.dst,
          trajectory: this.getTrajectory(this.dst),
        },
        this.freeLaunch,
      );
      this.nuke.updateNukeState({ waitTicks: this.waitTicks });
      this.recordMotionPlan(ticks);
      if (this.nuke.type() !== UnitType.MIRVWarhead && !this.freeLaunch) {
        this.maybeBreakAlliances(precomputedBreakSet ?? undefined);
      }
      this.warnThoseBelow(this.nuke);

      if (this.nukeType === UnitType.MIRV) {
        this.mg.recordMirvLaunch();
      }
      // Record stats
      if (!this.freeLaunch) {
        this.mg.stats().bombLaunch(this.player, this.target(), this.nukeType);
      }

      // after sending a nuke set the missilesilo on cooldown
      if (silo) {
        silo.launch();
      }
      return;
    }

    // make the nuke unactive if it was intercepted
    if (!this.nuke.isActive()) {
      this.active = false;
      return;
    }

    if (this.waitTicks > 0) {
      this.nuke.updateNukeState({ waitTicks: --this.waitTicks });
      return;
    }

    // Move to next tile
    const result = this.pathFinder.next(this.src!, this.dst, this.speed);

    if (result.status === PathStatus.COMPLETE) {
      // move it afterward for visual effect
      this.nuke.move(result.node);

      // Check for very close SAM missiles that are targeting this.
      // The SAM logic should be the main source of truth, since missiles can skip pixels
      // and be affected by execution order
      const shouldBeDestroyed =
        this.mg.nearbyUnits(
          this.dst,
          this.mg.config().defaultSamMissileSpeed(),
          UnitType.SAMMissile,
          ({ unit }) => {
            if (!isUnit(unit) || unit.owner() === this.nuke?.owner())
              return false;
            return unit.targetUnit()?.id() === this.nuke?.id();
          },
        ).length >= 1;
      if (!shouldBeDestroyed) this.detonate();
    } else if (result.status === PathStatus.NEXT) {
      this.updateNukeTargetable();
      this.nuke.move(result.node);
      // Update index so SAM can interpolate future position
      this.nuke.setTrajectoryIndex(this.pathFinder.currentIndex());
    }
  }

  private freeLaunchTile(): TileRef | false {
    if (
      this.src === undefined ||
      this.src === null ||
      this.mg.config().isUnitDisabled(this.nukeType)
    ) {
      return false;
    }
    return this.src;
  }

  public getNuke(): Unit | null {
    return this.nuke;
  }

  /** The bomb this launch will spawn on its first tick, until it does. */
  public pendingBomb(): {
    owner: Player;
    tile: TileRef;
    type: NukeType;
  } | null {
    if (!this.active || this.nuke !== null) return null;
    return { owner: this.player, tile: this.dst, type: this.nukeType };
  }

  /**
   * Record a motion plan so the client can derive the nuke's position each
   * tick instead of receiving per-tick unit updates (see TradeShipExecution).
   * Uses the nuke's precomputed trajectory directly so the plan matches the
   * exact tile sequence of flight.
   */
  private recordMotionPlan(ticks: number): void {
    if (this.nuke === null || this.src === undefined || this.src === null) {
      return;
    }
    const path: TileRef[] = this.nuke.trajectory();
    this.mg.recordMotionPlan({
      kind: "grid",
      unitId: this.nuke.id(),
      planId: 1,
      startTick: ticks + this.waitTicks + 1,
      ticksPerStep: 1,
      path,
    });
  }

  private getTrajectory(target: TileRef): TileRef[] {
    return this.pathFinder.findPath(this.src!, target) ?? [];
  }

  private isTargetable(
    targetTile: TileRef,
    nukeTile: TileRef,
    targetRangeSquared: number,
  ): boolean {
    return (
      this.mg.euclideanDistSquared(nukeTile, targetTile) < targetRangeSquared ||
      (this.src !== undefined &&
        this.src !== null &&
        this.mg.euclideanDistSquared(this.src, nukeTile) < targetRangeSquared)
    );
  }

  private updateNukeTargetable() {
    if (this.nuke === null || this.nuke.targetTile() === undefined) {
      return;
    }
    const targetRangeSquared =
      this.mg.config().defaultNukeTargetableRange() ** 2;
    const targetTile = this.nuke.targetTile();
    this.nuke.setTargetable(
      this.isTargetable(targetTile!, this.nuke.tile(), targetRangeSquared),
    );
  }

  /** The buildings within `outer` tiles that outlive this bomb. */
  private standing(outer: number): Unit[] {
    const { mg } = this;
    // Nothing stands on water.
    if (this.nukeType !== UnitType.AtomBomb || mg.config().waterNukes()) {
      return [];
    }
    return mg
      .nearbyUnits(this.dst, outer, Structures.types, undefined, true)
      .map(({ unit }) => unit)
      .filter((u) => u.level() > ATOM_LEVELS);
  }

  private detonate() {
    if (this.nuke === null) {
      throw new Error("Not initialized");
    }

    const mg = this.mg;
    const config = mg.config();

    const magnitude = config.nukeMagnitudes(this.nuke.type());
    const toDestroy = this.tilesToDestroy();
    // SovNation: the ice breaks over the whole blast, and ships go through.
    mg.breakIce(this.dst, magnitude.outer, this.nuke.type());

    // Retrieve all impacted players and the number of tiles
    const tilesPerPlayers = new Map<Player, number>();
    const hitPerPlayers = new Map<Player, TileRef[]>();
    // What it did to each, for the report.
    const tolls = new Map<Player, StrikeToll>();
    const standing = this.standing(magnitude.outer);
    for (const tile of toDestroy) {
      // What still stands keeps the ground it stands on.
      if (
        standing.some((u) => mg.manhattanDist(u.tile(), tile) <= STANDING_BLOCK)
      ) {
        continue;
      }
      const owner = mg.owner(tile);
      // The test panel's invincibility: this land shrugs it off.
      if (
        owner.isPlayer() &&
        config.cheatApplies("invincible", owner as Player)
      ) {
        continue;
      }
      if (owner.isPlayer()) {
        owner.relinquish(tile);
        tilesPerPlayers.set(owner, (tilesPerPlayers.get(owner) ?? 0) + 1);
        const hit = hitPerPlayers.get(owner);
        if (hit === undefined) hitPerPlayers.set(owner, [tile]);
        else hit.push(tile);
      }

      // Queue land tiles for batched water conversion
      if (mg.isLand(tile)) {
        mg.queueWaterConversion(tile);
      }

      // Record every tile in the blast radius for nukeable layer destruction.
      mg.queueNukeImpact(tile);
    }

    // Then compute the explosion effect on each player
    for (const [player, numImpactedTiles] of tilesPerPlayers) {
      const tilesBeforeNuke = player.numTilesOwned() + numImpactedTiles;
      const maxTroops = config.maxTroops(player);
      // Those the blow costs, wherever they are. nukeDeathFactor could compute
      // the complete fallout in a single call instead.
      const deaths = (alive: number) => {
        let left = alive;
        for (let i = 0; i < numImpactedTiles && left > 0; i++) {
          // Diminishing effect as each affected tile has been nuked
          left -= config.nukeDeathFactor(
            this.nukeType,
            left,
            tilesBeforeNuke - i,
            maxTroops,
          );
        }
        return alive - Math.max(0, left);
      };
      let due = deaths(player.troops());
      for (const attack of player.outgoingAttacks()) {
        due += deaths(attack.troops());
      }
      const toll = noToll();
      tolls.set(player, toll);
      // SovNation: the soldiers who stand under it first, all of them, be
      // they more than that: a crowd is a target. Then the same share of the
      // others.
      toll.troops =
        armyField(mg)?.blast(player, hitPerPlayers.get(player)!) ?? 0;
      due -= toll.troops;
      let others = player.troops();
      for (const attack of player.outgoingAttacks()) others += attack.troops();
      if (!(due > 0) || !(others > 0)) continue;
      const share = Math.min(1, due / others);
      toll.troops += others * share;
      player.removeTroops(player.troops() * share);
      for (const attack of player.outgoingAttacks()) attack.lose(share);
    }

    const outer2 = magnitude.outer * magnitude.outer;
    const dst = this.dst;
    for (const unit of mg.units()) {
      const type = unit.type();
      if (
        type === UnitType.AtomBomb ||
        type === UnitType.HydrogenBomb ||
        type === UnitType.MIRVWarhead ||
        type === UnitType.MIRV ||
        type === UnitType.EmpMissile ||
        type === UnitType.SAMMissile
      ) {
        continue;
      }
      if (config.cheatApplies("invincible", unit.owner())) continue;
      if (mg.euclideanDistSquared(dst, unit.tile()) < outer2) {
        // treatAFKFriendly matches warship targeting: a disconnected
        // teammate's or ally's units are still not kills.
        const friendly = this.player.isFriendly(unit.owner(), true);
        const by = friendly ? undefined : this.player;
        const toll = tolls.get(unit.owner());
        const stands = standing.includes(unit);
        if (toll && Structures.has(type)) {
          addHit(toll.hits, unit.id(), stands ? Harm.Broken : Harm.Razed);
        }
        if (stands) {
          for (let i = 0; i < ATOM_LEVELS; i++) unit.decreaseLevel(by);
          unit.knockOut(STRIKE_KNOCKOUT_TICKS);
        } else {
          unit.delete(true, by);
        }
      }
    }

    this.redrawBuildings(magnitude.outer + SPRITE_RADIUS);
    this.active = false;
    this.nuke.setReachedTarget();
    this.nuke.delete(false);

    if (
      this.nukeType === UnitType.AtomBomb ||
      this.nukeType === UnitType.HydrogenBomb
    ) {
      const messageKey =
        this.nukeType === UnitType.AtomBomb
          ? "events_display.atom_bomb_detonated"
          : "events_display.hydrogen_bomb_detonated";
      for (const [impactedPlayer] of tilesPerPlayers) {
        mg.displayMessage(
          messageKey,
          MessageType.NUKE_DETONATED,
          impactedPlayer.id(),
          undefined,
          { name: this.player.displayName() },
          undefined,
          this.player.id(),
          this.dst,
        );
      }
      for (const [victim, toll] of tolls) {
        reportBombs(mg, this.player, victim, toll, this.dst);
      }
    }

    // Record stats
    this.mg
      .stats()
      .bombLand(this.player, this.target(), this.nuke.type() as NukeType);
  }

  private redrawBuildings(range: number) {
    const rangeSquared = range * range;
    for (const unit of this.mg.units()) {
      if (Structures.has(unit.type())) {
        if (
          this.mg.euclideanDistSquared(this.dst, unit.tile()) < rangeSquared
        ) {
          unit.touch();
        }
      }
    }
  }

  cancel(): void {
    this.active = false;
    if (this.nuke !== null && this.nuke.isActive()) {
      this.nuke.delete(false);
    }
  }

  owner(): Player {
    return this.player;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  // tilesToDestroyCache is not stored: it is filled and read within the
  // detonation tick, after which the execution is inactive.
  snapshot(w: SnapshotWriter): ExecRecord {
    return NukeExecutionSnapshot.write({
      active: this.active,
      // mg and the pathfinder are both set by init.
      pathFinder: this.mg === undefined ? null : parabolaState(this.pathFinder),
      nuke: w.unitOrNull(this.nuke),
      nukeType: this.nukeType,
      player: w.player(this.player),
      dst: this.dst,
      src: this.src,
      speed: this.speed,
      waitTicks: this.waitTicks,
      rocketDirectionUp: this.rocketDirectionUp,
      freeLaunch: this.freeLaunch,
      allowBetrayal: this.allowBetrayal,
    });
  }

  restoreSnapshot(s: NukeState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.pathFinder !== null) {
      this.mg = r.game;
      this.pathFinder = restoreParabola(r.game, s.pathFinder);
    }
    this.nuke = r.unitOrNull(s.nuke);
    this.nukeType = s.nukeType as NukeType;
    this.player = r.player(s.player);
    this.dst = s.dst;
    this.src = s.src;
    this.speed = s.speed;
    this.waitTicks = s.waitTicks;
    this.rocketDirectionUp = s.rocketDirectionUp;
    this.freeLaunch = s.freeLaunch ?? false;
    this.allowBetrayal = s.allowBetrayal ?? true;
  }
}

const NukeStateSchema = z.object({
  active: z.boolean(),
  pathFinder: ParabolaSchema.nullable(),
  nuke: zRef().nullable(),
  nukeType: UnitTypeSchema,
  player: zPlayerRef(),
  dst: zTile(),
  // undefined and null both mean "launch from a silo"; kept apart as given.
  src: zTile().nullable().optional(),
  speed: zNum(),
  waitTicks: zInt(),
  rocketDirectionUp: z.boolean(),
  freeLaunch: z.boolean().optional(),
  allowBetrayal: z.boolean().optional(),
});
type NukeState = z.infer<typeof NukeStateSchema>;

export const NukeExecutionSnapshot = execSnapshotType({
  name: "Nuke",
  version: 1,
  schema: NukeStateSchema,
  cls: () => NukeExecution,
});
