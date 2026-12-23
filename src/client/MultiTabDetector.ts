type Lock = { owner: string; timestamp: number };

/**
 * One game at a time in a browser. The tab that plays signs a mark in the
 * shared storage every second; the others read it there. A tab that closes
 * takes its mark away, one that dies stops signing it: either way the next
 * one gets the game back by itself.
 */
export class MultiTabDetector {
  private readonly tabId = `${Date.now()}-${Math.random()}`;
  private readonly lockKey = "multi-tab-lock";
  private readonly heartbeatIntervalMs = 1_000;
  private readonly staleThresholdMs = 3_000;

  private heartbeatTimer: number | null = null;
  /** Another tab plays: what was last told. */
  private elsewhere = false;
  private onChange: (elsewhere: boolean) => void = () => {};

  /** Takes the game, then says each time another tab takes it or frees it. */
  public startMonitoring(onChange: (elsewhere: boolean) => void): void {
    this.onChange = onChange;
    this.elsewhere = false;
    window.addEventListener("storage", this.onStorageEvent);
    window.addEventListener("beforeunload", this.dropLock);
    this.writeLock();
    this.heartbeatTimer = window.setInterval(
      () => this.heartbeat(),
      this.heartbeatIntervalMs,
    );
  }

  public stopMonitoring(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.dropLock();
    window.removeEventListener("storage", this.onStorageEvent);
    window.removeEventListener("beforeunload", this.dropLock);
  }

  /** The player goes on here: the other tab is the one that waits. */
  public takeOver(): void {
    this.writeLock();
    this.tell(false);
  }

  private heartbeat(): void {
    const lock = this.readLock();
    const taken =
      lock !== null &&
      lock.owner !== this.tabId &&
      Date.now() - lock.timestamp <= this.staleThresholdMs;
    if (!taken) this.writeLock();
    this.tell(taken);
  }

  private onStorageEvent = (e: StorageEvent): void => {
    if (e.key !== this.lockKey || !e.newValue) return;
    const lock = this.parse(e.newValue);
    if (lock !== null && lock.owner !== this.tabId) this.tell(true);
  };

  private tell(elsewhere: boolean): void {
    if (elsewhere === this.elsewhere) return;
    this.elsewhere = elsewhere;
    this.onChange(elsewhere);
  }

  private dropLock = (): void => {
    if (this.readLock()?.owner === this.tabId) {
      localStorage.removeItem(this.lockKey);
    }
  };

  private writeLock(): void {
    const lock: Lock = { owner: this.tabId, timestamp: Date.now() };
    localStorage.setItem(this.lockKey, JSON.stringify(lock));
  }

  private readLock(): Lock | null {
    const raw = localStorage.getItem(this.lockKey);
    return raw ? this.parse(raw) : null;
  }

  private parse(raw: string): Lock | null {
    try {
      return JSON.parse(raw);
    } catch (e) {
      console.error("Failed to parse lock", raw, e);
      return null;
    }
  }
}
