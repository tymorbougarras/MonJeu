import {
  FootCrossings,
  GameMap,
  TileRef,
} from "@sovnation/engine-api/game/GameMap";
import {
  Cell,
  formatPlayerDisplayName,
  GameUpdates,
  PlayerID,
  PlayerType,
  Team,
  TerrainType,
  TerraNullius,
  Tick,
  UnitInfo,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  type ArmyBoat,
  GameUpdateType,
  GameUpdateViewData,
  SpawnPhaseEndUpdate,
  UnitUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  GameLike,
  ReadonlyTileSet,
  UnitPredicate,
} from "@sovnation/engine-api/game/ReadViews";
import { ClientID, GameID, type Winner } from "@sovnation/engine-api/Schemas";
import { Config } from "@sovnation/engine-lib/configuration/Config";
import {
  bridgeLanes,
  bridgeCauseway,
  crossingLinks,
} from "@sovnation/engine-lib/game/BridgeRules";
import { closedGroundAt } from "@sovnation/engine-lib/game/ClosedGround";
import { unpackMotionPlans } from "@sovnation/engine-lib/game/MotionPlans";
import {
  PackedUnitUpdateDecoder,
  UNIT_UPDATE_STRIDE,
  unpackUnitUpdates,
} from "@sovnation/engine-lib/game/PackedUnitUpdates";
import { rainsReach, type Season } from "@sovnation/engine-lib/game/Seasons";
import { TerrainMapData } from "@sovnation/engine-lib/game/TerrainMapLoader";
import { TerraNulliusImpl } from "@sovnation/engine-lib/game/TerraNulliusImpl";
import { UnitGrid } from "@sovnation/engine-lib/game/UnitGrid";
import {
  type ClosedBy,
  sparedByBridge,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { PlayerCard } from "@sovnation/shared/PlayerCardSchemas";
import { PlayerCosmetics, WirePlayer } from "@sovnation/shared/WireSchemas";
import { computeAllianceClusters } from "../render/frame/derive/AllianceClusters";
import { extractAttackRings } from "../render/frame/derive/AttackRings";
import { extractNukeTelegraphs } from "../render/frame/derive/NukeTelegraphs";
import { computePlayerStatus } from "../render/frame/derive/PlayerStatus";
import { buildRelationMatrix } from "../render/frame/derive/RelationMatrix";
import {
  describeDeath,
  type LastSeen,
  sunkByBombs,
} from "../render/frame/derive/UnitDeaths";
import { RailroadCache } from "../render/frame/RailroadCache";
import type { SpiralParams } from "../render/frame/SpiralTrails";
import { SpiralTrails } from "../render/frame/SpiralTrails";
import { TrailManager } from "../render/frame/TrailManager";
import { UnitStates } from "../render/frame/UnitStates";
import type { DeadUnitFx, FrameData, NameEntry } from "../render/types";
import { STRUCTURE_TYPES, TRAIL_TYPES } from "../render/types";
import { isNation, localNationName } from "../sovnation/NationNames";
import { UserSettings } from "../UserSettings";
import { resolveTeamClanTag } from "../Utils";
import { WorkerClient } from "../WorkerClient";
import type { CosmeticVisibility } from "./CosmeticVisibility";
import {
  applyPackedAttackTroops,
  applyPackedPlayerStats,
  embargoSmallIDs,
} from "./EntityState";
import { LiveWorldEvents } from "./LiveWorldEvents";
import {
  MotionPlanResolver,
  type GridMotionPlan,
  type PlannedUnits,
} from "./MotionPlanResolver";
import { PlayerView } from "./PlayerView";
import { SeaIce } from "./SeaIce";
import { type SeasonEvent, seasonEventAt } from "./SeasonEvents";
import { UnitView } from "./UnitView";

function readCosmeticVisibility(): CosmeticVisibility {
  return new UserSettings().graphicsOverrides().cosmetics ?? {};
}

export class GameView implements GameLike {
  private lastUpdate: GameUpdateViewData | null;
  /** SovNation: the boats that wait for their soldiers, everyone's. */
  boatsWaiting: readonly ArmyBoat[] = [];
  private startTick: Tick | null = null;
  private smallIDToID = new Map<number, PlayerID>();
  private _players = new Map<PlayerID, PlayerView>();
  private _units = new Map<number, UnitView>();
  /**
   * Long-lived state maps (renderer's plain-object shape). Each entry shares
   * its identity with the corresponding PlayerView.state / UnitView.state, so
   * mutations through either path are visible everywhere.
   */
  private _playerStates = new Map<
    number,
    import("../render/types").PlayerState
  >();
  private _unitStates = new UnitStates();
  /** Players whose last tile went this tick (frame.events.eliminations). */
  private readonly justFell: PlayerView[] = [];
  /** smallID → team, for the renderer's relation matrix (team games). */
  private _teams = new Map<number, string>();
  private _teamClanTags: Map<Team, string | null> | null = null;
  private updatedTiles: TileRef[] = [];
  private updatedTerrainTiles: TileRef[] = [];
  private nukeImpactTiles: TileRef[] = [];
  /**
   * Active units by owner smallID, kept up to date as they come, go and
   * change hands. Keeps per-player unit queries (PlayerView.units) at O(own
   * units) instead of O(all units) — the leaderboard asks for every player's
   * units in one pass, which is O(players × units) without this.
   */
  private readonly _unitsByOwner = new Map<number, Set<UnitView>>();
  /** The same as lists, made when asked for and dropped at a change. */
  private readonly _ownedLists = new Map<number, UnitView[]>();
  private readonly _ownedKinds = new Map<number, Map<UnitType, UnitView[]>>();
  /** What moved or changed in the last tick: most units never do. */
  private readonly _touched: UnitView[] = [];
  /** Every unit by type: whoever looks for one kind finds a handful among
   *  thousands. */
  private readonly _unitsByType = new Map<UnitType, Set<UnitView>>();

  // ── FrameData accumulators (renderer-bound state) ─────────────────────
  private trailManager!: TrailManager;
  private spiralTrails!: SpiralTrails;
  private railroadCache!: RailroadCache;
  /** Long-lived NameEntry map for the renderer's NamePass. */
  private _names = new Map<string, NameEntry>();
  /** Reusable scratch buffers for per-tick deltas. */
  private readonly _trailIdsScratch: number[] = [];
  /**
   * The single long-lived FrameData object. Fields are mutated in place each
   * tick by update(). Renderer reads this each frame via frameData().
   */
  private _frame: FrameData;
  private _structuresDirty = false;
  /** True until first populateFrame() — controls full-vs-delta tile upload. */
  private _firstPopulate = true;

  private _myPlayer: PlayerView | null = null;
  private _wasInSpawnPhase = true;

  // ── populateFrame dirty flags ──────────────────────────────────────────
  // The derived structures below only depend on rarely-changing player
  // fields, so they're rebuilt only when one of their inputs arrived this
  // tick (PlayerUpdates are partial — field presence means "changed").
  /** Names: nameData record applied, or a player was added. */
  private _namesDirty = true;
  /** Relation matrix: allies/embargoes changed, or a player was added. */
  private _relationsDirty = true;
  /** Alliance clusters: allies changed, or a player was added. */
  private _clustersDirty = true;

  private unitGrid: UnitGrid<UnitView>;
  private readonly motion = new MotionPlanResolver((path, stops) =>
    this.railroadCache.lineOf(path, stops),
  );
  /** How the resolver moves this view's units. */
  private readonly plannedUnits: PlannedUnits = {
    tileOf: (id) => {
      const unit = this._units.get(id);
      return unit?.isActive() ? unit.tile() : undefined;
    },
    move: (id, tile) => {
      const unit = this._units.get(id)!;
      unit.applyDerivedPosition(tile as TileRef);
      this._touched.push(unit);
      this.unitGrid.updateUnitCell(unit);
    },
    rest: (id) => this._units.get(id)!.applyDerivedRest(),
  };

  private toDelete = new Set<number>();

  private _cosmetics: Map<string, PlayerCosmetics> = new Map();
  // Each human's player card as this viewer was sent it (card owners only).
  private _cards: Map<ClientID, PlayerCard> = new Map();
  private _cosmeticVisibility: CosmeticVisibility = readCosmeticVisibility();

  private _map: GameMap;
  /** SovNation: the ice on the seas, and what was broken of it. */
  readonly seaIce: SeaIce;
  /** SovNation: the world events announced or raging. */
  readonly worldEvents = new LiveWorldEvents();

  constructor(
    public worker: WorkerClient,
    private _config: Config,
    private _mapData: TerrainMapData,
    private _myClientID: ClientID | undefined,
    private _myUsername: string,
    private _myClanTag: string | null,
    private _gameID: GameID,
    humans: WirePlayer[],
    private _resumedFromSave = false,
    private _startedFromScenario = false,
  ) {
    this._map = this._mapData.gameMap;
    this.seaIce = new SeaIce(this._map, this._config);
    this.lastUpdate = null;
    this.unitGrid = new UnitGrid<UnitView>(this._map);
    this._cosmetics = new Map(
      humans.map((h) => [h.clientID, h.cosmetics ?? {}]),
    );
    for (const h of humans) {
      if (h.card !== undefined) this._cards.set(h.clientID, h.card);
    }

    // Nation-type players carry their own flag on the wire (PlayerUpdate.nationFlag,
    // sourced from the manifest via PlayerInfo) rather than being looked up here by
    // name — some maps define multiple nations with the same display name (e.g.
    // India's and Pakistan's "Punjab", split by the 1947 partition), and a name-keyed
    // lookup can't tell those apart. See the Nation-branch in update() below.

    const mapW = this._map.width();
    const mapH = this._map.height();
    this.trailManager = new TrailManager(mapW, mapH);
    this.spiralTrails = new SpiralTrails(mapW);
    this.railroadCache = new RailroadCache(mapW, mapH, true, (tile) =>
      this._map.isWater(tile as TileRef),
    );

    // Long-lived FrameData. Most fields are mutable references to long-lived
    // buffers (tileState, trailState, etc.); changedTiles points at this
    // tick's updatedTiles. Properties marked `readonly` on FrameData only
    // prevent reassignment, not mutation through the reference.
    // events: fresh arrays we own; cleared and repopulated each tick.
    this._frame = {
      tick: 0,
      inSpawnPhase: true,
      namesSnap: false,
      tileState: this._map.tileStateBuffer(),
      trailState: this.trailManager.getTrailState(),
      spiralRibbons: this.spiralTrails.getRibbons(),
      railroadState: this.railroadCache.railroadState,
      rails: this.railroadCache.rails,
      ways: this.motion.ways(),
      units: this._unitStates,
      players: this._playerStates,
      names: this._names,
      events: {
        deadUnits: [],
        conquestEvents: [],
        bonusEvents: [],
        eliminations: [],
        victories: [],
      },
      changedTiles: null,
      railroadDirty: false,
      revealedRailTiles: this.railroadCache.revealedRailTiles,
      trailDirtyRowMin: 0,
      trailDirtyRowMax: -1,
      // Derived data — populated each tick by populateFrame(). Empty defaults
      // here so the type is satisfied before the first update().
      playerStatus: new Map(),
      relationMatrix: new Uint8Array(0),
      relationSize: 0,
      relationsDirty: false,
      allianceClusters: new Map(),
      nukeTelegraphs: [],
      attackRings: [],
      structuresDirty: false,
    };
  }

  isOnEdgeOfMap(ref: TileRef): boolean {
    return this._map.isOnEdgeOfMap(ref);
  }

  public updatesSinceLastTick(): GameUpdates | null {
    return this.lastUpdate?.updates ?? null;
  }

  public isPaused(): boolean {
    const pauses = this.lastUpdate?.updates[GameUpdateType.GamePaused];
    return pauses?.[pauses.length - 1]?.paused ?? false;
  }

  public motionPlans(): ReadonlyMap<number, GridMotionPlan> {
    return this.motion.gridPlans();
  }

  public motionPlannedUnitIds(): number[] {
    return this.motion.plannedUnitIds();
  }

  public isCatchingUp(): boolean {
    return (this.lastUpdate?.pendingTurns ?? 0) > 1;
  }

  public update(gu: GameUpdateViewData) {
    this.toDelete.forEach((id) => {
      const unit = this._units.get(id)!;
      this._unitsByType.get(unit.type())?.delete(unit);
      this._units.delete(id);
      this._unitStates.delete(id);
    });
    this.toDelete.clear();

    this.lastUpdate = gu;

    this.updatedTiles = [];
    this.updatedTerrainTiles = [];
    const packed = this.lastUpdate.packedTileUpdates;
    for (let i = 0; i + 1 < packed.length; i += 2) {
      const tile = packed[i];
      const state = packed[i + 1];
      const terrainChanged = this.updateTile(tile, state);
      this.updatedTiles.push(tile);
      if (terrainChanged) {
        this.updatedTerrainTiles.push(tile);
      }
    }

    // Nuke blast-radius tiles (for nukeable layer destruction).
    const packedNukes = gu.packedNukeImpacts;
    this.nukeImpactTiles = packedNukes ? Array.from(packedNukes) : [];

    // What the army says of the boats about to leave holds until it says more.
    for (const u of gu.updates?.[GameUpdateType.ArmyField] ?? []) {
      this.boatsWaiting = u.boats;
    }

    if (gu.packedMotionPlans) {
      this.motion.applyRecords(unpackMotionPlans(gu.packedMotionPlans));
    }

    if (gu.updates === null) {
      throw new Error("lastUpdate.updates not initialized");
    }

    const spawnPhaseEndUpdate = gu.updates[GameUpdateType.SpawnPhaseEnd][0] as
      | SpawnPhaseEndUpdate
      | undefined;
    if (spawnPhaseEndUpdate) {
      this.startTick = spawnPhaseEndUpdate.startTick;
    }
    if (gu.updates[GameUpdateType.Win].length > 0) {
      this._gameOver = true;
    }

    const myDisplayName = formatPlayerDisplayName(
      this._myUsername,
      this._myClanTag,
    );

    // Name placements arrive only on ticks where the worker recomputed them
    // (see GameUpdateViewData.playerNameViewData). Apply to existing alive
    // players here; dead players keep their last placement (names freeze at
    // death), and new players get theirs via the PlayerView constructor in
    // pass 1 below.
    if (gu.playerNameViewData !== undefined) {
      for (const id in gu.playerNameViewData) {
        const pv = this._players.get(id);
        if (pv !== undefined && pv.state.isAlive) {
          pv.nameData = gu.playerNameViewData[id];
        }
      }
      this._namesDirty = true;
    }

    // Pass 1: ensure every player exists with up-to-date PlayerState. We need
    // all smallIDs registered before pass 2 can translate embargo PlayerIDs.
    // PlayerUpdate is now partial: only `id` is guaranteed; everything else
    // is present only when its value changed since the last emission.
    gu.updates[GameUpdateType.Player].forEach((pu) => {
      // First-emission (new player) — must have all static fields populated.
      // Subsequent emissions for an existing player carry only changed fields.
      const existing = this._players.get(pu.id);

      // Replace the local player's name/displayName with their own stored values.
      // This way the user does not know they are being censored. clientID is
      // static — present only on first emission — so this branch only runs once.
      // One who took a nation's place (the test panel) goes by its name.
      let countryTaken = false;
      if (pu.clientID !== undefined && pu.clientID === this._myClientID) {
        countryTaken = isNation(pu.name ?? "", pu.nationFlag ?? "");
        if (countryTaken) {
          pu.name = pu.displayName = localNationName(pu.name!);
          pu.clanTag = null;
        } else {
          pu.name = this._myUsername;
          pu.displayName = myDisplayName;
          pu.clanTag = this._myClanTag;
        }
      }

      if (pu.smallID !== undefined) {
        this.smallIDToID.set(pu.smallID, pu.id);
      }

      // Derived-data dirty tracking: field presence on a partial update
      // means the field changed this tick.
      if (pu.allies !== undefined) {
        this._relationsDirty = true;
        this._clustersDirty = true;
      }
      if (pu.embargoes !== undefined) {
        this._relationsDirty = true;
      }

      if (existing !== undefined) {
        const wasAlive = existing.state.isAlive;
        existing.applyUpdate(pu);
        if (wasAlive && !existing.state.isAlive) this.justFell.push(existing);
        const nextNameData = gu.playerNameViewData?.[pu.id];
        if (nextNameData !== undefined) {
          existing.nameData = nextNameData;
        }
      } else {
        const player = new PlayerView(
          this,
          pu,
          gu.playerNameViewData?.[pu.id],
          // Humans get cosmetics by clientID. Nations carry their flag
          // directly on the update (see PlayerUpdate.nationFlag) rather than
          // being looked up by name — some maps define multiple nations with
          // the same display name (e.g. India's and Pakistan's "Punjab").
          (countryTaken ? undefined : this._cosmetics.get(pu.clientID ?? "")) ??
            ((pu.playerType === PlayerType.Nation || countryTaken) &&
            pu.nationFlag
              ? ({
                  flag: `/flags/${pu.nationFlag}.svg`,
                } satisfies PlayerCosmetics)
              : undefined) ??
            {},
        );
        this._players.set(pu.id, player);
        this._playerStates.set(pu.smallID!, player.state);
        const team = player.team();
        if (team !== null) {
          this._teams.set(pu.smallID!, team);
        }
        this._namesDirty = true;
        this._relationsDirty = true;
        this._clustersDirty = true;
        this._teamClanTags = null;
      }
    });

    // Pass 2: translate engine embargoes (Set<PlayerID>) → renderer-format
    // smallIDs. Only re-translate when embargoes changed (field present);
    // unchanged sets stay at the previously-computed renderer-format list.
    gu.updates[GameUpdateType.Player].forEach((pu) => {
      if (pu.embargoes === undefined) return;
      const player = this._players.get(pu.id);
      if (player === undefined) return;
      const smallIDs = embargoSmallIDs(pu.embargoes, (id) =>
        this._players.get(id)?.smallID(),
      );
      player.setEmbargoSmallIDs(smallIDs);
    });

    // Packed per-player stats and attack troop counts, the per-tick churn
    // that no longer travels in PlayerUpdate objects. Applied after pass 1
    // so first-emission players exist; their stats carry the same values
    // as the full update, so applying both is harmless.
    const stateOf = (smallID: number) => this._playerStates.get(smallID);
    applyPackedPlayerStats(gu.packedPlayerUpdates, stateOf);
    applyPackedAttackTroops(gu.packedAttackUpdates, stateOf);

    if (this._myClientID) {
      this._myPlayer ??= this.playerByClientID(this._myClientID);
    }

    for (const unit of this._touched) {
      unit._wasUpdated = false;
      if (unit.lastPos.length > 1) {
        unit.lastPos = unit.lastPos.slice(-1);
      }
    }
    this._touched.length = 0;
    const unitUpdates = gu.packedUnitUpdates
      ? unpackUnitUpdates(gu.packedUnitUpdates, gu.packedMissileTimers)
      : (gu.updates[GameUpdateType.Unit] ?? []);
    if (gu.packedUnitUpdates) {
      gu.updates[GameUpdateType.Unit] = unitUpdates;
    }

    unitUpdates.forEach((update) => {
      let unit = this._units.get(update.id);
      const isStructure = STRUCTURE_TYPES.has(update.unitType);
      if (unit !== undefined) {
        // Structure changes that affect rendering: owner changed (captured),
        // level changed, became inactive, or finished construction
        // (underConstruction → !underConstruction).
        if (
          isStructure &&
          (unit.state.ownerID !== update.ownerID ||
            unit.state.level !== update.level ||
            unit.state.isActive !== update.isActive ||
            (unit.state.underConstruction &&
              !(update.underConstruction ?? false)))
        ) {
          this._structuresDirty = true;
        }
        const hasMotionPlan = this.motion.hasGridPlan(update.id);
        const oldPos = unit.state.pos;
        const oldLastPos = unit.state.lastPos;
        const owner = unit.state.ownerID;
        const wasActive = unit.isActive();
        unit.update(update);
        if (owner !== update.ownerID || wasActive !== unit.isActive()) {
          this.disown(unit, owner);
          this.own(unit);
        }
        if (hasMotionPlan) {
          unit.state.pos = oldPos;
          unit.state.lastPos = oldLastPos;
          unit.lastPos.pop();
        }
      } else {
        unit = new UnitView(this, update);
        this._units.set(update.id, unit);
        this._unitStates.set(update.id, unit.state);
        this.unitGrid.addUnit(unit);
        this.own(unit);
        const alike = this._unitsByType.get(unit.type());
        if (alike !== undefined) alike.add(unit);
        else this._unitsByType.set(unit.type(), new Set([unit]));
        if (isStructure) this._structuresDirty = true;
      }
      this._touched.push(unit);
      if (!update.isActive) {
        this.unitGrid.removeUnit(unit);
      } else if (unit.tile() !== unit.lastTile()) {
        this.unitGrid.updateUnitCell(unit);
      }
      if (!unit.isActive()) {
        // Wait until next tick to delete the unit.
        this.toDelete.add(unit.id());
        this.motion.unitRemoved(unit.id());
      }
    });

    this.worldEvents.update(gu);
    this.seaIce.update(gu, this.worldEvents.all());
    this.syncCrossings();

    this.motion.advance(gu.tick, this.plannedUnits);

    this.populateFrame(gu);
  }

  /** The military bridges open when the crossings were last worked out. */
  private openBridges = "";

  /**
   * SovNation: the banks that open military bridges join, as in the engine
   * (Bridges.ts), so that a front across one is seen, lit and attacked here
   * like any other.
   */
  private syncCrossings(): void {
    const open: UnitView[] = [];
    let key = "";
    for (const unit of this.units(UnitType.MilitaryBridge)) {
      if (unit.isUnderConstruction()) continue;
      open.push(unit);
      key += `${unit.id()},`;
    }
    // A bank may have fallen into the water since.
    if (key !== "") key += this._map.waterVersion();
    if (key === this.openBridges) return;
    this.openBridges = key;
    const ends = open.flatMap((unit) => {
      const far = unit.targetTile();
      return far === undefined ? [] : [[unit.tile(), far] as const];
    });
    const causeways = ends.map(([near, far]) =>
      bridgeCauseway(this._map, near, far),
    );
    this._map.setCrossings(
      crossingLinks(
        ends.flatMap(([near, far]) => bridgeLanes(this._map, near, far)),
      ),
      causeways,
    );
    this.causewayTiles = causeways.flatMap((dry) => [...dry]);
  }

  /** The land that open bridges keep out of the floods, another array each
   *  time it changes: for whoever draws the water. */
  causewayTiles: readonly TileRef[] = [];

  // ── FrameData population ────────────────────────────────────────────────

  /**
   * Populate the long-lived FrameData from this tick's updates and current
   * state. Runs at the end of update() once all engine-driven mutations are
   * complete. Mutates _frame fields in place; never reassigns them.
   */
  private populateFrame(gu: GameUpdateViewData): void {
    // Reset trail dirty markers for this tick. The trailManager.update() pass
    // below repaints rows and re-sets these as it goes.
    this.trailManager.clearDirtyRows();

    // Railroad events accumulate into the cache; revealedRailTiles is cleared
    // at the start of apply().
    this.railroadCache.apply(gu);

    // Trail update: walk active trail-type units and stamp/decay.
    this._trailIdsScratch.length = 0;
    for (const type of TRAIL_TYPES) {
      for (const u of this.units(type as UnitType))
        this._trailIdsScratch.push(u.id());
    }
    this.trailManager.update(
      this._unitStates as Map<number, import("../render/types").UnitState>,
      this._trailIdsScratch,
    );
    // Spiral nukeTrail ribbons follow the same tracked units; extends the
    // path of each live spiral-cosmetic nuke and drops dead ones.
    this.spiralTrails.update(
      this._unitStates as Map<number, import("../render/types").UnitState>,
      this._trailIdsScratch,
    );

    // Names map — rebuilt only when a placement record arrived or a player
    // was added (nameData values cannot change between those ticks). Entry
    // order is irrelevant for the renderer.
    if (this._namesDirty) {
      this._namesDirty = false;
      this._names.clear();
      for (const p of this._players.values()) {
        this._names.set(p.id(), {
          playerID: p.id(),
          x: p.nameData?.x ?? 0,
          y: p.nameData?.y ?? 0,
          size: p.nameData?.size ?? 0,
        });
      }
    }

    // FrameEvents — clear arrays, then re-populate from this tick's updates.
    this.buildFrameEvents(gu);

    // Update FrameData fields. Derived data is computed once per tick and
    // stored directly on _frame (no intermediate copy). The renderer's
    // `readonly` modifier on FrameData is just an external API hint —
    // not enforced at runtime; we cast off to assign here.
    const f = this._frame as {
      -readonly [K in keyof FrameData]: FrameData[K];
    };
    const inSpawnPhase = this.startTick === null;
    f.namesSnap = this._wasInSpawnPhase && !inSpawnPhase;
    this._wasInSpawnPhase = inSpawnPhase;
    f.tick = gu.tick;
    f.inSpawnPhase = inSpawnPhase;
    f.railroadDirty = this.railroadCache.railroadDirty;
    f.railroadDirtyRowMin = this.railroadCache.dirtyRowMin;
    f.railroadDirtyRowMax = this.railroadCache.dirtyRowMax;
    f.trailDirtyRowMin = this.trailManager.dirtyRowMin;
    f.trailDirtyRowMax = this.trailManager.dirtyRowMax;
    // References TrailManager's live array; must be read before the next tick clears it.
    f.changedTrailTiles = this.trailManager.changedTiles;

    f.playerStatus = computePlayerStatus(this._playerStates, this._unitStates, {
      localPlayerSmallID: this._myPlayer?.smallID() ?? 0,
      localPlayerID: this._myPlayer?.id() ?? "",
      tileState: this._map.tileStateBuffer(),
      tick: gu.tick,
      allianceDuration: this._config.allianceDuration(),
      isTransitiveTarget: (sid) =>
        (this._markedPlayers?.has(sid) ?? false) ||
        (this._myPlayer?.hasTransitiveTarget(sid) ?? false),
      doomsdayClockWarnTicks:
        this._config.doomsdayClockConfig().warnSeconds * 10,
    });
    // Relations + clusters depend only on allies/embargoes/teams, which
    // change rarely (teams only when a player is added) — recompute only
    // when one of those inputs arrived this tick. buildRelationMatrix
    // writes into a reusable module-level buffer, so skipping the call
    // leaves f.relationMatrix's contents intact. f.relationsDirty lets the
    // upload layer skip the GPU push (and the full-map border recompute it
    // triggers) on unchanged ticks.
    if (this._relationsDirty) {
      this._relationsDirty = false;
      const rel = buildRelationMatrix(this._playerStates, this._teams);
      f.relationMatrix = rel.matrix;
      f.relationSize = rel.size;
      f.relationsDirty = true;
    } else {
      f.relationsDirty = false;
    }
    if (this._clustersDirty) {
      this._clustersDirty = false;
      f.allianceClusters = computeAllianceClusters(this._playerStates);
    }
    f.nukeTelegraphs = extractNukeTelegraphs(
      this._unitStates,
      this._map.width(),
      this._myPlayer?.smallID() ?? 0,
      // The latest relation matrix — recomputed above when dirty, otherwise
      // carried over on the frame from the last rebuild.
      f.relationMatrix,
      f.relationSize,
      this.motion.gridPlans(),
      gu.tick,
    );
    f.attackRings = this._myPlayer
      ? extractAttackRings(
          this._unitStates,
          this._map.width(),
          this._myPlayer.smallID(),
        )
      : [];
    f.structuresDirty = this._structuresDirty;

    // First populate: signal "full upload required" by nulling changedTiles.
    // uploadFrameData() treats null as "no delta info; do a full tile+trail
    // upload" — needed because the renderer's GPU buffers are empty.
    if (this._firstPopulate) {
      f.changedTiles = null;
      f.structuresDirty = true; // force initial structure upload
      this._firstPopulate = false;
    } else {
      // Live reference to this tick's changed refs — consumers copy what
      // they keep (TerritoryPass buckets them synchronously in the upload).
      f.changedTiles = this.updatedTiles;
    }

    // Reset transient flags for next tick.
    this.railroadCache.clearDirty();
    this._structuresDirty = false;
  }

  /** Clear and repopulate _frame.events arrays from this tick's gu.updates. */
  private buildFrameEvents(gu: GameUpdateViewData): void {
    const ev = this._frame.events;
    ev.deadUnits.length = 0;
    ev.conquestEvents.length = 0;
    ev.bonusEvents.length = 0;
    ev.eliminations.length = 0;
    ev.victories.length = 0;

    if (gu.packedUnitUpdates) {
      // Re-unpacking is fine, it's just object creation for dead units, which is fast,
      // or we just decode the fields we need directly without creating objects!
      for (
        let offset = 0;
        offset < gu.packedUnitUpdates.length;
        offset += UNIT_UPDATE_STRIDE
      ) {
        const decoder = new PackedUnitUpdateDecoder(
          gu.packedUnitUpdates,
          offset,
        );
        if (!decoder.isActive) {
          this.pushDeadUnit(decoder, decoder.ownerID);
        }
      }
    } else {
      const unitUpdates =
        (gu.updates[GameUpdateType.Unit] as UnitUpdate[]) ?? [];
      for (const u of unitUpdates) {
        if (!u.isActive) this.pushDeadUnit(u, u.ownerID);
      }
    }
    sunkByBombs(ev.deadUnits, this._map.width());
    for (const fallen of this.justFell) {
      const loc = fallen.nameLocation();
      // Moving one's start about while choosing it is no defeat.
      if (loc === undefined || this.inSpawnPhase()) continue;
      ev.eliminations.push({
        smallID: fallen.smallID(),
        x: loc.x,
        y: loc.y,
        size: loc.size,
      });
    }
    this.justFell.length = 0;
    const won = gu.updates[GameUpdateType.Win][0]?.winner;
    const winner = won === undefined ? undefined : this.winnerOf(won);
    if (winner !== undefined) ev.victories.push({ smallID: winner.smallID() });
    const myID = this._myPlayer?.id();
    for (const c of gu.updates[GameUpdateType.ConquestEvent] ?? []) {
      if (c.conquerorId !== myID) continue;
      const conquered = this._players.get(c.conqueredId);
      if (conquered === undefined) continue;
      const loc = conquered.nameLocation();
      if (loc === undefined) continue;
      ev.conquestEvents.push({
        x: loc.x,
        y: loc.y,
        gold: Number(c.gold),
      });
    }
    for (const b of gu.updates[GameUpdateType.BonusEvent] ?? []) {
      const player = this._players.get(b.player);
      if (player === undefined) continue;
      ev.bonusEvents.push({
        playerID: b.player,
        smallID: player.smallID(),
        tile: b.tile,
        gold: Number(b.gold),
        troops: b.troops,
      });
    }
  }

  private pushDeadUnit(
    u: Pick<UnitUpdate, "id" | "unitType" | "pos" | "reachedTarget"> & LastSeen,
    ownerSmallID: number,
  ): void {
    const dead: DeadUnitFx = {
      unitID: u.id,
      unitType: u.unitType,
      pos: u.pos,
      reachedTarget: u.reachedTarget,
      ownerSmallID,
    };
    describeDeath(dead, u, this._map.width(), (tile) => this._map.isLand(tile));
    this._frame.events.deadUnits.push(dead);
  }

  /** The country the fireworks are for; a team's is its largest. */
  private winnerOf(winner: NonNullable<Winner>): PlayerView | undefined {
    const [kind, name] = winner;
    if (kind === "player") return this.playerByClientID(name) ?? undefined;
    let best: PlayerView | undefined;
    for (const p of this._players.values()) {
      if ((kind === "nation" ? p.static.name : p.team()) !== name) continue;
      if (best === undefined || p.numTilesOwned() > best.numTilesOwned()) {
        best = p;
      }
    }
    return best;
  }

  /** Public accessor: the renderer reads this and uploads to the GPU. */
  frameData(): FrameData {
    return this._frame;
  }

  /**
   * Set a player's spiral nuke-trail geometry (from their nukeTrail
   * cosmetic). Pushed by WebGLFrameBuilder once the player's effect
   * resolves; their nukes then grow helix ribbons (SpiralTrails →
   * SpiralRibbonPass) on top of the plain stamped trail.
   */
  setNukeTrailSpiral(smallID: number, params: SpiralParams): void {
    this.spiralTrails.setParams(smallID, params);
  }

  clearNukeTrailSpiral(smallID: number): void {
    this.spiralTrails.clearParams(smallID);
  }

  recentlyUpdatedTiles(): TileRef[] {
    return this.updatedTiles;
  }

  recentlyUpdatedTerrainTiles(): TileRef[] {
    return this.updatedTerrainTiles;
  }
  recentlyNukedTiles(): TileRef[] {
    return this.nukeImpactTiles;
  }

  nearbyUnits(
    tile: TileRef,
    searchRange: number,
    types: UnitType | readonly UnitType[],
    predicate?: UnitPredicate,
    includeUnderConstruction?: boolean,
  ): Array<{ unit: UnitView; distSquared: number }> {
    return this.unitGrid.nearbyUnits(
      tile,
      searchRange,
      types,
      predicate,
      includeUnderConstruction,
    ) as Array<{
      unit: UnitView;
      distSquared: number;
    }>;
  }

  hasUnitNearby(
    tile: TileRef,
    searchRange: number,
    type: UnitType,
    playerId?: PlayerID,
    includeUnderConstruction?: boolean,
  ) {
    return this.unitGrid.hasUnitNearby(
      tile,
      searchRange,
      type,
      playerId,
      includeUnderConstruction,
    );
  }

  anyUnitNearby(
    tile: TileRef,
    searchRange: number,
    types: readonly UnitType[],
    predicate: (unit: UnitView) => boolean,
    playerId?: PlayerID,
    includeUnderConstruction?: boolean,
  ): boolean {
    return this.unitGrid.anyUnitNearby(
      tile,
      searchRange,
      types,
      predicate,
      playerId,
      includeUnderConstruction,
    );
  }

  myClientID(): ClientID | undefined {
    return this._myClientID;
  }

  myPlayer(): PlayerView | null {
    return this._myPlayer;
  }

  player(id: PlayerID): PlayerView {
    const player = this._players.get(id);
    if (player === undefined) {
      throw Error(`player id ${id} not found`);
    }
    return player;
  }

  players(): PlayerView[] {
    return Array.from(this._players.values());
  }

  teamClanTag(team: Team | null): string | null {
    if (!team) return null;
    if (this._teamClanTags === null) {
      if (this._players.size === 0) return null;
      this._teamClanTags = this.initTeamClanTags();
    }
    return this._teamClanTags.get(team) ?? null;
  }

  invalidateTeamClanTags(): void {
    this._teamClanTags = null;
  }

  private initTeamClanTags(): Map<Team, string | null> {
    const teams = new Map<Team, PlayerView[]>();
    for (const player of this._players.values()) {
      const t = player.team();
      if (t) {
        let list = teams.get(t);
        if (!list) {
          list = [];
          teams.set(t, list);
        }
        list.push(player);
      }
    }
    const result = new Map<Team, string | null>();
    for (const [t, players] of teams.entries()) {
      result.set(t, resolveTeamClanTag(players));
    }
    return result;
  }

  /**
   * Recompute every player's theme-derived colors. Call when the active theme
   * changes mid-game (e.g. toggling colorblind mode) so existing territories
   * re-color; the renderer palette must be refreshed afterwards.
   */
  refreshPlayerColors(): void {
    for (const p of this._players.values()) {
      p.refreshColors();
    }
  }

  cosmeticVisibility(): CosmeticVisibility {
    return this._cosmeticVisibility;
  }

  /**
   * Re-read the cosmetics visibility settings and re-resolve every player's
   * drawn cosmetics and colors; the renderer must be refreshed afterwards.
   */
  refreshPlayerCosmetics(): void {
    this._cosmeticVisibility = readCosmeticVisibility();
    for (const p of this._players.values()) {
      p.refreshCosmetics();
    }
  }

  playerBySmallID(id: number): PlayerView | TerraNullius {
    if (id === 0) {
      return new TerraNulliusImpl();
    }
    const playerId = this.smallIDToID.get(id);
    if (playerId === undefined) {
      throw new Error(`small id ${id} not found`);
    }
    return this.player(playerId);
  }

  playerByClientID(id: ClientID): PlayerView | null {
    const player =
      Array.from(this._players.values()).filter(
        (p) => p.clientID() === id,
      )[0] ?? null;
    if (player === null) {
      return null;
    }
    return player;
  }
  hasPlayer(id: PlayerID): boolean {
    return this._players.has(id);
  }
  /** The countries. The grey armies for hire are none: see armyViews. */
  playerViews(): PlayerView[] {
    return this.armyViews().filter((p) => !p.isMercenary());
  }

  /** Whoever holds land or fights, mercenaries included. */
  armyViews(): PlayerView[] {
    return Array.from(this._players.values());
  }

  owner(tile: TileRef): PlayerView | TerraNullius {
    return this.playerBySmallID(this.ownerID(tile));
  }

  ticks(): Tick {
    if (this.lastUpdate === null) return 0;
    return this.lastUpdate.tick;
  }
  // Set once the sim has decided the game (WinUpdate). Play may go on for
  // those who stay, but the server archives the record at that point.
  private _gameOver = false;
  gameOver(): boolean {
    return this._gameOver;
  }

  inSpawnPhase(): boolean {
    return this.startTick === null;
  }

  isSpawnImmunityActive(): boolean {
    return (
      this.inSpawnPhase() ||
      this.ticksSinceStart() < this._config.spawnImmunityDuration()
    );
  }
  isNationSpawnImmunityActive(): boolean {
    return (
      this.inSpawnPhase() ||
      this.ticksSinceStart() < this._config.nationSpawnImmunityDuration()
    );
  }

  elapsedGameSeconds(): number {
    return this.ticksSinceStart() / 10;
  }

  ticksSinceStart(): Tick {
    if (this.inSpawnPhase()) {
      return 0;
    }

    return Math.max(0, this.ticks() - this.startTick!);
  }
  config(): Config {
    return this._config;
  }
  isSpectator(): boolean {
    return !this.myPlayer()?.isAlive() || this._config.isReplay();
  }
  units(...types: UnitType[]): UnitView[] {
    if (types.length === 0) {
      return Array.from(this._units.values()).filter((u) => u.isActive());
    }
    if (types.length === 1) {
      const alike = this._unitsByType.get(types[0]) ?? [];
      return [...alike].filter((u) => u.isActive());
    }
    return Array.from(this._units.values()).filter(
      (u) => u.isActive() && types.includes(u.type()),
    );
  }

  /**
   * Active units owned by the given player (smallID); the returned array must
   * not be mutated.
   */
  unitsOwnedBy(ownerSmallID: number): readonly UnitView[] {
    let list = this._ownedLists.get(ownerSmallID);
    if (list === undefined) {
      list = [...(this._unitsByOwner.get(ownerSmallID) ?? [])];
      this._ownedLists.set(ownerSmallID, list);
    }
    return list;
  }

  /** The same, of one type only. */
  unitsOwnedOfType(ownerSmallID: number, type: UnitType): readonly UnitView[] {
    let kinds = this._ownedKinds.get(ownerSmallID);
    if (kinds === undefined) {
      kinds = new Map();
      for (const unit of this.unitsOwnedBy(ownerSmallID)) {
        const alike = kinds.get(unit.type());
        if (alike === undefined) kinds.set(unit.type(), [unit]);
        else alike.push(unit);
      }
      this._ownedKinds.set(ownerSmallID, kinds);
    }
    return kinds.get(type) ?? [];
  }

  private own(unit: UnitView): void {
    if (!unit.isActive()) return;
    const owner = unit.state.ownerID;
    const theirs = this._unitsByOwner.get(owner);
    if (theirs === undefined) this._unitsByOwner.set(owner, new Set([unit]));
    else theirs.add(unit);
    this.dropLists(owner);
  }

  private dropLists(owner: number): void {
    this._ownedLists.delete(owner);
    this._ownedKinds.delete(owner);
  }

  private disown(unit: UnitView, owner: number): void {
    if (this._unitsByOwner.get(owner)?.delete(unit)) {
      this.dropLists(owner);
    }
  }
  unit(id: number): UnitView | undefined {
    return this._units.get(id);
  }
  unitInfo(type: UnitType): UnitInfo {
    return this._config.unitInfo(type);
  }

  /**
   * Long-lived map of UnitState records, keyed by unit ID. Mutated in place
   * each tick by `update()`. Renderer code reads from this directly — the
   * UnitView wrapping each entry shares the same UnitState reference.
   *
   * Includes inactive units; renderer filters by `state.isActive`.
   */
  unitStates(): ReadonlyMap<number, import("../render/types").UnitState> {
    return this._unitStates;
  }

  /**
   * Long-lived map of PlayerState records, keyed by smallID. Mutated in place
   * each tick by `update()`. Renderer code reads from this directly.
   */
  playerStates(): ReadonlyMap<number, import("../render/types").PlayerState> {
    return this._playerStates;
  }

  ref(x: number, y: number): TileRef {
    return this._map.ref(x, y);
  }
  isValidRef(ref: TileRef): boolean {
    return this._map.isValidRef(ref);
  }
  x(ref: TileRef): number {
    return this._map.x(ref);
  }
  y(ref: TileRef): number {
    return this._map.y(ref);
  }
  cell(ref: TileRef): Cell {
    return this._map.cell(ref);
  }
  width(): number {
    return this._map.width();
  }
  height(): number {
    return this._map.height();
  }
  // A human's player card, undefined when they don't own one (or it was
  // withheld from this viewer).
  playerCardOf(clientID: ClientID): { card: PlayerCard | undefined } {
    return { card: this._cards.get(clientID) };
  }

  numLandTiles(): number {
    return this._map.numLandTiles();
  }
  waterVersion(): number {
    return this._map.waterVersion();
  }
  waterVersionIn(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
  ): number {
    return this._map.waterVersionIn(minX, minY, maxX, maxY);
  }
  terrainVersion(): number {
    return this._map.terrainVersion();
  }
  crossings(ref: TileRef): readonly TileRef[] {
    return this._map.crossings(ref);
  }
  frontsAcross(ref: TileRef): readonly TileRef[] {
    return this._map.frontsAcross(ref);
  }
  setCrossings(
    links: ReadonlyMap<TileRef, readonly TileRef[]>,
    causeways?: readonly ReadonlySet<TileRef>[],
  ): void {
    this._map.setCrossings(links, causeways);
  }
  isCauseway(ref: TileRef): boolean {
    return this._map.isCauseway(ref);
  }
  /** SovNation: whether there is unbroken ice on the water at `tile`. */
  isSolidIce(tile: TileRef): boolean {
    return this.seaIce.isSolid(tile);
  }
  /** SovNation: whether a drought left no water in the river at `tile`. */
  isDryRiver(tile: TileRef): boolean {
    return this.seaIce.isDry(tile);
  }
  /**
   * SovNation: what the season does at `tile` besides snow, mud and winter ice
   * (monsoon, storm, dry river...) and when it ends, or null. The one place
   * for whatever tells or draws it.
   */
  seasonEventAt(tile: TileRef): SeasonEvent | null {
    return seasonEventAt(
      this._map,
      this._config,
      this.worldEvents.all(),
      this.seaIce,
      this.ticks(),
      tile,
    );
  }
  /** SovNation: what keeps attacks on foot off that land now, as the engine
   *  says (ClosedGround.ts); null almost everywhere. */
  closedGround(tile: TileRef): ClosedBy | null {
    const now = this.ticks();
    if (this.floodAt !== now) {
      this.floodAt = now;
      const season = this._config.seasonAt(now);
      this.flood = season?.flood.some((rank) => rank > 0) ? season : null;
    }
    const events = this.worldEvents.all();
    if (this.flood === null && events.length === 0) return null;
    return closedGroundAt(this._map, tile, this.flood, events, now);
  }
  /** SovNation: whether the land there would be under water, were it not for
   *  a military bridge. */
  isKeptDry(tile: TileRef): boolean {
    if (!this._map.isCauseway(tile)) return false;
    this.closedGround(tile);
    return (
      (this.flood !== null && rainsReach(this._map, tile, this.flood)) ||
      sparedByBridge(this._map, this.worldEvents.all(), tile, this.ticks())
    );
  }
  private floodAt = -1;
  /** The season, while it floods some banks. */
  private flood: Season | null = null;
  setFootWays(ways: FootCrossings, changed: Iterable<TileRef>): void {
    this._map.setFootWays(ways, changed);
  }
  crossingVersion(): number {
    return this._map.crossingVersion();
  }
  /** Map layers defined in the map's info.json, if any. */
  layers(): import("@sovnation/engine-api/game/MapFiles").MapLayer[] {
    return this._mapData.layers ?? [];
  }
  /** Nations the map's manifest defines, whether or not they spawned. */
  mapNationCount(): number {
    return this._mapData.nations.length;
  }
  isValidCoord(x: number, y: number): boolean {
    return this._map.isValidCoord(x, y);
  }
  isLand(ref: TileRef): boolean {
    return this._map.isLand(ref);
  }
  isImpassable(ref: TileRef): boolean {
    return this._map.isImpassable(ref);
  }
  isOceanShore(ref: TileRef): boolean {
    return this._map.isOceanShore(ref);
  }
  isOcean(ref: TileRef): boolean {
    return this._map.isOcean(ref);
  }
  isShoreline(ref: TileRef): boolean {
    return this._map.isShoreline(ref);
  }
  magnitude(ref: TileRef): number {
    return this._map.magnitude(ref);
  }
  terrainByte(ref: TileRef): number {
    return this._map.terrainByte(ref);
  }
  setWater(ref: TileRef): void {
    this._map.setWater(ref);
  }
  setShorelineBit(ref: TileRef): void {
    this._map.setShorelineBit(ref);
  }
  clearShorelineBit(ref: TileRef): void {
    this._map.clearShorelineBit(ref);
  }
  setOcean(ref: TileRef): void {
    this._map.setOcean(ref);
  }
  setMagnitude(ref: TileRef, value: number): void {
    this._map.setMagnitude(ref, value);
  }
  setTerrainByte(ref: TileRef, value: number): void {
    this._map.setTerrainByte(ref, value);
  }
  ownerID(ref: TileRef): number {
    return this._map.ownerID(ref);
  }
  hasOwner(ref: TileRef): boolean {
    return this._map.hasOwner(ref);
  }
  setOwnerID(ref: TileRef, playerId: number): void {
    return this._map.setOwnerID(ref, playerId);
  }
  hasFallout(ref: TileRef): boolean {
    return this._map.hasFallout(ref);
  }
  setFallout(ref: TileRef, value: boolean): void {
    return this._map.setFallout(ref, value);
  }
  isBorder(ref: TileRef): boolean {
    return this._map.isBorder(ref);
  }
  neighbors(ref: TileRef): TileRef[] {
    return this._map.neighbors(ref);
  }
  forEachNeighbor(ref: TileRef, callback: (neighbor: TileRef) => void): void {
    this._map.forEachNeighbor(ref, callback);
  }
  neighbors4(ref: TileRef, out: TileRef[]): number {
    return this._map.neighbors4(ref, out);
  }
  neighbors8(ref: TileRef, out: TileRef[]): number {
    return this._map.neighbors8(ref, out);
  }
  forEachNeighborWithDiag(
    ref: TileRef,
    callback: (neighbor: TileRef) => void,
  ): void {
    this._map.forEachNeighborWithDiag(ref, callback);
  }
  isWater(ref: TileRef): boolean {
    return this._map.isWater(ref);
  }
  isShore(ref: TileRef): boolean {
    return this._map.isShore(ref);
  }
  cost(ref: TileRef): number {
    return this._map.cost(ref);
  }
  terrainType(ref: TileRef): TerrainType {
    return this._map.terrainType(ref);
  }
  forEachTile(fn: (tile: TileRef) => void): void {
    return this._map.forEachTile(fn);
  }
  manhattanDist(c1: TileRef, c2: TileRef): number {
    return this._map.manhattanDist(c1, c2);
  }
  euclideanDistSquared(c1: TileRef, c2: TileRef): number {
    return this._map.euclideanDistSquared(c1, c2);
  }
  forEachTileInCircle(
    tile: TileRef,
    radius: number,
    fn: (tile: TileRef, d2: number) => boolean | void,
  ): void {
    this._map.forEachTileInCircle(tile, radius, fn);
  }
  circleSearch(
    tile: TileRef,
    radius: number,
    filter?: (tile: TileRef, d2: number) => boolean,
  ): Set<TileRef> {
    return this._map.circleSearch(tile, radius, filter);
  }
  bfsSearch(
    tile: TileRef,
    filter: (gm: GameMap, tile: TileRef) => boolean,
    onVisit?: (tile: TileRef) => boolean | void,
  ): boolean {
    return this._map.bfsSearch(tile, filter, onVisit);
  }
  bfs(
    tile: TileRef,
    filter: (gm: GameMap, tile: TileRef) => boolean,
  ): ReadonlyTileSet {
    return this._map.bfs(tile, filter);
  }
  tileState(tile: TileRef): number {
    return this._map.tileState(tile);
  }
  tileStateBuffer(): Uint16Array {
    return this._map.tileStateBuffer();
  }
  updateTile(tile: TileRef, state: number): boolean {
    return this._map.updateTile(tile, state);
  }
  numTilesWithFallout(): number {
    return this._map.numTilesWithFallout();
  }
  gameID(): GameID {
    return this._gameID;
  }

  // Started from a saved game rather than from the beginning. Such a game is
  // never archived, so it earns no XP or achievements.
  resumedFromSave(): boolean {
    return this._resumedFromSave;
  }

  // A scenario lobby's game, started from the scenario's snapshot.
  startedFromScenario(): boolean {
    return this._startedFromScenario;
  }

  private _markedPlayers: ReadonlySet<number> | null = null;

  focusedPlayer(): PlayerView | null {
    return this.myPlayer();
  }

  /**
   * Extra smallIDs drawn with the target crosshair by the name pass, on top
   * of the player's real transitive targets (e.g. the tutorial pointing at
   * capturable tribes). Null when nothing is requested.
   */
  setMarkedPlayers(ids: ReadonlySet<number> | null): void {
    this._markedPlayers = ids;
  }

  markedPlayers(): ReadonlySet<number> | null {
    return this._markedPlayers;
  }

  private _ownSpawnRing = false;

  /**
   * Keep the local player's spawn-phase ring drawn after the phase ends
   * (the tutorial uses it to show a new player where their territory is).
   */
  setOwnSpawnRing(show: boolean): void {
    this._ownSpawnRing = show;
  }

  ownSpawnRing(): boolean {
    return this._ownSpawnRing;
  }
}
