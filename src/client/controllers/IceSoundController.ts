import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type IceBrokenUpdate,
  type IceCrossingUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import { iceOpens } from "../render/gl/effects/EffectsDirector";
import { setBed } from "../sound/CuePlayer";
import type { Ear, Source } from "../sound/Ear";
import { PlaySoundEffectEvent, type SoundEffect } from "../sound/Sounds";
import { myShipNear, touchesMe } from "../TouchesMe";
import { PauseGameIntentEvent } from "../Transport";
import type { GameView } from "../view";

const TICKS_A_SECOND = 10;

/** Bombs under which a whole sheet goes; the others make a hole in it. */
const GREAT: ReadonlySet<UnitType> = new Set([
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
]);
/** Tiles of the map in a cell of the ice, along each side. */
const CELL = 2;
/** Ticks between two holes, and between two blows of a warship's bow, that
 *  are heard. */
const HOLE_EVERY = 3;
const BOW_EVERY = 5;
/** A ship in the ice, tiles. */
const HULL = 8;
/** Ticks a carrier is still heard in the ice after the last of it broke. */
const GRINDS_ON = 8;

/**
 * The ice of the seas: under the bombs, at the bow of the ships that open it,
 * and when it gives way under an army. The player's is heard where it is
 * seen, and an army of theirs that is lost wherever they look; the others' is
 * a murmur (sound/Ear.ts).
 */
export class IceSoundController implements Controller {
  /** Sheets about to go: the ice opens as the fire reaches it. */
  private coming: {
    at: number;
    cue: SoundEffect;
    tile: TileRef;
    size: number;
  }[] = [];
  private carrier: { tile: TileRef; tick: number } | null = null;
  private grinds = false;
  private readonly last = new Map<string, number>();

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
    if (this.grinds) setBed("ice/opened", 0);
    this.grinds = false;
  }

  tick(): void {
    const updates = this.game.updatesSinceLastTick();
    if (!updates) return;
    for (const u of updates[GameUpdateType.IceBroken] ?? []) this.broken(u);
    for (const u of updates[GameUpdateType.IceCrossing] ?? []) {
      if (u.broke) this.gaveWay(u);
    }
    this.open();
    this.grind();
  }

  private broken({ by, tile, cells }: IceBrokenUpdate): void {
    // Told once of all that was broken before: nothing breaks now.
    if (by === null) return;
    if (by === UnitType.AircraftCarrier) {
      this.carrier = { tile, tick: this.game.ticks() };
    } else if (by === UnitType.Warship) {
      const others = !myShipNear(this.game, tile, HULL);
      this.heard("ice/step", tile, { size: HULL, others }, BOW_EVERY);
    } else {
      this.coming.push({
        at: this.game.ticks() + Math.round(iceOpens(by).quiet * TICKS_A_SECOND),
        cue: GREAT.has(by) ? "ice/shatter" : "ice/hole",
        tile,
        size: CELL * Math.sqrt(cells.length),
      });
    }
  }

  /** The bombs whose fire has reached the ice. */
  private open(): void {
    if (this.coming.length === 0) return;
    const now = this.game.ticks();
    const due = this.coming.filter((c) => c.at <= now);
    this.coming = this.coming.filter((c) => c.at > now);
    for (const { cue, tile, size } of due) {
      const others = !touchesMe(this.game, tile, size + HULL);
      this.heard(cue, tile, { size, others }, HOLE_EVERY);
    }
  }

  private gaveWay({ owner, from, to }: IceCrossingUpdate): void {
    const { game } = this;
    const middle = game.ref(
      (game.x(from) + game.x(to)) >> 1,
      (game.y(from) + game.y(to)) >> 1,
    );
    const mine = owner === game.myPlayer()?.smallID();
    this.heard("ice/gives-way", middle, {
      size: 12,
      ...(mine ? { least: 0.8, always: 0.6 } : { others: true }),
    });
  }

  private grind(): void {
    const { carrier } = this;
    if (carrier === null) return;
    if (this.game.ticks() - carrier.tick > GRINDS_ON) {
      this.carrier = null;
      return this.hush();
    }
    const others = !myShipNear(this.game, carrier.tile, HULL);
    const at = this.ear.at(carrier.tile, { size: HULL, others });
    if (at === null || this.game.isCatchingUp()) return this.hush();
    setBed("ice/opened", at.gain, at.pan);
    this.grinds = true;
  }

  private heard(
    cue: SoundEffect,
    tile: TileRef,
    source: Source,
    every = 0,
  ): void {
    if (this.game.isCatchingUp()) return;
    const at = this.ear.at(tile, source);
    const now = this.game.ticks();
    // What happens between others takes no turn of the player's.
    const turn = source.others === true ? `${cue} (others)` : cue;
    if (at === null || now - (this.last.get(turn) ?? -Infinity) < every) return;
    this.last.set(turn, now);
    this.eventBus.emit(new PlaySoundEffectEvent(cue, at));
  }
}
