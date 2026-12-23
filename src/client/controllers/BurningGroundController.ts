import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { setBed } from "../sound/CuePlayer";
import type { Ear } from "../sound/Ear";
import { touchesMe, worldEventTouchesMe } from "../TouchesMe";
import { PauseGameIntentEvent } from "../Transport";
import type { GameView } from "../view";

/** The ground glows this long after a bomb, in ticks: one step of 255 a tick
 *  (heatDecayPerTick in render-settings.json). */
const GLOWS = 255;
/** The blast has the floor first. */
const AFTER = 25;

/** How much of a fire each bomb leaves; a MIRV's warheads add up. */
const FIRE: Partial<Record<UnitType, number>> = {
  [UnitType.AtomBomb]: 0.8,
  [UnitType.HydrogenBomb]: 1,
  [UnitType.MIRVWarhead]: 0.35,
};

/** Bombs that fall this close to a fire feed it, in tiles. */
const SAME_FIRE = 40;

/** Tiles of burnt ground it takes to fill the ear. */
const BURNT = 25;

/** A forest that burns: its level, and the ticks it takes to be all alight. */
const FOREST = 0.7;
const FOREST_CATCHES = 80;

interface Fire {
  tile: TileRef;
  size: number;
  since: number;
}

/** The land that goes on burning, where a bomb fell or a forest caught fire,
 *  for whoever stays and looks: a crackle under everything else, for as long
 *  as it glows. That of others is a murmur (sound/Ear.ts). */
export class BurningGroundController implements Controller {
  private fires: Fire[] = [];
  private lit = false;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly ear: Ear,
  ) {}

  init(): void {
    this.eventBus.on(PauseGameIntentEvent, this.onPause);
  }

  dispose(): void {
    this.eventBus.off(PauseGameIntentEvent, this.onPause);
    this.hush();
  }

  private onPause = (e: PauseGameIntentEvent): void => {
    if (e.paused) this.hush();
  };

  private hush(): void {
    if (this.lit) setBed("war/burning", 0);
    this.lit = false;
  }

  tick(): void {
    const now = this.game.ticks();
    for (const u of this.game.updatesSinceLastTick()?.[GameUpdateType.Unit] ??
      []) {
      const size = FIRE[u.unitType];
      if (size === undefined || u.isActive || !u.reachedTarget) continue;
      if (!this.game.isWater(u.pos)) this.light(u.pos, size, now);
    }
    const forests = this.game.worldEvents
      .all()
      .filter((e) => e.kind === WorldEventKind.ForestFire && e.startAt < now);
    if (this.fires.length === 0 && forests.length === 0) return this.hush();
    this.fires = this.fires.filter((f) => now - f.since < AFTER + GLOWS);
    let level = 0;
    let pan = 0;
    for (const e of forests) {
      const others = !worldEventTouchesMe(this.game, e);
      const at = this.ear.at(e.tile, { size: e.radius, others });
      if (at === null) continue;
      const caught = Math.min(1, (now - e.startAt) / FOREST_CATCHES);
      const loud = FOREST * caught * at.gain;
      pan += loud * at.pan;
      level += loud;
    }
    for (const f of this.fires) {
      const age = now - f.since;
      const heat = Math.min(1, age / AFTER) * (1 - age / (AFTER + GLOWS));
      const others = !touchesMe(this.game, f.tile, BURNT);
      const at = this.ear.at(f.tile, { size: BURNT, others });
      if (at === null) continue;
      const loud = f.size * heat * at.gain;
      pan += loud * at.pan;
      level += loud;
    }
    if (level < 0.02 || this.game.isCatchingUp()) {
      this.hush();
      return;
    }
    setBed("war/burning", Math.min(1, level), pan / level);
    this.lit = true;
  }

  private light(tile: TileRef, size: number, now: number): void {
    const near = this.fires.find(
      (f) => this.game.euclideanDistSquared(f.tile, tile) < SAME_FIRE ** 2,
    );
    if (near === undefined) {
      this.fires.push({ tile, size, since: now });
      return;
    }
    // Fed, it doesn't start again from nothing.
    near.size = Math.min(1, near.size + size);
    near.since = Math.max(near.since, now - AFTER);
  }
}
