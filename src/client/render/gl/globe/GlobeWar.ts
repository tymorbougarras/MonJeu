/**
 * GlobeWar — the war as space sees it: missiles in arcs of light, the map's
 * own explosions standing on the ball, the fires of the fronts, and the
 * satellites of the control room.
 */

import type { UnitState } from "../../types";
import { FrontKind, type Stretch } from "../effects/FrontLines";
import { withRamps } from "../effects/ramp";
import { BlastKind, type LiveBlast } from "../passes/BlastPass";
import blastFragSrc from "../shaders/blast/blast.frag.glsl?raw";
import { effectPixel } from "../utils/EffectPixel";
import { GlobeFlights, MOST_FLIGHTS } from "./GlobeFlights";
import { GlobeProgram, Instances, type Uniforms } from "./GlobeProgram";
import { GLOBE_SHADERS } from "./GlobeShaders";
import { onBall, sheetAngles } from "./GlobeShape";

const FLIGHT_POINTS = 190;
const FRONT_POINTS = 9;
const SATELLITE_POINTS = 95;
const MOST_FRONTS = 420;
const MOST_BLASTS = 90;
/** A fight cooler than this isn't seen from space. */
const LEAST_HEAT = 0.12;
/** How far a square of front spreads, tiles. */
const FRONT_TILES = 16;
/** The least and the most a missile rises, radii. */
const RISE = { least: 0.05, byWay: 0.2, most: 0.46 };
/** Bombs look this many screen pixels larger than they are. */
const BOMB_PIXELS = 7;

/** What is shown from up there, what stands drawn last. */
const SHOWN = new Map<BlastKind, number>([
  [BlastKind.Ground, 0],
  [BlastKind.Nova, 1],
  [BlastKind.Burst, 2],
  [BlastKind.Dome, 3],
  [BlastKind.Cloud, 3],
  [BlastKind.Lance, 3],
]);
/** Smaller ones are too small to be seen, tiles. */
const LEAST_BLAST = 9;

/** Its orbit's pole, how far, where it starts, how fast (rad/s). */
const SATELLITES = [
  [0.35, 0.9, 0.25, 1.17, 0.4, 0.16],
  [-0.62, 0.72, 0.3, 1.24, 2.7, -0.12],
  [0.9, 0.35, -0.2, 1.33, 4.4, 0.09],
] as const;

export interface GlobeWarSource {
  fronts: Iterable<Stretch>;
  blasts: readonly LiveBlast[];
  /** The clock the blasts were born by, seconds. */
  blastNow: number;
}

