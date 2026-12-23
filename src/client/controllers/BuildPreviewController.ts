/**
 * BuildPreviewController — build-ghost state machine + click-to-build flow.
 *
 * All rendering for the build ghost (outline, range circle, rail snap,
 * crosshair) lives in the WebGL renderer. This controller owns the state:
 * it queries buildables for the cursor tile, tracks whether the placement
 * is valid, and pushes preview data straight to the WebGL view.
 */

import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  BuildableUnit,
  bulkCost,
  Cell,
  maxBulkAmount,
  PlayerBuildableUnitType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  classifyNukeAllianceWarning,
  listNukeBreakAlliance,
} from "@sovnation/engine-lib/execution/NukeAlliance";
import { renderNumber } from "@sovnation/engine-lib/Format";
import { BRIDGE_PRICE } from "@sovnation/engine-lib/game/BridgeRules";
import {
  coastalBatteryRange,
  type CoastalStrip,
} from "@sovnation/engine-lib/game/CoastalBattery";
import {
  canLaunchEmp,
  EMP_AIM_RADIUS,
  EMP_ARC_SHARE,
  EMP_LAUNCHERS,
  EMP_RANGE,
} from "@sovnation/engine-lib/game/EmpRules";
import {
  isResourceType,
  RESOURCES,
  resourceRegionAt,
  resourceRegionTiles,
  type ResourceType,
} from "@sovnation/engine-lib/game/Resources";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { GunZones } from "../GunZones";
import { ownLandInBlast } from "../hud/Blast";
import {
  BuildBarChangedEvent,
  isBulkBuyable,
  unitTypeIcon,
} from "../hud/BuildCategories";
import { stageName, stageOf } from "../hud/BuildingGrowth";
import { buildRefusal, refusalText, showRefusal } from "../hud/Refusal";
import { airBases, freeHangars } from "../hud/Strikes";
import {
  ConfirmGhostStructureEvent,
  MouseMoveEvent,
  MouseUpEvent,
  TouchGhostPlacementDragStartEvent,
  TouchGhostPlacementEvent,
  TouchGhostPlacementMoveEvent,
  TouchGhostPlacementSelectEvent,
  ToggleStructureEvent,
} from "../InputHandler";
import { GunSide, GunWaters } from "../render/frame/derive/GunWaters";
import type { MapRenderer } from "../render/gl";
import {
  buildNukeTrajectory,
  type SAMInfo,
} from "../render/gl/utils/NukeTrajectory";
import type {
  GhostPreviewData,
  RangeWarning,
  RegionMask,
} from "../render/types";
import { playCue } from "../sound/CuePlayer";
import { TransformHandler } from "../TransformHandler";
import {
  BuildUnitIntentEvent,
  SendInfluenceIntentEvent,
  SendUpgradeStructureIntentEvent,
} from "../Transport";
import { UIState } from "../UIState";
import { UserSettings } from "../UserSettings";
import { translateText } from "../Utils";
import { GameView, type PlayerView, type UnitView } from "../view";
import { AIM_WARNING_EVENT } from "./AimWarning";
import {
  bridgeableWater,
  bridgePlan,
  bridgePreview,
  mayBridgeTo,
} from "./BridgePreview";
import { type PlacingSign, PlacingMark, type PlacingWord } from "./PlacingMark";

/** True for nuke types (AtomBomb, HydrogenBomb) and EMP missiles: ghost is preserved after placement so user can place multiple or keep selection (Enter/key confirm). */
export function shouldPreserveGhostAfterBuild(unitType: UnitType): boolean {
  return (
    unitType === UnitType.AtomBomb ||
    unitType === UnitType.HydrogenBomb ||
    unitType === UnitType.EmpMissile
  );
}

function requiresMissileSilo(unitType: UnitType | null | undefined): boolean {
  return (
    unitType === UnitType.AtomBomb ||
    unitType === UnitType.HydrogenBomb ||
    unitType === UnitType.MIRV
  );
}

// tSamIntercept value used to flag an untargetable (impassable) destination:
// draws the red X marker essentially at the destination while leaving the
// visible line unchanged (1.0 would mean "no marker").
const T_BLOCKED_DST = 0.9999;
/** The reason of a refusal is looked for again after this (explain). */
const EXPLAIN_MS = 200;
/** How long the next one leaves the spot to the works, and what is moving. */
const ASIDE_MS = 1500;
const ASIDE_PX = 14;
/** What falls on a target: its circle or its cross shows where already. */
const BOMB_TYPES: ReadonlySet<string> = new Set([
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRV,
  UnitType.EmpMissile,
]);
const TOUCH_CONFIRM_DISTANCE_PX = 32;
/** Ticks between two looks at where a bridge can go. */
const BRIDGE_WATER_TICKS = 20;
const CLICK_JITTER_TOLERANCE_PX = 8;

/**
 * Whether a SAM belongs in the nuke trajectory preview's threat set.
 * Mirrors SAMLauncherExecution: a SAM ignores a nuke whose owner it's
 * friendly with (same team OR allied).
 * Teammates are excluded unconditionally — a strike can break an alliance
 * but never a team relationship, so a teammate's SAM never engages.
 * Allied SAMs are excluded unless the strike would betray that ally — the
 * alliance breaks at launch, so their SAMs will engage the nuke.
 * (Own SAMs never threaten; the caller filters those out first.)
 */
export function samThreatensNukePreview(
  samOwnerSmallId: number,
  teammateSmallIds: ReadonlySet<number>,
  allySmallIds: ReadonlySet<number>,
  betrayedSmallIds: ReadonlySet<number>,
): boolean {
  if (teammateSmallIds.has(samOwnerSmallId)) return false;
  return (
    !allySmallIds.has(samOwnerSmallId) || betrayedSmallIds.has(samOwnerSmallId)
  );
}

interface NukeTrajectoryStatic {
  srcX: number;
  srcY: number;
  targetTile: TileRef;
  directionUp: boolean;
  sams: SAMInfo[];
  /** An EMP missile: flies flat, and to its building, not to the cursor. */
  emp?: boolean;
}

/** Radius of the ring around the building an EMP missile is aimed at. */
const EMP_LOCK_RADIUS = 5;

interface PendingConfirmation {
  tile: TileRef;
  ghostType: PlayerBuildableUnitType;
  preventStacking: boolean;
  ghostGeneration: number;
  endsPlacement: boolean;
  allowBetrayal?: boolean;
}

const EMPTY_ID_SET: ReadonlySet<number> = new Set();

function samArraysEqual(a: readonly SAMInfo[], b: readonly SAMInfo[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const s1 = a[i];
    const s2 = b[i];
    if (s1.x !== s2.x || s1.y !== s2.y || s1.r !== s2.r) {
      return false;
    }
  }
  return true;
}

function tileRefArraysEqual(
  a: readonly TileRef[] | undefined,
  b: readonly TileRef[] | undefined,
): boolean {
  if (a === b) return true;
  const aLen = a?.length ?? 0;
  const bLen = b?.length ?? 0;
  if (aLen !== bLen) return false;
  if (aLen === 0) return true;
  for (let i = 0; i < aLen; i++) {
    if (a![i] !== b![i]) return false;
  }
  return true;
}

function ghostRailPathsEqual(
  a: readonly (readonly TileRef[])[] | undefined,
  b: readonly (readonly TileRef[])[] | undefined,
): boolean {
  if (a === b) return true;
  const aLen = a?.length ?? 0;
  const bLen = b?.length ?? 0;
  if (aLen !== bLen) return false;
  if (aLen === 0) return true;
  for (let i = 0; i < aLen; i++) {
    if (!tileRefArraysEqual(a![i], b![i])) return false;
  }
  return true;
}

function isGhostDataEqual(
  prev: GhostPreviewData,
  next: GhostPreviewData,
): boolean {
  if (
    prev.ghostType !== next.ghostType ||
    prev.tileX !== next.tileX ||
    prev.tileY !== next.tileY ||
    prev.snapToPlacement !== next.snapToPlacement ||
    prev.radiusTileX !== next.radiusTileX ||
    prev.radiusTileY !== next.radiusTileY ||
    prev.canBuild !== next.canBuild ||
    prev.canUpgrade !== next.canUpgrade ||
    prev.becomes !== next.becomes ||
    prev.cost !== next.cost ||
    prev.multiplier !== next.multiplier ||
    prev.showCost !== next.showCost ||
    prev.canAfford !== next.canAfford ||
    prev.ownerID !== next.ownerID ||
    prev.upgradeTargetTile !== next.upgradeTargetTile ||
    prev.rangeRadius !== next.rangeRadius ||
    prev.rangeWarning !== next.rangeWarning
  ) {
    return false;
  }
  return (
    tileRefArraysEqual(prev.overlappingRailroads, next.overlappingRailroads) &&
    ghostRailPathsEqual(prev.ghostRailPaths, next.ghostRailPaths)
  );
}

function findBestSilo(
  myPlayer: NonNullable<ReturnType<GameView["myPlayer"]>>,
  game: GameView,
  dstX: number,
  dstY: number,
) {
  const silos = myPlayer.units(UnitType.MissileSilo);
  let bestSilo: (typeof silos)[number] | null = null;
  let minDistance = Infinity;
  for (let i = 0; i < silos.length; i++) {
    const u = silos[i];
    if (!u.isActive() || u.isInCooldown() || u.isUnderConstruction()) {
      continue;
    }
    const dist =
      Math.abs(game.x(u.tile()) - dstX) + Math.abs(game.y(u.tile()) - dstY);
    if (dist < minDistance) {
      minDistance = dist;
      bestSilo = u;
    }
  }
  return bestSilo;
}

/** The launchers and defence posts that can shoot an EMP missile down. */
function collectEmpGuards(
  game: GameView,
  myPlayer: NonNullable<ReturnType<GameView["myPlayer"]>>,
  victim: PlayerView,
): SAMInfo[] {
  const guards: SAMInfo[] = [];
  const posts = game.config().defensePostRange();
  for (const unit of game.units(UnitType.SAMLauncher, UnitType.DefensePost)) {
    const owner = unit.owner();
    if (unit.isUnderConstruction() || owner === myPlayer) continue;
    if (owner !== victim && !owner.isFriendly(victim)) continue;
    if (myPlayer.isFriendly(owner)) continue;
    guards.push({
      x: game.x(unit.tile()),
      y: game.y(unit.tile()),
      r:
        unit.type() === UnitType.DefensePost
          ? posts
          : game.config().samRange(unit.level()),
    });
  }
  return guards;
}

