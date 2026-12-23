import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { AttackUpdate } from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import {
  COOLS,
  Grade,
  GRADE_FROM,
  gradeOf,
  greatArmy,
  warHeat,
  WARMS,
} from "../render/gl/effects/warHeat";
import { setBed } from "../sound/CuePlayer";
import { span, type Ear } from "../sound/Ear";
import {
  SetMusicMoodEvent,
  type BedName,
  type MusicMood,
} from "../sound/Sounds";
import { myLandNear } from "../TouchesMe";
import { PauseGameIntentEvent } from "../Transport";
import type { GameView, PlayerView } from "../view";

/** The fronts, from boots in the grass to a furnace: each grade of war has
 *  its bed, and the heat of the fighting melts one into the next. */
const BEDS: readonly BedName[] = [
  "war/front-advance",
  "war/front-skirmish",
  "war/front-battle",
  "war/front-furnace",
];
/**
 * The eye and the ear change grade at the same heat (GRADE_FROM in
 * warHeat.ts): there two beds are equally loud, and this far from it, in
 * heat, one speaks alone.
 */
const MELTS = 0.06;
const TURNS = [Grade.Skirmish, Grade.Battle, Grade.Furnace].map(
  (g) => GRADE_FROM[g],
);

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
/** Ticks between two looks at how large armies are in this world. */
const WEIGH_EVERY = 10;
/** Tiles in view changing hands in a tick that make a front fully heard. */
const FULL = 12;
/** Whoever attacks me may take ground from others too: only what they take
 *  this near my land, in tiles, is my front. */
const MY_FRONT = 6;

/** Heat from which the music turns to war, from which it turns back, and how
 *  long each has to last, in ticks: no change for a skirmish. */
const WAR_FROM = GRADE_FROM[Grade.Battle];
const WAR_AFTER = 150;
const CALM_UNDER = 0.2;
const CALM_AFTER = 600;

/** How the bed of each grade sounds at `heat`: equal power between two. */
export function frontMix(heat: number): readonly number[] {
  // How far past the start of each grade: 0 before, 1 well into it.
  const into = TURNS.map((from) =>
    Math.min(1, Math.max(0, (heat - from + MELTS) / (2 * MELTS))),
  );
  return BEDS.map((_, i) =>
    Math.sqrt((into[i - 1] ?? 1) * (1 - (into[i] ?? 0))),
  );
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

/** A country's troops, those under way included. */
function armyOf(p: PlayerView): number {
  return p.outgoingAttacks().reduce((sum, a) => sum + a.troops, p.troops());
}

/** What is under way from one country against another. */
function strikeOn(attacks: readonly AttackUpdate[]): number {
  return attacks.reduce((sum, a) => sum + a.troops, 0);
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
  /** A great army of the day (warHeat.ts), and when it was last weighed. */
  private great = 0;
  private weighed = -Infinity;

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
    for (const bed of BEDS) setBed(bed, 0);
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
    if (out.length > 0) heats.set(mine, 0);
    let war = 0;
    const foes = new Set([
      ...out.map((a) => a.targetID),
      ...into.map((a) => a.attackerID),
    ]);
    if (foes.size > 0) this.weighArmies();
    for (const id of foes) {
      const foe = this.country(id);
      if (foe === null) continue;
      const mineOnThem = strikeOn(out.filter((a) => a.targetID === id));
      const theirsOnMe = strikeOn(into.filter((a) => a.attackerID === id));
      const heat = this.heat(me, foe, mineOnThem, theirsOnMe);
      if (mineOnThem > 0) heats.set(mine, Math.max(heats.get(mine)!, heat));
      if (theirsOnMe > 0) heats.set(id, heat);
      war = Math.max(war, heat);
    }
    for (const [taker, side] of this.sides) {
      const heat = heats.get(taker);
      if (heat === undefined) {
        // Over: it dies away rather than stops.
        side.near *= 0.85;
        if (side.near < 0.01) this.sides.delete(taker);
      } else {
        const follows = heat > side.heat ? WARMS : COOLS;
        side.heat += (heat - side.heat) * follows;
      }
    }
    for (const [taker, heat] of heats) {
      if (!this.sides.has(taker)) {
        const pace = new Map<number, number>();
        this.sides.set(taker, {
          // As on the map: it starts with boots, and catches fire.
          heat: Math.min(heat, GRADE_FROM[Grade.Skirmish]),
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

  /** How fierce a war of mine is, whoever began it: what is seen of it. */
  private heat(
    me: PlayerView,
    foe: PlayerView,
    out: number,
    into: number,
  ): number {
    const { great } = this;
    const mine = armyOf(me);
    return Math.max(
      warHeat({ sent: out, answer: into, home: foe.troops(), great, mine }),
      warHeat({ sent: into, answer: out, home: me.troops(), great, mine }),
    );
  }

  private weighArmies(): void {
    const tick = this.game.ticks();
    if (tick - this.weighed < WEIGH_EVERY) return;
    this.weighed = tick;
    this.great = greatArmy(this.game.playerViews().map(armyOf));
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
    const mine = this.game.myPlayer()?.smallID();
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
      if (taker !== mine && !myLandNear(this.game, tiles[i], MY_FRONT, 3)) {
        continue;
      }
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
      const rush =
        gradeOf(side.heat) === Grade.Battle ? rushShare(side.pace) : 0;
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
    const levels = BEDS.map(() => 0);
    let rush = 0;
    let siege = 0;
    let pan = 0;
    let weight = 0;
    for (const side of this.sides.values()) {
      // A hard fight is louder than a walk, on top of its own sound.
      const loud = side.near * (0.55 + 0.45 * side.heat);
      // Nobody lays siege to a country that lets them walk in.
      const guns =
        side.siege * Math.min(1, side.heat / GRADE_FROM[Grade.Skirmish]);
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
    BEDS.forEach((bed, i) => setBed(bed, levels[i], at));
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
