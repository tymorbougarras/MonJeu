/**
 * EffectsPass — everything that sparks, burns, sinks or shines on the map:
 * the director decides, the particles and the blasts draw. Two draw calls at
 * most, and none when nothing happens.
 */

import type {
  BonusEvent,
  DeadUnitFx,
  EliminationFx,
  PlayerState,
  UnitState,
  VictoryFx,
} from "../../types";
import {
  EffectsDirector,
  type EffectOutput,
  type EffectView,
} from "../effects/EffectsDirector";
import { FrontKnowledge } from "../effects/FrontKnowledge";
import type { Stretch } from "../effects/FrontLines";
import type { Crossing } from "../effects/iceMarch";
import type { Kitchen } from "../effects/recipes";
import type { Concern } from "../effects/warHeat";
import type { Shown } from "../influence/InfluenceBoard";
import type { Ground } from "../influence/levy";
import { effectPixel } from "../utils/EffectPixel";
import { GLContextLostError } from "../utils/GlUtils";
import type { ArmyTintState } from "./ArmyTint";
import { type Blast, BlastPass, type LiveBlast } from "./BlastPass";
import { type Particle, ParticlePass, Ramp } from "./ParticlePass";

/** How much of it a PC is asked for (the map's quality). */
export type EffectLevel = "full" | "light" | "least";

interface Allowance {
  particles: number;
  blasts: number;
  /** Soldiers on foot at once. */
  marchers: number;
  /** Share of the particles a recipe asks for. */
  density: number;
  /** Dust behind the waves. */
  detail: boolean;
}

const ALLOWED: Record<EffectLevel, Allowance> = {
  full: {
    particles: 6000,
    marchers: 2600,
    blasts: 220,
    density: 1,
    detail: true,
  },
  light: {
    particles: 2400,
    marchers: 1000,
    blasts: 90,
    density: 0.5,
    detail: true,
  },
  least: {
    particles: 700,
    marchers: 300,
    blasts: 48,
    density: 0.18,
    detail: false,
  },
};

/** What the effects need from the rest of the renderer. */
export interface EffectsHost {
  roadOf: EffectOutput["roadOf"];
  smokeOf: EffectOutput["smokeOf"];
  tickSeconds: EffectOutput["tickSeconds"];
  touching: EffectOutput["touching"];
  flash: EffectOutput["flash"];
  scorch: EffectOutput["scorch"];
  wreck: EffectOutput["wreck"];
  /** Something blew up, or is about to. */
  struck(blast: Blast): void;
  dayAt: EffectOutput["dayAt"];
  isUnpaid: EffectOutput["isUnpaid"];
  isLand: EffectOutput["isLand"];
  word: EffectOutput["word"];
  /** smallID of a tile's owner as the map shows it. */
  ownerAt(x: number, y: number): number;
}

export class EffectsPass {
  readonly director: EffectsDirector;
  private particles: ParticlePass | null = null;
  /** Soldiers walk for up to a quarter of a minute: among the sparks of a war
   *  they would be pushed out of the ring halfway. */
  private marchers: ParticlePass | null = null;
  private blasts: BlastPass | null = null;
  private allowed = ALLOWED.full;
  private readonly start = performance.now();
  private readonly known: FrontKnowledge;
  /** Seconds since the renderer started: small numbers, exact on the GPU. */
  private readonly now = () => (performance.now() - this.start) / 1000;

  constructor(
    gl: WebGL2RenderingContext,
    mapW: number,
    paletteData: Float32Array,
    host: EffectsHost,
  ) {
    this.known = new FrontKnowledge(host.ownerAt);
    // A driver that refuses a shader costs the effects, never the game.
    try {
      this.particles = new ParticlePass(gl, ALLOWED.full.particles, this.now);
      this.marchers = new ParticlePass(gl, ALLOWED.full.marchers, this.now);
      this.blasts = new BlastPass(gl, ALLOWED.full.blasts, this.now);
    } catch (e) {
      if (e instanceof GLContextLostError) throw e;
      console.error(e);
    }
    this.director = new EffectsDirector(
      {
        emit: (p) => this.emit(p),
        add: (b) => {
          this.blasts?.add(b);
          host.struck(b);
        },
        roadOf: host.roadOf,
        smokeOf: host.smokeOf,
        tickSeconds: host.tickSeconds,
        touching: host.touching,
        flash: host.flash,
        scorch: host.scorch,
        wreck: host.wreck,
        dayAt: host.dayAt,
        isUnpaid: host.isUnpaid,
        isLand: host.isLand,
        word: host.word,
        cancel: (tag) => this.blasts?.cancel(tag),
      },
      mapW,
      (id) => [
        paletteData[id * 4],
        paletteData[id * 4 + 1],
        paletteData[id * 4 + 2],
      ],
      this.known,
    );
  }

