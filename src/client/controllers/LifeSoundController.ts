import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Controller } from "../Controller";
import type { HereView } from "../hud/here/Look";
import { earthAt } from "../render/gl/places/Styles";
import { playCue } from "../sound/CuePlayer";
import { span, type Ear } from "../sound/Ear";
import { voiceAt, whistleAt } from "../sound/Life";
import type { SoundEffect } from "../sound/Sounds";
import type { GameView } from "../view";

/** Zoom (pixels a tile) between which small things come within earshot: herds
 *  are drawn from about there on (places/Beasts.ts). */
const NEAR = { from: 5, to: 12 };
const LEAST = 0.45;
/** Milliseconds between two looks, and points looked at each time. */
const EVERY_MS = 400;
const LOOKS = 5;
/** The part of the screen round its middle where they are taken. */
const MIDDLE = 0.6;
/** Milliseconds of quiet after a voice: a small thing says a word, it doesn't
 *  chatter. The same one waits longer still. */
const REST_MS = { least: 2600, most: 6000 };
const SAME_MS = 11_000;
/** A wonder sings its phrase quietly, and seldom. */
const WONDER_MS = 60_000;
const WONDER = 0.5;
/** A train calls as it goes by, or a crossing rings for it: this share of the
 *  screen away, once in a while. */
const RAILS = 0.15;
const TRAIN_MS = 16_000;
const CROSSING = 0.35;
/** Never all the way to one ear. */
const WIDEST = 0.6;

/**
 * What lives on the map, for whoever leans right over it: a cow in its meadow,
 * a whale that breathes, a hull that creaks under the water, a cock behind the
 * houses, ravens over an old trench. One at a time, softly, far under all that
 * matters; nothing from higher up.
 *
 * It looks at a few points a second round the middle of the screen, as the
 * corner card does under the cursor.
 */
export class LifeSoundController implements Controller {
  private clock: ReturnType<typeof setInterval> | null = null;
  private quietUntil = 0;
  private trainAt = -Infinity;
  private readonly last = new Map<SoundEffect, number>();

  constructor(
    private readonly game: GameView,
    private readonly ear: Ear,
    private readonly view: HereView,
    private readonly isDark: () => boolean = () => false,
    private readonly dice: () => number = Math.random,
  ) {}

  init(): void {
    this.clock = setInterval(() => this.look(), EVERY_MS);
  }

  dispose(): void {
    if (this.clock !== null) clearInterval(this.clock);
    this.clock = null;
  }

  private look(): void {
    const near = span(this.ear.scale(), NEAR.from, NEAR.to);
    const now = performance.now();
    if (!(near > 0) || now < this.quietUntil) return;
    if (this.ear.space() !== null || this.game.isPaused()) return;
    const { left, top, right, bottom } = this.ear.view();
    if (now - this.trainAt >= TRAIN_MS) {
      const x = Math.floor((left + right) / 2);
      const y = Math.floor((top + bottom) / 2);
      if (this.train(x, y, (right - left) * RAILS, near)) {
        this.trainAt = now;
        this.rest(now);
        return;
      }
    }
    const dark = this.isDark();
    for (let i = 0; i < LOOKS; i++) {
      const u = (this.dice() * 2 - 1) * MIDDLE;
      const v = (this.dice() * 2 - 1) * MIDDLE;
      const x = left + ((u + 1) / 2) * (right - left);
      const y = top + ((v + 1) / 2) * (bottom - top);
      if (!this.game.isValidCoord(Math.floor(x), Math.floor(y))) continue;
      const cue = voiceAt(this.view, x, y, dark);
      if (cue === null) continue;
      const wonder = cue.startsWith("wonder/");
      const rest = wonder ? WONDER_MS : SAME_MS;
      if (now - (this.last.get(cue) ?? -Infinity) < rest) continue;
      this.last.set(cue, now);
      this.rest(now);
      const gain = (LEAST + (1 - LEAST) * near) * (wonder ? WONDER : 1);
      playCue(cue, { gain, pan: u * WIDEST });
      return;
    }
  }

  private rest(now: number): void {
    const { least, most } = REST_MS;
    this.quietUntil = now + least + this.dice() * (most - least);
  }

  /** Whether a train goes by there, and is heard. */
  private train(x: number, y: number, reach: number, near: number): boolean {
    const { game } = this;
    if (!game.isValidCoord(x, y)) return false;
    const here: TileRef = game.ref(x, y);
    const trains = game.nearbyUnits(here, reach, UnitType.Train);
    if (trains.length === 0) return false;
    const [lat, lon] = earthAt(x, y, game.width(), game.height());
    const rings = this.dice() < CROSSING;
    const away = game.x(trains[0].unit.tile()) - x;
    playCue(rings ? "life/crossing" : whistleAt(lat, lon), {
      gain: LEAST + (1 - LEAST) * near,
      pan: (away / reach) * WIDEST * 0.5,
    });
    return true;
  }
}
