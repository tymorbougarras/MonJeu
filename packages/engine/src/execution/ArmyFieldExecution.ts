import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type ArmyPullUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { zInt } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import {
  ArmyField,
  armyField,
  FIELD_STEP,
  FieldDelta,
  type FieldOrder,
} from "../game/ArmyField";
import { armyNews } from "../game/ArmyNews";
import { Execution, Game, Player } from "../game/Game";
import { crowdForecast } from "../game/GroundForecast";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { AttackExecution } from "./AttackExecution";
import { TransportShipExecution } from "./TransportShipExecution";

/**
 * Runs the living army (game/ArmyField.ts): one step every FIELD_STEP
 * ticks, and what changed goes to the client. Every running game has one.
 */
export class ArmyFieldExecution implements Execution {
  private mg: Game | null = null;
  private field: ArmyField | null = null;
  private pending: ReturnType<ArmyField["toState"]> | null = null;
  /** Whether the last update told of marching troops (to send the end). */
  private hadMarching = false;
  /** Changes of the players stepped since the last update. */
  private gathered: FieldDelta = { owners: [], cells: [], values: [] };

  init(mg: Game): void {
    this.mg = mg;
    this.field = armyField(mg) ?? new ArmyField(mg);
    this.wire();
    if (this.pending !== null) {
      this.field.fromState(this.pending);
      this.pending = null;
    }
  }

  private wire() {
    const field = this.field!;
    const mg = this.mg!;
    field.onLaunch = (
      p: Player,
      targetSmallID: number,
      front: TileRef,
      troops: number,
      crowd: number,
    ) => {
      const target = mg.playerBySmallID(targetSmallID);
      if (target.isPlayer() && !p.canAttackPlayer(target as Player)) return;
      mg.addExecution(
        new AttackExecution(
          troops,
          p,
          target.id(),
          null,
          true,
          front,
          null,
          crowd,
        ),
      );
    };
    // G beyond the sea: the army gathered on the coast sails on.
    field.onEmbark = (
      p: Player,
      tile: TileRef,
      troops: number,
      from: TileRef,
    ) => {
      if (!p.isAlive()) return;
      // The troops are on the coast: the boat leaves at once.
      mg.addExecution(new TransportShipExecution(p, tile, troops, true, from));
    };
  }

  tick(ticks: number): void {
    if (this.mg === null || this.field === null) return;
    // One share of the players steps on each tick (see stepPhase), and
    // their changes are gathered; they go to the client together once per
    // FIELD_STEP ticks.
    const phase = ticks % FIELD_STEP;
    this.field.stepPhase(phase);
    // The troops a G moves walk every tick.
    this.tellPulls(ticks, this.field.stepPulls());
    const part = this.field.delta(phase);
    const d = this.gathered;
    for (let i = 0; i < part.cells.length; i++) {
      d.owners.push(part.owners[i]);
      d.cells.push(part.cells[i]);
      d.values.push(part.values[i]);
    }
    if (phase !== FIELD_STEP - 1) return;
    this.gathered = { owners: [], cells: [], values: [] };
    const marching: number[] = [];
    for (const f of this.field.allFields()) {
      let m = f.marching();
      for (const col of f.columns) m += col.coming();
      if (m >= 1) marching.push(f.smallID, Math.round(m));
    }
    const news = armyNews(this.mg, this.field);
    const moving = marching.length > 0 || news.columns.length > 0;
    if (d.cells.length === 0 && !moving && !this.hadMarching) return;
    this.hadMarching = moving;
    this.mg.addUpdate({
      type: GameUpdateType.ArmyField,
      tick: ticks,
      stepTicks: FIELD_STEP,
      owners: d.owners,
      cells: d.cells,
      values: d.values,
      marching,
      ...news,
    });
  }

  /** Whose troops a G moved at the last tick (to tell the end once). */
  private pulled: number[] = [];

  private tellPulls(tick: number, pulls: number[]): void {
    const field = this.field!;
    const mg = this.mg!;
    for (const id of new Set([...pulls, ...this.pulled])) {
      const p = mg.playerBySmallID(id);
      const f = field.fieldBySmallID(id);
      if (!p.isPlayer() || f === undefined) continue;
      const held = field.pull.held(f);
      mg.addUpdate({
        type: GameUpdateType.ArmyPull,
        tick,
        owner: id,
        walking: field.pull.walking(f),
        held: held === null ? null : this.heldState(p as Player, held, tick),
        sent: field.pull.takeSent(id),
        landed: field.pull.takeLanded(id),
        done: !field.pull.active(f),
      });
    }
    this.pulled = pulls.filter((id) => {
      const f = field.fieldBySmallID(id);
      return f !== undefined && field.pull.active(f);
    });
  }

