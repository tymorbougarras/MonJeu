import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type GameUpdates,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type InfluenceUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type {
  InfluenceKind,
  InfluenceView,
} from "@sovnation/engine-api/game/Influences";
import {
  CYBER_WAVE_TICKS,
  MERCENARY_NOTICE_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import { coinsDue } from "../sound/Coins";
import { setBed } from "../sound/CuePlayer";
import type { Ear, Heard, Source } from "../sound/Ear";
import { PlaySoundEffectEvent, type SoundEffect } from "../sound/Sounds";
import { PauseGameIntentEvent } from "../Transport";
import type { GameView, PlayerView } from "../view";

/** What each one starts with. Mercenaries are heard as they land: the warning
 *  is an alarm for the one they are sent against (SoundEffectController). */
const BEGINS: Partial<Record<InfluenceKind, SoundEffect>> = {
  cyberattack: "influence/cyber-on",
  embargo: "influence/embargo-on",
  guerrilla: "influence/guerrilla-on",
  mobilization: "influence/mobilization-on",
  bounty: "influence/bounty-on",
};

/** How each one ends, its time up or cut short by someone. A bounty that is
 *  over is news for whoever earned it, and for nobody else. */
const ENDS: Partial<
  Record<InfluenceKind, { ended: SoundEffect; broken: SoundEffect | null }>
> = {
  cyberattack: {
    ended: "influence/cyber-over",
    broken: "influence/cyber-over",
  },
  embargo: {
    ended: "influence/embargo-over",
    broken: "influence/embargo-over",
  },
  guerrilla: {
    ended: "influence/guerrilla-won",
    broken: "influence/guerrilla-lost",
  },
  mobilization: {
    ended: "influence/mobilization-over",
    broken: "influence/mobilization-over",
  },
  mercenaries: { ended: "influence/mercenaries-leave", broken: null },
};

/** Ticks before its time is up that its end is already seen, and heard: the
 *  lights come back from the capital outward, the columns walk home. */
const ENDS_EARLY: Partial<Record<InfluenceKind, number>> = {
  cyberattack: CYBER_WAVE_TICKS,
  mobilization: 25,
};

/** Ticks after the warning when the first of the mercenaries are ashore
 *  (BOATS in render/gl/influence/convoy.ts). */
const ASHORE = Math.round(MERCENARY_NOTICE_TICKS * 0.84);

/** Ticks after a guerrilla starts before its rifles are what is left to hear:
 *  its first shots are in the sound it starts with. */
const RIFLES_AFTER = 40;

/** What concerns the player is heard wherever they look; what doesn't is a
 *  murmur, close by. */
const MINE: Source = { least: 0.8, always: 0.6 };
/** A price on a neighbour's head they could earn. */
const TOLD: Source = { least: 0.3, always: 0.25 };
const OTHERS: Source = { others: true };

/** Tiles each covers, as it is drawn. */
const SIZE: Record<InfluenceKind, number> = {
  mercenaries: 20,
  guerrilla: 26,
  embargo: 12,
  mobilization: 10,
  bounty: 16,
  cyberattack: 40,
};

/** The gold that taken land pays, a handful now and then (sound/Coins.ts). */
const COINS = 0.45;
/** Ticks before a price on another head is news again: rich countries put one
 *  after the other. */
const TOLD_EVERY = 900;

interface Known {
  kind: InfluenceKind;
  target: number;
  mine: boolean;
  since: number;
  until: number;
  tile: TileRef | null;
  /** Mercenaries: they have landed. */
  landed: boolean;
  /** Its end has been heard. */
  over: boolean;
  /** A bounty: the gold left on that head. */
  pot: number;
}

/**
 * What a country does to another in the shadows (hud/Influence.ts), as the
 * land hears it: it starts, it lasts, it ends. The same as what is drawn
 * (render/gl/influence/), at the same moments, and nothing that would tell
 * who paid.
 */
export class InfluenceSoundController implements Controller {
  private readonly known = new Map<number, Known>();
  private rifles = false;
  private toldAt = -Infinity;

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
    if (this.rifles) setBed("influence/guerrilla", 0);
    this.rifles = false;
  }

  tick(): void {
    const updates = this.game.updatesSinceLastTick();
    if (!updates) return;
    for (const u of updates[GameUpdateType.Influence] ?? []) {
      this.told(u, updates);
    }
    if (this.known.size === 0) return this.hush();
    const now = this.game.ticks();
    for (const [id, i] of this.known) {
      // A country that is gone takes with it what it was under.
      if (now > i.until + ASHORE) this.known.delete(id);
      else this.follow(id, i, now);
    }
    this.skirmish(now);
  }

  private told(u: InfluenceUpdate, updates: GameUpdates): void {
    if (u.event === "ended" || u.event === "broken") {
      const i = this.known.get(u.id);
      this.known.delete(u.id);
      if (i !== undefined && !i.over) this.ends(i, u.event);
      return;
    }
    const view = this.view(u.target, u.id);
    if (view === undefined) return;
    this.known.set(u.id, {
      kind: u.kind,
      target: u.target,
      mine: this.isMine(u.target, view),
      since: view.since,
      until: view.until,
      tile: view.tile,
      landed: this.game.ticks() - view.since > ASHORE,
      over: false,
      pot: view.pot,
    });
    const cue = BEGINS[u.kind];
    if (cue === undefined || u.event === "running") return;
    const i = this.known.get(u.id)!;
    this.play(cue, i, !i.mine && this.isTold(u, updates) ? TOLD : OTHERS);
  }

  /** What an influence does between its start and its end. */
  private follow(id: number, i: Known, now: number): void {
    if (i.kind === "mercenaries") {
      if (i.landed || now - i.since < ASHORE) return;
      i.landed = true;
      this.play("influence/mercenaries-land", i);
    } else if (i.kind === "bounty") {
      this.collect(id, i, now);
    } else {
      const early = ENDS_EARLY[i.kind];
      if (early === undefined || i.over || now < i.until - early) return;
      i.over = true;
      this.ends(i, "ended");
    }
  }

  private ends(i: Known, how: "ended" | "broken"): void {
    const cue = ENDS[i.kind]?.[how];
    if (cue) this.play(cue, i);
  }

  /** Gold comes out of the land of a wanted country as I take it. */
  private collect(id: number, i: Known, now: number): void {
    const left = this.view(i.target, id)?.pot;
    if (left === undefined || left === i.pot) return;
    const paid = left < i.pot;
    i.pot = left;
    if (!paid) return;
    const me = this.game.myPlayer();
    const hunts = me
      ?.outgoingAttacks()
      .some((a) => a.targetID === i.target && !a.retreating);
    if (hunts !== true || !coinsDue(now)) return;
    this.emit("state/gold", { gain: COINS, pan: 0 });
  }

  /** The rifles of the guerrillas in view, for as long as they hold out. */
  private skirmish(now: number): void {
    let level = 0;
    let pan = 0;
    for (const i of this.known.values()) {
      if (i.kind !== "guerrilla" || i.tile === null) continue;
      if (now < i.since + RIFLES_AFTER || now >= i.until) continue;
      const at = this.ear.at(i.tile, {
        size: SIZE.guerrilla,
        others: !i.mine,
      });
      if (at === null) continue;
      level += at.gain;
      pan += at.gain * at.pan;
    }
    if (level === 0 || this.game.isCatchingUp()) return this.hush();
    setBed("influence/guerrilla", Math.min(1, level), pan / level);
    this.rifles = true;
  }

  // -------------------------------------------------------------- helpers

  private view(target: number, id: number): InfluenceView | undefined {
    return this.country(target)
      ?.influence()
      ?.on.find((i) => i.id === id);
  }

  private country(id: number): PlayerView | null {
    const player = this.game.playerBySmallID(id);
    return player.isPlayer() ? (player as PlayerView) : null;
  }

  /** Done to me, for me, or paid by me: only my own screen knows that. */
  private isMine(target: number, { id, other }: InfluenceView): boolean {
    const me = this.game.myPlayer();
    if (me === null) return false;
    if (target === me.smallID() || other === me.smallID()) return true;
    return me.influence()?.own.some((i) => i.id === id) === true;
  }

  /** The news says so to me: they are at war with me, or next door. */
  private isTold(u: InfluenceUpdate, updates: GameUpdates): boolean {
    const me = this.game.myPlayer()?.smallID();
    const now = this.game.ticks();
    if (now - this.toldAt < TOLD_EVERY) return false;
    const told = (updates[GameUpdateType.DisplayEvent] ?? []).some(
      (d) =>
        d.playerID === me &&
        d.message === "events_display.bounty_posted" &&
        (d.focusPlayerID === undefined || d.focusPlayerID === u.target),
    );
    if (told) this.toldAt = now;
    return told;
  }

  private play(cue: SoundEffect, i: Known, told = OTHERS): void {
    const tile = this.placeOf(i);
    const source = { size: SIZE[i.kind], ...(i.mine ? MINE : told) };
    const at = tile === null ? null : this.ear.at(tile, source);
    if (at !== null) this.emit(cue, at);
  }

  /** Where it is heard from: where it is drawn, the nearest to the eye. */
  private placeOf(i: Known): TileRef | null {
    const country = this.country(i.target);
    if (i.kind === "embargo" || i.kind === "mobilization") {
      const type = i.kind === "embargo" ? UnitType.Port : UnitType.City;
      const near = country === null ? null : this.nearest(country, type);
      if (near !== null) return near;
    }
    if (i.tile !== null) return i.tile;
    const at = country?.nameLocation();
    if (at === undefined) return null;
    const [x, y] = [Math.round(at.x), Math.round(at.y)];
    return this.game.isValidCoord(x, y) ? this.game.ref(x, y) : null;
  }

  private nearest(country: PlayerView, type: UnitType): TileRef | null {
    const { left, top, right, bottom } = this.ear.view();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    let best: TileRef | null = null;
    let least = Infinity;
    for (const unit of country.units(type)) {
      const tile = unit.tile();
      const d = (this.game.x(tile) - x) ** 2 + (this.game.y(tile) - y) ** 2;
      if (d >= least) continue;
      least = d;
      best = tile;
    }
    return best;
  }

  private emit(cue: SoundEffect, at: Heard): void {
    // Joining late or coming back, the past goes by in a second: silently.
    if (this.game.isCatchingUp()) return;
    this.eventBus.emit(new PlaySoundEffectEvent(cue, at));
  }
}
