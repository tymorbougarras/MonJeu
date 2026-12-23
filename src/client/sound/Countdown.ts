/** A timeout that can be held: what is left of it waits for the release. */
export class Countdown {
  private done: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private left = 0;
  private due = 0;
  private held = false;

  /** Whether something is still to come. */
  get runs(): boolean {
    return this.done !== null;
  }

  start(ms: number, done: () => void): void {
    this.cancel();
    this.done = done;
    this.left = ms;
    if (!this.held) this.run();
  }

  cancel(): void {
    clearTimeout(this.timer);
    this.done = null;
  }

  hold(): void {
    if (this.held) return;
    this.held = true;
    clearTimeout(this.timer);
    this.left = Math.max(0, this.due - performance.now());
  }

  release(): void {
    if (!this.held) return;
    this.held = false;
    if (this.runs) this.run();
  }

  private run(): void {
    this.due = performance.now() + this.left;
    this.timer = setTimeout(() => {
      const { done } = this;
      this.done = null;
      done?.();
    }, this.left);
  }
}