  /** Whom each G held would face, as last counted (for the screens only). */
  private faced = new Map<
    number,
    {
      strike: number;
      front: TileRef;
      tick: number;
      facing: number;
      odds: number;
    }
  >();

  private heldState(
    p: Player,
    o: FieldOrder,
    tick: number,
  ): ArmyPullUpdate["held"] {
    const held = this.field!.pull.heldState(p, o);
    const { strike, front } = o.pull!;
    const foe = strike > 0 ? this.mg!.playerBySmallID(strike) : null;
    if (!foe?.isPlayer()) return { ...held, facing: -1, odds: 0 };
    // A long border takes time to read, at every tick on every machine: no
    // more often than a battle counts, unless it is pointed elsewhere.
    let now = this.faced.get(p.smallID());
    if (
      now?.front !== front ||
      now.strike !== strike ||
      tick - now.tick >= FIELD_STEP
    ) {
      const there = crowdForecast(
        this.mg!,
        p,
        foe as Player,
        front,
        held.troops,
      );
      const facing = there === null ? -1 : Math.round(there.theirs);
      now = { strike, front, tick, facing, odds: there?.ratio ?? 0 };
      this.faced.set(p.smallID(), now);
    }
    return { ...held, facing: now.facing, odds: now.odds };
  }

  isActive(): boolean {
    return true;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    void w;
    const state =
      this.field !== null ? this.field.toState() : (this.pending ?? null);
    return ArmyFieldSnapshot.write({
      initialized: this.mg !== null,
      state: state ?? { nextOrderId: 1, stepCount: 0, players: [] },
    });
  }

  restoreSnapshot(s: ArmyFieldExecState, r: SnapshotReader): void {
    // Not stored: the restored field sends every cell anew anyway.
    this.gathered = { owners: [], cells: [], values: [] };
    this.pulled = [];
    this.faced = new Map();
    this.hadMarching = false;
    this.pending = null;
    if (s.initialized) {
      this.mg = r.game;
      this.field = armyField(r.game) ?? new ArmyField(r.game);
      this.field.fromState(s.state);
      this.wire();
    } else {
      this.mg = null;
      this.field = null;
      this.pending = s.state;
    }
  }
}

const OrderSchema = z.object({
  id: zInt(),
  kind: zInt(),
  target: zInt(),
  goals: z.array(zInt()),
  spreadGoals: z.boolean(),
  cells: z.array(zInt()),
  mass: z.array(z.number()),
  prog: z.array(z.number()).optional(),
  embark: zInt().optional(),
  landed: z.number().optional(),
  pull: z
    .object({
      phase: zInt(),
      ticks: zInt(),
      dropped: zInt(),
      strike: zInt(),
      front: zInt(),
      barred: z.boolean(),
      launched: z.boolean().optional(),
      stale: z.boolean().optional(),
    })
    .optional(),
});

const ColumnSchema = z.object({
  id: zInt(),
  target: zInt(),
  front: zInt(),
  attack: z.string(),
  stretch: z.array(zInt()),
  looks: zInt(),
  gone: z.boolean(),
  cut: z.number(),
  trapped: z.number(),
  cells: z.array(zInt()),
  mass: z.array(z.number()),
  prog: z.array(z.number()),
  frontCells: z.array(zInt()),
  frontMass: z.array(z.number()),
});

const ArmyFieldExecStateSchema = z.object({
  initialized: z.boolean(),
  state: z.object({
    nextOrderId: zInt(),
    stepCount: zInt(),
    players: z.array(
      z.object({
        id: zInt(),
        restCells: z.array(zInt()),
        restMass: z.array(z.number()),
        stayCells: z.array(zInt()).optional(),
        stayMass: z.array(z.number()).optional(),
        posture: z.array(zInt()).optional(),
        postureSpread: z.boolean().optional(),
        postureEnemy: z.array(zInt()).optional(),
        postureBank: z.array(zInt()).optional(),
        orders: z.array(OrderSchema),
        columns: z.array(ColumnSchema).optional(),
        owed: z.number().optional(),
      }),
    ),
  }),
});
type ArmyFieldExecState = z.infer<typeof ArmyFieldExecStateSchema>;

export const ArmyFieldSnapshot = execSnapshotType({
  name: "ArmyField",
  version: 1,
  schema: ArmyFieldExecStateSchema,
  cls: () => ArmyFieldExecution,
});
