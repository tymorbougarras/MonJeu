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
  type PlayerField,
} from "../game/ArmyField";
import { armyNews, walkersOf } from "../game/ArmyNews";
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

/** The client is told of a G at this tick of a step too, not only at the end
 *  of it: what leaves the borders is seen to leave as the crowd grows. */
const PULL_PHASE = 1;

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
  /** Just restored: the client knows of no army yet, and the game may well be
   *  paused after this tick. */
  private untold = false;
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
      ordered = false,
    ) => {
      if (!p.isAlive()) return;
      // The troops are on the coast: the boat leaves at once.
      mg.addExecution(
        new TransportShipExecution(p, tile, troops, true, from, false, ordered),
      );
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
    // The dead of a bomb are told at once, not at the end of the step.
    const { struck } = this.field;
    this.field.struck = false;
    const d = this.gathered;
    append(d, this.field.delta(phase));
    const left = FIELD_STEP - 1 - phase;
    if (left > 0 && !struck && !this.untold) return;
    if (this.untold) {
      for (const p of this.mg.players()) this.field.deltaOf(p, d);
      this.untold = false;
    }
    this.field.deltaOfStirred(d);
    this.gathered = { owners: [], cells: [], values: [] };
    const marching: number[] = [];
    for (const f of this.field.allFields()) {
      const m = f.marching();
      if (m >= 1) marching.push(f.smallID, Math.round(m));
    }
    const news = armyNews(this.mg, this.field);
    const moving = marching.length > 0 || news.columns.length > 0;
    if (d.cells.length === 0 && !moving && !this.hadMarching) return;
    this.hadMarching = moving;
    this.mg.addUpdate({
      type: GameUpdateType.ArmyField,
      tick: ticks,
      stepTicks: left > 0 ? left : FIELD_STEP,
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
      const done = !field.pull.active(f);
      const phase = tick % FIELD_STEP;
      // At the end of the step everybody is told of. Before that, as soon as
      // G is pressed, and once it is over.
      const now =
        phase !== FIELD_STEP - 1 && (done || f.stirred || phase === PULL_PHASE);
      mg.addUpdate({
        type: GameUpdateType.ArmyPull,
        tick,
        owner: id,
        walking: field.pull.walking(f),
        held: held === null ? null : this.heldState(p as Player, f, held, tick),
        sent: field.pull.takeSent(id),
        landed: field.pull.takeLanded(id),
        done,
        army: now ? this.armyNow(p as Player, f) : null,
      });
    }
    this.pulled = pulls.filter((id) => {
      const f = field.fieldBySmallID(id);
      return f !== undefined && field.pull.active(f);
    });
  }

  /** What changed of one army since the client was last told of it. */
  private armyNow(p: Player, f: PlayerField): ArmyPullUpdate["army"] {
    const id = p.smallID();
    const mine: FieldDelta = { owners: [], cells: [], values: [] };
    // What waits for the end of the step goes now, or it would come after
    // what follows it.
    const wait: FieldDelta = { owners: [], cells: [], values: [] };
    append(mine, this.gathered, (owner) => owner === id);
    append(wait, this.gathered, (owner) => owner !== id);
    this.gathered = wait;
    this.field!.deltaOf(p, mine);
    const walkers: number[] = [];
    walkersOf(this.field!, f, walkers);
    return {
      cells: mine.cells,
      values: mine.values,
      walkers: Float32Array.from(walkers),
    };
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
    f: PlayerField,
    o: FieldOrder,
    tick: number,
  ): ArmyPullUpdate["held"] {
    const held = this.field!.pull.heldState(p, f, o);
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
    this.untold = true;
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

function append(
  to: FieldDelta,
  from: FieldDelta,
  whose: (owner: number) => boolean = () => true,
): void {
  for (let i = 0; i < from.cells.length; i++) {
    if (!whose(from.owners[i])) continue;
    to.owners.push(from.owners[i]);
    to.cells.push(from.cells[i]);
    to.values.push(from.values[i]);
  }
}

const OrderSchema = z.object({
  id: zInt(),
  kind: zInt(),
  target: zInt(),
  goals: z.array(zInt()),
  due: z.array(z.number()).optional(),
  spreadGoals: z.boolean(),
  cells: z.array(zInt()),
  mass: z.array(z.number()),
  prog: z.array(z.number()).optional(),
  embark: zInt().optional(),
  landed: z.number().optional(),
  boat: z.object({ coast: zInt(), to: zInt(), by: zInt() }).optional(),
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
  dead: z.number().optional(),
  strong: z.number().optional(),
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
    perils: z
      .object({
        blasts: z.array(zInt()),
        zones: z.array(zInt()),
        rains: z.array(zInt()),
        dry: z.array(zInt()).optional(),
      })
      .optional(),
    players: z.array(
      z.object({
        id: zInt(),
        restCells: z.array(zInt()),
        restMass: z.array(z.number()),
        stayCells: z.array(zInt()).optional(),
        stayMass: z.array(z.number()).optional(),
        posts: z.array(z.number()).optional(),
        posture: z.array(zInt()).optional(),
        postureSpread: z.boolean().optional(),
        postureEnemy: z.array(zInt()).optional(),
        postureBank: z.array(zInt()).optional(),
        orders: z.array(OrderSchema),
        columns: z.array(ColumnSchema).optional(),
        lost: z
          .array(
            z.object({ id: z.string(), by: zInt(), cells: z.array(zInt()) }),
          )
          .optional(),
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