function samThreatens(
  s: ReturnType<GameView["units"]>[number],
  myPlayer: NonNullable<ReturnType<GameView["myPlayer"]>>,
  teammateIds: ReadonlySet<number>,
  allyIds: ReadonlySet<number>,
  betrayedIds: ReadonlySet<number>,
  now: number,
): boolean {
  if (!s.isActive()) return false;
  const owner = s.owner();
  if (owner === myPlayer) return false;
  // Nor does a country at peace with me (SAMLauncherExecution).
  if (myPlayer.peaceUntil(owner) > now) return false;
  return samThreatensNukePreview(
    owner.smallID(),
    teammateIds,
    allyIds,
    betrayedIds,
  );
}

/** Whether a launcher that is off now stays so until a bomb gets by: the arc
 *  is longer than the way on the ground, and one tick is enough to fire. */
function offForThatLong(
  game: GameView,
  sam: UnitView,
  from: TileRef,
  to: TileRef,
): boolean {
  const off = sam.secondsOff() * 10;
  if (off === 0) return false;
  const way = Math.sqrt(game.euclideanDistSquared(from, to)) * 1.4;
  return off > way / game.config().nukeSpeed(UnitType.AtomBomb) + 20;
}

function collectThreateningSams(
  game: GameView,
  myPlayer: NonNullable<ReturnType<GameView["myPlayer"]>>,
  teammateIds: ReadonlySet<number>,
  allyIds: ReadonlySet<number>,
  betrayedIds: ReadonlySet<number>,
  from: TileRef,
  to: TileRef,
): SAMInfo[] {
  const sams: SAMInfo[] = [];
  const now = game.ticks();
  const samUnits = game.units(UnitType.SAMLauncher);
  for (let i = 0; i < samUnits.length; i++) {
    const s = samUnits[i];
    if (!samThreatens(s, myPlayer, teammateIds, allyIds, betrayedIds, now)) {
      continue;
    }
    if (offForThatLong(game, s, from, to)) continue;
    sams.push({
      x: game.x(s.tile()),
      y: game.y(s.tile()),
      r: game.config().samRange(s.level()),
    });
  }
  return sams;
}

function isTrajectoryEqual(
  prev: NukeTrajectoryStatic | null,
  next: NukeTrajectoryStatic,
): boolean {
  return (
    prev !== null &&
    prev.srcX === next.srcX &&
    prev.srcY === next.srcY &&
    prev.targetTile === next.targetTile &&
    prev.directionUp === next.directionUp &&
    samArraysEqual(prev.sams, next.sams)
  );
}

export class BuildPreviewController implements Controller {
  /** Current ghost (null when no build type is active). */
  private ghostUnit: { buildableUnit: BuildableUnit } | null = null;
  private readonly traitorMarkAllySmallIds: Set<number> = new Set();
  private readonly noMarkAllySmallIds: Set<number> = new Set();
  private readonly usedSafetyAllies: Set<number> = new Set();
  private readonly teammateIds: Set<number> = new Set();
  private readonly allyIds: Set<number> = new Set();
  private readonly mousePos = { x: 0, y: 0 };
  /** The pointer is on a panel: nothing in hand shows behind it. */
  private overHud = false;
  private lastGhostQueryAt: number = 0;
  private lastQueriedTileRef: TileRef | undefined = undefined;
  private isQueryInFlight: boolean = false;
  private pendingTileRef: TileRef | undefined | null = null;
  private querySeq: number = 0;
  private readonly pendingConfirmations: PendingConfirmation[] = [];
  private activeConfirmation: PendingConfirmation | null = null;
  private ghostGeneration = 0;
  private resolvedGhostTile: TileRef | undefined;
  private ghostResolved = false;
  private touchPreviewTile: TileRef | null = null;
  // Where in touchPreviewTile the finger was, so the ghost floats with the
  // finger as it does with the mouse rather than jumping tile to tile.
  private touchPreviewPoint: { x: number; y: number } | null = null;
  // Whether the preview last moved by a drag rather than a tap. A drag keeps
  // showing the last answer until the next arrives, as the mouse does; a tap
  // shows nothing valid until its own tile is checked.
  private touchPreviewDragged = false;
  private touchPlacementMode = false;
  // At the last sync: whether the player was alive, and whether it held a
  // nuke ghost with a silo to fire it. Losing either drops the ghost.
  private wasAlive = false;
  private hadSilo = false;

  // Buildable validation runs on the snapped tile under the cursor, but the
  // rendered icon follows the cursor at sub-tile precision so motion is
  // continuous instead of stepping tile-to-tile. cursorLoop re-emits each
  // frame with the current cursor world position.
  private lastGhostData: GhostPreviewData | null = null;
  /** What surrounds the thing in hand on the screen, and signs each click. */
  private mark: PlacingMark | null = null;
  private explainedAt = -Infinity;
  /** Where a click just counted, while the next one leaves the spot alone. */
  private aside: { x: number; y: number; until: number } | null = null;

  /** SovNation: the coast a battery being placed would defend. */
  private ghostGuns: {
    zones: GunZones;
    waters: GunWaters;
    strip: CoastalStrip | undefined;
  } | null = null;

  // Static inputs for the nuke trajectory preview (source silo + threatening
  // SAMs). Recomputed in the throttled renderGhost path; cursorLoop rebuilds
  // the Bezier each frame with the live cursor position as the destination so
  // the arc tracks the cursor smoothly instead of snapping tile-to-tile.
  private nukeTrajectoryStatic: NukeTrajectoryStatic | null = null;

  // Cached state for cursorLoop idle-diffing.
  private prevGhostDataRef: GhostPreviewData | null = null;
  private prevTrajRef: NukeTrajectoryStatic | null = null;
  private lastWorldX: number | null = null;
  private lastWorldY: number | null = null;
  private renderedGhostBuffer: GhostPreviewData | null = null;

  // Synchronous range-warning state (rAF memoized by tileRef, tick, unitType).
  private currentRangeWarning: RangeWarning = "none";
  private lastWarningTileRef: TileRef | undefined = undefined;
  private lastWarningTick: number | null = null;
  private lastWarningUnitType: PlayerBuildableUnitType | null = null;

  // Rendered-frame betrayal warning state (armed only after cursorLoop paints a visible ghost).
  private renderedWarning: RangeWarning = "none";
  private renderedWarningTileRef: TileRef | undefined = undefined;
  private renderedWarningScreenPos: { x: number; y: number } | null = null;
  private renderedWarningUnitType: PlayerBuildableUnitType | null = null;
  private renderedMirvTileRef: TileRef | undefined = undefined;
  private renderedMirvScreenPos: { x: number; y: number } | null = null;
  private renderedMirvWasLoyalAlly = false;

  constructor(
    private game: GameView,
    private eventBus: EventBus,
    public uiState: UIState,
    private transformHandler: TransformHandler,
    private view: MapRenderer,
    private userSettings: UserSettings,
  ) {}

  init() {
    this.mark = new PlacingMark(this.transformHandler);
    this.eventBus.on(MouseMoveEvent, (e) => this.moveGhost(e));
    // Put down with Escape or a right click, it goes at once: it stayed until
    // the next tick, and for as long as a pause lasts.
    this.eventBus.on(BuildBarChangedEvent, () => {
      if (!this.syncGhostState()) this.renderGhost();
    });
    this.eventBus.on(SendInfluenceIntentEvent, ({ intent }) => {
      if (intent.type === "influence" && intent.tile !== null) {
        this.signSpot("placed", intent.tile);
      }
    });
    this.eventBus.on(ToggleStructureEvent, (e) => {
      // A single type is the one under the pointer; the EMP missile's button
      // sends every building there is.
      const types = e.structureTypes ?? [];
      const t = types.length === 1 ? types[0] : null;
      this.hoveredResource = t !== null && isResourceType(t) ? t : null;
      this.hoveredBridge = t === UnitType.MilitaryBridge;
      this.syncRegionHighlights();
    });
    this.eventBus.on(MouseUpEvent, (e) => this.requestConfirmStructure(e));
    this.eventBus.on(TouchGhostPlacementEvent, (e) =>
      this.handleTouchPlacement(e),
    );
    this.eventBus.on(TouchGhostPlacementMoveEvent, (e) =>
      this.moveTouchPreview(e.x, e.y, true),
    );
    this.eventBus.on(TouchGhostPlacementSelectEvent, () => {
      this.touchPlacementMode = true;
      this.overHud = false;
      this.syncGhostState();
      this.renderGhost();
    });
    this.eventBus.on(TouchGhostPlacementDragStartEvent, (e) => {
      e.handled =
        this.touchPreviewTile === null || this.isNearTouchPreview(e.x, e.y);
    });
    this.eventBus.on(ConfirmGhostStructureEvent, (e) => {
      this.syncGhostState();
      if (this.touchPlacementMode) {
        const target = this.touchPreviewScreenPosition();
        if (target === null) {
          if (e.endsPlacement) this.removeGhostStructure();
          return;
        }
        this.requestConfirmStructure(
          new MouseUpEvent(target.x, target.y),
          e.endsPlacement,
          this.touchConfirmTile(),
        );
        return;
      }
      // Nothing shows behind a panel, so a key places nothing there either.
      if (this.overHud) return;
      this.requestConfirmStructure(
        new MouseUpEvent(this.mousePos.x, this.mousePos.y),
        e.endsPlacement,
      );
    });

    const rafLoop = () => {
      this.cursorLoop();
      requestAnimationFrame(rafLoop);
    };
    requestAnimationFrame(rafLoop);
  }

  private resetRangeWarningCache(): void {
    this.warnOwnLand({ tiles: 0, buildings: 0 });
    this.currentRangeWarning = "none";
    this.lastWarningTileRef = undefined;
    this.lastWarningTick = null;
    this.lastWarningUnitType = null;
  }

  private resetRenderedWarningState(): void {
    this.renderedWarning = "none";
    this.renderedWarningTileRef = undefined;
    this.renderedWarningScreenPos = null;
    this.renderedWarningUnitType = null;
    this.renderedMirvTileRef = undefined;
    this.renderedMirvScreenPos = null;
    this.renderedMirvWasLoyalAlly = false;
  }

  private resetCursorCaches(): void {
    this.lastWorldX = null;
    this.lastWorldY = null;
    this.prevGhostDataRef = null;
    this.prevTrajRef = null;
    this.renderedGhostBuffer = null;
    this.resetRangeWarningCache();
    this.resetRenderedWarningState();
  }