  setLevel(level: EffectLevel): void {
    this.allowed = ALLOWED[level];
    this.particles?.setLimit(this.allowed.particles);
    this.marchers?.setLimit(this.allowed.marchers);
    this.blasts?.setLimit(this.allowed.blasts);
    this.director.setAllowance(this.allowed.density);
  }

  private emit(p: Particle): void {
    const ring = p.ramp === Ramp.Soldier ? this.marchers : this.particles;
    ring?.emit(p);
  }

  setArmies(armies: ArmyTintState): void {
    this.known.armies = armies;
  }

  /** Who attacks whom, and with how many. */
  setPlayers(players: ReadonlyMap<number, PlayerState>): void {
    this.known.players = players;
  }

  /** What the countries are under. */
  setInfluences(list: readonly Shown[], ground: Ground): void {
    this.director.setInfluences(list, ground);
  }

  /** The player's small id, 0 when nobody plays. */
  setLocalPlayer(smallID: number): void {
    this.known.setPlayer(smallID);
  }

  /** Who attacks whom, as of the last tick. */
  get knowledge(): FrontKnowledge {
    return this.known;
  }

  /** What to draw with at (x, y), null when it wouldn't be seen. */
  brush(x: number, y: number, concern: Concern): Kitchen | null {
    return this.director.brush(x, y, concern);
  }

  /** One tile changed hands. */
  tileTaken(x: number, y: number, from: number, to: number): void {
    this.director.tileTaken(x, y, from, to);
  }

  tick(units: ReadonlyMap<number, UnitState>, gameTick: number): void {
    this.known.refresh();
    this.director.tick(units, gameTick);
  }

  applyDeadUnits(dead: readonly DeadUnitFx[]): void {
    this.director.deaths(dead);
  }

  /** The ice was broken there, `reach` tiles around (`by`: a unit's type). */
  iceBroken(by: string, tile: number, reach: number): void {
    this.director.iceBroken(by, tile, reach);
  }

  /** The ice has just given way under those who crossed it. */
  fallThroughIce(crossing: Crossing): void {
    this.director.fallThroughIce(crossing);
  }

  applyGold(events: readonly BonusEvent[]): void {
    this.director.gold(events);
  }

  applyGreatMoments(
    eliminations: readonly EliminationFx[],
    victories: readonly VictoryFx[],
  ): void {
    for (const e of eliminations) {
      this.director.countryFell(e.x, e.y, e.size, e.smallID);
    }
    for (const v of victories) this.director.celebrate(v.smallID);
  }

  /** What is watched while the map itself isn't drawn (the globe). */
  watch(view: EffectView, zoom: number): void {
    this.director.setView(view, zoom);
  }

  /** The fronts and the explosions under way, for the globe. */
  seenFromSpace(): {
    fronts: Iterable<Stretch>;
    blasts: readonly LiveBlast[];
    blastNow: number;
  } {
    return {
      fronts: this.director.stretches,
      blasts: this.blasts?.burning ?? [],
      blastNow: this.now(),
    };
  }

  /** What lies on the water, under the ships. */
  drawLow(cameraMatrix: Float32Array, zoom: number): void {
    this.blasts?.draw(cameraMatrix, zoom, this.allowed.detail, true);
  }

  /** `view`: what is on screen, tiles. `zoom`: screen pixels a tile. */
  draw(cameraMatrix: Float32Array, view: EffectView, zoom: number): void {
    this.director.setView(view, zoom);
    this.blasts?.draw(cameraMatrix, zoom, this.allowed.detail, false);
    this.marchers?.draw(cameraMatrix, effectPixel(zoom));
    this.particles?.draw(cameraMatrix, effectPixel(zoom));
  }

  dispose(): void {
    this.marchers?.dispose();
    this.particles?.dispose();
    this.blasts?.dispose();
  }
}
