import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { AttackUpdate } from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { setBed } from "../sound/CuePlayer";
import { span, type Ear } from "../sound/Ear";
import {
  SetMusicMoodEvent,
  type BedName,
  type MusicMood,
} from "../sound/Sounds";
import { PauseGameIntentEvent } from "../Transport";
import type { GameView, PlayerView } from "../view";

/**
 * The fronts, from boots in the grass to a furnace: each step has its bed,
 * and the heat of the fighting melts one into the next. `at` is the heat
 * where a bed speaks alone.
 */
const STEPS: readonly { bed: BedName; at: number }[] = [
  { bed: "war/front-advance", at: 0.08 },
  { bed: "war/front-skirmish", at: 0.35 },
  { bed: "war/front-battle", at: 0.65 },
  { bed: "war/front-furnace", at: 0.95 },
];

/**
 * Two fronts are a kind, not a heat, by the same signs as they are drawn
 * (render/gl/effects/FrontLines.ts). A line that gives way: a square of 8 by
 * 8 counts the tiles taken in it, forgets some each tick, and is drawn as a
 * rush over 9. And a siege: something that fires back this near the line, in
 * tiles.
 */
const SQUARE = 8;
const FORGETS = 0.86;
const RUSH = { from: 8, to: 12 };
const RUSH_HEAT = { from: 0.16, to: 0.72 };
const FORTS: readonly UnitType[] = [
  UnitType.DefensePost,
  UnitType.CoastalBattery,
];
const FORT_RANGE = 16;
/** Ticks between two looks for a fort. */
const LOOK_EVERY = 10;
/** What is left of the battle behind the big guns of a siege. */
const BEHIND_GUNS = 0.6;

/** Tiles looked at in a tick at most: enough to know where a front is. */
const LOOKS = 160;
/** What a front keeps from one tick to the next with nothing taken. */
const LINGERS = 0.94;
/** How fast the ear follows a front, a tick. */
const FOLLOWS = 0.25;
/** Tiles in view changing hands in a tick that make a front fully heard. */
const FULL = 12;

/** Heat from which the music turns to war, from which it turns back, and how
 *  long each has to last, in ticks: no change for a skirmish. */
const WAR_FROM = 0.45;
const WAR_AFTER = 150;
const CALM_UNDER = 0.2;
const CALM_AFTER = 600;

/** How the bed of each step sounds at `heat`: equal power between two. */
export function frontMix(heat: number): readonly number[] {
  const last = STEPS.length - 1;
  if (heat <= STEPS[0].at) return STEPS.map((_, i) => (i === 0 ? 1 : 0));
  if (heat >= STEPS[last].at) return STEPS.map((_, i) => (i === last ? 1 : 0));
  const next = STEPS.findIndex((s) => heat < s.at);
  const t = (heat - STEPS[next - 1].at) / (STEPS[next].at - STEPS[next - 1].at);
  return STEPS.map((_, i) =>
    i === next ? Math.sqrt(t) : i === next - 1 ? Math.sqrt(1 - t) : 0,
  );
}

/**
 * How hard an attack is fought, 0–1: what the attacker throws in, against
 * what stands in the way. An army walking into an empty country is a walk,
 * whatever its size.
 */
export function attackHeat(
  sent: number,
  attackerLeft: number,
  defenders: number,
  answered: boolean,
): number {
  if (sent <= 0) return 0;
  const effort = Math.sqrt(sent / (sent + Math.max(0, attackerLeft)));
  const resistance = Math.min(1, defenders / (sent * 1.5));
  const heat = effort * (0.2 + 0.8 * resistance) + (answered ? 0.2 : 0);
  return Math.min(1, heat * 1.1);
}

interface Side {
  heat: number;
  /** 0–1: how much of it is a line that gives way, and a siege. */
  rush: number;
  siege: number;
  /** Tiles it has just taken, by square. */
  pace: Map<number, number>;
  /** How much of it is heard, and on which side, smoothed. */
  near: number;
  pan: number;
}

function isRush(heat: number): boolean {
  return heat > RUSH_HEAT.from && heat < RUSH_HEAT.to;
}