  private isNukeWithRangeWarning(
    unitType: string | null | undefined,
  ): unitType is UnitType.AtomBomb | UnitType.HydrogenBomb {
    return unitType === UnitType.AtomBomb || unitType === UnitType.HydrogenBomb;
  }

  private isLoyalAllyTile(tileRef: TileRef | undefined): boolean {
    if (tileRef === undefined) return false;
    const myPlayer = this.game.myPlayer();
    const owner = this.game.owner?.(tileRef);
    return (
      myPlayer !== null &&
      owner !== undefined &&
      owner.isPlayer() &&
      myPlayer.isAlliedWith(owner) &&
      !owner.isTraitor() &&
      !owner.isDisconnected()
    );
  }

  private resolveCursorTileRef(w: {
    x: number;
    y: number;
  }): TileRef | undefined {
    let tileRef: TileRef | undefined;
    if (this.touchPlacementMode && this.touchPreviewTile !== null) {
      tileRef = this.touchPreviewTile;
    } else {
      const tx = Math.floor(w.x);
      const ty = Math.floor(w.y);
      if (this.game.isValidCoord(tx, ty)) {
        tileRef = this.game.ref(tx, ty);
      }
    }
    if (tileRef !== undefined && this.game.isImpassable?.(tileRef)) {
      return undefined;
    }
    return tileRef;
  }

  private syncRangeWarning(tileRef: TileRef | undefined): RangeWarning {
    const unitType = this.ghostUnit?.buildableUnit.type ?? null;
    if (!this.isNukeWithRangeWarning(unitType)) {
      this.resetRangeWarningCache();
      return "none";
    }

    const tick = this.game.ticks?.() ?? 0;
    if (
      tileRef === this.lastWarningTileRef &&
      tick === this.lastWarningTick &&
      unitType === this.lastWarningUnitType
    ) {
      return this.currentRangeWarning;
    }

    this.lastWarningTileRef = tileRef;
    this.lastWarningTick = tick;
    this.lastWarningUnitType = unitType;
    const nextWarning = this.checkRangeWarning(tileRef);
    this.currentRangeWarning = nextWarning;

    if (
      this.lastGhostData !== null &&
      this.lastGhostData.rangeWarning !== nextWarning
    ) {
      this.lastGhostData = {
        ...this.lastGhostData,
        rangeWarning: nextWarning,
      };
    }

    return nextWarning;
  }

  private recordRenderedWarningState(
    ghost: GhostPreviewData | null,
    tileRef: TileRef | undefined,
  ): void {
    if (ghost === null) {
      this.resetRenderedWarningState();
      return;
    }
    const screenPos =
      this.touchPlacementMode && this.touchPreviewTile !== null
        ? this.touchPreviewScreenPosition()
        : { x: this.mousePos.x, y: this.mousePos.y };
    if (this.isNukeWithRangeWarning(ghost.ghostType)) {
      this.renderedWarning = ghost.rangeWarning;
      this.renderedWarningTileRef = tileRef;
      this.renderedWarningScreenPos = screenPos;
      this.renderedWarningUnitType = ghost.ghostType;
      this.renderedMirvTileRef = undefined;
      this.renderedMirvScreenPos = null;
      this.renderedMirvWasLoyalAlly = false;
      return;
    }
    if (ghost.ghostType === UnitType.MIRV) {
      this.renderedWarning = "none";
      this.renderedWarningTileRef = undefined;
      this.renderedWarningScreenPos = null;
      this.renderedWarningUnitType = null;
      this.renderedMirvTileRef = tileRef;
      this.renderedMirvScreenPos = screenPos;
      this.renderedMirvWasLoyalAlly = this.isLoyalAllyTile(tileRef);
      return;
    }
    this.resetRenderedWarningState();
  }

  private cursorLoop(): void {
    const ghost = this.lastGhostData;
    const traj = this.nukeTrajectoryStatic;
    if (ghost === null && traj === null) {
      this.resetCursorCaches();
      return;
    }

    const w =
      this.touchPlacementMode && this.touchPreviewTile !== null
        ? this.touchPreviewWorld(this.touchPreviewTile)
        : this.transformHandler.screenToWorldCoordinatesFloat(
            this.mousePos.x,
            this.mousePos.y,
          );
    if (!Number.isFinite(w.x) || !Number.isFinite(w.y)) {
      this.resetRangeWarningCache();
      this.resetRenderedWarningState();
      return;
    }
    if (this.overHud) {
      this.hideDrawn();
      if (this.prevTrajRef !== null) {
        this.prevTrajRef = null;
        this.view.updateNukeTrajectory(null);
      }
      this.resetRangeWarningCache();
      this.resetRenderedWarningState();
      return;
    }

    const cursorTileRef = this.resolveCursorTileRef(w);
    this.syncRangeWarning(cursorTileRef);
    const currentGhost = this.lastGhostData;

    const posChanged =
      this.lastWorldX === null ||
      this.lastWorldY === null ||
      w.x !== this.lastWorldX ||
      w.y !== this.lastWorldY;

    this.updateGhostFrame(currentGhost, w, posChanged);
    this.recordRenderedWarningState(currentGhost, cursorTileRef);
    this.updateTrajectoryFrame(traj, w, posChanged);
    this.lastWorldX = w.x;
    this.lastWorldY = w.y;
  }

  private updateGhostFrame(
    ghost: GhostPreviewData | null,
    w: { x: number; y: number },
    posChanged: boolean,
  ): void {
    if (ghost === null) {
      this.prevGhostDataRef = null;
      this.renderedGhostBuffer = null;
      return;
    }
    if (this.isAside(ghost)) {
      this.hideDrawn();
      return;
    }
    if (!posChanged && ghost === this.prevGhostDataRef) return;
    let buf = this.renderedGhostBuffer;
    if (ghost !== this.prevGhostDataRef || buf === null) {
      buf = { ...ghost };
      this.renderedGhostBuffer = buf;
    }
    buf.tileX = ghost.snapToPlacement ? ghost.tileX : w.x - 0.5;
    buf.tileY = ghost.snapToPlacement ? ghost.tileY : w.y - 0.5;
    const follows =
      !ghost.snapToPlacement &&
      !(ghost.canUpgrade && ghost.upgradeTargetTile !== null);
    buf.radiusTileX = follows ? w.x - 0.5 : ghost.radiusTileX;
    buf.radiusTileY = follows ? w.y - 0.5 : ghost.radiusTileY;
    this.view.updateGhostPreview(buf);
    this.mark?.aim({
      x: buf.tileX + 0.5,
      y: buf.tileY + 0.5,
      ok: buf.canBuild || buf.canUpgrade,
      // A bomb has its circle and its cross on the map.
      bare: BOMB_TYPES.has(buf.ghostType),
      held: buf.snapToPlacement === true,
    });
    this.prevGhostDataRef = ghost;
  }

  /**
   * The next one steps aside from the spot that was just clicked, with its
   * price: the works that begin there are what there is to see. It comes back
   * with the pointer, or by itself where one more click would count.
   */
  private isAside(ghost: GhostPreviewData): boolean {
    const { aside } = this;
    if (aside === null) return false;
    const moved =
      Math.hypot(this.mousePos.x - aside.x, this.mousePos.y - aside.y) >
      ASIDE_PX;
    const rested = performance.now() >= aside.until;
    if (moved || (rested && (ghost.canBuild || ghost.canUpgrade))) {
      this.aside = null;
      return false;
    }
    return true;
  }

  /** Off the map until the next frame that draws it. */
  private hideDrawn(): void {
    if (this.prevGhostDataRef === null) return;
    this.prevGhostDataRef = null;
    this.view.updateGhostPreview(null);
    this.mark?.aim(null);
  }

  private updateTrajectoryFrame(
    traj: NukeTrajectoryStatic | null,
    w: { x: number; y: number },
    posChanged: boolean,
  ): void {
    if (traj === null) {
      this.prevTrajRef = null;
      return;
    }
    if (!posChanged && traj === this.prevTrajRef) return;
    const data = buildNukeTrajectory(
      traj.srcX,
      traj.srcY,
      traj.emp ? this.game.x(traj.targetTile) : w.x - 0.5,
      traj.emp ? this.game.y(traj.targetTile) : w.y - 0.5,
      this.game.height(),
      traj.directionUp,
      traj.sams,
      traj.emp ? EMP_ARC_SHARE : undefined,
    );
    const tx = Math.floor(w.x);
    const ty = Math.floor(w.y);
    if (
      !traj.emp &&
      this.game.isValidCoord(tx, ty) &&
      this.game.isImpassable(this.game.ref(tx, ty))
    ) {
      data.tSamIntercept = Math.min(data.tSamIntercept, T_BLOCKED_DST);
    }
    this.view.updateNukeTrajectory(data);
    this.prevTrajRef = traj;
  }

  private getTileForCoordinates(x: number, y: number): TileRef | undefined {
    const tile = this.transformHandler.screenToWorldCoordinates(x, y);
    if (!this.game.isValidCoord(tile.x, tile.y)) {
      return undefined;
    }
    return this.game.ref(tile.x, tile.y);
  }

  private getHoveredTile(): TileRef | undefined {
    return this.getTileForCoordinates(this.mousePos.x, this.mousePos.y);
  }

  private getTileForEvent(e: MouseUpEvent): TileRef | undefined {
    return this.getTileForCoordinates(e.x, e.y);
  }

  private handleNukeLaunchBlockedUpdates(): void {
    const blocked =
      this.game.updatesSinceLastTick?.()?.[GameUpdateType.NukeLaunchBlocked];
    if (!blocked?.length) return;
    const myPlayer = this.game.myPlayer();
    if (!myPlayer) return;
    const mySmallId = myPlayer.smallID();
    for (const ev of blocked) {
      if (ev.playerID === mySmallId) {
        playCue("ui/refuse");
        this.view.triggerBlockedFlash(
          this.game.x(ev.tile),
          this.game.y(ev.tile),
        );
      }
    }
  }

  tick() {
    this.handleNukeLaunchBlockedUpdates();
    this.syncRegionHighlights();
    // Re-query buildables periodically (world state can change — tiles may
    // become buildable as troops/territory move).
    this.syncGhostState();
    if (!this.isQueryInFlight) {
      this.renderGhost();
    }
  }

  /** What the region highlights were last drawn from. */
  private regionKey = "";
  /** The resource whose build button the pointer is over, if any. */
  private hoveredResource: ResourceType | null = null;

