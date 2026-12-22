import type {
  ConquestFx,
  DeadUnitFx,
  EliminationFx,
  VictoryFx,
} from "./Renderer";

// ── Supporting event types ──────────────────────────────────────────────

export interface BonusEvent {
  playerID: string;
  smallID: number;
  tile: number;
  gold: number;
  troops: number;
}

// ── FrameEvents ─────────────────────────────────────────────────────────

/**
 * Everything that happened THIS frame. Accumulated state and derived data
 * live on FrameData directly — per-frame ephemeral events live here.
 *
 * Empty arrays when nothing happened. Producers must always populate every
 * field (no undefined — consumers shouldn't need null checks).
 */
export interface FrameEvents {
  readonly deadUnits: DeadUnitFx[];
  readonly conquestEvents: ConquestFx[];
  readonly bonusEvents: BonusEvent[];
  /** Countries wiped off the map, whoever did it. */
  readonly eliminations: EliminationFx[];
  /** Somebody won (at most one). */
  readonly victories: VictoryFx[];
}
