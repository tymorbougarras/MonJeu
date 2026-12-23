import type { GameView } from "../view";

/** An answer is asked for again when it is older than this (ms). */
const STALE_MS = 450;
/** Answers kept: the ones of past places of the pointer are let go. */
const MOST_KEPT = 200;

/**
 * SovNation: asks the engine what orders would do, one question at a time, and
 * keeps what it answered: what the screen says before a click is then what the
 * click does.
 */
export class EngineDesk<Order, Aim> {
  private answers = new Map<string, { aim: Aim; at: number }>();
  private latest = new Map<string, Aim>();
  /** Waiting to be asked: the last order looked at, among those alike. */
  private pending = new Map<string, Order>();
  private asking = false;
  private listeners = new Set<() => void>();
  private waiters: (() => void)[] = [];

  constructor(
    protected readonly game: GameView,
    private readonly put: (player: string, orders: Order[]) => Promise<Aim[]>,
    /** The very order, and those it can stand for until it is answered. */
    private readonly key: { exact(o: Order): string; alike(o: Order): string },
  ) {}

  /** Calls `fn` each time an answer came. Returns how to stop. */
  listen(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * What `order` would do, as last answered: for that very order if it is
   * known, else for one alike. Null until the first answer.
   */
  read(order: Order): Aim | null {
    const known = this.answers.get(this.key.exact(order));
    if (known === undefined || performance.now() - known.at > STALE_MS) {
      this.pending.set(this.key.alike(order), order);
      void this.flush();
    }
    return known?.aim ?? this.latest.get(this.key.alike(order)) ?? null;
  }

  /** Resolves once everything read so far has its answer, or none came. */
  settled(): Promise<void> {
    if (!this.asking) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  /** What `order` would do, asked now. Null when nobody can say. */
  async ask(order: Order): Promise<Aim | null> {
    const me = this.game.myPlayer();
    if (me === null) return null;
    try {
      const [aim] = await this.put(me.id(), [order]);
      this.keep(order, aim);
      return aim ?? null;
    } catch (error) {
      console.warn("Failed to ask what an order would do:", error);
      return null;
    }
  }

  private keep(order: Order, aim: Aim | undefined) {
    if (aim === undefined) return;
    if (this.answers.size >= MOST_KEPT) this.answers.clear();
    this.answers.set(this.key.exact(order), { aim, at: performance.now() });
    this.latest.set(this.key.alike(order), aim);
  }

  private async flush(): Promise<void> {
    const me = this.game.myPlayer();
    if (this.asking || me === null) return;
    this.asking = true;
    // Everything asked for while the screen is drawn goes in one question.
    await Promise.resolve();
    const orders = [...this.pending.values()];
    this.pending.clear();
    try {
      const aims = await this.put(me.id(), orders);
      orders.forEach((order, i) => this.keep(order, aims[i]));
    } catch (error) {
      console.warn("Failed to ask what orders would do:", error);
      this.pending.clear();
    }
    this.asking = false;
    for (const fn of this.listeners) fn();
    if (this.pending.size > 0) void this.flush();
    else for (const done of this.waiters.splice(0)) done();
  }
}
