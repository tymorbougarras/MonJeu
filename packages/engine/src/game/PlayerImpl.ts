import type {
  FleetCount,
  FleetMissionStatus,
} from "@sovnation/engine-api/game/Fleets";
import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  AllianceInfo,
  AllPlayers,
  BuildableUnit,
  Cell,
  ColoredTeams,
  Diplomacy,
  EmojiMessage,
  GameMode,
  GameType,
  Gold,
  LandingStatus,
  MAX_UPGRADE_AMOUNT,
  PlayerBuildable,
  PlayerBuildableUnitType,
  PlayerID,
  PlayerInfo,
  PlayerProfile,
  PlayerType,
  Relation,
  Structures,
  Team,
  TerraNullius,
  Tick,
  UnitType,
  TROOP_CARRIERS,
} from "@sovnation/engine-api/game/GameTypes";
import {
  AllianceView,
  ATTACK_DELTA_INCOMING,
  ATTACK_DELTA_OUTGOING,
  AttackUpdate,
  GameUpdateType,
  PlayerUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import { ReadonlyTileSet } from "@sovnation/engine-api/game/ReadViews";
import { ClientID } from "@sovnation/engine-api/Schemas";
import {
  PEACE_OFFER_TICKS,
  samLimit,
} from "@sovnation/engine-lib/game/Balance";
import { isFarmland } from "@sovnation/engine-lib/game/Climate";
import { ALL_SHORES, ShoresKept } from "@sovnation/engine-lib/game/Continents";
import { EMP_PRICE_TICKS } from "@sovnation/engine-lib/game/EmpRules";
import { andFN, manhattanDistFN } from "@sovnation/engine-lib/game/GameMapImpl";
import {
  RESOURCES,
  ResourceType,
  fullResourceRegions,
  resourceRegionAt,
} from "@sovnation/engine-lib/game/Resources";
import {
  isSpawnImmune,
  spawnImmunityBlocksAttack,
} from "@sovnation/engine-lib/game/SpawnImmunity";
import { TileSet } from "@sovnation/engine-lib/game/TileSet";
import { ClosedBy } from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  snapshotType,
  zInt,
  zNum,
  zPlayerRef,
  zRandom,
  zRef,
  zTile,
  zTiles,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import {
  assertNever,
  findClosestBy,
  minInt,
  simpleHash,
  toInt,
  within,
} from "@sovnation/engine-lib/Util";
import { z } from "zod";
import { freeHangar } from "../execution/air/AirRules";
import type { Bridgehead } from "../execution/Bridgehead";
import { empAim, planEmpShot } from "../execution/strike/EmpShot";
import {
  newPlayerInfo,
  playerInfoData,
  PlayerInfoSchema,
  UnitTypeSchema,
} from "../snapshot/CommonSchemas";
import type {
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { armyField } from "./ArmyField";
import { AttackImpl } from "./AttackImpl";
import { bridgeAim } from "./Bridges";
import { contactsOf } from "./Contacts";
import { FleetMission, FleetMissionSchema } from "./Fleet";
import {
  Alliance,
  AllianceRequest,
  Attack,
  DisconnectSnapshot,
  Embargo,
  MutableAlliance,
  Player,
  Unit,
  UnitParams,
} from "./Game";
import { GameImpl } from "./GameImpl";
import { diffPlayerUpdate, packAttackTroopDeltas } from "./GameUpdateUtils";
import { isCutOff } from "./influence/Embargo";
import { levyGaveAway, levyUnderArms } from "./influence/Mobilization";
import {
  bumpTraversalGeneration,
  tileTraversalScratch,
} from "./TileTraversalScratch";
import {
  bestShoreDeploymentSource,
  canBuildTransportShip,
} from "./TransportShipUtils";
import { UnitImpl } from "./UnitImpl";
import { noteGift } from "./WonderState";

/** SovNation: units that, sent at a country, make war on it. */
const ACTS_OF_WAR: ReadonlySet<UnitType> = new Set([
  UnitType.TransportShip,
  UnitType.TransportPlane,
  UnitType.CruiseMissile,
  UnitType.EmpMissile,
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRV,
]);

// Rot re-stamps every second, so a little slack keeps the cue from strobing.
const DECAY_CUE_GRACE_TICKS = 30;

interface Target {
  tick: Tick;
  target: Player;
}

class Donation {
  constructor(
    public readonly recipient: Player,
    public readonly tick: Tick,
  ) {}
}

// Shared singletons for empty collections in toFullUpdate. Sharing
// references lets diffPlayerUpdate's `a === b` fast paths skip structural
// comparison and avoids per-player-per-tick allocations. The arrays are
// frozen so accidental in-worker mutation throws instead of silently
// corrupting every player's updates; updates crossing to the main thread
// are structured-cloned (clones are mutable). Sets cannot be frozen
// (Set.add ignores freeze) — EMPTY_EMBARGOES must never be mutated.
const EMPTY_NUMBER_ARRAY: number[] = [];
const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_ATTACK_UPDATES: AttackUpdate[] = [];
const EMPTY_ALLIANCE_VIEWS: AllianceView[] = [];
const EMPTY_EMOJIS: EmojiMessage[] = [];
const EMPTY_EMBARGOES = new Set<string>();
/** What each person's screen was last told of their wars, and as of when. */
const diplomacies = new WeakMap<
  Player,
  { version: number; value: Diplomacy }
>();
/** Tiles between two buildings when the test panel lifts the usual rule. */
const LAWLESS_MIN_DIST = 3;
// Reusable buffers for hot loops. The simulation is single-threaded and these
// are fully consumed before any re-entrant call, so sharing is safe.
const NEIGHBOR_SCRATCH: TileRef[] = [0, 0, 0, 0];
const NO_UNITS: readonly Unit[] = [];
const TYPE_SET_SCRATCH = new Set<UnitType>();
// N, S, W, E — the sampling directions used by shoreReachableNeighbors().
const SHORE_DIRECTIONS_DX = [0, 0, -1, 1];
const SHORE_DIRECTIONS_DY = [-1, 1, 0, 0];
Object.freeze(EMPTY_NUMBER_ARRAY);
Object.freeze(EMPTY_STRING_ARRAY);
Object.freeze(EMPTY_ATTACK_UPDATES);
Object.freeze(EMPTY_ALLIANCE_VIEWS);
Object.freeze(EMPTY_EMOJIS);

export class PlayerImpl implements Player {
  public _lastTileChange: number = 0;
  // Bumped on every ownership change of one of this player's tiles (several
  // can happen within one tick, so the tick alone is not a cache key).
  public _tileChangeVersion: number = 0;
  public _pseudo_random: PseudoRandom;

  private _gold: bigint;
  private _troops: bigint;

  /** Cumulative ship-trade revenue (arrival credit for src + dst port owners). */
  private _tradeGold: bigint = 0n;
  /** Cumulative train revenue: own trains + others' trains stopping at own stations. */
  private _trainGold: bigint = 0n;
  /** Cumulative piracy revenue: payouts for captured trade ships. */
  private _piracyGold: bigint = 0n;
  /** Cumulative gold received from all sources (incremented in addGold). */
  private _goldEarned: bigint = 0n;
  /** SovNation: ticks of the EMP missiles fired in the last minute or so. */
  private _empShots: Tick[] = [];

  markedTraitorTick = -1;
  markedDoomsdayClockTick = -1;
  /** Tick territory rot last took land from this player (-1 = never). */
  private rottedAtTick = -1;
  private _betrayalCount: number = 0;

  private embargoes = new Map<PlayerID, Embargo>();

  public _borderTiles = new TileSet();

  public _units: Unit[] = [];
  /** Bumped on every change that can alter a per-type answer over _units: add, remove, ownership
   *  transfer, level-up, construction toggle (see UnitImpl). Keys the memos below. */
  public _myUnitsVersion = 0;
  /**
   * Whether a structure may stand on land that is not its owner's: it lost
   * land, or won or built a structure. Not saved: a restored game looks once
   * more, and finds nothing.
   */
  public _mayBeUnsettled = true;
  /** One was, and nobody could take it: every tile lost is a new try. */
  public _leftBehind = false;
  /** _units by type, in the same order. Null until it is asked for. */
  private unitsByType: Map<UnitType, readonly Unit[]> | null = null;
  private myUnitCountMemo = new Map<
    UnitType,
    { version: number; count: number }
  >();
  private myUnitsOwnedMemo = new Map<
    UnitType,
    { version: number; owned: number }
  >();
  public _tiles = new TileSet();

  public pastOutgoingAllianceRequests: AllianceRequest[] = [];
  private _expiredAlliances: Alliance[] = [];

  private targets_: Target[] = [];

  private outgoingEmojis_: EmojiMessage[] = [];
  private outgoingQuickChats_ = new Map<number, Tick>();

  private sentDonations: Donation[] = [];

  private relations = new Map<Player, number>();

  private lastDeleteUnitTick: Tick = -1;
  private lastEmbargoAllTick: Tick = -1;

  public _incomingAttacks: Attack[] = [];
  public _outgoingAttacks: Attack[] = [];
  public _outgoingLandAttacks: Attack[] = [];

  public _alliances: MutableAlliance[] = [];

  private _spawnTile: TileRef | undefined;
  private _isDisconnected = false;
  private _disconnectSnapshot: DisconnectSnapshot | null = null;
  private _playable = false;

  /**
   * Last PlayerUpdate emitted for this player on the worker→main channel.
   * Used by GameImpl's tick loop to compute field-level diffs. Undefined on
   * first emission (full snapshot sent).
   */
  public lastSentUpdate: PlayerUpdate | undefined;

  constructor(
    private mg: GameImpl,
    private _smallID: number,
    private playerInfo: PlayerInfo,
    startTroops: number,
    private _team: Team | null,
  ) {
    this._troops = toInt(startTroops);
    this._gold = mg.config().startingGold(playerInfo);
    this._pseudo_random = new PseudoRandom(simpleHash(this.playerInfo.id));
  }

  largestClusterBoundingBox: { min: Cell; max: Cell } | null;
  bridgeheads: Bridgehead[] = [];
  /** Its continents(), kept up to date by GameImpl. Not saved. */
  public shoresKept: ShoresKept | null = null;
  /** Set by its LandingExecution, which restores it from a snapshot. */
  landing: LandingStatus | null = null;
  fleetMissions: FleetMission[] = [];
  /** Set by its FleetExecution, again after a restore. */
  private fleet: FleetMissionStatus[] | null = null;

  /**
   * Build a PlayerUpdate for the worker→main wire.
   *
   * The first call for a player returns the full snapshot. Subsequent calls
   * return only fields that changed since the previous call (a partial
   * `{ type, id, ...changedFields }`), or `null` if nothing changed.
   *
   * tilesOwned / gold / troops / goldEarned are excluded from partial
   * updates (they churn for nearly every alive player every tick): when any
   * of them changed, a `[smallID, tilesOwned, gold, troops, goldEarned]`
   * quint is pushed to `statsOut` instead, which GameImpl drains into the
   * transferable `packedPlayerUpdates` buffer. Attack troop counts likewise
   * go to `attackTroopsOut` as `[smallID, direction, index, troops]` quads
   * (→ `packedAttackUpdates`) instead of re-sending whole attack arrays.
   *
   * `lastSentUpdate` is updated to the full snapshot on every call.
   */
  toUpdate(
    statsOut?: number[],
    attackTroopsOut?: number[],
  ): PlayerUpdate | null {
    const full = this.toFullUpdate();
    const prev = this.lastSentUpdate;
    this.lastSentUpdate = full;
    if (prev === undefined) return full;
    if (
      statsOut !== undefined &&
      (prev.tilesOwned !== full.tilesOwned ||
        prev.gold !== full.gold ||
        prev.troops !== full.troops ||
        prev.goldEarned !== full.goldEarned)
    ) {
      // goldEarned gets its own comparison: it can change even when gold
      // nets back to its previous value within one tick (addGold followed
      // by removeGold), and the quint must still flush then.
      statsOut.push(
        full.smallID!,
        full.tilesOwned!,
        Number(full.gold),
        full.troops!,
        Number(full.goldEarned),
      );
    }
    if (attackTroopsOut !== undefined) {
      packAttackTroopDeltas(
        prev.outgoingAttacks,
        full.outgoingAttacks,
        full.smallID!,
        ATTACK_DELTA_OUTGOING,
        attackTroopsOut,
      );
      packAttackTroopDeltas(
        prev.incomingAttacks,
        full.incomingAttacks,
        full.smallID!,
        ATTACK_DELTA_INCOMING,
        attackTroopsOut,
      );
    }
    return diffPlayerUpdate(prev, full);
  }

  private toFullUpdate(): PlayerUpdate {
    // Empty collections reuse shared singletons (EMPTY_*) so
    // diffPlayerUpdate's reference fast paths hit and nothing is allocated.
    // This runs for every player every tick; most collections are empty for
    // most players. The singletons are never mutated — updates are
    // structured-cloned before leaving the worker.
    let outgoingAllianceRequests = EMPTY_STRING_ARRAY;
    for (const ar of this.mg.allianceRequests) {
      if (ar.requestor() === this) {
        if (outgoingAllianceRequests === EMPTY_STRING_ARRAY) {
          outgoingAllianceRequests = [];
        }
        outgoingAllianceRequests.push(ar.recipient().id());
      }
    }

    const alliances = this.alliances();
    let allies = EMPTY_NUMBER_ARRAY;
    let allianceViews = EMPTY_ALLIANCE_VIEWS;
    if (alliances.length > 0) {
      allies = alliances.map((a) => a.other(this).smallID());
      const extensionCutoff =
        this.mg.ticks() + this.mg.config().allianceExtensionPromptOffset();
      allianceViews = alliances.map(
        (a) =>
          ({
            id: a.id(),
            other: a.other(this).id(),
            createdAt: a.createdAt(),
            expiresAt: a.expiresAt(),
            hasExtensionRequest: a.expiresAt() <= extensionCutoff,
          }) satisfies AllianceView,
      );
    }

    let embargoes = EMPTY_EMBARGOES;
    if (this.embargoes.size > 0) {
      embargoes = new Set<string>();
      for (const id of this.embargoes.keys()) {
        embargoes.add(id.toString());
      }
    }

    let targets = EMPTY_NUMBER_ARRAY;
    if (this.targets_.length > 0) {
      const t = this.targets();
      if (t.length > 0) {
        targets = t.map((p) => p.smallID());
      }
    }

    let outgoingEmojis = EMPTY_EMOJIS;
    if (this.outgoingEmojis_.length > 0) {
      const e = this.outgoingEmojis();
      if (e.length > 0) {
        outgoingEmojis = e;
      }
    }

    const outgoingAttacks =
      this._outgoingAttacks.length === 0
        ? EMPTY_ATTACK_UPDATES
        : this._outgoingAttacks.map((a) => {
            return {
              attackerID: a.attacker().smallID(),
              targetID: a.target().smallID(),
              troops: a.troops(),
              id: a.id(),
              retreating: a.retreating(),
            } satisfies AttackUpdate;
          });

    let incomingAttacks = EMPTY_ATTACK_UPDATES;
    if (this._incomingAttacks.length > 0) {
      const incoming = this.incomingAttacks();
      if (incoming.length > 0) {
        incomingAttacks = incoming.map((a) => {
          return {
            attackerID: a.attacker().smallID(),
            targetID: a.target().smallID(),
            troops: a.troops(),
            id: a.id(),
            retreating: a.retreating(),
          } satisfies AttackUpdate;
        });
      }
    }

    // OFM live standings: elimination info is stored on the player's stats
    // (set live in the sim via mg.stats()), surfaced here so it rides the live
    // PlayerUpdate every tick rather than only appearing in the game-end record.
    const deathStats = this.mg.stats().getPlayerStats(this);

    return {
      type: GameUpdateType.Player,
      clientID: this.clientID(),
      name: this.name(),
      displayName: this.displayName(),
      clanTag: this.clanTag(),
      nationFlag: this.nationFlag(),
      id: this.id(),
      team: this.team() ?? undefined,
      smallID: this.smallID(),
      playerType: this.type(),
      isAlive: this.isAlive(),
      isDisconnected: this.isDisconnected(),
      killedBy: deathStats?.killedBy ?? null,
      deathPosition: deathStats?.deathPosition ?? null,
      tilesOwned: this.numTilesOwned(),
      gold: this._gold,
      tradeGold: this._tradeGold,
      trainGold: this._trainGold,
      piracyGold: this._piracyGold,
      goldEarned: this._goldEarned,
      troops: this.troops(),
      allies: allies,
      embargoes: embargoes,
      isTraitor: this.isTraitor(),
      traitorRemainingTicks: this.getTraitorRemainingTicks(),
      inDoomsdayClock: this.inDoomsdayClock(),
      isDecaying: this.isDecaying(),
      markedDoomsdayClockTick: this.markedDoomsdayClockTick,
      targets: targets,
      outgoingEmojis: outgoingEmojis,
      outgoingAttacks: outgoingAttacks,
      incomingAttacks: incomingAttacks,
      outgoingAllianceRequests: outgoingAllianceRequests,
      alliances: allianceViews,
      hasSpawned: this.hasSpawned(),
      spawnTile: this._spawnTile,
      betrayals: this._betrayalCount,
      lastDeleteUnitTick: this.lastDeleteUnitTick,
      isLobbyCreator: this.isLobbyCreator(),
      playable: this._playable,
      // Only a person's client reads it, to explain and draw the rule.
      continents:
        this.type() === PlayerType.Human ? this.continents() : undefined,
      landing: this.type() === PlayerType.Human ? this.landing : undefined,
      fleet: this.type() === PlayerType.Human ? this.fleet : undefined,
      diplomacy:
        this.type() === PlayerType.Human ? this.diplomacy() : undefined,
      influence: this.mg
        .influences()
        .shown(this._smallID, this.type() === PlayerType.Human),
    };
  }

  /** Its wars, peaces and offers of peace, made again only when one changed. */
  private diplomacy(): Diplomacy {
    const wars = this.mg.wars();
    const last = diplomacies.get(this);
    if (last?.version === wars.version()) return last.value;
    const now: Diplomacy = {
      wars: wars.enemiesOf(this),
      peaces: wars.peacesOf(this).map((id) => ({
        with: id,
        until: wars.peaceUntil(this, this.mg.playerBySmallID(id) as Player),
      })),
      offers: wars
        .offersTo(this)
        .map(({ from, at }) => ({ from, until: at + PEACE_OFFER_TICKS })),
    };
    // Everyone's wars share one version: most changes are not ours.
    const same = JSON.stringify(now) === JSON.stringify(last?.value);
    const value = same ? last!.value : now;
    diplomacies.set(this, { version: wars.version(), value });
    return value;
  }

  smallID(): number {
    return this._smallID;
  }

  /** Every piece of its land has a border, so its borders say it all. */
  boatsWaiting(): readonly TileRef[] {
    return armyField(this.mg)?.boatsWaiting(this) ?? [];
  }

  setLanding(landing: LandingStatus | null): void {
    this.landing = landing;
  }

  troopsSent(): number {
    let n = 0;
    for (const attack of this._outgoingAttacks) n += attack.troops();
    for (const unit of this.units(...TROOP_CARRIERS)) n += unit.troops();
    return n;
  }

  setFleet(status: FleetMissionStatus[] | null): void {
    this.fleet = status;
  }

  levied(): number | null {
    return levyUnderArms(this.mg, this);
  }

  continents(): number {
    const config = this.mg.config();
    if (!config.continents() || config.isLawless(this)) return ALL_SHORES;
    this.shoresKept ??= new ShoresKept(this.mg, this._borderTiles);
    return this.shoresKept.read();
  }

  name(): string {
    return this.playerInfo.name;
  }
  displayName(): string {
    return this.playerInfo.displayName;
  }
  clanTag(): string | null {
    return this.playerInfo.clanTag;
  }
  nationFlag(): string | null {
    return this.playerInfo.nationFlag;
  }
  clientID(): ClientID | null {
    return this.playerInfo.clientID;
  }

  id(): PlayerID {
    return this.playerInfo.id;
  }

  type(): PlayerType {
    return this.playerInfo.playerType;
  }

  units(): Unit[];
  units(types: readonly UnitType[]): Unit[];
  units(type: UnitType, type2?: UnitType, type3?: UnitType): Unit[];
  units(
    first?: UnitType | readonly UnitType[],
    second?: UnitType,
    third?: UnitType,
  ): Unit[] {
    if (first === undefined) {
      return this._units;
    }

    if (Array.isArray(first)) {
      const types = first as readonly UnitType[];
      if (types.length === 0) return this._units;
      return this.collectUnits(types, []);
    }
    const type = first as UnitType;
    if (second === undefined) return this.unitsOfType(type).slice();
    return this.collectUnits(
      third === undefined ? [type, second] : [type, second, third],
      [],
    );
  }

  /**
   * Its units of a type, in the order of _units. The list is the memo itself:
   * to read, never to change. Nations, ports and ships ask for a dozen of
   * them a tick, and a large country's trains and shells come and go all the
   * time: a unit more or less only makes a new list of its own type.
   */
  unitsOfType(type: UnitType): readonly Unit[] {
    if (this.unitsByType === null) {
      const lists = new Map<UnitType, Unit[]>();
      for (const u of this._units) {
        const list = lists.get(u.type());
        if (list === undefined) lists.set(u.type(), [u]);
        else list.push(u);
      }
      this.unitsByType = lists;
    }
    return this.unitsByType.get(type) ?? NO_UNITS;
  }

  /** `u` is its own from now on. */
  unitJoined(u: Unit): void {
    this._units.push(u);
    this._myUnitsVersion++;
    this.unitsByType?.set(u.type(), [...this.unitsOfType(u.type()), u]);
  }

  /** `u` is gone, or someone else's. */
  unitLeft(u: Unit): void {
    this._units = this._units.filter((other) => other !== u);
    this._myUnitsVersion++;
    this.unitsByType?.set(
      u.type(),
      this.unitsOfType(u.type()).filter((other) => other !== u),
    );
  }

  /** Adds its units of `types` to `out`, in the order of _units. */
  collectUnits(types: readonly UnitType[], out: Unit[]): Unit[] {
    let only: readonly Unit[] = NO_UNITS;
    for (const type of types) {
      const list = this.unitsOfType(type);
      if (list.length === 0 || list === only) continue;
      if (only.length > 0) {
        // Two types or more: their order is that of the whole list.
        const wanted = TYPE_SET_SCRATCH;
        wanted.clear();
        for (const t of types) wanted.add(t);
        for (const u of this._units) if (wanted.has(u.type())) out.push(u);
        return out;
      }
      only = list;
    }
    for (const u of only) out.push(u);
    return out;
  }

  private numUnitsConstructed: Partial<Record<UnitType, number>> = {};
  private recordUnitConstructed(type: UnitType): void {
    if (this.numUnitsConstructed[type] !== undefined) {
      this.numUnitsConstructed[type]++;
    } else {
      this.numUnitsConstructed[type] = 1;
    }
  }

  // Count of units built by the player, including those still under
  // construction. recordUnitConstructed() is called in buildUnit() the moment a
  // unit is created (while still under construction), so numUnitsConstructed
  // already accounts for in-progress builds — don't re-count them.
  unitsConstructed(type: UnitType): number {
    return this.numUnitsConstructed[type] ?? 0;
  }

  // Count of units owned by the player, not including construction
  unitCount(type: UnitType): number {
    // Every train station asked for the owner's factory count every tick — a walk
    // over the whole unit list per station (~2 % of a long headless game).
    const memo = this.myUnitCountMemo.get(type);
    if (memo !== undefined && memo.version === this._myUnitsVersion) {
      return memo.count;
    }
    let total = 0;
    for (const unit of this.unitsOfType(type)) total += unit.level();
    this.myUnitCountMemo.set(type, {
      version: this._myUnitsVersion,
      count: total,
    });
    return total;
  }

  // Count of units owned by the player, including construction
  unitsOwned(type: UnitType): number {
    const memo = this.myUnitsOwnedMemo.get(type);
    if (memo !== undefined && memo.version === this._myUnitsVersion) {
      return memo.owned;
    }
    let total = 0;
    for (const unit of this.unitsOfType(type)) {
      if (unit.isUnderConstruction() && !unit.isConverting()) {
        total++;
      } else {
        total += unit.level();
      }
    }
    this.myUnitsOwnedMemo.set(type, {
      version: this._myUnitsVersion,
      owned: total,
    });
    return total;
  }

  empShotsLately(): number {
    const since = this.mg.ticks() - EMP_PRICE_TICKS;
    let n = 0;
    for (const tick of this._empShots) if (tick > since) n++;
    return n;
  }

  noteEmpShot(): void {
    const now = this.mg.ticks();
    this._empShots = this._empShots.filter((t) => t > now - EMP_PRICE_TICKS);
    this._empShots.push(now);
  }

  /** Whom the land next to its own belongs to (0: water or no one), as last
   *  looked at in full, and what the map was like then. */
  private touching: {
    territory: number;
    water: number;
    crossing: number;
    owners: Set<number> | null;
  } | null = null;

  sharesBorderWith(other: Player | TerraNullius): boolean {
    const otherID = other.smallID();
    const map = this.mg.map();
    const territory = this.mg.territoryVersion();
    const water = map.waterVersion();
    const crossing = map.crossingVersion();
    const last = this.touching;
    if (
      last === null ||
      last.territory !== territory ||
      last.water !== water ||
      last.crossing !== crossing
    ) {
      // Asked once, it stops at the first tile that answers. Asked again of
      // someone else with the map unchanged, as nations do of everyone in
      // turn, a look at the whole border answers for all.
      this.touching = { territory, water, crossing, owners: null };
      return this.touches(otherID);
    }
    last.owners ??= this.ownersTouched();
    return last.owners.has(otherID);
  }

  private ownersTouched(): Set<number> {
    const map = this.mg.map();
    const owners = new Set<number>();
    // Neighbors come in long runs of the same.
    let before = -1;
    const visit = (tile: TileRef) => {
      const owner = map.ownerID(tile);
      if (owner === before) return;
      before = owner;
      owners.add(owner);
    };
    const nbuf = NEIGHBOR_SCRATCH;
    this._borderTiles.forEach((border) => {
      const n = map.neighbors4(border, nbuf);
      for (let i = 0; i < n; i++) visit(nbuf[i]);
      const over = map.frontsAcross(border);
      for (let i = 0; i < over.length; i++) visit(over[i]);
    });
    return owners;
  }

  private touches(otherID: number): boolean {
    const map = this.mg.map();
    const nbuf = NEIGHBOR_SCRATCH;
    for (const border of this._borderTiles) {
      const n = map.neighbors4(border, nbuf);
      for (let i = 0; i < n; i++) {
        if (map.ownerID(nbuf[i]) === otherID) {
          return true;
        }
      }
      for (const far of map.frontsAcross(border)) {
        if (map.ownerID(far) === otherID) return true;
      }
    }
    return false;
  }

  numTilesOwned(): number {
    return this._tiles.size;
  }

  tiles(): ReadonlyTileSet {
    return this._tiles;
  }

  borderTiles(): ReadonlyTileSet {
    return this._borderTiles;
  }

  private nearbyMemo: {
    version: number;
    waterVersion: number;
    crossingVersion: number;
    result: (Player | TerraNullius)[];
  } | null = null;

  nearby(): (Player | TerraNullius)[] {
    // Nation AI asks several times per tick (maybeAttack, attackBestTarget,
    // attackBots, ...) with no map change in between; the answer depends on
    // tile ownership and fallout (covered by territoryVersion) and on the
    // land/water/shoreline terrain. Live nuke floods mutate the latter through
    // WaterManager on the raw GameMap — bypassing GameImpl's bump — so the
    // map's waterVersion() is a second key, which every conversion advances.
    const version = this.mg.territoryVersion();
    const waterVersion = this.mg.map().waterVersion();
    const crossingVersion = this.mg.map().crossingVersion();
    if (
      this.nearbyMemo !== null &&
      this.nearbyMemo.version === version &&
      this.nearbyMemo.waterVersion === waterVersion &&
      this.nearbyMemo.crossingVersion === crossingVersion
    ) {
      return this.nearbyMemo.result.slice();
    }
    const result = this.computeNearby();
    this.nearbyMemo = { version, waterVersion, crossingVersion, result };
    return result.slice();
  }

  private computeNearby(): (Player | TerraNullius)[] {
    const ns: Set<Player | TerraNullius> = new Set();
    const map = this.mg.map();
    const { count, theirs } = contactsOf(this.mg, this);
    // They come in long runs of the same.
    let before = -1;
    for (let i = 0; i < count; i++) {
      const owner = map.ownerID(theirs[i]);
      if (owner === before) continue;
      if (owner === 0 && map.hasFallout(theirs[i])) continue;
      before = owner;
      ns.add(this.mg.playerBySmallID(owner) satisfies Player | TerraNullius);
    }
    this.addShoreReachable(ns);
    return Array.from(ns);
  }

  // Samples every 10th border tile for shore tiles, checks the tile 5 steps
  // away in each cardinal direction that immediately enters water, to detect
  // players separated by a small river (up to 4 water tiles wide)
  private addShoreReachable(ns: Set<Player | TerraNullius>): void {
    const map = this.mg.map();
    const width = map.width();
    const height = map.height();
    const tiles = this._borderTiles.toArray();
    let shoreIdx = 0;
    for (let i = 0; i < tiles.length; i++) {
      const border = tiles[i];
      if (!map.isShore(border)) continue;
      // Visit every 10th shore tile.
      if (shoreIdx++ % 10 !== 0) continue;

      const bx = border % width;
      const by = (border - bx) / width;

      for (let d = 0; d < 4; d++) {
        const dx = SHORE_DIRECTIONS_DX[d];
        const dy = SHORE_DIRECTIONS_DY[d];
        // On the map five steps away, so on it all the way there.
        const nx = bx + dx * 5;
        const ny = by + dy * 5;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        // Only follow directions that immediately enter water; the others
        // are covered by the contacts.
        const step = dy * width + dx;
        if (!map.isWater(border + step)) continue;
        const tile = border + 5 * step;
        if (!map.isLand(tile)) continue;
        if (map.isImpassable(tile)) continue;
        const owner = map.ownerID(tile);
        if (owner === this._smallID) continue;
        if (owner === 0 && map.hasFallout(tile)) continue;
        ns.add(this.mg.playerBySmallID(owner) satisfies Player | TerraNullius);
      }
    }
  }

  isPlayer(): this is Player {
    return true as const;
  }
  setTroops(troops: number) {
    this._troops = toInt(troops);
  }
  conquer(tile: TileRef) {
    this.mg.conquer(this, tile);
  }
  orderRetreat(id: string) {
    const attack = this._outgoingAttacks.find((attack) => attack.id() === id);
    if (!attack) {
      console.warn(`Didn't find outgoing attack with id ${id}`);
      return;
    }
    attack.orderRetreat();
  }
  executeRetreat(id: string): void {
    const attack = this._outgoingAttacks.find((attack) => attack.id() === id);
    // Execution is delayed so it's not an error that the attack does not exist.
    if (!attack) {
      return;
    }
    attack.executeRetreat();
  }
  relinquish(tile: TileRef) {
    if (this.mg.owner(tile) !== this) {
      throw new Error(`Cannot relinquish tile not owned by this player`);
    }
    this.mg.relinquish(tile);
  }
  info(): PlayerInfo {
    return this.playerInfo;
  }
  setPlayerInfo(info: PlayerInfo): void {
    this.playerInfo = info;
  }

  isLobbyCreator(): boolean {
    return this.playerInfo.isLobbyCreator;
  }

  playable(): boolean {
    return this._playable;
  }

  setPlayable(playable: boolean): void {
    this._playable = playable;
  }

  isAlive(): boolean {
    return this._tiles.size > 0;
  }

  hasSpawned(): boolean {
    return this._spawnTile !== undefined;
  }

  setSpawnTile(spawnTile: TileRef): void {
    this._spawnTile = spawnTile;
  }

  spawnTile(): TileRef | undefined {
    return this._spawnTile;
  }

  incomingAllianceRequests(): AllianceRequest[] {
    return this.mg.allianceRequests.filter((ar) => ar.recipient() === this);
  }

  outgoingAllianceRequests(): AllianceRequest[] {
    return this.mg.allianceRequests.filter((ar) => ar.requestor() === this);
  }

  alliances(): MutableAlliance[] {
    return this._alliances;
  }

  expiredAlliances(): Alliance[] {
    return [...this._expiredAlliances];
  }

  allies(): Player[] {
    return this.alliances().map((a) => a.other(this));
  }

  isAlliedWith(other: Player): boolean {
    if (other === this) {
      return false;
    }
    return this.allianceWith(other) !== null;
  }

  allianceWith(other: Player): MutableAlliance | null {
    if (other === this) {
      return null;
    }
    return (
      this.alliances().find(
        (a) => a.recipient() === other || a.requestor() === other,
      ) ?? null
    );
  }

  allianceInfo(other: Player): AllianceInfo | null {
    const alliance = this.allianceWith(other);
    if (!alliance) {
      return null;
    }
    const inExtensionWindow =
      alliance.expiresAt() <=
      this.mg.ticks() + this.mg.config().allianceExtensionPromptOffset();
    const canExtend =
      !this.isDisconnected() &&
      !other.isDisconnected() &&
      this.isAlive() &&
      other.isAlive() &&
      inExtensionWindow &&
      !alliance.agreedToExtend(this);
    return {
      expiresAt: alliance.expiresAt(),
      inExtensionWindow,
      myPlayerAgreedToExtend: alliance.agreedToExtend(this),
      otherAgreedToExtend: alliance.agreedToExtend(other),
      canExtend,
    };
  }

  canSendAllianceRequest(other: Player): boolean {
    if (this.mg.config().disableAlliances()) {
      return false;
    }
    if (other === this) {
      return false;
    }
    // SovNation: alliances are a pact between two people. Nations and tribes
    // never ally with anyone; they weigh their neighbours instead (the
    // rapport de force, nation/NationStance.ts).
    if (this.type() !== PlayerType.Human || other.type() !== PlayerType.Human) {
      return false;
    }
    if (this.isDisconnected() || other.isDisconnected()) {
      // Disconnected players are marked as not-friendly even if they are allies,
      // so we need to return early if either player is disconnected.
      // Otherwise we could end up sending an alliance request to someone
      // we are already allied with.
      return false;
    }
    if (this.isFriendly(other) || !this.isAlive()) {
      return false;
    }

    const hasPending = this.outgoingAllianceRequests().some(
      (ar) => ar.recipient() === other,
    );

    if (hasPending) {
      return false;
    }

    const hasIncoming = this.incomingAllianceRequests().some(
      (ar) => ar.requestor() === other,
    );

    if (hasIncoming) {
      return true;
    }

    const recent = this.pastOutgoingAllianceRequests
      .filter((ar) => ar.recipient() === other)
      .sort((a, b) => b.createdAt() - a.createdAt());

    if (recent.length === 0) {
      return true;
    }

    const delta = this.mg.ticks() - recent[0].createdAt();

    return delta >= this.mg.config().allianceRequestCooldown();
  }

  breakAlliance(alliance: MutableAlliance): void {
    this.mg.breakAlliance(this, alliance);
  }

  removeAllAlliances(): void {
    this.mg.removeAlliancesByPlayerSilently(this);
  }

  isTraitor(): boolean {
    return this.getTraitorRemainingTicks() > 0;
  }

  getTraitorRemainingTicks(): number {
    if (this.markedTraitorTick < 0) return 0;
    const elapsed = this.mg.ticks() - this.markedTraitorTick;
    const duration = this.mg.config().traitorDuration();
    const remaining = duration - elapsed;
    return remaining > 0 ? remaining : 0;
  }

  markTraitor(): void {
    this.markedTraitorTick = this.mg.ticks();
    this._betrayalCount++; // Keep count for Nations too

    // Record stats (only for real Humans)
    this.mg.stats().betray(this);
  }

  // A dead player is never "in doomsday clock": nothing clears the mark on death
  // (the execution only processes alive contenders), so gate on isAlive() to
  // avoid a stuck skull/panel and per-tick update churn for eliminated players.
  inDoomsdayClock(): boolean {
    return this.isAlive() && this.markedDoomsdayClockTick >= 0;
  }

  // Ticks spent continuously below the doomsday-clock bar (0 when not marked or dead).
  doomsdayClockTicks(): number {
    return this.inDoomsdayClock()
      ? this.mg.ticks() - this.markedDoomsdayClockTick
      : 0;
  }

  enterDoomsdayClock(): void {
    if (this.markedDoomsdayClockTick < 0) {
      this.markedDoomsdayClockTick = this.mg.ticks();
    }
  }

  clearDoomsdayClock(): void {
    this.markedDoomsdayClockTick = -1;
    this.rottedAtTick = -1;
  }

  markRotted(): void {
    this.rottedAtTick = this.mg.ticks();
  }

  // Territory actively rotting. Stamped by the execution rather than derived from
  // troops vs the floor: that is a knife-edge equality (the drain lands exactly ON
  // the floor) and the floor moves as rot shrinks the cap, so a client-side copy
  // flickers.
  isDecaying(): boolean {
    if (!this.inDoomsdayClock() || this.rottedAtTick < 0) return false;
    return this.mg.ticks() - this.rottedAtTick <= DECAY_CUE_GRACE_TICKS;
  }

  betrayals(): number {
    return this._betrayalCount;
  }

  createAllianceRequest(recipient: Player): AllianceRequest | null {
    if (this.isAlliedWith(recipient)) {
      throw new Error(`cannot create alliance request, already allies`);
    }
    return this.mg.createAllianceRequest(this, recipient satisfies Player);
  }

  relation(other: Player): Relation {
    if (other === this) {
      throw new Error(`cannot get relation with self: ${this}`);
    }
    const relation = this.relations.get(other) ?? 0;
    return this.relationFromValue(relation);
  }

  private relationFromValue(relationValue: number): Relation {
    if (relationValue < -50) {
      return Relation.Hostile;
    }
    if (relationValue < 0) {
      return Relation.Distrustful;
    }
    if (relationValue < 50) {
      return Relation.Neutral;
    }
    return Relation.Friendly;
  }

  allRelationsSorted(): { player: Player; relation: Relation }[] {
    return Array.from(this.relations, ([k, v]) => ({ player: k, relation: v }))
      .filter((r) => r.player.isAlive())
      .sort((a, b) => a.relation - b.relation)
      .map((r) => ({
        player: r.player,
        relation: this.relationFromValue(r.relation),
      }));
  }

  updateRelation(other: Player, delta: number): void {
    if (other === this) {
      throw new Error(`cannot update relation with self: ${this}`);
    }
    const relation = this.relations.get(other) ?? 0;
    const newRelation = within(relation + delta, -100, 100);
    this.relations.set(other, newRelation);
  }

  decayRelations() {
    this.relations.forEach((r: number, p: Player) => {
      if (r === 0) return;
      const sign = -1 * Math.sign(r);
      const delta = 0.05;
      r += sign * delta;
      if (Math.abs(r) < delta * 2) {
        r = 0;
      }
      this.relations.set(p, r);
    });
  }

  canTarget(other: Player): boolean {
    if (this === other) {
      return false;
    }
    if (this.isFriendly(other)) {
      return false;
    }
    for (const t of this.targets_) {
      if (this.mg.ticks() - t.tick < this.mg.config().targetCooldown()) {
        return false;
      }
    }
    return true;
  }

  target(other: Player): void {
    this.targets_.push({ tick: this.mg.ticks(), target: other });
    this.mg.target(this, other);
  }

  targets(): Player[] {
    return this.targets_
      .filter(
        (t) => this.mg.ticks() - t.tick < this.mg.config().targetDuration(),
      )
      .map((t) => t.target);
  }

  transitiveTargets(): Player[] {
    const ts = this.alliances()
      .map((a) => a.other(this))
      .flatMap((ally) => ally.targets());
    ts.push(...this.targets());
    return [...new Set(ts)] satisfies Player[];
  }

  sendEmoji(recipient: Player | typeof AllPlayers, emoji: string): void {
    if (recipient === this) {
      throw Error(`Cannot send emoji to oneself: ${this}`);
    }
    const msg: EmojiMessage = {
      message: emoji,
      senderID: this.smallID(),
      recipientID: recipient === AllPlayers ? recipient : recipient.smallID(),
      createdAt: this.mg.ticks(),
    };
    this.outgoingEmojis_.push(msg);
    this.mg.sendEmojiUpdate(msg);
  }

  outgoingEmojis(): EmojiMessage[] {
    return this.outgoingEmojis_
      .filter(
        (e) =>
          this.mg.ticks() - e.createdAt <
          this.mg.config().emojiMessageDuration(),
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  canSendEmoji(recipient: Player | typeof AllPlayers): boolean {
    if (recipient === this) {
      return false;
    }
    // SovNation: nations and tribes don't read emojis, so a person sends
    // them only to other people (or to everyone).
    if (
      recipient !== AllPlayers &&
      this.type() === PlayerType.Human &&
      recipient.type() !== PlayerType.Human
    ) {
      return false;
    }
    const recipientID =
      recipient === AllPlayers ? AllPlayers : recipient.smallID();
    const window = this.mg.config().emojiMessageWindow();
    const recent = this.outgoingEmojis_.filter(
      (msg) =>
        msg.recipientID === recipientID &&
        this.mg.ticks() - msg.createdAt < window,
    ).length;
    // Nations reply to emojis and pace their own with this check, so they
    // keep one per window rather than replying to every emoji in a batch.
    const limit =
      this.type() === PlayerType.Human
        ? this.mg.config().emojiMessageLimit()
        : 1;
    return recent < limit;
  }

  canSendQuickChat(recipient: Player): boolean {
    if (recipient === this) {
      return false;
    }
    const lastSentAt = this.outgoingQuickChats_.get(recipient.smallID());
    return (
      lastSentAt === undefined ||
      this.mg.ticks() - lastSentAt >= this.mg.config().quickChatCooldown()
    );
  }

  recordQuickChat(recipient: Player): void {
    this.outgoingQuickChats_.set(recipient.smallID(), this.mg.ticks());
  }

  canDonateGold(recipient: Player): boolean {
    if (recipient === this) {
      return false;
    }
    if (
      !this.isAlive() ||
      !recipient.isAlive() ||
      !this.isFriendly(recipient)
    ) {
      return false;
    }
    if (
      recipient.type() === PlayerType.Human &&
      this.mg.config().donateGold() === false
    ) {
      return false;
    }
    return this.donationWait(recipient) === 0;
  }

  canDonateTroops(recipient: Player): boolean {
    if (recipient === this) {
      return false;
    }
    if (
      !this.isAlive() ||
      !recipient.isAlive() ||
      !this.isFriendly(recipient)
    ) {
      return false;
    }
    if (
      recipient.type() === PlayerType.Human &&
      this.mg.config().donateTroops() === false
    ) {
      return false;
    }
    return this.donationWait(recipient) === 0;
  }

  donationWait(recipient: Player): Tick {
    let wait = 0;
    for (const donation of this.sentDonations) {
      if (donation.recipient !== recipient) continue;
      const since = this.mg.ticks() - donation.tick;
      wait = Math.max(wait, this.mg.config().donateCooldown() - since);
    }
    return wait;
  }

  donateTroops(recipient: Player, troops: number): boolean {
    // Defense-in-depth: canDonateTroops already checks this, but guard here too
    // to prevent self-donation if the method is called directly.
    if (recipient === this) return false;
    if (troops <= 0) return false;
    const removed = this.removeTroops(troops);
    if (removed === 0) return false;
    recipient.addTroops(removed);
    levyGaveAway(this.mg, this, removed);

    this.sentDonations.push(new Donation(recipient, this.mg.ticks()));
    this.mg.addUpdate({
      type: GameUpdateType.DonateEvent,
      donationType: "troops",
      senderId: this.id(),
      recipientId: recipient.id(),
      amount: BigInt(removed),
    });
    return true;
  }

  donateGold(recipient: Player, gold: Gold): boolean {
    // Defense-in-depth: canDonateGold already checks this, but guard here too
    // to prevent self-donation if the method is called directly.
    if (recipient === this) return false;
    if (gold <= 0n) return false;
    const removed = this.removeGold(gold);
    if (removed === 0n) return false;
    // Must be read before addGold: the recipient's balance at this instant is
    // the only chance to record how broke they were when the gold landed.
    const recipientGoldBefore = recipient.gold();
    recipient.addGold(removed);
    if (this.mg.config().wonders()) noteGift(this.mg, recipient, removed);
    this.mg
      .stats()
      .goldDonationReceived(recipient, removed, recipientGoldBefore);

    this.sentDonations.push(new Donation(recipient, this.mg.ticks()));
    this.mg.addUpdate({
      type: GameUpdateType.DonateEvent,
      donationType: "gold",
      senderId: this.id(),
      recipientId: recipient.id(),
      amount: removed,
    });
    return true;
  }

  canDeleteUnit(): boolean {
    return (
      this.mg.ticks() - this.lastDeleteUnitTick >=
      this.mg.config().deleteUnitCooldown()
    );
  }

  recordDeleteUnit(): void {
    this.lastDeleteUnitTick = this.mg.ticks();
  }

  canEmbargoAll(): boolean {
    // Cooldown gate
    if (
      this.mg.ticks() - this.lastEmbargoAllTick <
      this.mg.config().embargoAllCooldown()
    ) {
      return false;
    }
    // At least one eligible player exists
    for (const p of this.mg.players()) {
      if (p.id() === this.id()) continue;
      if (p.type() === PlayerType.Bot) continue;
      if (this.isOnSameTeam(p)) continue;
      if (this.isAlliedWith(p)) continue;
      return true;
    }
    return false;
  }

  recordEmbargoAll(): void {
    this.lastEmbargoAllTick = this.mg.ticks();
  }

  hasEmbargoAgainst(other: Player): boolean {
    return this.embargoes.has(other.id());
  }

  hasManualEmbargoAgainst(other: Player): boolean {
    return this.embargoes.get(other.id())?.isTemporary === false;
  }

  canTrade(other: Player): boolean {
    const embargo =
      other.hasEmbargoAgainst(this) || this.hasEmbargoAgainst(other);
    if (embargo || other.id() === this.id()) return false;
    // SovNation: the world stopped trading with one of them (Influence).
    return !isCutOff(this.mg, this) && !isCutOff(this.mg, other);
  }

  getEmbargoes(): Embargo[] {
    return [...this.embargoes.values()];
  }

  addEmbargo(other: Player, isTemporary: boolean): void {
    const embargo = this.embargoes.get(other.id());
    if (embargo !== undefined && !embargo.isTemporary) return;

    this.mg.addUpdate({
      type: GameUpdateType.EmbargoEvent,
      event: "start",
      playerID: this.smallID(),
      embargoedID: other.smallID(),
    });

    this.embargoes.set(other.id(), {
      createdAt: this.mg.ticks(),
      isTemporary: isTemporary,
      target: other,
    });
  }

  stopEmbargo(other: Player): void {
    this.embargoes.delete(other.id());
    this.mg.addUpdate({
      type: GameUpdateType.EmbargoEvent,
      event: "stop",
      playerID: this.smallID(),
      embargoedID: other.smallID(),
    });
  }

  endTemporaryEmbargo(other: Player): void {
    const embargo = this.embargoes.get(other.id());
    if (embargo !== undefined && !embargo.isTemporary) return;

    this.stopEmbargo(other);
  }

  tradingPartners(): Player[] {
    return this.mg
      .players()
      .filter((other) => other !== this && this.canTrade(other));
  }

  team(): Team | null {
    return this._team;
  }

  setTeam(team: Team | null): void {
    this._team = team;
  }

  isOnSameTeam(other: Player): boolean {
    if (other === this) {
      return false;
    }
    if (this.team() === null || other.team() === null) {
      return false;
    }
    if (this.team() === ColoredTeams.Bot || other.team() === ColoredTeams.Bot) {
      return false;
    }
    return this._team === other.team();
  }

  isFriendly(other: Player, treatAFKFriendly: boolean = false): boolean {
    if (other === this) {
      return true;
    }
    if (other.isDisconnected() && !treatAFKFriendly) {
      return false;
    }
    return this.isOnSameTeam(other) || this.isAlliedWith(other);
  }

  isPeacefulWith(other: Player): boolean {
    return (
      this.isFriendly(other) ||
      this.mg.wars().atPeace(this, other) ||
      this.mg.config().cheatShields(other, this)
    );
  }

  gold(): Gold {
    return this._gold;
  }

  tradeGold(): Gold {
    return this._tradeGold;
  }

  addTradeGold(toAdd: Gold): void {
    this._tradeGold += toAdd;
  }

  trainGold(): Gold {
    return this._trainGold;
  }

  addTrainGold(toAdd: Gold): void {
    this._trainGold += toAdd;
  }

  piracyGold(): Gold {
    return this._piracyGold;
  }

  addPiracyGold(toAdd: Gold): void {
    this._piracyGold += toAdd;
  }

  goldEarned(): Gold {
    return this._goldEarned;
  }

  setGold(gold: Gold): void {
    this._gold = gold;
  }

  addGold(toAdd: Gold, tile?: TileRef): void {
    this._gold += toAdd;
    // Every gold grant flows through here (workers, trade, trains, piracy,
    // conquest, donations) — track lifetime income for the leaderboard's
    // "Gold Income/min" column. Starting gold is assigned directly to the
    // field in the constructor and deliberately does not count as income.
    this._goldEarned += toAdd;
    if (tile) {
      this.mg.addUpdate({
        type: GameUpdateType.BonusEvent,
        player: this.id(),
        tile,
        gold: Number(toAdd),
        troops: 0,
      });
    }
  }

  removeGold(toRemove: Gold): Gold {
    if (toRemove <= 0n) {
      return 0n;
    }
    const actualRemoved = minInt(this._gold, toRemove);
    this._gold -= actualRemoved;
    return actualRemoved;
  }

  troops(): number {
    return Number(this._troops);
  }

  addTroops(troops: number): void {
    if (troops < 0) {
      this.removeTroops(-1 * troops);
      return;
    }
    this._troops += toInt(troops);
  }
  removeTroops(troops: number): number {
    if (troops <= 0) {
      return 0;
    }
    const toRemove = minInt(this._troops, toInt(troops));
    this._troops -= toRemove;
    return Number(toRemove);
  }

  captureUnit(unit: Unit): void {
    if (unit.owner() === this) {
      throw new Error(`Cannot capture unit, ${this} already owns ${unit}`);
    }
    if (
      !Structures.has(unit.type()) &&
      this.mg.config().cheatApplies("invincible", unit.owner())
    ) {
      return;
    }
    unit.setOwner(this);
  }

  buildUnit<T extends UnitType>(
    type: T,
    spawnTile: TileRef,
    params: UnitParams<T>,
    free = false,
  ): Unit {
    if (this.mg.config().isUnitDisabled(type)) {
      throw new Error(
        `Attempted to build disabled unit ${type} at tile ${spawnTile} by player ${this.name()}`,
      );
    }

    const cost = free ? 0n : this.mg.unitInfo(type).cost(this.mg, this);
    const b = new UnitImpl(
      type,
      this.mg,
      spawnTile,
      this.mg.nextUnitID(),
      this,
      params,
    );
    this.unitJoined(b);
    if (Structures.has(type)) this._mayBeUnsettled = true;
    if (!free && ACTS_OF_WAR.has(type)) this.noteActOfWar(b);
    this.recordUnitConstructed(type);
    this.removeGold(cost);
    this.removeTroops("troops" in params ? (params.troops ?? 0) : 0);
    this.mg.addUpdate(b.toUpdate());
    this.mg.addUnit(b);

    return b;
  }

  /** A boat, plane, missile or nuke sent at a country is war with it. */
  private noteActOfWar(unit: Unit): void {
    const tile = unit.targetTile();
    if (tile === undefined) return;
    const target = this.mg.owner(tile);
    if (!target.isPlayer()) return;
    this.mg.wars().hostile(this, target as Player, this.mg.ticks());
  }

  public findUnitToUpgrade(type: UnitType, targetTile: TileRef): Unit | false {
    const unit = this.findExistingUnitToUpgrade(type, targetTile);
    if (unit === false || !this.canUpgradeUnit(unit)) {
      return false;
    }
    return unit;
  }

  samsLeft(): number {
    if (this.mg.config().isLawless(this)) return Infinity;
    const limit = samLimit(this.numTilesOwned(), this.mg.numLandTiles());
    return Math.max(0, limit - this.units(UnitType.SAMLauncher).length);
  }

  private findExistingUnitToUpgrade(
    type: UnitType,
    targetTile: TileRef,
  ): Unit | false {
    const closest = findClosestBy(
      this.mg.nearbyUnits(
        targetTile,
        this.mg.config().structureMinDist(),
        type,
        undefined,
        true,
      ),
      (entry) => entry.distSquared,
    );

    return closest?.unit ?? false;
  }

  private canBuildUnitType(
    unitType: UnitType,
    knownCost: Gold | null = null,
  ): boolean {
    if (this.mg.config().isUnitDisabled(unitType)) {
      return false;
    }
    // SovNation phase 3: nukes, airports, carriers… open at 30 min (20 with
    // uranium).
    if (
      this.mg
        .config()
        .isEndgameLocked(unitType, this, this.mg.elapsedGameSeconds())
    ) {
      return false;
    }
    const cost = knownCost ?? this.mg.unitInfo(unitType).cost(this.mg, this);
    if (this._gold < cost) {
      return false;
    }
    if (unitType !== UnitType.MIRVWarhead && !this.isAlive()) {
      return false;
    }
    return true;
  }

  private canUpgradeUnitType(unitType: UnitType): boolean {
    return Boolean(this.mg.config().unitInfo(unitType).upgradable);
  }

  private isUnitValidToUpgrade(unit: Unit): boolean {
    if (unit.isUnderConstruction()) {
      return false;
    }
    if (unit.isMarkedForDeletion()) {
      return false;
    }
    if (unit.owner() !== this) {
      return false;
    }
    return true;
  }

  public canUpgradeUnit(unit: Unit): boolean {
    if (!this.canUpgradeUnitType(unit.type())) {
      return false;
    }
    if (!this.canBuildUnitType(unit.type())) {
      return false;
    }
    if (!this.isUnitValidToUpgrade(unit)) {
      return false;
    }
    return true;
  }

  upgradeUnit(unit: Unit) {
    const cost = this.mg.unitInfo(unit.type()).cost(this.mg, this);
    this.removeGold(cost);
    unit.increaseLevel();
    this.recordUnitConstructed(unit.type());
  }

  public buildableUnits(
    tile: TileRef | null,
    units: readonly PlayerBuildableUnitType[] = PlayerBuildable.types,
    includeBuildPreview = false,
  ): BuildableUnit[] {
    const mg = this.mg;
    const config = mg.config();
    const rail = mg.railNetwork();
    const inSpawnPhase = mg.inSpawnPhase();

    const validTiles =
      tile !== null && units.some((u) => Structures.has(u))
        ? this.validStructureSpawnTiles(tile)
        : [];

    const len = units.length;
    const result = new Array<BuildableUnit>(len);

    for (let i = 0; i < len; i++) {
      const u = units[i];

      const cost = config.unitInfo(u).cost(mg, this);
      let canUpgrade: number | false = false;
      let canBuild: TileRef | false = false;

      if (tile !== null && this.canBuildUnitType(u, cost) && !inSpawnPhase) {
        if (this.canUpgradeUnitType(u)) {
          const existingUnit = this.findExistingUnitToUpgrade(u, tile);
          if (
            existingUnit !== false &&
            this.isUnitValidToUpgrade(existingUnit)
          ) {
            canUpgrade = existingUnit.id();
          }
        }
        canBuild = this.canSpawnUnitType(u, tile, validTiles);
      }

      // A hold-to-build preview may need the new placement's rails even
      // when upgrading is also possible at the cursor tile.
      const buildNew =
        canBuild !== false && (canUpgrade === false || includeBuildPreview);

      // Cumulative bulk totals. Each upgrade, like each extra new structure
      // of a bulk order, raises the constructed count, so step n costs the
      // same as if the player already had n extra units — cost(mg, this, n).
      let upgradeCosts: Gold[] | undefined;
      if (canUpgrade !== false || canBuild !== false || tile === null) {
        upgradeCosts = new Array<Gold>(MAX_UPGRADE_AMOUNT);
        let total = 0n;
        for (let n = 0; n < MAX_UPGRADE_AMOUNT; n++) {
          total += config.unitInfo(u).cost(mg, this, n);
          upgradeCosts[n] = total;
        }
      }

      result[i] = {
        type: u,
        canBuild,
        canUpgrade,
        cost,
        upgradeCosts,
        overlappingRailroads: buildNew
          ? rail.overlappingRailroads(u, canBuild as TileRef)
          : [],
        ghostRailPaths: buildNew
          ? rail.computeGhostRailPaths(u, canBuild as TileRef)
          : [],
        ...(u === UnitType.EmpMissile && tile !== null && !inSpawnPhase
          ? { emp: empAim(mg, this, tile) }
          : {}),
        ...(u === UnitType.MilitaryBridge && tile !== null && !inSpawnPhase
          ? { bridge: bridgeAim(mg, this, tile) }
          : {}),
      };
    }

    return result;
  }

  canBuild(
    unitType: UnitType,
    targetTile: TileRef,
    validTiles: TileRef[] | null = null,
    free = false,
  ): TileRef | false {
    if (!this.canBuildUnitType(unitType, free ? 0n : null)) {
      return false;
    }

    return this.canSpawnUnitType(unitType, targetTile, validTiles);
  }

  private canSpawnUnitType(
    unitType: UnitType,
    targetTile: TileRef,
    validTiles: TileRef[] | null,
  ): TileRef | false {
    switch (unitType) {
      case UnitType.MIRV:
        if (!this.mg.hasOwner(targetTile)) {
          return false;
        }
        return this.nukeSpawn(targetTile, unitType);
      case UnitType.AtomBomb:
      case UnitType.HydrogenBomb:
        return this.nukeSpawn(targetTile, unitType);
      case UnitType.MIRVWarhead:
        return targetTile;
      case UnitType.Port:
      case UnitType.CoastalBattery:
        return this.portSpawn(targetTile, validTiles);
      case UnitType.Warship:
      case UnitType.AircraftCarrier:
      case UnitType.Submarine:
        return this.warshipSpawn(targetTile);
      case UnitType.CargoPlane:
      case UnitType.FighterJet:
      case UnitType.TransportPlane:
      case UnitType.CruiseMissile:
        return targetTile;
      case UnitType.Bomber:
        return freeHangar(this.mg, this, targetTile)?.tile() ?? false;
      case UnitType.EmpMissile: {
        const shot = planEmpShot(this.mg, this, targetTile);
        return "launcher" in shot ? shot.launcher.tile() : false;
      }
      case UnitType.MilitaryBridge:
        return bridgeAim(this.mg, this, targetTile).near ?? false;
      case UnitType.Shell:
      case UnitType.SAMMissile:
        return targetTile;
      case UnitType.TransportShip:
        return canBuildTransportShip(this.mg, this, targetTile);
      case UnitType.TradeShip:
        return this.tradeShipSpawn(targetTile);
      case UnitType.Train:
        return this.landBasedUnitSpawn(targetTile);
      case UnitType.Army:
        return this.mg.owner(targetTile) === this ? targetTile : false;
      case UnitType.DefensePost:
        // A handful of men dig in anywhere.
        return this.landBasedStructureSpawn(targetTile, validTiles);
      case UnitType.SAMLauncher:
        if (this.samsLeft() === 0) return false;
        return this.driestOf(
          validTiles ?? this.validStructureSpawnTiles(targetTile),
        );
      case UnitType.MissileSilo:
      case UnitType.City:
      case UnitType.Factory:
      case UnitType.Airport:
        return this.driestOf(
          validTiles ?? this.validStructureSpawnTiles(targetTile),
        );
      case UnitType.OilWell:
      case UnitType.GoldMine:
      case UnitType.UraniumMine:
      case UnitType.Plantation:
      case UnitType.Fishery:
      case UnitType.RareEarthMine:
      case UnitType.GasField:
      case UnitType.GrainFields:
      case UnitType.LumberCamp:
        return this.resourceSpawn(unitType, targetTile, validTiles);
      case UnitType.Farm:
        return this.driestOf(
          (validTiles ?? this.validStructureSpawnTiles(targetTile)).filter(
            (t) =>
              this.mg.config().isLawless(this) ||
              isFarmland(this.mg, t, this.mg.config().polarClimate()),
          ),
        );
      default:
        assertNever(unitType);
    }
  }

  nukeSpawn(tile: TileRef, nukeType: UnitType): TileRef | false {
    const mg = this.mg;
    if (mg.isSpawnImmunityActive()) {
      return false;
    }
    // Impassable terrain cannot be nuked.
    if (mg.isImpassable(tile)) {
      return false;
    }
    const owner = this.mg.owner(tile);
    // Allow nuking teammates after the game is over (aftergame fun), but not in singleplayer.
    const gameOver =
      mg.getWinner() !== null &&
      mg.config().gameConfig().gameType !== GameType.Singleplayer;
    if (owner.isPlayer()) {
      if (this.isOnSameTeam(owner) && !gameOver) {
        return false;
      }
      if (mg.wars().atPeace(this, owner)) return false;
      if (
        this.type() !== PlayerType.Human &&
        mg.config().cheatShields(owner, this)
      ) {
        return false;
      }
    }
    const config = mg.config();

    // Prevent launching nukes that would hit teammate structures (only in team games).
    // Disabled after game-over so players can nuke teammates in the aftergame.
    if (
      config.gameConfig().gameMode === GameMode.Team &&
      nukeType !== UnitType.MIRV &&
      !gameOver
    ) {
      const magnitude = config.nukeMagnitudes(nukeType);
      const wouldHitTeammate = mg.anyUnitNearby(
        tile,
        magnitude.outer,
        Structures.types,
        (unit) => unit.owner().isPlayer() && this.isOnSameTeam(unit.owner()),
      );
      if (wouldHitTeammate) {
        return false;
      }
    }

    // only get missilesilos that are not on cooldown and not under construction
    const readySilos = this.units(UnitType.MissileSilo).filter(
      (silo) =>
        silo.isActive() && !silo.isInCooldown() && !silo.isUnderConstruction(),
    );
    readySilos.sort(
      (a, b) =>
        mg.manhattanDist(a.tile(), tile) - mg.manhattanDist(b.tile(), tile),
    );
    if (readySilos.length === 0 && config.isLawless(this)) {
      return this.nearestLand(tile);
    }
    return readySilos[0]?.tile() ?? false;
  }

  /** The test panel's launch pad: the land of this country nearest `tile`. */
  private nearestLand(tile: TileRef): TileRef | false {
    const from = [...this._borderTiles];
    return findClosestBy(from, (t) => this.mg.manhattanDist(t, tile)) ?? false;
  }

  /**
   * A resource site: on a tile of a region known for it (a shore tile for a
   * fishery) whose cap is not reached yet, counting every owner's sites.
   */
  resourceSpawn(
    type: ResourceType,
    tile: TileRef,
    validTiles: TileRef[] | null,
  ): TileRef | false {
    const regions = this.mg.config().resourceRegions();
    if (!regions) return false;
    const sites = this.mg.units(type);
    if (this.mg.config().isLawless(this)) {
      return (validTiles ?? this.validStructureSpawnTiles(tile))[0] ?? false;
    }
    const full = fullResourceRegions(this.mg, type, sites, regions);
    if (full.size === RESOURCES[type].regions.length) return false;
    for (const t of validTiles ?? this.validStructureSpawnTiles(tile)) {
      const r = resourceRegionAt(this.mg, type, t, regions);
      if (r >= 0 && !full.has(r) && this.isSafeGround(t)) return t;
    }
    return false;
  }

  portSpawn(tile: TileRef, validTiles: TileRef[] | null): TileRef | false {
    const tiles = validTiles ?? this.validStructureSpawnTiles(tile);
    for (const t of tiles) {
      if (this.mg.isShore(t)) {
        return t;
      }
    }
    return false;
  }

  warshipSpawn(tile: TileRef): TileRef | false {
    if (!this.mg.isWater(tile)) {
      return false;
    }

    const tileComponent = this.mg.getWaterComponent(tile);
    const bestPort = findClosestBy(
      this.units(UnitType.Port),
      (port) => this.mg.manhattanDist(port.tile(), tile),
      (port) =>
        port.isActive() &&
        !port.isUnderConstruction() &&
        tileComponent !== null &&
        this.mg.hasWaterComponent(port.tile(), tileComponent),
    );
    if (bestPort === null && this.mg.config().isLawless(this)) return tile;

    return bestPort?.tile() ?? false;
  }

  landBasedUnitSpawn(tile: TileRef): TileRef | false {
    return this.mg.isLand(tile) && !this.mg.isImpassable(tile) ? tile : false;
  }

  /** The first of these neither under water nor on fire: nobody lays the
   *  foundations of a city there. */
  private driestOf(tiles: readonly TileRef[]): TileRef | false {
    return tiles.find((t) => this.isSafeGround(t)) ?? false;
  }

  private isSafeGround(tile: TileRef): boolean {
    const closed = this.mg.closedGround(tile);
    return (
      (closed !== ClosedBy.Flood && closed !== ClosedBy.Fire) ||
      this.mg.config().isLawless(this)
    );
  }

  landBasedStructureSpawn(
    tile: TileRef,
    validTiles: TileRef[] | null = null,
  ): TileRef | false {
    const tiles = validTiles ?? this.validStructureSpawnTiles(tile);
    if (tiles.length === 0) {
      return false;
    }
    return tiles[0];
  }

  private validStructureSpawnTiles(click: TileRef): TileRef[] {
    // SovNation: a click just off the coast (or just over the border) still
    // builds on the nearest own tile, so ports and batteries are easy to set.
    const tile =
      this.mg.owner(click) === this ? click : this.nearestOwnTile(click, 6);
    if (tile === null) {
      return [];
    }
    const searchRadius = 15;
    const searchRadiusSquared = searchRadius ** 2;

    const nearbyUnits = this.mg.nearbyUnits(
      tile,
      searchRadius * 2,
      Structures.types,
      undefined,
      true,
    );
    // Flood the player's own tiles inside the radius using its own scratch
    // stack (N/S/W/E push order) on the shared visited array instead of a
    // Set per call (nation placement calls this per candidate tile). The
    // stable sort below keeps that order for ties and callers take the first entry.
    const map = this.mg.map();
    const w = map.width();
    const cx = tile % w;
    const cy = (tile / w) | 0;
    const smallID = this.smallID();
    const inside = (t: TileRef): boolean => {
      const dx = (t % w) - cx;
      const dy = ((t / w) | 0) - cy;
      return (
        dx * dx + dy * dy < searchRadiusSquared && map.ownerID(t) === smallID
      );
    };
    const scratch = tileTraversalScratch(this.mg);
    const gen = bumpTraversalGeneration(scratch);
    const visited = scratch.visited;
    const stack = scratch.stack;
    stack.length = 0;
    const nearbyTiles: TileRef[] = [];
    if (inside(tile)) {
      visited[tile] = gen;
      nearbyTiles.push(tile);
      stack.push(tile);
    }
    const visit = (n: TileRef) => {
      if (visited[n] !== gen && inside(n)) {
        visited[n] = gen;
        nearbyTiles.push(n);
        stack.push(n);
      }
    };
    while (stack.length > 0) {
      map.forEachNeighbor(stack.pop()!, visit);
    }

    // The test panel only keeps buildings from standing on each other.
    const minDist = this.mg.config().isLawless(this)
      ? LAWLESS_MIN_DIST
      : this.mg.config().structureMinDist();
    const minDistSquared = minDist ** 2;
    const taken = nearbyUnits.map(({ unit }) => unit.tile());
    const takenX = taken.map((t) => t % w);
    const takenY = taken.map((t) => (t / w) | 0);
    const valid: TileRef[] = [];
    // The nearest first, those as near in the order they were met: counted
    // by distance (whole numbers under searchRadiusSquared), not compared.
    const distances: number[] = [];
    const from = new Uint16Array(searchRadiusSquared + 1);
    for (const t of nearbyTiles) {
      const x = t % w;
      const y = (t / w) | 0;
      let blocked = false;
      for (let i = 0; i < taken.length; i++) {
        const dx = takenX[i] - x;
        const dy = takenY[i] - y;
        if (dx * dx + dy * dy < minDistSquared) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      const distance = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      valid.push(t);
      distances.push(distance);
      from[distance + 1]++;
    }
    for (let d = 1; d < from.length; d++) from[d] += from[d - 1];
    const sorted = new Array<TileRef>(valid.length);
    for (let i = 0; i < valid.length; i++) {
      sorted[from[distances[i]]++] = valid[i];
    }
    return sorted;
  }

  /** The own tile nearest `from` within `radius` (Chebyshev rings). */
  private nearestOwnTile(from: TileRef, radius: number): TileRef | null {
    const fx = this.mg.x(from);
    const fy = this.mg.y(from);
    for (let r = 1; r <= radius; r++) {
      let best: TileRef | null = null;
      let bestD = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = fx + dx;
          const y = fy + dy;
          if (!this.mg.isValidCoord(x, y)) continue;
          const t = this.mg.ref(x, y);
          if (this.mg.owner(t) !== this) continue;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = t;
          }
        }
      }
      if (best !== null) return best;
    }
    return null;
  }

  tradeShipSpawn(targetTile: TileRef): TileRef | false {
    return this.units(UnitType.Port).find((u) => u.tile() === targetTile)
      ? targetTile
      : false;
  }
  tileChangeVersion(): number {
    return this._tileChangeVersion;
  }

  structuresLeftBehind(some: boolean): void {
    this._leftBehind = some;
  }

  takeUnsettled(): boolean {
    const unsettled = this._mayBeUnsettled;
    this._mayBeUnsettled = false;
    return unsettled;
  }

  lastTileChange(): Tick {
    return this._lastTileChange;
  }

  stirLand(): void {
    this._lastTileChange = this.mg.ticks();
  }

  isDisconnected(): boolean {
    return this._isDisconnected;
  }

  markDisconnected(
    isDisconnected: boolean,
    snapshot?: DisconnectSnapshot,
  ): void {
    this._isDisconnected = isDisconnected;
    if (isDisconnected) {
      if (this._disconnectSnapshot === null) {
        const team = this.team();
        this._disconnectSnapshot = snapshot ?? {
          currentTick: this.mg.ticks(),
          teamTiles: team ? this.mg.teamTilesOwned(team) : 0,
          totalLand: this.mg.totalLandTiles(),
          wasAlive: this.isAlive(),
        };
      }
    } else {
      this._disconnectSnapshot = null;
    }
  }

  disconnectSnapshot(): DisconnectSnapshot | null {
    return this._disconnectSnapshot;
  }

  disconnectedAtTick(): number | null {
    return this._disconnectSnapshot?.currentTick ?? null;
  }

  hash(): number {
    return (
      simpleHash(this.id()) * (this.troops() + this.numTilesOwned()) +
      this._units.reduce((acc, unit) => acc + unit.hash(), 0)
    );
  }
  toString(): string {
    return `Player:{name:${this.info().name},clientID:${
      this.info().clientID
    },isAlive:${this.isAlive()},troops:${
      this._troops
    },numTileOwned:${this.numTilesOwned()}}]`;
  }

  public playerProfile(): PlayerProfile {
    const rel = {
      relations: Object.fromEntries(
        this.allRelationsSorted().map(({ player, relation }) => [
          player.smallID(),
          relation,
        ]),
      ),
      alliances: this.alliances().map((a) => a.other(this).smallID()),
    };
    return rel;
  }

  createAttack(
    target: Player | TerraNullius,
    troops: number,
    sourceTile: TileRef | null,
    border: Set<number>,
    frontTile: TileRef | null = null,
  ): Attack {
    const attack = new AttackImpl(
      this._pseudo_random.nextID(),
      target,
      this,
      troops,
      sourceTile,
      border,
      this.mg,
      frontTile,
    );
    this._outgoingAttacks.push(attack);
    if (target.isPlayer()) {
      this.mg.wars().hostile(this, target as Player, this.mg.ticks());
      (target as PlayerImpl)._incomingAttacks.push(attack);
    }
    return attack;
  }
  outgoingAttacks(): Attack[] {
    return this._outgoingAttacks;
  }
  incomingAttacks(): Attack[] {
    return this._incomingAttacks.filter((a) => a.attacker().isAlive());
  }

  public isImmune(): boolean {
    return isSpawnImmune(this, this.mg);
  }

  public canAttackPlayer(
    player: Player,
    treatAFKFriendly: boolean = false,
  ): boolean {
    return (
      !spawnImmunityBlocksAttack(this, player, this.mg) &&
      !this.isFriendly(player, treatAFKFriendly) &&
      !this.mg.wars().atPeace(this, player) &&
      !this.mg.config().cheatShields(player, this)
    );
  }

  public canAttack(tile: TileRef): boolean {
    const owner = this.mg.owner(tile);
    if (owner === this) {
      return false;
    }

    if (owner.isPlayer() && !this.canAttackPlayer(owner)) {
      return false;
    }

    if (!this.mg.isLand(tile) || this.mg.isImpassable(tile)) {
      return false;
    }
    if (this.mg.hasOwner(tile)) {
      return this.sharesBorderWith(owner);
    } else {
      let foundBorder = false;
      this.mg.bfsSearch(
        tile,
        andFN(
          (gm, t) => !gm.hasOwner(t) && gm.isLand(t) && !gm.isImpassable(t),
          manhattanDistFN(tile, 200),
        ),
        (t) => {
          for (const n of [...this.mg.neighbors(t), ...this.mg.crossings(t)]) {
            if (this.mg.owner(n) === this) {
              foundBorder = true;
              return false;
            }
          }
        },
      );
      return foundBorder;
    }
  }

  bestTransportShipSpawn(targetTile: TileRef): TileRef | false {
    return bestShoreDeploymentSource(this.mg, this, targetTile) ?? false;
  }

  snapshot(w: SnapshotWriter): PlayerState {
    const box = this.largestClusterBoundingBox;
    return {
      smallID: this._smallID,
      info: playerInfoData(this.playerInfo),
      team: this._team,
      lastTileChange: this._lastTileChange,
      tileChangeVersion: this._tileChangeVersion,
      random: w.random(this._pseudo_random),
      gold: this._gold,
      troops: this._troops,
      tradeGold: this._tradeGold,
      trainGold: this._trainGold,
      piracyGold: this._piracyGold,
      goldEarned: this._goldEarned,
      empShots: [...this._empShots],
      markedTraitorTick: this.markedTraitorTick,
      markedDoomsdayClockTick: this.markedDoomsdayClockTick,
      rottedAtTick: this.rottedAtTick,
      betrayalCount: this._betrayalCount,
      embargoes: [...this.embargoes.values()].map((e) => ({
        target: w.player(e.target),
        createdAt: e.createdAt,
        isTemporary: e.isTemporary,
      })),
      tiles: w.tiles(this._tiles),
      borderTiles: w.tiles(this._borderTiles),
      units: this._units.map((u) => w.unit(u)),
      unitsVersion: this._myUnitsVersion,
      pastOutgoingAllianceRequests: this.pastOutgoingAllianceRequests.map((r) =>
        w.allianceRequest(r),
      ),
      expiredAlliances: this._expiredAlliances.map((a) =>
        w.alliance(a as MutableAlliance),
      ),
      targets: this.targets_.map((t) => ({
        tick: t.tick,
        target: w.player(t.target),
      })),
      outgoingEmojis: this.outgoingEmojis_.map((e) => ({ ...e })),
      outgoingQuickChats: [...this.outgoingQuickChats_],
      sentDonations: this.sentDonations.map((d) => ({
        recipient: w.player(d.recipient),
        tick: d.tick,
      })),
      relations: [...this.relations].map(([p, r]) => [w.player(p), r]),
      lastDeleteUnitTick: this.lastDeleteUnitTick,
      lastEmbargoAllTick: this.lastEmbargoAllTick,
      incomingAttacks: this._incomingAttacks.map((a) => w.attack(a)),
      outgoingAttacks: this._outgoingAttacks.map((a) => w.attack(a)),
      outgoingLandAttacks: this._outgoingLandAttacks.map((a) => w.attack(a)),
      alliances: this._alliances.map((a) => w.alliance(a)),
      spawnTile: this._spawnTile ?? null,
      isDisconnected: this._isDisconnected,
      disconnectSnapshot: this._disconnectSnapshot
        ? { ...this._disconnectSnapshot }
        : null,
      playable: this._playable,
      bridgeheads: this.bridgeheads.map((b) => ({ ...b })),
      ...(this.fleetMissions.length === 0
        ? {}
        : {
            fleetMissions: this.fleetMissions.map((m) => ({
              ...m,
              target: w.playerOrNull(m.target),
              wanted: [...m.wanted] as FleetCount,
              told: [...m.told],
              beaches: [...m.beaches],
            })),
          }),
      // Never assigned until the first PlayerExecution tick; keep that apart
      // from an explicit null.
      largestClusterBoundingBox: box
        ? {
            minX: box.min.x,
            minY: box.min.y,
            maxX: box.max.x,
            maxY: box.max.y,
          }
        : box,
      numUnitsConstructed: Object.entries(this.numUnitsConstructed).map(
        ([type, n]) => [type as UnitType, n],
      ),
    };
  }

  /** Fills a prototype-only shell; see RestorableExecution.restoreSnapshot. */
  restoreSnapshot(s: PlayerState, r: SnapshotReader): void {
    this.mg = r.game;
    this._smallID = s.smallID;
    this.playerInfo = r.game.findPlayerInfo(s.info.id) ?? newPlayerInfo(s.info);
    this._team = s.team;
    this._lastTileChange = s.lastTileChange;
    this._tileChangeVersion = s.tileChangeVersion;
    this._mayBeUnsettled = true;
    this._pseudo_random = r.random(s.random);
    this._gold = s.gold;
    this._troops = s.troops;
    this._tradeGold = s.tradeGold;
    this._trainGold = s.trainGold;
    this._piracyGold = s.piracyGold;
    this._goldEarned = s.goldEarned;
    this._empShots = [...(s.empShots ?? [])];
    this.markedTraitorTick = s.markedTraitorTick;
    this.markedDoomsdayClockTick = s.markedDoomsdayClockTick;
    this.rottedAtTick = s.rottedAtTick;
    this._betrayalCount = s.betrayalCount;
    this.embargoes = new Map();
    for (const e of s.embargoes) {
      this.embargoes.set(r.playerID(e.target), {
        target: r.player(e.target),
        createdAt: e.createdAt,
        isTemporary: e.isTemporary,
      });
    }
    this._tiles = new TileSet(s.tiles);
    this._borderTiles = new TileSet(s.borderTiles);
    this._units = s.units.map((u) => r.unit(u));
    this._myUnitsVersion = s.unitsVersion;
    this.unitsByType = null;
    this.myUnitCountMemo = new Map();
    this.myUnitsOwnedMemo = new Map();
    this.pastOutgoingAllianceRequests = s.pastOutgoingAllianceRequests.map(
      (i) => r.allianceRequest<AllianceRequest>(i),
    );
    this._expiredAlliances = s.expiredAlliances.map((i) => r.alliance(i));
    this.targets_ = s.targets.map((t) => ({
      tick: t.tick,
      target: r.player(t.target),
    }));
    this.outgoingEmojis_ = s.outgoingEmojis.map((e) => ({ ...e }));
    this.outgoingQuickChats_ = new Map(s.outgoingQuickChats);
    this.sentDonations = s.sentDonations.map(
      (d) => new Donation(r.player(d.recipient), d.tick),
    );
    this.relations = new Map(
      s.relations.map(([p, rel]) => [r.player(p), rel] as const),
    );
    this.lastDeleteUnitTick = s.lastDeleteUnitTick;
    this.lastEmbargoAllTick = s.lastEmbargoAllTick;
    this._incomingAttacks = s.incomingAttacks.map((i) => r.attack(i));
    this._outgoingAttacks = s.outgoingAttacks.map((i) => r.attack(i));
    this._outgoingLandAttacks = s.outgoingLandAttacks.map((i) => r.attack(i));
    this._alliances = s.alliances.map((i) => r.alliance(i));
    this._spawnTile = s.spawnTile ?? undefined;
    this._isDisconnected = s.isDisconnected;
    this._disconnectSnapshot = s.disconnectSnapshot
      ? { ...s.disconnectSnapshot }
      : null;
    this._playable = s.playable;
    this.bridgeheads = s.bridgeheads.map((b) => ({ ...b }));
    this.fleetMissions = (s.fleetMissions ?? []).map((m) => ({
      ...m,
      target: r.playerOrNull(m.target) as Player | null,
      wanted: [...m.wanted],
      told: [...m.told],
      beaches: [...m.beaches],
    }));
    this.landing = null;
    this.fleet = null;
    this.lastSentUpdate = undefined;
    const box = s.largestClusterBoundingBox;
    this.largestClusterBoundingBox = box
      ? {
          min: new Cell(box.minX, box.minY),
          max: new Cell(box.maxX, box.maxY),
        }
      : (box as null);
    this.numUnitsConstructed = Object.fromEntries(s.numUnitsConstructed);
    this.nearbyMemo = null;
    this.touching = null;
    this.shoresKept = null;
  }
}

export const PlayerSnapshot = snapshotType({
  name: "Player",
  version: 3,
  migrations: {
    // v1 had no scenario nations, so none was playable.
    1: (d) => ({ ...d, playable: false }),
    // v2 had no bridgeheads.
    2: (d) => ({ ...d, bridgeheads: [] }),
  },
  schema: z.object({
    smallID: zInt(),
    info: PlayerInfoSchema,
    team: z.string().nullable(),
    lastTileChange: zInt(),
    tileChangeVersion: zInt(),
    random: zRandom(),
    gold: z.bigint(),
    troops: z.bigint(),
    tradeGold: z.bigint(),
    trainGold: z.bigint(),
    piracyGold: z.bigint(),
    goldEarned: z.bigint(),
    // Absent in snapshots from before EMP missiles.
    empShots: z.array(zInt()).optional(),
    markedTraitorTick: zInt(),
    markedDoomsdayClockTick: zInt(),
    rottedAtTick: zInt(),
    betrayalCount: zInt(),
    embargoes: z.array(
      z.object({
        target: zPlayerRef(),
        createdAt: zInt(),
        isTemporary: z.boolean(),
      }),
    ),
    tiles: zTiles(),
    borderTiles: zTiles(),
    units: z.array(zRef()),
    unitsVersion: zInt(),
    pastOutgoingAllianceRequests: z.array(zRef()),
    expiredAlliances: z.array(zRef()),
    targets: z.array(z.object({ tick: zInt(), target: zPlayerRef() })),
    outgoingEmojis: z.array(
      z.object({
        message: z.string(),
        senderID: zInt(),
        recipientID: z.union([zInt(), z.literal(AllPlayers)]),
        createdAt: zInt(),
      }),
    ),
    outgoingQuickChats: z.array(z.tuple([zInt(), zInt()])),
    sentDonations: z.array(z.object({ recipient: zPlayerRef(), tick: zInt() })),
    relations: z.array(z.tuple([zPlayerRef(), zNum()])),
    lastDeleteUnitTick: zInt(),
    lastEmbargoAllTick: zInt(),
    incomingAttacks: z.array(zRef()),
    outgoingAttacks: z.array(zRef()),
    outgoingLandAttacks: z.array(zRef()),
    alliances: z.array(zRef()),
    spawnTile: zTile().nullable(),
    isDisconnected: z.boolean(),
    disconnectSnapshot: z
      .object({
        currentTick: zInt(),
        teamTiles: zInt(),
        totalLand: zInt(),
        wasAlive: z.boolean(),
      })
      .nullable(),
    playable: z.boolean(),
    bridgeheads: z.array(
      z.object({ tile: zTile(), since: zInt(), heldAt: zInt() }),
    ),
    // Absent when its ships have no mission.
    fleetMissions: z.array(FleetMissionSchema).optional(),
    largestClusterBoundingBox: z
      .object({ minX: zInt(), minY: zInt(), maxX: zInt(), maxY: zInt() })
      .nullable()
      .optional(),
    numUnitsConstructed: z.array(z.tuple([UnitTypeSchema, zInt()])),
  }),
});
export type PlayerState = z.infer<typeof PlayerSnapshot.schema>;