  /**
   * SovNation: while a resource site is hovered in the build bar or being
   * placed, light every land tile where it may stand (open, already held,
   * or in a full region). Tile-exact: water and the wrong coast stay dark.
   */
  private syncRegionHighlights(): void {
    const ghost = this.uiState.ghostStructure;
    if (
      ghost === UnitType.MilitaryBridge ||
      (ghost === null && this.hoveredBridge)
    ) {
      this.lightBridgeableWater();
      return;
    }
    const type =
      ghost !== null && isResourceType(ghost) ? ghost : this.hoveredResource;
    const hasRegions = type !== null && this.game.config().resourceRegions();
    if (type === null || !hasRegions) {
      if (this.regionKey !== "") {
        this.regionKey = "";
        this.view.setRegionHighlights(null);
      }
      return;
    }
    const regions = RESOURCES[type].regions;
    const total = regions.map(() => 0);
    const mine = regions.map(() => 0);
    const me = this.game.myPlayer();
    const map = this.game as unknown as GameMap;
    for (const site of this.game.units(type)) {
      const i = resourceRegionAt(map, type, site.tile(), hasRegions);
      if (i < 0) continue;
      total[i]++;
      if (me !== null && site.owner() === me) mine[i]++;
    }
    const key = `${type}|${total.join()}|${mine.join()}`;
    if (key === this.regionKey) return;
    this.regionKey = key;
    this.view.setRegionHighlights(
      buildRegionMask(map, type, (i) =>
        total[i] >= regions[i].cap ? 3 : mine[i] > 0 ? 2 : 1,
      ),
    );
  }

  /** Whether the pointer is over the military bridge's build button. */
  private hoveredBridge = false;
  private bridgeWaterAt = -Infinity;
  private bridgePaid = false;

  /**
   * SovNation: while a military bridge is hovered in the build bar or being
   * placed, light every water one can be thrown over from my coasts. Worked
   * out again every BRIDGE_WATER_TICKS: the front moves.
   */
  private lightBridgeableWater(): void {
    const me = this.game.myPlayer();
    const lit = this.regionKey === UnitType.MilitaryBridge;
    if (!lit) {
      if (this.regionKey !== "") this.view.setRegionHighlights(null);
      this.regionKey = UnitType.MilitaryBridge;
    }
    if (me === null) return;
    const now = this.game.ticks();
    // Its price is known once it is in hand; until then, the lowest.
    const unit = this.ghostUnit?.buildableUnit;
    const inHand = unit?.type === UnitType.MilitaryBridge;
    const canPay = me.gold() >= (inHand ? unit.cost : BRIDGE_PRICE);
    const fresh = now - this.bridgeWaterAt < BRIDGE_WATER_TICKS;
    if (lit && fresh && canPay === this.bridgePaid) return;
    this.bridgeWaterAt = now;
    this.bridgePaid = canPay;
    me.borderTiles()
      .then(({ borderTiles }) => {
        if (this.regionKey !== UnitType.MilitaryBridge) return;
        this.view.setRegionHighlights(
          bridgeableWater(
            this.game as unknown as GameMap,
            borderTiles,
            mayBridgeTo(this.game, me),
            canPay,
          ),
        );
      })
      .catch((err) => console.error("Failed to query the coasts:", err));
  }

  /** Whether the bridge under the cursor is drawn. */
  private bridgeShown = false;

  /** The very bridge a click would build, drawn from bank to bank. */
  private updateBridgePreview(): void {
    const unit = this.ghostUnit?.buildableUnit ?? null;
    if (unit?.type === UnitType.MilitaryBridge) {
      const map = this.game as unknown as GameMap;
      this.bridgeShown = true;
      this.view.setFrontHover(bridgePreview(map, unit));
      this.view.setBridgePlan(bridgePlan(map, unit));
    } else if (this.bridgeShown) {
      this.bridgeShown = false;
      this.view.setFrontHover(null);
      this.view.setBridgePlan(null);
    }
  }

  /**
   * Reconcile our internal ghost state with uiState.ghostStructure. Other
   * UI bits (build menu, key bindings) toggle uiState; we mirror it here.
   * @returns true when synchronization clears a ghost selection.
   */
  private syncGhostState(): boolean {
    // Dying, or losing the last silo while aiming a nuke, drops the ghost
    // held at that moment. It would stay forever otherwise: on touch every
    // map tap is routed to it and a nuke never cancels on an invalid tap, so
    // the radial menu is unreachable. A ghost picked afterwards by hotkey (a
    // dead player, a spectator, or a player planning before building a silo)
    // stays: it can't build, it just shows SAM ranges and the nuke radius.
    const myPlayer = this.game.myPlayer();
    const alive = myPlayer?.isAlive() === true;
    const died = this.wasAlive && !alive;
    this.wasAlive = alive;
    const target = this.uiState.ghostStructure;
    const ghostType = target ?? this.ghostUnit?.buildableUnit.type;
    const needsSilo = requiresMissileSilo(ghostType);
    const hasSilo = (myPlayer?.units(UnitType.MissileSilo).length ?? 0) > 0;
    const lostSilo = needsSilo && this.hadSilo && !hasSilo;
    this.hadSilo = hasSilo;
    if (died || lostSilo) {
      this.removeGhostStructure();
      return true;
    }
    if (this.ghostUnit) {
      if (target === null) {
        this.removeGhostStructure();
        return true;
      } else if (target !== this.ghostUnit.buildableUnit.type) {
        const touchPreviewTile = this.touchPlacementMode
          ? this.touchPreviewTile
          : null;
        this.clearGhostStructure();
        this.createGhostStructure(target);
        if (this.ghostUnit && touchPreviewTile !== null) {
          this.touchPreviewTile = touchPreviewTile;
          this.renderGhost();
        }
      }
    } else if (target !== null) {
      this.createGhostStructure(target);
    }
    return false;
  }

  private checkRangeWarning(tileRef: TileRef | undefined): RangeWarning {
    if (tileRef === undefined || !this.ghostUnit) return "none";
    const myPlayer = this.game.myPlayer();
    const nukeType = this.ghostUnit.buildableUnit.type;
    if (
      !myPlayer ||
      (nukeType !== UnitType.AtomBomb && nukeType !== UnitType.HydrogenBomb)
    ) {
      return "none";
    }
    // Nuking any ally breaks the alliance, but only betraying a connected,
    // non-traitor ally marks us a traitor (GameImpl.breakAlliance).
    this.traitorMarkAllySmallIds.clear();
    this.noMarkAllySmallIds.clear();
    for (const ally of myPlayer.allies()) {
      if (ally.isTraitor() || ally.isDisconnected()) {
        this.noMarkAllySmallIds.add(ally.smallID());
      } else {
        this.traitorMarkAllySmallIds.add(ally.smallID());
      }
    }
    const magnitude = this.game.config().nukeMagnitudes(nukeType);
    const threshold = this.game.config().nukeAllianceBreakThreshold(nukeType);
    const alliances = classifyNukeAllianceWarning({
      game: this.game,
      targetTile: tileRef,
      magnitude,
      traitorAllySmallIds: this.traitorMarkAllySmallIds,
      noMarkAllySmallIds: this.noMarkAllySmallIds,
      threshold,
    });
    if (alliances !== "none") {
      this.warnOwnLand({ tiles: 0, buildings: 0 });
      return alliances;
    }
    const own = ownLandInBlast(this.game, tileRef, magnitude.outer);
    this.warnOwnLand(own);
    return own.tiles > 0 ? "ownLand" : "none";
  }

  private ownLandWarned = false;

  /** Says how much of my own land the bomb would hit (HeadsUpMessage). */
  private warnOwnLand(own: { tiles: number; buildings: number }): void {
    if (own.tiles === 0 && !this.ownLandWarned) return;
    this.ownLandWarned = own.tiles > 0;
    window.dispatchEvent(
      new CustomEvent(AIM_WARNING_EVENT, {
        detail: this.ownLandWarned
          ? translateText("refusal.bomb_hits_you", {
              tiles: renderNumber(own.tiles),
              buildings: own.buildings,
            })
          : null,
      }),
    );
  }

  private resolveGhostTarget(
    targetX = this.mousePos.x,
    targetY = this.mousePos.y,
  ): {
    tileRef: TileRef | undefined;
    trajectoryTileRef: TileRef | undefined;
  } {
    let tileRef: TileRef | undefined;
    let trajectoryTileRef: TileRef | undefined;
    // Touch previews stay anchored to their selected map tile while the pointer moves.
    const tile =
      this.touchPlacementMode && this.touchPreviewTile !== null
        ? {
            x: this.game.x(this.touchPreviewTile),
            y: this.game.y(this.touchPreviewTile),
          }
        : this.transformHandler.screenToWorldCoordinates(targetX, targetY);
    if (this.game.isValidCoord(tile.x, tile.y)) {
      tileRef = this.game.ref(tile.x, tile.y);
      trajectoryTileRef = tileRef;
      const impassable = this.game.isImpassable
        ? this.game.isImpassable(tileRef)
        : false;
      if (impassable) {
        tileRef = undefined;
      }
    }
    return { tileRef, trajectoryTileRef };
  }

  private handleBuildablesResponse(
    buildables: BuildableUnit[],
    tileRef: TileRef | undefined,
    rangeWarning: RangeWarning,
    trajectoryTileRef: TileRef | undefined,
  ): void {
    if (!this.ghostUnit) {
      this.emitGhostPreview(tileRef, rangeWarning, trajectoryTileRef);
      return;
    }

    const unit = guardSelfNuke(this.game, buildables, tileRef).find(
      (u) => u.type === this.ghostUnit!.buildableUnit.type,
    );
    if (!unit) {
      Object.assign(this.ghostUnit.buildableUnit, {
        canBuild: false,
        canUpgrade: false,
      });
      this.emitGhostPreview(tileRef, rangeWarning, trajectoryTileRef);
      return;
    }

    this.ghostUnit.buildableUnit = unit;

    this.emitGhostPreview(tileRef, rangeWarning, trajectoryTileRef);
  }

  private onQueryFinished(seq: number): void {
    if (seq !== this.querySeq) return;
    this.isQueryInFlight = false;
    if (this.pendingTileRef !== null) {
      const nextTile = this.pendingTileRef;
      this.pendingTileRef = null;
      if (nextTile !== this.lastQueriedTileRef) {
        this.renderGhost();
      }
    }
  }

