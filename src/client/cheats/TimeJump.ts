import { CheatRules } from "@sovnation/engine-api/Cheats";
import { ClientID, GameStartInfo, Turn } from "@sovnation/engine-api/Schemas";
import { ClientEnv } from "../ClientEnv";
import { WorkerClient } from "../WorkerClient";

/** Ticks run between two looks at the Cancel button. */
const CHUNK_TICKS = 40;
const TICKS_PER_SECOND = 10;

/** What becomes of the player's country during the jump. */
export type JumpPilot =
  /** A nation's mind plays it, and nobody can take it. */
  | "nation"
  /** It stands still, and nobody can take it. */
  | "still";

export interface JumpProgress {
  /** 0 to 1. */
  share: number;
  /** Seconds of play the jump stands at. */
  seconds: number;
  /** Of the person's time still to go, null before it can tell. */
  leftMs: number | null;
}

export interface JumpResult {
  snapshot: Uint8Array;
  seconds: number;
  /** Someone won on the way: the jump stopped there. */
  won: boolean;
}

/** What the jump runs on: an engine of its own (a stand-in in tests). */
export type JumpEngine = Pick<
  WorkerClient,
  "initialize" | "runQuietly" | "snapshot" | "cleanup"
>;

/**
 * Plays a game ahead, on an engine of its own, as fast as it runs. The game
 * on the screen waits untouched behind it: called off, nothing has happened.
 */
export class TimeJump {
  private stopped: "cancel" | "here" | null = null;
  private engine: JumpEngine | null = null;

  constructor(
    private readonly start: GameStartInfo,
    private readonly clientID: ClientID,
    private readonly rules: CheatRules,
    private readonly makeEngine: (from: Uint8Array) => JumpEngine = (from) =>
      new WorkerClient(start, clientID, from),
    private readonly now: () => number = () => performance.now(),
  ) {}

  cancel(): void {
    this.stopped = "cancel";
    this.engine?.cleanup();
  }

  /** Arrives at the minute reached so far. */
  stopHere(): void {
    this.stopped ??= "here";
  }

  /** Null once called off. Seconds are of play, from the end of the spawn. */
  async run(
    from: Uint8Array,
    fromSeconds: number,
    toSeconds: number,
    pilot: JumpPilot,
    onProgress: (p: JumpProgress) => void,
  ): Promise<JumpResult | null> {
    const total = Math.max(1, (toSeconds - fromSeconds) * TICKS_PER_SECOND);
    const engine = this.makeEngine(from);
    this.engine = engine;
    try {
      await engine.initialize();
      if (this.called()) return null;
      let turnNumber = 0;
      const turns = (n: number, rules?: CheatRules): Turn[] =>
        Array.from({ length: n }, (_, i) => ({
          turnNumber: turnNumber++,
          intents:
            i === 0 && rules !== undefined
              ? [
                  {
                    type: "cheat_order" as const,
                    clientID: this.clientID,
                    order: { do: "rules" as const, rules },
                  },
                ]
              : [],
        }));
      const startedAt = this.now();
      let done = 0;
      let won = false;
      while (done < total && this.stopped === null && !won) {
        const n = Math.min(CHUNK_TICKS, total - done);
        won = await this.guard(
          engine.runQuietly(
            turns(n, done === 0 ? travelling(this.rules, pilot) : undefined),
          ),
        );
        if (this.called()) return null;
        done += n;
        const spent = this.now() - startedAt;
        onProgress({
          share: done / total,
          seconds: fromSeconds + done / TICKS_PER_SECOND,
          leftMs:
            done < 4 * CHUNK_TICKS ? null : (spent / done) * (total - done),
        });
      }
      // The player's own switches again, a tick or two before they arrive.
      await this.guard(engine.runQuietly(turns(3, this.rules)));
      if (this.called()) return null;
      const snapshot = await this.guard(
        engine.snapshot(ClientEnv.gitCommit()),
      );
      return this.called()
        ? null
        : {
            snapshot,
            seconds: fromSeconds + done / TICKS_PER_SECOND,
            won,
          };
    } catch (err) {
      if (this.called()) return null;
      throw err;
    } finally {
      engine.cleanup();
      this.engine = null;
    }
  }

  private called(): boolean {
    return this.stopped === "cancel";
  }

  /** A worker stopped by cancel() never answers: this gives up on it. */
  private guard<T>(answer: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const look = setInterval(() => {
        if (!this.called()) return;
        clearInterval(look);
        reject(new Error("the jump was called off"));
      }, 50);
      answer.then(
        (value) => {
          clearInterval(look);
          resolve(value);
        },
        (err: unknown) => {
          clearInterval(look);
          reject(err as Error);
        },
      );
    });
  }
}

/** The switches of a jump: the player's, and what keeps them alive. */
function travelling(rules: CheatRules, pilot: JumpPilot): CheatRules {
  return {
    ...rules,
    invincible:
      rules.invincible === undefined || rules.invincible === "me"
        ? "me"
        : "all",
    ...(pilot === "nation" ? { autoplay: true } : {}),
  };
}