export class GlobeWar {
  readonly flights: GlobeFlights;
  private readonly points: GlobeProgram;
  private readonly blast: GlobeProgram;
  private readonly arcs: Instances;
  private readonly fires: Instances;
  private readonly satellites: Instances;
  private readonly blasts: Instances;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
  ) {
    this.flights = new GlobeFlights(mapW);
    this.points = new GlobeProgram(
      gl,
      GLOBE_SHADERS.warVert,
      GLOBE_SHADERS.war,
      "war",
    );
    this.blast = new GlobeProgram(
      gl,
      GLOBE_SHADERS.blastVert,
      withRamps(blastFragSrc),
      "blast",
    );
    this.arcs = new Instances(gl, MOST_FLIGHTS, 12);
    this.fires = new Instances(gl, MOST_FRONTS, 12);
    this.satellites = new Instances(gl, SATELLITES.length, 12);
    for (const [x, y, z, far, start, speed] of SATELLITES) {
      this.satellites.push(x, y, z, far, start, speed, 0, 0, 0, 0, 0, 0);
    }
    this.satellites.upload();
    this.blasts = new Instances(
      gl,
      MOST_BLASTS,
      12,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
    );
  }

  tick(units: ReadonlyMap<number, UnitState>, now: number): void {
    this.flights.tick(units, now);
  }

  private at(x: number, y: number): { lon: number; lat: number } {
    return sheetAngles(x / this.mapW, y / this.mapH, 1);
  }

  /**
   * `perTile`: CSS pixels a tile measures at the front of the ball. `pixel`:
   * canvas pixels of one drawn pixel. `now`: seconds.
   */
  draw(
    from: GlobeWarSource,
    sheet: Uniforms,
    look: { style: number; shown: number; perTile: number; pixel: number },
    now: number,
  ): void {
    if (look.shown <= 0) return;
    const gl = this.gl;
    const common = {
      uTime: now % 3600,
      uPixel: look.pixel,
      uShown: look.shown,
      uStyle: look.style,
    };

    this.fires.clear();
    for (const s of from.fronts) {
      if (s.heat < LEAST_HEAT || s.kind === FrontKind.Advance) continue;
      const { lon, lat } = this.at(s.x + 0.5, s.y + 0.5);
      const spread = (FRONT_TILES * 2 * Math.PI) / this.mapW;
      const seed = (s.key % 977) / 977;
      if (
        !this.fires.push(lon, lat, s.heat, seed, spread, 0, 0, 0, 0, 0, 0, 0)
      ) {
        break;
      }
    }
    if (this.fires.count > 0) {
      this.fires.upload();
      this.points.use(sheet, common, { uWhat: 1, uCount: FRONT_POINTS });
      this.fires.draw(gl.POINTS, FRONT_POINTS);
    }

    this.explosions(from, sheet, look);

    this.arcs.clear();
    for (const f of this.flights.shown()) {
      const a = this.at(f.fromX, f.fromY);
      const b = this.at(f.toX, f.toY);
      const A = onBall(a.lon, a.lat);
      const B = onBall(b.lon, b.lat);
      const way = Math.acos(
        Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])),
      );
      const rise = Math.min(RISE.most, RISE.least + RISE.byWay * way);
      this.arcs.push(
        ...A,
        GlobeFlights.progress(f, now),
        ...B,
        rise,
        GlobeFlights.left(f, now),
        f.weight,
        (f.id % 97) / 97,
        GlobeFlights.stopped(f) ? 1 : 0,
      );
    }
    if (this.arcs.count > 0) {
      this.arcs.upload();
      this.points.use(sheet, common, { uWhat: 0, uCount: FLIGHT_POINTS });
      this.arcs.draw(gl.POINTS, FLIGHT_POINTS);
    }

    if (look.style === 2) {
      this.points.use(sheet, common, { uWhat: 2, uCount: SATELLITE_POINTS });
      this.satellites.draw(gl.POINTS, SATELLITE_POINTS);
    }
  }

  private explosions(
    from: GlobeWarSource,
    sheet: Uniforms,
    look: { shown: number; perTile: number },
  ): void {
    if (look.shown < 0.5) return;
    const seen = from.blasts.filter(
      (b) => b.size >= LEAST_BLAST && SHOWN.has(b.kind),
    );
    if (seen.length === 0) return;
    seen.sort((a, b) => SHOWN.get(a.kind)! - SHOWN.get(b.kind)!);
    this.blasts.clear();
    const more = BOMB_PIXELS / look.perTile;
    for (const b of seen.slice(-MOST_BLASTS)) {
      const c = b.color ?? [1, 1, 1];
      const size = b.kind === BlastKind.Burst ? b.size : b.size + more;
      this.blasts.push(
        b.x,
        b.y,
        size,
        b.seed,
        b.kind,
        b.born,
        b.life,
        b.angle ?? 0,
        c[0],
        c[1],
        c[2],
        b.pace ?? 1,
      );
    }
    const gl = this.gl;
    this.blasts.upload();
    this.blast.use(sheet, {
      uNow: from.blastNow,
      uMapSize: [this.mapW, this.mapH],
      uPixel: effectPixel(look.perTile),
      uDetail: 0,
    });
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.blasts.draw(gl.TRIANGLE_STRIP, 4);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  dispose(): void {
    this.points.dispose();
    this.blast.dispose();
    this.arcs.dispose();
    this.fires.dispose();
    this.satellites.dispose();
    this.blasts.dispose();
  }
}
