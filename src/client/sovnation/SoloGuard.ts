import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import type { EventBus } from "@sovnation/shared/EventBus";
import { canBeSaved, takeGameSave } from "../GameSave";
import { setLeaveSave, setLeaveWarning } from "../LeaveWarning";
import { type LocalSavedGames, localSavedGames } from "../LocalSavedGames";
import { KeepPlayingEvent } from "../story/StoryEvents";
import { PauseGameIntentEvent } from "../Transport";
import type { GameView } from "../view/GameView";

/** Between two automatic saves of a game that isn't paused, at least. */
export const AUTOSAVE_EVERY_MS = 60_000;
/** …and at most, however slow the PC. */
export const AUTOSAVE_AT_MOST_MS = 300_000;
/**
 * The engine stands still while it writes a save, longer in a big game and
 * on a slow PC. The next one waits this many times as long as the last one
 * took, so saving never costs more than a six hundredth of the game.
 */
const AUTOSAVE_COST_RATIO = 600;
/** A game that moved on by less than this since its last save keeps it. */
const AUTOSAVE_MIN_TICKS = 100;

/**
 * Keeps a solo game from being lost (counter-audit of 21 Dec 2026: closing
 * the tab, F5 or another tab cost the whole game):
 * - it is saved in this browser every minute or so (less often on a slow PC)
 *   and at each pause, and as the player leaves for the menu, and the
 *   homepage offers to resume it;
 * - the browser asks before the page is closed or reloaded;
 * - it pauses while its tab is hidden, and goes on when the player is back.
 *
 * The automatic save goes away with the game: once the player is out, or
 * someone has won, there is nothing left to resume. Whoever wins and plays on
 * has a game to lose again: it is kept as before, from there.
 */
export class SoloGuard {
  private readonly savable: boolean;
  private paused: boolean;
  // Paused by the hidden tab, so its return resumes the game.
  private pausedByTab = false;
  private over = false;
  /** Won, and the winner chose to go on. */
  private playsOn = false;
  private saving: Promise<void> | null = null;
  /** This browser didn't keep the last save. */
  private saveFailed = false;
  private savedTick: number | null = null;
  private savedAt: number;
  /** Until the next automatic save, from what the last one took. */
  private saveEvery = AUTOSAVE_EVERY_MS;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    /** The automatic save this game writes: the resumed one, or its own. */
    private readonly saveID: string,
    private readonly saves: Pick<
      LocalSavedGames,
      "autosave" | "remove"
    > = localSavedGames,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.savable = canBeSaved(game);
    // LocalServer opens a resumed game paused.
    this.paused = game.resumedFromSave();
    this.savedAt = now();
  }

  start(): void {
    document.addEventListener("visibilitychange", this.onVisibility);
    this.eventBus.on(KeepPlayingEvent, this.onPlaysOn);
  }

  stop(): void {
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.eventBus.off(KeepPlayingEvent, this.onPlaysOn);
    setLeaveWarning(false);
    setLeaveSave(null);
  }

  /** After each tick, once the view has it. */
  update(): void {
    let justPaused = false;
    const pauses =
      this.game.updatesSinceLastTick()?.[GameUpdateType.GamePaused] ?? [];
    if (pauses.length > 0) {
      const paused = pauses[pauses.length - 1].paused;
      justPaused = paused && !this.paused;
      this.paused = paused;
    }
    const me = this.game.myPlayer();
    if (me === null || !me.hasSpawned() || this.game.inSpawnPhase()) return;
    const won = this.game.gameOver() && !this.playsOn;
    if (!this.over && (won || !me.isAlive())) {
      this.over = true;
      setLeaveWarning(false);
      setLeaveSave(null);
      if (this.savable) void this.saves.remove(this.saveID);
      return;
    }
    if (this.over) return;
    setLeaveWarning(true);
    setLeaveSave(this.savable && !this.saveFailed ? this.leaveSave : null);
    this.savedTick ??= this.game.ticks();
    if (justPaused || this.now() - this.savedAt >= this.saveEvery) {
      void this.save();
    }
  }

  /** The player leaves for the menu: what they just did goes with it. */
  private readonly leaveSave = (): Promise<void> => this.save(1);

  private async save(minTicks = AUTOSAVE_MIN_TICKS): Promise<void> {
    if (this.saving !== null) return this.saving;
    if (!this.savable) return;
    if (this.game.ticks() - (this.savedTick ?? 0) < minTicks) return;
    this.saving = this.write();
    return this.saving;
  }

  private async write(): Promise<void> {
    try {
      const asked = this.now();
      const { snapshot, meta } = await takeGameSave(this.game);
      this.saveEvery = Math.min(
        AUTOSAVE_AT_MOST_MS,
        Math.max(AUTOSAVE_EVERY_MS, (this.now() - asked) * AUTOSAVE_COST_RATIO),
      );
      const saved = await this.saves.autosave(this.saveID, snapshot, meta);
      this.saveFailed = typeof saved === "string";
      if (!this.saveFailed) this.savedTick = meta.tick;
      // The game ended while this was being written.
      if (this.over) await this.saves.remove(this.saveID);
    } catch (err) {
      this.saveFailed = true;
      console.warn("Failed to save the game automatically", err);
    } finally {
      // A failure waits its minute too, rather than trying at every tick.
      this.savedAt = this.now();
      this.saving = null;
    }
  }

  private readonly onPlaysOn = (): void => {
    if (!this.game.myPlayer()?.isAlive()) return;
    this.playsOn = true;
    this.over = false;
    this.savedTick = this.game.ticks();
    this.savedAt = this.now();
  };

  private readonly onVisibility = (): void => {
    if (document.hidden) {
      if (this.paused || this.game.inSpawnPhase()) return;
      this.pausedByTab = true;
      this.eventBus.emit(new PauseGameIntentEvent(true));
    } else if (this.pausedByTab) {
      this.pausedByTab = false;
      this.eventBus.emit(new PauseGameIntentEvent(false));
    }
  };
}