/** Ground taken in a tick by one side, within earshot. */
interface Taken {
  sum: number;
  pan: number;
  best: number;
  /** The nearest of it. */
  where: TileRef;
}

/** How much of the ground taken is taken at a run. */
function rushShare(pace: Map<number, number>): number {
  let all = 0;
  let run = 0;
  for (const n of pace.values()) {
    all += n;
    run += n * span(n, RUSH.from, RUSH.to);
  }
  return all > 0 ? run / all : 0;
}

/**
 * Hears my wars where the ground changes hands (the tiles taken this tick,
 * which the view already has), and turns the music with them.
 */
export class FrontSoundController implements Controller {
  /** By who takes ground: me, and whoever attacks me. */
  private readonly sides = new Map<number, Side>();
  private mood: MusicMood = "calm";
  private hotTicks = 0;
  private coldTicks = 0;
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

  /** Nothing moves while the game is paused, so nothing is heard moving. */
  private onPause = (e: PauseGameIntentEvent): void => {
    if (e.paused) this.hush();
  };

  private hush(): void {
    for (const { bed } of STEPS) setBed(bed, 0);
    setBed("war/front-breakthrough", 0);
    setBed("war/front-siege", 0);
    this.lit = false;
  }

  tick(): void {
    const me = this.game.myPlayer();
    if (me === null || !me.isAlive() || this.game.isCatchingUp()) {
      this.sides.clear();
      if (this.lit) this.hush();
      return;
    }
    const war = this.weigh(me);
    this.turnMusic(war);
    if (this.sides.size === 0) {
      if (this.lit) this.hush();
      return;
    }
    this.listen();
    this.sound();
  }

  /** Who takes ground, and how hard. Returns the heat of the hardest war. */
  private weigh(me: PlayerView): number {
    const mine = me.smallID();
    const out = me.outgoingAttacks().filter((a) => !a.retreating);
    const into = me.incomingAttacks().filter((a) => !a.retreating);
    const heats = new Map<number, number>();
    let war = 0;
    const add = (taker: number, heat: number) =>
      heats.set(taker, Math.max(heats.get(taker) ?? 0, heat));
    for (const a of out) {
      const foe = this.country(a.targetID);
      const heat =
        foe === null
          ? 0
          : this.heat(
              a,
              me,
              foe,
              into.some((b) => b.attackerID === a.targetID),
            );
      add(mine, heat);
      war = Math.max(war, heat);
    }
    for (const a of into) {
      const foe = this.country(a.attackerID);
      if (foe === null) continue;
      const heat = this.heat(
        a,
        foe,
        me,
        out.some((b) => b.targetID === a.attackerID),
      );
      add(a.attackerID, heat);
      war = Math.max(war, heat);
    }
    for (const [taker, side] of this.sides) {
      const heat = heats.get(taker);
      if (heat === undefined) {
        // Over: it dies away rather than stops.
        side.near *= 0.85;
        if (side.near < 0.01) this.sides.delete(taker);
      } else side.heat += (heat - side.heat) * FOLLOWS;
    }
    for (const [taker, heat] of heats) {
      if (!this.sides.has(taker)) {
        const pace = new Map<number, number>();
        this.sides.set(taker, {
          heat,
          rush: 0,
          siege: 0,
          pace,
          near: 0,
          pan: 0,
        });
      }
    }
    return war;
  }

  private heat(
    a: AttackUpdate,
    attacker: PlayerView,
    defender: PlayerView,
    answered: boolean,
  ): number {
    return attackHeat(a.troops, attacker.troops(), defender.troops(), answered);
  }

  private country(smallID: number): PlayerView | null {
    if (!smallID) return null;
    const p = this.game.playerBySmallID(smallID);
    return p.isPlayer() ? (p as PlayerView) : null;
  }