  private dispatchBuildablesQuery(
    seq: number,
    tileRef: TileRef | undefined,
    trajectoryTileRef: TileRef | undefined,
  ): void {
    const ghost = this.ghostUnit;
    const myPlayer = this.game?.myPlayer();
    if (!ghost) {
      this.isQueryInFlight = false;
      return;
    }

    const preventStacking = !!this.uiState.preventStacking;
    // A spectator has nothing to query: its ghost only previews ranges.
    const promise = myPlayer?.buildables
      ? myPlayer.buildables(
          tileRef,
          [ghost.buildableUnit.type],
          preventStacking,
        )
      : null;

    if (!promise) {
      this.isQueryInFlight = false;
      const rangeWarning = myPlayer ? this.syncRangeWarning(tileRef) : "none";
      this.emitGhostPreview(tileRef, rangeWarning, trajectoryTileRef);
      return;
    }

    const queriedTouchPreview = this.touchPreviewTile;
    promise
      .then((b) => {
        if (
          queriedTouchPreview !== this.touchPreviewTile &&
          !this.touchPreviewDragged
        ) {
          return;
        }
        if (this.ghostUnit !== ghost || seq !== this.querySeq) {
          return;
        }
        if (this.uiState.ghostStructure !== ghost.buildableUnit.type) {
          this.syncGhostState();
          return;
        }
        this.isQueryInFlight = false;
        if (preventStacking !== !!this.uiState.preventStacking) {
          this.lastGhostQueryAt = -Infinity;
          this.renderGhost();
          return;
        }
        // Discard stale impassable/off-map responses when the cursor has moved
        // onto a valid tile while buildables was in flight, so we don't hide
        // the active ghost or wipe its range warning; onQueryFinished re-queries.
        const { tileRef: currentTile } = this.resolveGhostTarget();
        if (tileRef === undefined && currentTile !== undefined) {
          if (this.pendingTileRef === null) {
            this.pendingTileRef = currentTile;
          }
          return;
        }
        this.ghostResolved = true;
        this.resolvedGhostTile = tileRef;
        const rangeWarning = this.syncRangeWarning(currentTile);
        this.handleBuildablesResponse(
          b,
          tileRef,
          rangeWarning,
          trajectoryTileRef,
        );
      })
      .catch((err) => {
        if (this.ghostUnit !== ghost || seq !== this.querySeq) return;
        console.error("Failed to query buildables:", err);
      })
      .finally(() => this.onQueryFinished(seq));
  }

  renderGhost(): void {
    if (!this.ghostUnit) {
      return;
    }

    if (this.touchPlacementMode && this.touchPreviewTile === null) {
      if (this.isQueryInFlight) {
        this.querySeq++;
        this.isQueryInFlight = false;
        this.pendingTileRef = null;
        this.lastQueriedTileRef = undefined;
      }
      this.ghostResolved = false;
      this.resolvedGhostTile = undefined;
      this.lastGhostData = null;
      this.resetRangeWarningCache();
      this.view.updateGhostPreview(null);
      this.showGhostGuns(null);
      this.clearNukeTrajectory();
      return;
    }

    if (this.isQueryInFlight) return;

    this.isQueryInFlight = true;
    const { tileRef, trajectoryTileRef } = this.resolveGhostTarget();
    this.lastQueriedTileRef = tileRef;

    const seq = ++this.querySeq;
    this.dispatchBuildablesQuery(seq, tileRef, trajectoryTileRef);
  }

  /**
   * Push a GhostPreviewData snapshot to the WebGL view (StructurePass /
   * RangeCirclePass / RailroadPass / CrosshairPass all read it). null when
   * the ghost can't be placed. smoothLoop interpolates displayed position
   * toward the target tile each frame.
   */
  private emitGhostPreview(
    tileRef: TileRef | undefined,
    rangeWarning: RangeWarning,
    trajectoryTileRef: TileRef | undefined,
  ): void {
    const data = this.buildGhostPreviewData(tileRef, rangeWarning);
    if (data === null) {
      this.lastGhostData = null;
      this.prevGhostDataRef = null;
      this.renderedGhostBuffer = null;
      this.resetRangeWarningCache();
      this.resetRenderedWarningState();
      this.view.updateGhostPreview(null);
      this.mark?.aim(null);
    } else {
      this.lastGhostData = data;
      this.explain(data, tileRef);
    }
    this.showGhostGuns(data);
    // The trajectory target is tracked separately from the ghost tile:
    // impassable terrain voids the ghost but still gets a trajectory arc.
    this.updateNukeTrajectoryPreview(trajectoryTileRef, rangeWarning);
    this.updateBridgePreview();
  }

  /**
   * For AtomBomb / HydrogenBomb ghosts, push the Bezier trajectory preview
   * (closest player-owned silo → target, accounting for non-allied SAMs).
   * Cleared whenever the ghost isn't a nuke, has no target, or the player
   * has no silos. Unlike the ghost icon, the trajectory also renders when
   * hovering impassable terrain (cursorLoop adds the blocked X there).
   */
  private canShowNukeTrajectory(tileRef: TileRef | undefined): boolean {
    if (!this.ghostUnit || tileRef === undefined) return false;
    const type = this.ghostUnit.buildableUnit.type;
    return type === UnitType.AtomBomb || type === UnitType.HydrogenBomb;
  }

  private buildTrajectoryStatic(
    myPlayer: NonNullable<ReturnType<GameView["myPlayer"]>>,
    bestSilo: NonNullable<ReturnType<typeof findBestSilo>>,
    tileRef: TileRef,
    rangeWarning: RangeWarning,
  ): NukeTrajectoryStatic {
    this.populateAlliesAndTeammates(myPlayer);
    const type = this.ghostUnit!.buildableUnit.type;
    const betrayedIds = this.getBetrayedAllianceIds(
      type,
      tileRef,
      rangeWarning,
    );
    const sams = collectThreateningSams(
      this.game,
      myPlayer,
      this.teammateIds,
      this.allyIds,
      betrayedIds,
      bestSilo.tile(),
      tileRef,
    );
    return {
      srcX: this.game.x(bestSilo.tile()),
      srcY: this.game.y(bestSilo.tile()),
      targetTile: tileRef,
      directionUp: this.uiState.rocketDirectionUp,
      sams,
    };
  }

  private updateNukeTrajectoryPreview(
    tileRef: TileRef | undefined,
    rangeWarning: RangeWarning,
  ): void {
    const myPlayer = this.game.myPlayer();
    if (
      myPlayer &&
      this.ghostUnit?.buildableUnit.type === UnitType.EmpMissile
    ) {
      this.updateEmpTrajectoryPreview(myPlayer, this.ghostUnit.buildableUnit);
      return;
    }
    if (!this.canShowNukeTrajectory(tileRef) || !myPlayer) {
      this.clearNukeTrajectory();
      return;
    }
    const bestSilo = findBestSilo(
      myPlayer,
      this.game,
      this.game.x(tileRef!),
      this.game.y(tileRef!),
    );
    if (!bestSilo) {
      this.clearNukeTrajectory();
      return;
    }
    const next = this.buildTrajectoryStatic(
      myPlayer,
      bestSilo,
      tileRef!,
      rangeWarning,
    );
    if (!isTrajectoryEqual(this.nukeTrajectoryStatic, next)) {
      this.nukeTrajectoryStatic = next;
    }
  }

  /** The flight to the building aimed at, from the one that would fire. */
  private updateEmpTrajectoryPreview(
    myPlayer: PlayerView,
    unit: BuildableUnit,
  ): void {
    const target = unit.emp?.target ?? null;
    const victim = target === null ? null : this.game.owner(target);
    if (unit.canBuild === false || target === null || !victim?.isPlayer()) {
      this.clearNukeTrajectory();
      return;
    }
    const next: NukeTrajectoryStatic = {
      srcX: this.game.x(unit.canBuild),
      srcY: this.game.y(unit.canBuild),
      targetTile: target,
      directionUp: true,
      sams: collectEmpGuards(this.game, myPlayer, victim as PlayerView),
      emp: true,
    };
    if (!isTrajectoryEqual(this.nukeTrajectoryStatic, next)) {
      this.nukeTrajectoryStatic = next;
    }
  }

  private populateAlliesAndTeammates(
    myPlayer: NonNullable<ReturnType<GameView["myPlayer"]>>,
  ): void {
    this.teammateIds.clear();
    for (const p of this.game.players()) {
      if (myPlayer.isOnSameTeam(p)) this.teammateIds.add(p.smallID());
    }
    this.allyIds.clear();
    for (const a of myPlayer.allies()) this.allyIds.add(a.smallID());
  }

  private getBetrayedAllianceIds(
    unitType: UnitType,
    targetTile: TileRef,
    rangeWarning: RangeWarning,
  ): ReadonlySet<number> {
    if (
      this.allyIds.size === 0 ||
      (targetTile === this.lastWarningTileRef && rangeWarning === "none")
    ) {
      return EMPTY_ID_SET;
    }
    return listNukeBreakAlliance({
      game: this.game,
      targetTile,
      magnitude: this.game.config().nukeMagnitudes(unitType),
      threshold: this.game.config().nukeAllianceBreakThreshold(unitType),
    });
  }

  private clearNukeTrajectory(): void {
    this.nukeTrajectoryStatic = null;
    this.prevTrajRef = null;
    this.view.updateNukeTrajectory(null);
  }

  private resolveGhostRangeRadius(u: BuildableUnit): number {
    switch (u.type) {
      case UnitType.SAMLauncher: {
        const level = this.resolveGhostRangeLevel(u) ?? 1;
        return this.game.config().samRange(level);
      }
      case UnitType.AtomBomb:
      case UnitType.HydrogenBomb:
        return this.game.config().nukeMagnitudes(u.type).outer;
      case UnitType.Factory:
        return this.game.config().trainStationMaxRange();
      case UnitType.CoastalBattery:
        return coastalBatteryRange(this.resolveGhostRangeLevel(u) ?? 1);
      case UnitType.DefensePost:
        return this.game.config().defensePostRange();
      case UnitType.EmpMissile:
        if ((u.emp?.target ?? null) === null) return EMP_AIM_RADIUS;
        return u.emp?.block === "too_far" ? EMP_RANGE : EMP_LOCK_RADIUS;
      default:
        return 0;
    }
  }

  // With snapping on, a new structure's preview sits on the tile it will
  // actually be built on (the sim moves it off nearby buildings) instead of
  // under the cursor. Always over water or fire, where it moves the furthest.
  private resolveGhostPlacement(
    u: BuildableUnit,
    tileRef: TileRef,
  ): { placementTile: TileRef; snapToPlacement: boolean } {
    // An EMP missile's cross stands on the building it would hit, a military
    // bridge on the bank it would be thrown from.
    const target = u.emp?.target ?? u.bridge?.near ?? null;
    if (target !== null)
      return { placementTile: target, snapToPlacement: true };
    const placementTile =
      u.canUpgrade === false &&
      u.canBuild !== false &&
      Structures.has(u.type) &&
      (this.userSettings?.snapBuildPreview?.() ||
        this.game.closedGround(tileRef) !== null)
        ? u.canBuild
        : tileRef;
    return { placementTile, snapToPlacement: placementTile !== tileRef };
  }

