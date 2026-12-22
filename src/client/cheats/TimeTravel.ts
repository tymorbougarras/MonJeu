/**
 * Moving a solo game through time, for the test panel's "Time" tab: on to a
 * later minute (TimeJump), back to a return point, into a game ready to play.
 * Every way ends the same: the game starts again from another state
 * (CheatDesk.restart), behind a curtain.
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import { unzipped } from "@sovnation/shared/FetchGameMapLoader";
import { ClientEnv } from "../ClientEnv";
import { canBeSaved } from "../GameSave";
import {
  chronicleIn,
  ravagesIn,
  withChronicle,
  withRavages,
} from "../story/ChronicleBytes";
import { renderClock, translateText } from "../Utils";
import type { CheatDesk } from "./CheatDesk";
import { type CheatMarker, cheatStore } from "./CheatStore";
import type { ReadyGame } from "./ReadyGames";
import { type JumpPilot, type JumpProgress, TimeJump } from "./TimeJump";

const PICTURE_WIDTH = 320;

/** The jump under way, as the panel shows it. */
export interface Journey {
  minute: number;
  progress: JumpProgress;
  /** The arrival is being prepared: nothing left to call off. */
  landing: boolean;
}

export class TimeTravel {
  private jump: TimeJump | null = null;
  private trip: Journey | null = null;
  private kept: CheatMarker[] = [];
  /** A return point is being written, or a ready game fetched. */
  private working = false;

  constructor(private readonly desk: CheatDesk) {}

  dispose(): void {
    this.cancel();
  }

  get journey(): Journey | null {
    return this.trip;
  }

  get markers(): readonly CheatMarker[] {
    return this.kept;
  }

  get busy(): boolean {
    return this.working || this.jump !== null || this.desk.busy;
  }

  /** Why none of it works in this game, or null. */
  refusal(): string | null {
    if (!canBeSaved(this.desk.game)) {
      return translateText("cheat_panel.time.not_here");
    }
    return this.desk.game.inSpawnPhase()
      ? translateText("cheat_panel.refusal.spawning")
      : null;
  }

  // ------------------------------------------------------------- the future

  async jumpTo(minute: number, pilot: JumpPilot): Promise<void> {
    const { desk } = this;
    const from = desk.game.elapsedGameSeconds();
    if (this.busy || this.refusal() !== null || minute * 60 <= from) return;
    const { start, clientID } = desk.place;
    const wasPaused = desk.paused;
    const jump = new TimeJump(start, clientID, desk.cheats);
    this.jump = jump;
    this.trip = {
      minute,
      progress: { share: 0, seconds: from, leftMs: null },
      landing: false,
    };
    // Two engines at once would each run at half speed.
    desk.setPaused(true);
    desk.changed();
    const leave = () => {
      this.jump = null;
      this.trip = null;
      if (!wasPaused) desk.setPaused(false);
      desk.changed();
    };
    try {
      const departure = await desk.snapshot();
      // The other engine tells nobody what it plays: the story so far comes
      // along, and says itself what it did not see.
      const story = chronicleIn(departure)?.slice() ?? null;
      // So does what war did to the houses, which mends on the way.
      const harm = ravagesIn(departure)?.slice() ?? null;
      const result = await jump.run(
        departure,
        from,
        minute * 60,
        pilot,
        (progress) => {
          if (this.trip !== null) this.trip = { ...this.trip, progress };
          desk.changed();
        },
      );
      if (result === null) {
        leave();
        desk.say(translateText("cheat_panel.time.called_off"));
        return;
      }
      if (this.trip !== null) this.trip = { ...this.trip, landing: true };
      desk.changed();
      const time = renderClock(result.seconds);
      const landed = withRavages(result.snapshot, harm);
      await desk.restart(withChronicle(landed, story), {
        curtain: translateText("cheat_panel.curtain.jump", { time }),
        welcome: translateText(
          result.won ? "cheat_panel.time.won" : "cheat_panel.time.arrived",
          { time },
        ),
        paused: wasPaused,
        tab: "time",
      });
    } catch (err) {
      console.error("The jump ahead failed", err);
      leave();
      desk.say(translateText("cheat_panel.time.jump_failed"), "bad");
    }
  }

  cancel(): void {
    this.jump?.cancel();
  }

  stopHere(): void {
    this.jump?.stopHere();
  }

  // ----------------------------------------------------------- return points

  async load(): Promise<void> {
    try {
      this.kept = await cheatStore.markers();
    } catch (err) {
      console.warn("The return points could not be read", err);
      this.kept = [];
    }
    this.desk.changed();
  }

  /** Whether this version of the game can still go back there. */
  readable(marker: CheatMarker): boolean {
    return marker.commit === ClientEnv.gitCommit();
  }

  async mark(): Promise<void> {
    if (this.busy || this.refusal() !== null) return;
    const { desk } = this;
    const { game } = desk;
    this.working = true;
    desk.changed();
    try {
      const [snapshot, picture] = await Promise.all([
        desk.snapshot(),
        desk.place.view.takePicture(PICTURE_WIDTH),
      ]);
      const seconds = game.elapsedGameSeconds();
      await cheatStore.addMarker(
        {
          id: crypto.randomUUID(),
          name: "",
          createdAt: Date.now(),
          seconds,
          tick: game.ticks(),
          map: game.config().gameConfig().gameMap,
          commit: ClientEnv.gitCommit(),
          picture: picture?.toDataURL("image/jpeg", 0.8) ?? null,
          camera: desk.cameraNow(),
        },
        snapshot,
      );
      desk.say(
        translateText("cheat_panel.time.marked", {
          time: renderClock(seconds),
        }),
        "good",
      );
    } catch (err) {
      console.error("The return point could not be kept", err);
      desk.say(translateText("cheat_panel.time.mark_failed"), "bad");
    }
    this.working = false;
    await this.load();
  }

  async goBack(marker: CheatMarker): Promise<void> {
    if (this.busy) return;
    const snapshot = await cheatStore.markerGame(marker.id);
    if (snapshot === undefined) {
      this.desk.say(translateText("cheat_panel.restart_failed"), "bad");
      await this.load();
      return;
    }
    const time = renderClock(marker.seconds);
    await this.desk.restart(
      snapshot,
      {
        curtain: translateText("cheat_panel.curtain.back", { time }),
        welcome: translateText("cheat_panel.time.back", { time }),
        camera: marker.camera,
        tab: "time",
      },
      marker.picture,
    );
  }

  async rename(marker: CheatMarker, name: string): Promise<void> {
    await cheatStore.renameMarker(marker.id, name.trim().slice(0, 60));
    await this.load();
  }

  async remove(marker: CheatMarker): Promise<void> {
    await cheatStore.removeMarker(marker.id);
    await this.load();
  }

  // ------------------------------------------------------------- ready games

  async open(ready: ReadyGame): Promise<void> {
    if (this.busy) return;
    const { desk } = this;
    this.working = true;
    desk.changed();
    try {
      const response = await fetch(assetUrl(ready.file));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const snapshot = await unzipped(
        new Uint8Array(await response.arrayBuffer()),
      );
      await desk.restart(snapshot, {
        curtain: translateText("cheat_panel.curtain.ready"),
        welcome: translateText("cheat_panel.time.ready_open", {
          minute: ready.minute,
        }),
        camera: null,
        tab: "time",
        // Another game: it doesn't write over this one's automatic save.
        autosaveID: null,
      });
    } catch (err) {
      console.error("The ready game could not be opened", err);
      desk.say(translateText("cheat_panel.restart_failed"), "bad");
    }
    this.working = false;
    desk.changed();
  }
}