  /** Where ground was taken this tick, for whoever leans over the map. */
  private listen(): void {
    const tiles = this.game.recentlyUpdatedTiles();
    const step = Math.max(1, Math.ceil(tiles.length / LOOKS));
    const heard = new Map<number, Taken>();
    for (const { pace } of this.sides.values()) {
      for (const [square, n] of pace) {
        if (n < 0.5) pace.delete(square);
        else pace.set(square, n * FORGETS);
      }
    }
    for (let i = 0; i < tiles.length; i += step) {
      const taker = this.game.ownerID(tiles[i]);
      const side = this.sides.get(taker);
      if (side === undefined) continue;
      const at = this.ear.at(tiles[i], { size: SQUARE });
      if (at === null) continue;
      let h = heard.get(taker);
      if (h === undefined) {
        h = { sum: 0, pan: 0, best: 0, where: tiles[i] };
        heard.set(taker, h);
      }
      h.sum += at.gain;
      h.pan += at.gain * at.pan;
      if (at.gain > h.best) {
        h.best = at.gain;
        h.where = tiles[i];
      }
      const square = this.square(tiles[i]);
      side.pace.set(square, (side.pace.get(square) ?? 0) + step);
    }
    const look = this.game.ticks() % LOOK_EVERY === 0;
    for (const [taker, side] of this.sides) {
      const rush = isRush(side.heat) ? rushShare(side.pace) : 0;
      side.rush += (rush - side.rush) * FOLLOWS;
      const h = heard.get(taker);
      if (h === undefined) {
        side.near *= LINGERS;
        continue;
      }
      if (look)
        side.siege +=
          ((this.isWalled(h.where, taker) ? 1 : 0) - side.siege) * 0.5;
      const many = Math.min(1, (h.sum * step) / FULL);
      const near = h.best * (0.5 + 0.5 * Math.sqrt(many));
      side.near = Math.max(
        side.near * LINGERS,
        side.near + (near - side.near) * FOLLOWS,
      );
      side.pan += (h.pan / h.sum - side.pan) * FOLLOWS;
    }
  }

  private square(tile: TileRef): number {
    const x = Math.floor(this.game.x(tile) / SQUARE);
    return Math.floor(this.game.y(tile) / SQUARE) * this.game.width() + x;
  }

  /** Whether somebody else's guns are near where `taker` takes ground. */
  private isWalled(tile: TileRef, taker: number): boolean {
    return this.game
      .nearbyUnits(tile, FORT_RANGE, FORTS)
      .some(
        ({ unit }) =>
          !unit.isUnderConstruction() && unit.owner().smallID() !== taker,
      );
  }

  private sound(): void {
    const levels = STEPS.map(() => 0);
    let rush = 0;
    let siege = 0;
    let pan = 0;
    let weight = 0;
    for (const side of this.sides.values()) {
      // A hard fight is louder than a walk, on top of its own sound.
      const loud = side.near * (0.55 + 0.45 * side.heat);
      // Nobody lays siege to a country that lets them walk in.
      const guns = side.siege * Math.min(1, side.heat / RUSH_HEAT.from);
      const run = side.rush * (1 - guns);
      const rest = Math.sqrt((1 - run) * (1 - guns * (1 - BEHIND_GUNS ** 2)));
      frontMix(side.heat).forEach((m, i) => {
        levels[i] = Math.max(levels[i], m * loud * rest);
      });
      rush = Math.max(rush, loud * Math.sqrt(run));
      siege = Math.max(siege, loud * Math.sqrt(guns));
      pan += side.pan * loud;
      weight += loud;
    }
    const at = weight > 0 ? pan / weight : 0;
    STEPS.forEach(({ bed }, i) => setBed(bed, levels[i], at));
    setBed("war/front-breakthrough", rush, at);
    setBed("war/front-siege", siege, at);
    this.lit = true;
  }

  private turnMusic(heat: number): void {
    this.hotTicks = heat >= WAR_FROM ? this.hotTicks + 1 : 0;
    this.coldTicks = heat < CALM_UNDER ? this.coldTicks + 1 : 0;
    const mood =
      this.hotTicks >= WAR_AFTER
        ? "war"
        : this.coldTicks >= CALM_AFTER
          ? "calm"
          : this.mood;
    if (mood === this.mood) return;
    this.mood = mood;
    this.eventBus.emit(new SetMusicMoodEvent(mood));
  }
}
