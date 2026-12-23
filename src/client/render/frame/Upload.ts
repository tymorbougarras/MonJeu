import type { TickStep } from "../../TickSteps";
import type { KnownWays } from "../../view/MotionPlanResolver";
import type {
  AttackRingInput,
  BonusEvent,
  ConquestFx,
  DeadUnitFx,
  EliminationFx,
  FrameData,
  NameEntry,
  NukeTelegraphData,
  PlayerState,
  PlayerStatusData,
  UnitState,
  VictoryFx,
} from "../types";
import type { LaidRail } from "./RailroadCache";
import type { SpiralRibbon } from "./SpiralTrails";

/**
 * Structural interface for the GPU view target.
 * Satisfied by GameView through TypeScript structural typing.
 */
export interface FrameUploadTarget {
  uploadTileAndTrailState(
    tileState: Uint16Array,
    trailState: Uint16Array,
  ): void;
  uploadLiveDelta(
    tileState: Uint16Array,
    changedTiles: readonly number[],
  ): void;
  uploadLiveTrailDelta(
    trailState: Uint16Array,
    dirtyRowMin: number,
    dirtyRowMax: number,
    changedTiles?: readonly number[],
  ): void;
  updateSpiralRibbons(ribbons: readonly SpiralRibbon[]): void;
  uploadRailroadState(
    data: Uint8Array,
    rails: ReadonlyMap<number, LaidRail>,
    dirtyRowMin?: number,
    dirtyRowMax?: number,
  ): void;
  applyRailroadDust(tileRefs: number[]): void;
  /** Where trains and planes are to be: updateUnits() shows it. */
  planTraffic(
    units: ReadonlyMap<number, UnitState>,
    gameTick: number,
    ways?: KnownWays,
  ): void;
  updateUnits(
    units: ReadonlyMap<number, UnitState>,
    gameTick: number,
    ways?: KnownWays,
  ): void;
  /** The white threads behind planes. */
  leaveThreads(): void;
  /** What goes by where the units are: effects, lights, traces. */
  playEffects(units: ReadonlyMap<number, UnitState>, gameTick: number): void;
  followUnits(units: ReadonlyMap<number, UnitState>, gameTick: number): void;
  updateStructures(units: ReadonlyMap<number, UnitState>): void;
  /** Who stands apart from whom, where buildings or their pins have moved. */
  spreadPins(): void;
  updatePlaces(units: ReadonlyMap<number, UnitState>): void;
  applyDeadUnits(deadUnits: DeadUnitFx[]): void;
  applyConquestEvents(events: ConquestFx[]): void;
  applyBonusEvents(events: BonusEvent[]): void;
  applyGreatMoments(
    eliminations: readonly EliminationFx[],
    victories: readonly VictoryFx[],
  ): void;
  updateAttackRings(rings: AttackRingInput[]): void;
  updateNukeTelegraphs(data: NukeTelegraphData[]): void;
  updateNames(
    names: ReadonlyMap<string, NameEntry>,
    players: ReadonlyMap<number, PlayerState>,
    snap: boolean,
    statusData?: ReadonlyMap<number, PlayerStatusData>,
  ): void;
  updateRelations(data: Uint8Array, size: number): void;
  setSAMAllianceClusters(clusters: ReadonlyMap<number, number>): void;
}

/**
 * Upload a FrameData snapshot to the GPU view: tile/trail deltas, then all the
 * conditional railroad/ephemeral uploads, to the view's update*() methods.
 */
export function uploadFrameData(
  view: FrameUploadTarget,
  frame: FrameData,
): void {
  for (const [, run] of uploadSteps(view, frame)) run();
}

/**
 * The same, in parts that may each wait for a frame of its own (TickSteps.ts),
 * in this order. All of them read the tick's own data: they have to be done
 * before the next one comes.
 */
export function uploadSteps(
  view: FrameUploadTarget,
  frame: FrameData,
): TickStep[] {
  const { units, tick } = frame;
  const built: TickStep[] = [
    ["buildings", () => view.updateStructures(units)],
    ["places", () => view.updatePlaces(units)],
  ];
  return [
    ["land", () => uploadLand(view, frame)],
    ["traffic", () => view.planTraffic(units, tick, frame.ways)],
    [
      "units",
      () => {
        view.updateUnits(units, tick, frame.ways);
        // What sinks or falls is a wreck from the same picture on.
        const { deadUnits } = frame.events;
        if (deadUnits.length > 0) view.applyDeadUnits(deadUnits);
      },
    ],
    ["threads", () => view.leaveThreads()],
    ["effects", () => view.playEffects(units, tick)],
    ["followers", () => view.followUnits(units, tick)],
    ...(frame.structuresDirty ? built : []),
    ["pins", () => view.spreadPins()],
    ["news and names", () => uploadRest(view, frame)],
  ];
}

function uploadLand(view: FrameUploadTarget, frame: FrameData): void {
  // --- Tiles + Trails ---
  // changedTiles[] means "only these tiles changed" (empty = nothing changed,
  // skip upload). null means "no delta info" (first tick — full upload needed).
  if (frame.changedTiles) {
    if (frame.changedTiles.length > 0) {
      view.uploadLiveDelta(frame.tileState, frame.changedTiles);
    }
    // Trail dirty rows come from TrailManager, independent of tile deltas
    if (frame.trailDirtyRowMax >= 0) {
      view.uploadLiveTrailDelta(
        frame.trailState,
        frame.trailDirtyRowMin,
        frame.trailDirtyRowMax,
        frame.changedTrailTiles,
      );
    }
  } else {
    view.uploadTileAndTrailState(frame.tileState, frame.trailState);
  }
  // Live refs into SpiralTrails; streams only newly appended samples, and a
  // no-op while no spiral nuke is in flight.
  view.updateSpiralRibbons(frame.spiralRibbons);

  // --- Railroads ---
  if (frame.railroadDirty) {
    view.uploadRailroadState(
      frame.railroadState,
      frame.rails,
      frame.railroadDirtyRowMin,
      frame.railroadDirtyRowMax,
    );
    if (frame.revealedRailTiles.length > 0) {
      view.applyRailroadDust(frame.revealedRailTiles);
    }
  }
}

function uploadRest(view: FrameUploadTarget, frame: FrameData): void {
  // --- Ephemeral effects ---
  if (frame.events.conquestEvents.length > 0) {
    view.applyConquestEvents(frame.events.conquestEvents);
  }
  if (frame.events.bonusEvents.length > 0) {
    view.applyBonusEvents(frame.events.bonusEvents);
  }
  const { eliminations, victories } = frame.events;
  if (eliminations.length > 0 || victories.length > 0) {
    view.applyGreatMoments(eliminations, victories);
  }

  // --- Attack rings + nuke telegraphs ---
  view.updateAttackRings(frame.attackRings);
  view.updateNukeTelegraphs(frame.nukeTelegraphs);

  // --- Names + player status ---
  view.updateNames(
    frame.names,
    frame.players,
    frame.namesSnap ?? false,
    frame.playerStatus,
  );

  // --- Relations ---
  // Gated: updateRelations triggers a full-map border recompute downstream,
  // so only push when the matrix was actually rebuilt this tick.
  if (frame.relationsDirty) {
    view.updateRelations(frame.relationMatrix, frame.relationSize);
  }

  // --- Alliance clusters (SAM pass) ---
  view.setSAMAllianceClusters(frame.allianceClusters);
}