  /**
   * How many of `u` a click orders, which is what the label prices: the
   * quantity picked, as far as the gold, the loaded missiles and the hangars
   * go. One in a held placement, which puts down one new structure.
   */
  private orderAmount(
    u: BuildableUnit,
    preventStacking = this.uiState.preventStacking,
  ): number {
    const asked = this.uiState.upgradeMultiplier || 1;
    // SovNation: ships and new structures can be bought several at once too.
    const bulk =
      u.canUpgrade !== false || (isBulkBuyable(u.type) && !preventStacking);
    if (asked === 1 || !bulk) return 1;
    const me = this.game.myPlayer();
    if (me === null) return asked;
    let most = maxBulkAmount(u, me.gold());
    if (u.type === UnitType.AtomBomb) {
      most = Math.min(most, me.readyMissileCount());
    } else if (u.type === UnitType.Bomber) {
      most = Math.min(most, freeHangars(me, airBases(me)));
    }
    return Math.max(1, Math.min(asked, most));
  }

  private resolveGhostAffordability(
    myPlayer: ReturnType<GameView["myPlayer"]>,
    u: BuildableUnit,
  ): { cost: number; multiplier: number; canAfford: boolean } {
    const isNuke = u.type === UnitType.AtomBomb;
    const multiplier = this.orderAmount(u);
    const cost = bulkCost(u, multiplier);
    // Spectators and dead players only preview: nothing is affordable.
    if (!myPlayer?.isAlive()) {
      return { cost: Number(cost), multiplier, canAfford: false };
    }
    let canAfford = myPlayer.gold() >= cost;
    if (isNuke) {
      canAfford &&= myPlayer.readyMissileCount() >= multiplier;
    }
    return { cost: Number(cost), multiplier, canAfford };
  }

  private resolveGhostRadiusCenter(
    u: BuildableUnit,
    placementTile: TileRef,
    rangeRadius: number,
    canUpgrade: boolean,
    upgradeTargetTile: number | null,
  ): { radiusTileX: number; radiusTileY: number } {
    if (u.emp?.block === "too_far") {
      // Shows how far the nearest of my buildings reaches.
      const from = this.nearestEmpLauncher(placementTile) ?? placementTile;
      return { radiusTileX: this.game.x(from), radiusTileY: this.game.y(from) };
    }
    if (rangeRadius > 0 && canUpgrade && upgradeTargetTile !== null) {
      return {
        radiusTileX: this.game.x(upgradeTargetTile),
        radiusTileY: this.game.y(upgradeTargetTile),
      };
    }
    return {
      radiusTileX: this.game.x(placementTile),
      radiusTileY: this.game.y(placementTile),
    };
  }

  private nearestEmpLauncher(target: TileRef): TileRef | null {
    let best: TileRef | null = null;
    let bestD = Infinity;
    for (const unit of this.game.myPlayer()?.units(...EMP_LAUNCHERS) ?? []) {
      if (!canLaunchEmp(unit)) continue;
      const d = this.game.euclideanDistSquared(unit.tile(), target);
      if (d < bestD) {
        best = unit.tile();
        bestD = d;
      }
    }
    return best;
  }

  /** The name the building it would enlarge takes then, when that is new. */
  private nameOnce(u: BuildableUnit, steps: number): string | undefined {
    if (u.canUpgrade === false) return undefined;
    const level = this.game.unit(u.canUpgrade)?.level();
    if (level === undefined) return undefined;
    return stageOf(level + steps) > stageOf(level)
      ? stageName(u.type, level + steps)
      : undefined;
  }

  private buildGhostPreviewData(
    tileRef: TileRef | undefined,
    rangeWarning: RangeWarning,
  ): GhostPreviewData | null {
    if (!this.ghostUnit || tileRef === undefined) return null;
    const myPlayer = this.game.myPlayer();

    const u = this.effectiveBuildableUnit();
    if (!u) return null;
    const { placementTile, snapToPlacement } = this.resolveGhostPlacement(
      u,
      tileRef,
    );
    const upgradeTargetTile =
      u.canUpgrade !== false
        ? (this.game.unit(u.canUpgrade)?.tile() ?? null)
        : null;
    const rangeRadius = this.resolveGhostRangeRadius(u);
    const { radiusTileX, radiusTileY } = this.resolveGhostRadiusCenter(
      u,
      placementTile,
      rangeRadius,
      u.canUpgrade !== false,
      upgradeTargetTile,
    );
    const { cost, multiplier, canAfford } = this.resolveGhostAffordability(
      myPlayer,
      u,
    );

    const next: GhostPreviewData = {
      ghostType: u.type,
      tileX: this.game.x(placementTile),
      tileY: this.game.y(placementTile),
      snapToPlacement,
      radiusTileX,
      radiusTileY,
      canBuild: u.canBuild !== false,
      canUpgrade: u.canUpgrade !== false,
      becomes: this.nameOnce(u, multiplier),
      cost,
      multiplier,
      showCost: this.userSettings.cursorCostLabel(),
      canAfford,
      ghostRailPaths: u.canUpgrade === false ? u.ghostRailPaths : [],
      overlappingRailroads:
        u.canUpgrade === false ? u.overlappingRailroads : [],
      // A spectator's ghost takes the same 0 id as the renderer's local player.
      ownerID: myPlayer?.smallID() ?? 0,
      upgradeTargetTile,
      rangeRadius,
      rangeWarning,
    };

    if (
      this.lastGhostData !== null &&
      isGhostDataEqual(this.lastGhostData, next)
    ) {
      return this.lastGhostData;
    }
    return next;
  }

  private effectiveBuildableUnit(
    preventStacking = this.uiState.preventStacking,
    buildableUnit: BuildableUnit | null = this.ghostUnit?.buildableUnit ?? null,
  ): BuildableUnit | null {
    if (!buildableUnit) return null;
    return preventStacking
      ? { ...buildableUnit, canUpgrade: false, upgradeCosts: undefined }
      : buildableUnit;
  }

  private isGhostReadyForConfirm(
    preventStacking = this.uiState.preventStacking,
  ): boolean {
    const unit = this.effectiveBuildableUnit(preventStacking);
    return unit !== null && this.isBuildableUnitReady(unit, !!preventStacking);
  }

  private requestConfirmStructure(
    e: MouseUpEvent,
    endsPlacement = false,
    overrideTile?: TileRef,
  ): void {
    this.syncGhostState();
    if (!this.ghostUnit) return;
    const ghostType = this.ghostUnit.buildableUnit.type;
    this.mousePos.x = e.x;
    this.mousePos.y = e.y;
    let tile: TileRef;
    if (overrideTile !== undefined) {
      tile = overrideTile;
    } else {
      const position = this.transformHandler.screenToWorldCoordinates(e.x, e.y);
      // A release just outside the map has no tile to validate or build on.
      if (!this.game.isValidCoord(position.x, position.y)) {
        if (endsPlacement) this.removeGhostStructure();
        return;
      }
      tile = this.game.ref(position.x, position.y);
    }
    if (this.game.isImpassable && this.game.isImpassable(tile)) {
      if (this.game.myPlayer()?.isAlive()) {
        this.signSpot("refused", tile);
        showRefusal({ key: "impassable" });
      }
      if (endsPlacement) this.removeGhostStructure();
      return;
    }
    const preventStacking = !!this.uiState.preventStacking;
    const allowBetrayal = this.computeClickAllowBetrayal(
      ghostType,
      tile,
      e.x,
      e.y,
    );
    if (
      this.pendingConfirmations.length === 0 &&
      this.ghostResolved &&
      this.resolvedGhostTile === tile
    ) {
      const unit = this.effectiveBuildableUnit(preventStacking);
      if (unit && this.isGhostReadyForConfirm(preventStacking)) {
        this.createStructure(
          tile,
          preventStacking,
          unit,
          endsPlacement,
          allowBetrayal,
        );
      } else {
        this.refuse(ghostType, tile, unit);
        if (endsPlacement) this.removeGhostStructure();
      }
      return;
    }
    this.pendingConfirmations.push({
      tile,
      ghostType,
      preventStacking,
      ghostGeneration: this.ghostGeneration,
      endsPlacement,
      ...(allowBetrayal !== undefined ? { allowBetrayal } : {}),
    });
    this.processPendingConfirmations();
  }

  /** Says beside the pointer why the spot won't do, or whom it would cost. */
  private explain(data: GhostPreviewData, tile: TileRef | undefined): void {
    const { mark } = this;
    if (mark === null) return;
    const fine = data.canBuild || data.canUpgrade;
    const word = fine ? this.betrayal(data, tile) : null;
    if (fine || word !== null) {
      mark.say(word);
      return;
    }
    // Looking for the reason costs a little: a few times a second will do.
    const now = performance.now();
    if (now - this.explainedAt < EXPLAIN_MS) return;
    this.explainedAt = now;
    const me = this.game.myPlayer();
    const unit = this.effectiveBuildableUnit();
    if (!me?.isAlive() || unit === null || tile === undefined) {
      mark.say(null);
      return;
    }
    const text = refusalText(
      buildRefusal(this.game, me, unit, tile, data.multiplier),
    );
    mark.say({ text, kind: "bad" });
  }

  /** The alliance the bomb aimed at `tile` would break, in words. */
  private betrayal(
    data: GhostPreviewData,
    tile: TileRef | undefined,
  ): PlacingWord | null {
    const traitor =
      data.rangeWarning === "traitor" ||
      (data.ghostType === UnitType.MIRV && this.isLoyalAllyTile(tile));
    if (!traitor && data.rangeWarning !== "breaksAlliance") return null;
    return {
      text: translateText(
        traitor ? "refusal.bomb_makes_traitor" : "refusal.bomb_breaks_alliance",
      ),
      kind: "warn",
    };
  }

  /** Answers a click there where it was made (PlacingMark). */
  private signSpot(kind: PlacingSign, tile: TileRef, type?: UnitType): void {
    this.mark?.sign(
      kind,
      this.game.x(tile) + 0.5,
      this.game.y(tile) + 0.5,
      type === undefined ? undefined : unitTypeIcon(type),
    );
  }

