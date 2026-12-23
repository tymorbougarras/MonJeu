import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { WONDERS } from "@sovnation/engine-lib/game/Wonders";
import type {
  EventBus,
  EventConstructor,
  GameEvent,
} from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import { playCue, preloadCue } from "../sound/CuePlayer";
import type { Ear, Heard, Source } from "../sound/Ear";
import { PlaySoundEffectEvent, type SoundEffect } from "../sound/Sounds";
import { onUiFx } from "../sovnation/fx/UiFx";
import {
  BattleNamedEvent,
  BattleRememberedEvent,
  FamousShipLostEvent,
  FrontPageOutEvent,
  ShipMarkEvent,
  ShipNamedEvent,
  ShowStoryEvent,
  WonderPaysEvent,
  WonderTakenEvent,
} from "../story/StoryEvents";
import { prefersReducedMotion } from "../utilities/ReducedMotion";
import type { GameView } from "../view";

/** Tiles a battle covers, and a ship with its name over it. */
const BATTLE = 40;
const SHIP = 10;
/** The player's own is news wherever they look, on its side of the map. */
const MINE: Source = { least: 0.9, always: 0.8 };
/** A battle of others is a line in the papers, a murmur close by. */
const OTHERS: Source = { others: true };

/** Seconds of the front page's sound before the sheet lies on the desk: all
 *  that is left to hear when it comes without its press. */
const SHEET_LANDS = 1.2;

/** What each wonder greets its new owner with, by number in WONDERS. */
const GREETINGS = WONDERS.map(
  ({ key }) => `wonder/${key}` as Extract<SoundEffect, `wonder/${string}`>,
);
/** Tiles a wonder covers, and what is heard of mine from anywhere. */
const WONDER = 12;
const MY_WONDER: Source = { least: 0.75, always: 0.55 };
/** Ticks between two of them: they don't sing over each other. */
const GREETING_EVERY = 22;

/**
 * The game that tells its own story (story/), heard as its names show on the
 * map: a battle that becomes a great one, a ship that earns a name, a wonder
 * of the world that changes hands or greets who has kept it, and once it is
 * over the newspaper that comes out.
 *
 * Only the player's ships: what the others' are called would say where they
 * are.
 */
export class StorySoundController implements Controller {
  private readonly off: (() => void)[] = [];
  private readonly greetings: { cue: SoundEffect; at: Heard }[] = [];
  private greetedAt = -Infinity;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly ear: Ear,
  ) {}

  init(): void {
    this.on(BattleNamedEvent, ({ battle, mine }) =>
      this.battle("state/battle-named", battle.x, battle.y, mine),
    );
    this.on(BattleRememberedEvent, ({ battle, mine }) =>
      this.battle("state/battle-remembered", battle.x, battle.y, mine),
    );
    this.on(ShipNamedEvent, ({ tile, mine }) => {
      if (mine) this.show("state/ship-named", tile, MINE);
    });
    this.on(ShipMarkEvent, ({ tile, mine }) => {
      if (mine) this.show("state/ship-mark", tile, { least: 0.5 });
    });
    this.on(FamousShipLostEvent, ({ tile, mine, byMe }) => {
      if (mine || byMe) this.show("state/ship-famous-lost", tile, MINE);
    });
    this.on(WonderTakenEvent, ({ tile, from, to }) => {
      const me = this.game.myPlayer()?.smallID();
      if (me === undefined || (to !== me && from !== me)) return;
      const cue = to === me ? "wonder/taken" : "wonder/lost";
      this.show(cue, tile, { size: WONDER, ...MY_WONDER });
    });
    this.on(WonderPaysEvent, (e) => this.greet(e));
    // The press starts on the very frame the page is drawn.
    this.on(ShowStoryEvent, ({ show }) => {
      if (show === "page") preloadCue("state/front-page");
    });
    this.on(FrontPageOutEvent, () =>
      this.emit(
        "state/front-page",
        prefersReducedMotion() ? { from: SHEET_LANDS } : {},
      ),
    );
    // The end screen is sealed, on the frame its seal is drawn.
    this.off.push(
      onUiFx((kind) => {
        if (kind === "end") playCue("ui/end");
      }),
    );
  }

  tick(): void {
    if (this.greetings.length === 0) return;
    const now = this.game.ticks();
    if (now - this.greetedAt < GREETING_EVERY) return;
    this.greetedAt = now;
    const { cue, at } = this.greetings.shift()!;
    this.emit(cue, at);
  }

  /** Mine wherever I look, the others' only close by. */
  private greet({ wonder, tile, owner }: WonderPaysEvent): void {
    const mine = owner === this.game.myPlayer()?.smallID();
    const at = this.ear.at(tile, {
      size: WONDER,
      ...(mine ? MY_WONDER : OTHERS),
    });
    if (at !== null) this.greetings.push({ cue: GREETINGS[wonder], at });
  }

  dispose(): void {
    for (const off of this.off) off();
    this.off.length = 0;
  }

  private on<T extends GameEvent>(
    type: EventConstructor<T>,
    told: (event: T) => void,
  ): void {
    this.eventBus.on(type, told);
    this.off.push(() => this.eventBus.off(type, told));
  }

  private battle(cue: SoundEffect, x: number, y: number, mine: boolean): void {
    const at = this.ear.atPoint(x, y, {
      size: BATTLE,
      ...(mine ? MINE : OTHERS),
    });
    if (at === null || this.game.isCatchingUp()) return;
    this.emit(cue, at);
  }

  private show(cue: SoundEffect, tile: TileRef, source: Source): void {
    const at = this.ear.at(tile, { size: SHIP, ...source });
    if (at !== null && !this.game.isCatchingUp()) this.emit(cue, at);
  }

  private emit(
    cue: SoundEffect,
    options: PlaySoundEffectEvent["options"],
  ): void {
    this.eventBus.emit(new PlaySoundEffectEvent(cue, options));
  }
}
