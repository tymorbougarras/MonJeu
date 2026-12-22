/**
 * How often key G's aim may be sent while the cursor moves. At home, several
 * times a second for as long as it lasts. Online every order counts against
 * the server's limit (ClientMsgRateLimiter: 10 a second, 150 a minute), and
 * past it the order that matters, letting go, would be lost too: so a store
 * of quick aims, then a slower pace until it fills up again.
 */
export class AimPace {
  private left = AIM_STORE;
  private at = -Infinity;

  constructor(private readonly atHome: boolean) {}

  /** Whether an aim may leave at `now` (ms); if so, it counts as sent. */
  take(now: number): boolean {
    const since = now - this.at;
    if (since < (this.atHome ? HOME_MS : ONLINE_MS)) return false;
    if (!this.atHome) {
      const left = Math.min(AIM_STORE, this.left + since / REFILL_MS);
      if (left < 1) return false;
      this.left = left - 1;
    }
    this.at = now;
    return true;
  }
}

/** The shortest time (ms) between two aims. */
const HOME_MS = 100;
const ONLINE_MS = 200;
/** Quick aims in store, and the time (ms) one takes to come back. */
export const AIM_STORE = 30;
export const REFILL_MS = 900;