  /** Says why the click placed nothing (hud/Refusal.ts). */
  private refuse(
    type: PlayerBuildableUnitType,
    tile: TileRef,
    unit: BuildableUnit | null,
  ): void {
    const me = this.game.myPlayer();
    if (me === null || !me.isAlive() || unit === null || unit.type !== type) {
      return;
    }
    this.signSpot("refused", tile);
    showRefusal(buildRefusal(this.game, me, unit, tile));
  }

  private processPendingConfirmations(): void {
    if (this.activeConfirmation !== null) return;
    while (
      this.pendingConfirmations[0] &&
      !this.isCurrentConfirmation(this.pendingConfirmations[0])
    ) {
      this.pendingConfirmations.shift();
    }
    const confirmation = this.pendingConfirmations[0];
    if (!confirmation) return;

    const player = this.game.myPlayer();
    if (!player?.buildables) {
      // A spectator can't build: drop the queue, and the preview with it
      // when the tap was meant to end placement.
      this.pendingConfirmations.length = 0;
      if (confirmation.endsPlacement) this.removeGhostStructure();
      return;
    }

    this.activeConfirmation = confirmation;
    let query: Promise<BuildableUnit[]>;
    try {
      query = player.buildables(
        confirmation.tile,
        [confirmation.ghostType],
        confirmation.preventStacking,
      );
    } catch (error) {
      this.discardConfirmationBatch(confirmation);
      this.activeConfirmation = null;
      console.error("Failed to query buildables for confirmation:", error);
      void Promise.resolve().then(() => this.processPendingConfirmations());
      return;
    }

    query
      .then((buildables) => {
        if (this.activeConfirmation !== confirmation) return;
        if (!this.isCurrentConfirmation(confirmation)) {
          this.syncGhostState();
          return;
        }

        const unit = guardSelfNuke(
          this.game,
          buildables,
          confirmation.tile,
        ).find((candidate) => candidate.type === confirmation.ghostType);
        const batchSize = this.confirmationBatchSize(confirmation);
        if (
          !unit ||
          !this.isBuildableUnitReady(unit, confirmation.preventStacking)
        ) {
          this.pendingConfirmations.splice(0, batchSize);
          this.refuse(confirmation.ghostType, confirmation.tile, unit ?? null);
          if (confirmation.endsPlacement) {
            this.removeGhostStructure();
          }
          return;
        }

        for (let i = 0; i < batchSize; i++) {
          if (
            this.activeConfirmation !== confirmation ||
            !this.isCurrentConfirmation(confirmation)
          ) {
            return;
          }
          this.pendingConfirmations.shift();
          this.createStructure(
            confirmation.tile,
            confirmation.preventStacking,
            unit,
            confirmation.endsPlacement,
            confirmation.allowBetrayal,
          );
        }
      })
      .catch((error) => {
        if (this.activeConfirmation !== confirmation) return;
        this.discardConfirmationBatch(confirmation);
        console.error("Failed to query buildables for confirmation:", error);
      })
      .finally(() => {
        if (this.activeConfirmation !== confirmation) return;
        this.activeConfirmation = null;
        this.processPendingConfirmations();
      });
  }

  private isCurrentConfirmation(confirmation: PendingConfirmation): boolean {
    return (
      confirmation.ghostGeneration === this.ghostGeneration &&
      this.uiState.ghostStructure === confirmation.ghostType &&
      this.ghostUnit?.buildableUnit.type === confirmation.ghostType
    );
  }

  private confirmationBatchSize(confirmation: PendingConfirmation): number {
    let size = 0;
    for (const pending of this.pendingConfirmations) {
      if (
        pending.tile !== confirmation.tile ||
        pending.ghostType !== confirmation.ghostType ||
        pending.preventStacking !== confirmation.preventStacking ||
        pending.ghostGeneration !== confirmation.ghostGeneration ||
        pending.endsPlacement !== confirmation.endsPlacement ||
        pending.allowBetrayal !== confirmation.allowBetrayal
      ) {
        break;
      }
      size++;
    }
    return size;
  }

  private discardConfirmationBatch(confirmation: PendingConfirmation): void {
    this.pendingConfirmations.splice(
      0,
      this.confirmationBatchSize(confirmation),
    );
  }

  private isBuildableUnitReady(
    unit: BuildableUnit,
    preventStacking: boolean,
  ): boolean {
    return (
      unit.canBuild !== false || (!preventStacking && unit.canUpgrade !== false)
    );
  }

  private isWithinClickJitter(
    clickX: number,
    clickY: number,
    renderedPos: { x: number; y: number } | null,
  ): boolean {
    return (
      renderedPos !== null &&
      Math.hypot(clickX - renderedPos.x, clickY - renderedPos.y) <=
        CLICK_JITTER_TOLERANCE_PX
    );
  }

  private computeClickAllowBetrayal(
    unitType: UnitType,
    targetTile: TileRef,
    clickX: number,
    clickY: number,
  ): boolean | undefined {
    if (unitType === UnitType.AtomBomb || unitType === UnitType.HydrogenBomb) {
      if (
        this.lastGhostData === null ||
        this.renderedWarning !== "traitor" ||
        this.renderedWarningUnitType !== unitType
      ) {
        return false;
      }
      return (
        targetTile === this.renderedWarningTileRef ||
        (this.isWithinClickJitter(
          clickX,
          clickY,
          this.renderedWarningScreenPos,
        ) &&
          this.checkRangeWarning(targetTile) === "traitor")
      );
    }
    if (unitType === UnitType.MIRV) {
      if (this.lastGhostData === null || !this.renderedMirvWasLoyalAlly) {
        return false;
      }
      return (
        targetTile === this.renderedMirvTileRef ||
        (this.isWithinClickJitter(clickX, clickY, this.renderedMirvScreenPos) &&
          this.isLoyalAllyTile(targetTile))
      );
    }
    return undefined;
  }

  /**
   * Whether the unit stays in hand once placed. While its list is open in the
   * build dock it does: it used to be put down with the list still open, and
   * the next clicks attacked.
   */
  private keepsTool(unitType: UnitType): boolean {
    return (
      shouldPreserveGhostAfterBuild(unitType) ||
      (this.uiState.buildCategory ?? null) !== null
    );
  }

  /** After a click that counted: put down, or one more in hand (isAside). */
  private goOn(unitType: UnitType, endsPlacement: boolean): void {
    if (endsPlacement || !this.keepsTool(unitType)) {
      this.removeGhostStructure();
    } else if (!BOMB_TYPES.has(unitType) && !this.touchPlacementMode) {
      const { x, y } = this.mousePos;
      this.aside = { x, y, until: performance.now() + ASIDE_MS };
      this.hideDrawn();
    }
  }

  private createStructure(
    targetTile: TileRef,
    preventStacking = this.uiState.preventStacking,
    validatedUnit?: BuildableUnit,
    endsPlacement = false,
    allowBetrayal?: boolean,
  ) {
    const unit = this.effectiveBuildableUnit(preventStacking, validatedUnit);
    if (!unit || (unit.canBuild === false && unit.canUpgrade === false)) return;
    if (unit.canUpgrade !== false) {
      const enlarged = this.game.unit(unit.canUpgrade)?.tile();
      this.signSpot("placed", enlarged ?? targetTile, unit.type);
      this.eventBus.emit(
        new SendUpgradeStructureIntentEvent(
          unit.canUpgrade,
          unit.type,
          this.orderAmount(unit, preventStacking),
        ),
      );
      this.goOn(unit.type, endsPlacement);
    } else if (unit.canBuild !== false) {
      const unitType = unit.type;
      const resolvedAllowBetrayal =
        allowBetrayal ??
        this.computeClickAllowBetrayal(
          unitType,
          targetTile,
          this.mousePos.x,
          this.mousePos.y,
        );

      if (
        this.shouldBlockRecentAllyNuke(
          targetTile,
          unitType,
          resolvedAllowBetrayal,
        )
      ) {
        if (endsPlacement) this.removeGhostStructure();
        return;
      }

      const rocketDirectionUp =
        unitType === UnitType.AtomBomb || unitType === UnitType.HydrogenBomb
          ? this.uiState.rocketDirectionUp
          : undefined;
      const { placementTile } = this.resolveGhostPlacement(unit, targetTile);
      this.signSpot("placed", placementTile, unitType);
      this.eventBus.emit(
        new BuildUnitIntentEvent(
          unitType,
          unit.emp?.target ?? targetTile,
          rocketDirectionUp,
          isBulkBuyable(unitType)
            ? this.orderAmount(unit, preventStacking)
            : undefined,
          resolvedAllowBetrayal,
        ),
      );
      this.goOn(unitType, endsPlacement);
    } else {
      this.removeGhostStructure();
    }
  }

  private shouldBlockRecentAllyNuke(
    tile: TileRef,
    unitType: UnitType,
    allowBetrayal?: boolean,
  ): boolean {
    const duration = this.userSettings.nukeAllianceSafetyDuration();
    if (
      duration <= 0 ||
      (unitType !== UnitType.AtomBomb &&
        unitType !== UnitType.HydrogenBomb &&
        unitType !== UnitType.MIRV)
    ) {
      return false;
    }

    const alliances = this.game.myPlayer()?.alliances();
    if (!alliances?.length) return false;

    const currentTick = this.game.ticks();
    const freshAllies = new Map<number, number>();
    for (const a of alliances) {
      if (
        !this.usedSafetyAllies.has(a.id) &&
        currentTick - a.createdAt <= duration
      ) {
        const other = this.game.player(a.other);
        if (!other.isTraitor() && !other.isDisconnected()) {
          freshAllies.set(other.smallID(), a.id);
        }
      }
    }
    if (freshAllies.size === 0) return false;

    const broken =
      unitType === UnitType.MIRV
        ? [this.game.ownerID(tile)]
        : listNukeBreakAlliance({
            game: this.game,
            targetTile: tile,
            magnitude: this.game.config().nukeMagnitudes(unitType),
            threshold: this.game.config().nukeAllianceBreakThreshold(unitType),
          });

    let blocked = false;
    for (const smallId of broken) {
      const allianceId = freshAllies.get(smallId);
      if (allianceId !== undefined) {
        if (allowBetrayal !== false) {
          this.usedSafetyAllies.add(allianceId);
        }
        blocked = true;
      }
    }

    if (blocked) {
      this.view.triggerBlockedFlash(this.game.x(tile), this.game.y(tile));
      showRefusal({ key: "ally_too_new" });
    }
    return blocked;
  }

  private moveGhost(e: MouseMoveEvent): void {
    this.touchPlacementMode = false;
    this.touchPreviewTile = null;
    this.overHud = e.overHud;
    this.mousePos.x = e.x;
    this.mousePos.y = e.y;
    this.syncGhostState();
    if (!this.ghostUnit) return;

    const currentTile = this.getHoveredTile();
    if (currentTile !== this.lastQueriedTileRef) {
      if (!this.isQueryInFlight) {
        this.lastQueriedTileRef = currentTile;
        this.pendingTileRef = null;
        this.renderGhost();
      } else {
        this.pendingTileRef = currentTile;
      }
    } else if (this.isQueryInFlight && this.pendingTileRef !== null) {
      this.pendingTileRef = null;
    }
  }

  private handleTouchPlacement(e: TouchGhostPlacementEvent): void {
    this.touchPlacementMode = true;
    this.overHud = false;
    if (this.syncGhostState()) return;
    if (this.touchPreviewTile !== null && this.isNearTouchPreview(e.x, e.y)) {
      const preview = this.touchPreviewScreenPosition();
      if (preview !== null) {
        // A tap on an invalid structure drops it; nukes and boats stay.
        this.requestConfirmStructure(
          new MouseUpEvent(preview.x, preview.y),
          this.ghostUnit !== null &&
            Structures.has(this.ghostUnit.buildableUnit.type),
          this.touchConfirmTile(),
        );
      }
      return;
    }

    this.moveTouchPreview(e.x, e.y);
  }

  private moveTouchPreview(x: number, y: number, dragged = false): void {
    this.touchPlacementMode = true;
    this.overHud = false;
    this.touchPreviewDragged = dragged;
    if (this.syncGhostState()) return;
    if (!this.ghostUnit) {
      this.touchPlacementMode = false;
      return;
    }
    const point = this.transformHandler.screenToWorldCoordinatesFloat(x, y);
    const tile = { x: Math.floor(point.x), y: Math.floor(point.y) };
    if (!this.game.isValidCoord(tile.x, tile.y)) {
      // A drag past the map's edge leaves no tile under the ghost: hide it,
      // so letting go there drops the unit instead of building on the last
      // tile it crossed.
      if (dragged && this.touchPreviewTile !== null) {
        this.touchPreviewTile = null;
        this.touchPreviewPoint = null;
        this.renderGhost();
      }
      return;
    }
    const next = this.game.ref(tile.x, tile.y);
    this.touchPreviewPoint = point;
    if (next !== this.touchPreviewTile) {
      this.ghostResolved = false;
      this.resolvedGhostTile = undefined;
      if (!this.isQueryInFlight) {
        this.lastQueriedTileRef = undefined;
      }
      if (this.lastGhostData !== null && !dragged) {
        this.lastGhostData = {
          ...this.lastGhostData,
          canBuild: false,
          canUpgrade: false,
        };
        this.resetCursorCaches();
      }
      if (this.ghostUnit) {
        Object.assign(this.ghostUnit.buildableUnit, {
          canBuild: false,
          canUpgrade: false,
        });
      }
    }
    this.touchPreviewTile = next;
    this.lastGhostQueryAt = 0;

    if (next !== this.lastQueriedTileRef) {
      if (!this.isQueryInFlight) {
        this.lastQueriedTileRef = next;
        this.pendingTileRef = null;
        this.renderGhost();
      } else {
        this.pendingTileRef = next;
      }
    } else if (this.isQueryInFlight && this.pendingTileRef !== null) {
      this.pendingTileRef = null;
    }
  }

  private isNearTouchPreview(x: number, y: number): boolean {
    const preview = this.touchPreviewScreenPosition();
    return (
      preview !== null &&
      Math.hypot(x - preview.x, y - preview.y) <= TOUCH_CONFIRM_DISTANCE_PX
    );
  }

  /**
   * The tile a touch confirmation builds on: the tile the ghost is shown on.
   * A snapped preview (buildings only) shows on its placement tile, which the
   * player may still own after losing the touched tile; anything else,
   * including every nuke, uses the touched tile.
   */
  private touchConfirmTile(): TileRef | undefined {
    if (this.touchPreviewTile === null) return undefined;
    const ghost = this.lastGhostData;
    return ghost?.snapToPlacement === true
      ? this.game.ref(ghost.tileX, ghost.tileY)
      : this.touchPreviewTile;
  }

  private touchPreviewScreenPosition(): { x: number; y: number } | null {
    if (this.touchPreviewTile === null) return null;
    const point =
      this.lastGhostData?.snapToPlacement === true
        ? {
            x: this.lastGhostData.tileX + 0.5,
            y: this.lastGhostData.tileY + 0.5,
          }
        : this.touchPreviewWorld(this.touchPreviewTile);
    return this.transformHandler.worldToScreenCoordinates(
      new Cell(point.x, point.y),
    );
  }

  /** The touch point in the preview tile, or its center if it's elsewhere. */
  private touchPreviewWorld(tile: TileRef): { x: number; y: number } {
    const point = this.touchPreviewPoint;
    if (
      point !== null &&
      this.game.ref(Math.floor(point.x), Math.floor(point.y)) === tile
    ) {
      return point;
    }
    return { x: this.game.x(tile) + 0.5, y: this.game.y(tile) + 0.5 };
  }

  private createGhostStructure(type: PlayerBuildableUnitType | null) {
    if (type === null) return;
    this.ghostResolved = false;
    this.resolvedGhostTile = undefined;
    this.resetCursorCaches();
    this.ghostUnit = {
      buildableUnit: {
        type,
        canBuild: false,
        canUpgrade: false,
        cost: 0n,
        overlappingRailroads: [],
        ghostRailPaths: [],
      },
    };
  }

  private clearGhostStructure(): void {
    this.querySeq++;
    this.ghostGeneration++;
    this.isQueryInFlight = false;
    this.lastQueriedTileRef = undefined;
    this.pendingTileRef = null;
    this.pendingConfirmations.length = 0;
    this.activeConfirmation = null;
    this.touchPreviewTile = null;
    this.ghostResolved = false;
    this.resolvedGhostTile = undefined;
    this.ghostUnit = null;
    this.lastGhostData = null;
    this.renderedGhostBuffer = null;
    this.aside = null;
    this.resetCursorCaches();
    this.view.updateGhostPreview(null);
    this.mark?.aim(null);
    this.showGhostGuns(null);
    this.clearNukeTrajectory();
    this.updateBridgePreview();
  }

  /**
   * SovNation: with the circle of a coastal battery being placed, the very
   * shore it would defend and the water it would hold under its guns.
   */
  private showGhostGuns(ghost: GhostPreviewData | null): void {
    const me = this.game.myPlayer();
    const placed =
      ghost?.ghostType === UnitType.CoastalBattery &&
      (ghost.canBuild || ghost.canUpgrade) &&
      me !== null;
    if (!placed) {
      if (this.ghostGuns === null) return;
      this.ghostGuns.strip = undefined;
    } else {
      this.ghostGuns ??= {
        zones: new GunZones(this.game),
        waters: new GunWaters(this.game),
        strip: undefined,
      };
      this.ghostGuns.strip = this.ghostGuns.zones.strip(
        ghost.upgradeTargetTile ?? this.game.ref(ghost.tileX, ghost.tileY),
        ghost.rangeRadius,
        me,
        this.ghostGuns.strip,
      );
    }
    const { strip, waters } = this.ghostGuns;
    const changed = waters.set(
      strip === undefined
        ? []
        : [{ id: 0, side: GunSide.Mine, strip, shore: true }],
    );
    if (changed.length > 0) this.view.updateGunWaters("ghost", changed);
  }

  private removeGhostStructure() {
    const hadGhost =
      this.ghostUnit !== null || this.uiState.ghostStructure !== null;
    this.touchPlacementMode = false;
    this.clearGhostStructure();
    this.uiState.ghostStructure = null;
    if (hadGhost) this.eventBus.emit(new ToggleStructureEvent(null));
  }

  private resolveGhostRangeLevel(
    buildableUnit: BuildableUnit,
  ): number | undefined {
    const { type } = buildableUnit;
    if (type !== UnitType.SAMLauncher && type !== UnitType.CoastalBattery) {
      return undefined;
    }
    if (buildableUnit.canUpgrade !== false) {
      const existing = this.game.unit(buildableUnit.canUpgrade);
      if (existing) {
        return existing.level() + 1;
      } else {
        console.warn(`Failed to find existing ${type} for upgrade`);
      }
    }
    return 1;
  }
}

/**
 * The tiles where a site of `type` may stand on the Earth map, in the box
 * around all its regions: `state(i)` for the tiles of region i, 0 elsewhere.
 */
export function buildRegionMask(
  map: GameMap,
  type: ResourceType,
  state: (region: number) => number,
): RegionMask | null {
  const regions = RESOURCES[type].regions;
  if (regions.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const region of regions) {
    const [a, b, c, d] = resourceRegionTiles(map, region);
    x0 = Math.min(x0, a);
    y0 = Math.min(y0, b);
    x1 = Math.max(x1, c);
    y1 = Math.max(y1, d);
  }
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(map.width(), x1);
  y1 = Math.min(map.height(), y1);
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return null;
  const data = new Uint8Array(w * h);
  regions.forEach((region, i) => {
    const [a, b, c, d] = resourceRegionTiles(map, region);
    const v = state(i);
    for (let y = Math.max(b, y0); y < Math.min(d, y1); y++) {
      for (let x = Math.max(a, x0); x < Math.min(c, x1); x++) {
        const tile = map.ref(x, y);
        if (resourceRegionAt(map, type, tile, true) !== i) continue;
        data[(y - y0) * w + (x - x0)] = v;
      }
    }
  });
  return { x0, y0, w, h, data };
}

/**
 * SovNation: a bomb aimed at your own land can't be fired from the map (a
 * misclick there once wiped out a player's own cities): its ghost turns
 * red and the click does nothing.
 */
export function guardSelfNuke(
  game: GameView,
  buildables: BuildableUnit[],
  tile: TileRef | undefined | null,
): BuildableUnit[] {
  const isBomb = (t: UnitType) =>
    t === UnitType.AtomBomb ||
    t === UnitType.HydrogenBomb ||
    t === UnitType.MIRV;
  if (tile === undefined || tile === null) return buildables;
  if (!buildables.some((u) => isBomb(u.type) && u.canBuild !== false)) {
    return buildables;
  }
  const me = game.myPlayer();
  if (me === null || game.owner(tile) !== me) return buildables;
  return buildables.map((u) =>
    isBomb(u.type) && u.canBuild !== false ? { ...u, canBuild: false } : u,
  );
}
