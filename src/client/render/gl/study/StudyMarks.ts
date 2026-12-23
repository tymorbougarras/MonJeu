/**
 * StudyMarks — what stands on the map of the study view: a large pin for the
 * buildings of every country, and from any distance a line under the name of
 * each country that counts all it owns. One instanced draw.
 */

import { DynamicInstanceBuffer } from "../DynamicBuffer";
import type { Plate } from "../passes/name-pass";
import { Ring } from "../passes/StructureRings";
import {
  ATLAS_COLS,
  PIN_POINT,
  STRUCTURE_ORDER,
  WEIGHTS,
  withShapes,
} from "../passes/StructureTokens";
import markFragSrc from "../shaders/study/mark.frag.glsl?raw";
import markVertSrc from "../shaders/study/mark.vert.glsl?raw";
import { displayDpr } from "../utils/Dpr";
import { createProgram, shaderSrc, uniformsOf } from "../utils/GlUtils";
import { type Box, type Building, layPins, type Pin } from "./PinLayout";
import { STUDY_ORDER } from "./StudyOrder";
import { type Count, countsOf, fitLines, type Line, reachOf } from "./Tally";

const FLOATS = 12;
/** Seconds between two looks at who has built what. */
const EVERY = 1;
/** Pins are laid from that zoom on, CSS pixels a tile, and shown from the
 *  other: never half there, but for the moment they take to come. */
const PINS_FROM = 1.05;
const PINS_AT = 1.2;
const COMES = 0.07;
/** How wide the head of a pin is, and in a line; CSS pixels. */
const HEAD = 27;
const HEAD_IN_LINE = 17;
const LINE_TALL = 19;
/** The first column of the resource sites in the icon atlas. */
const SITES = STRUCTURE_ORDER.length - 9;
/** The columns in the order a line tells them; of the sites, the heaviest. */
const ORDER = [
  ...STUDY_ORDER.map((type) => STRUCTURE_ORDER.indexOf(type)),
  ...STRUCTURE_ORDER.map((_, col) => col)
    .slice(SITES)
    .sort((a, b) => WEIGHTS[b] - WEIGHTS[a]),
];
/** Between a line and another one or a name, and round a line in the sea. */
const GAP = 3;
/** How little is left of the others' pins while one country is looked at;
 *  nothing of their lines. */
const PALE = 0.3;

const digitsOf = (n: number) => (n < 10 ? 1 : n < 100 ? 2 : 3);
/** One kind in a line, with its number and the space after it; how many more
 *  there are; and all of it. CSS pixels. */
const FIGURE = 9;
const wideOf = ({ count }: Count) =>
  HEAD_IN_LINE + 2.5 + digitsOf(count) * FIGURE + 5;
const wideOfMore = (more: number) =>
  more === 0 ? 0 : 2.5 + (1 + digitsOf(more)) * FIGURE;
const wideOfAll = (told: readonly Count[], more: number) =>
  told.reduce((sum, c) => sum + wideOf(c), wideOfMore(more));

export interface StudyView {
  /** CSS pixels a tile. */
  zoom: number;
  mine: number;
  /** The country looked at, and how far the others have faded, 0 to 1. */
  looked: number;
  looking: number;
}

export class StudyMarks {
  private readonly program: WebGLProgram;
  private readonly at: ReturnType<typeof uniformsOf>;
  private readonly vao: WebGLVertexArrayObject;
  private readonly instances: DynamicInstanceBuffer;

  private pins: Pin[] = [];
  private counts = new Map<number, Count[]>();
  private lines = new Map<number, Line>();
  private laidAt = -Infinity;
  private laidFor = NaN;
  /** How far the pins have come, 0 to 1, and when that was. */
  private there = 0;
  private drawnAt = 0;
  private readonly since = performance.now() / 1000;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly paletteTex: WebGLTexture,
    private readonly icons: () => WebGLTexture,
    private readonly ownerAt: (x: number, y: number) => number,
  ) {
    this.program = createProgram(
      gl,
      shaderSrc(markVertSrc, { PIN_POINT }),
      shaderSrc(withShapes(markFragSrc), {
        ...{ ATLAS_COLS, PIN_POINT },
        ...{ BUILDING: Ring.Building, OUTAGE: Ring.Outage },
        ...{ RELOADING: Ring.Reloading, POWER_CUT: Ring.PowerCut },
        ...{ CLOSED: Ring.Closed, BURNING: Ring.Burning },
      }),
      "StudyMarks",
    );
    this.at = uniformsOf(gl, this.program);
    this.instances = new DynamicInstanceBuffer(
      ...([gl, gl.createBuffer()!, 1024, FLOATS] as const),
    );
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()!);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances.buffer);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(
        ...([i + 1, 4, gl.FLOAT, false, FLOATS * 4, i * 16] as const),
      );
      gl.vertexAttribDivisor(i + 1, 1);
    }
    gl.bindVertexArray(null);
  }

  /** `plates`: the names on the map at so many CSS pixels a tile. */
  private lay(
    zoom: number,
    buildings: readonly Building[],
    plates: readonly Plate[],
  ): void {
    this.counts = countsOf(buildings, ORDER, SITES);
    const boxOf = (p: Plate): Box => ({
      x: (p.left + p.right) / 2,
      y: (p.y - p.line / 2 + p.bottom) / 2,
      halfW: (p.right - p.left) / 2,
      halfH: (p.bottom - p.y + p.line / 2) / 2,
    });
    const taken = plates.map(boxOf);
    const tall = LINE_TALL / zoom;
    this.lines = fitLines(
      plates.map((p) => {
        const y = p.bottom + 1 / zoom;
        // Its own land there, from the top of the line to its foot.
        const all = wideOfAll(this.counts.get(p.owner) ?? [], 0) / zoom;
        const rows = [y, y + tall / 2, y + tall].map((at) =>
          reachOf(this.ownerAt, p.owner, p.x, at, all),
        );
        const own = rows.every((row) => row !== null) ? rows : [];
        const land = {
          from: Math.max(...own.map((row) => row.from)),
          to: Math.min(...own.map((row) => row.to)),
        };
        return {
          ...{ owner: p.owner, x: p.x, y, size: p.line, name: boxOf(p) },
          rooms: [
            ...(own.length > 0 ? [land] : []),
            { from: p.left, to: p.right },
          ],
        };
      }),
      this.counts,
      (told, more) => wideOfAll(told, more) / zoom,
      ...([tall, GAP / zoom] as const),
    );
    if (zoom < PINS_FROM) {
      this.pins = [];
      return;
    }
    // Where the middle of their heads may not be: that of a pin is above the
    // building its point is on.
    const up = (HEAD * (0.5 + PIN_POINT)) / zoom;
    for (const p of plates) {
      const line = this.lines.get(p.owner);
      if (line === undefined) continue;
      const halfW = wideOfAll(line.told, line.more) / 2 / zoom;
      const y = p.bottom + 1 / zoom + tall / 2;
      taken.push({ x: line.x, y, halfW, halfH: tall / 2 });
    }
    this.pins = layPins(
      buildings,
      (HEAD * 1.12) / zoom,
      taken.map((box) => ({ ...box, y: box.y + up })),
    );
  }

  draw(
    camera: Float32Array,
    { zoom, mine, looked, looking }: StudyView,
    buildings: () => Building[],
    plates: (zoom: number) => readonly Plate[],
  ): void {
    // Laid out for the least zoom of a small range: any nearer, there is but
    // more room.
    const step = 2 ** (Math.floor(Math.log2(zoom) * 5) / 5);
    const now = performance.now() / 1000;
    if (step !== this.laidFor || now - this.laidAt > EVERY) {
      this.laidFor = step;
      this.laidAt = now;
      const all = buildings().sort(
        (a, b) =>
          WEIGHTS[b.kind] - WEIGHTS[a.kind] || b.stage - a.stage || a.x - b.x,
      );
      this.lay(step, all, plates(step));
    }
    const names = plates(zoom);
    const told = names.reduce(
      (sum, p) => sum + (this.counts.get(p.owner)?.length ?? 0) + 1,
      0,
    );
    this.instances.ensureCapacity(this.pins.length + told);
    const d = this.instances.float32;
    let n = 0;
    const add = (...values: number[]) => d.set(values, n++ * FLOATS);
    const left = (owner: number, pale: number) =>
      owner === looked ? 1 : 1 - (1 - pale) * looking;
    const goal = zoom >= PINS_AT ? 1 : 0;
    this.there +=
      (goal - this.there) * (1 - Math.exp((this.drawnAt - now) / COMES));
    this.drawnAt = now;
    if (Math.abs(goal - this.there) < 0.02) this.there = goal;
    const { there } = this;
    if (there > 0) {
      for (const first of [false, true]) {
        for (const p of this.pins) {
          if ((p.owner === looked) !== first) continue;
          const size = HEAD * (1 + 0.1 * (p.stage - 1));
          add(
            ...[p.x + 0.5, p.y + 0.5, 0, -size * (0.5 + PIN_POINT)],
            ...[size, p.kind, p.stage, p.count],
            ...[p.owner, p.state, there * left(p.owner, PALE), 0],
          );
        }
      }
    }
    for (const p of names) {
      const seen = left(p.owner, 0);
      if (seen <= 0) continue;
      // All of it for the one looked at: there is no other line then.
      const whole = p.owner === looked && looking > 0.5;
      const line = whole
        ? { told: this.counts.get(p.owner) ?? [], more: 0, x: p.x }
        : this.lines.get(p.owner);
      if (line === undefined) continue;
      let x = -wideOfAll(line.told, line.more) / 2;
      const y = LINE_TALL / 2 + 1;
      for (const c of line.told) {
        add(
          ...[line.x, p.bottom, x + HEAD_IN_LINE / 2, y],
          ...[HEAD_IN_LINE, c.kind, 1, Math.min(999, c.count)],
          ...[p.owner, 0, seen, 1],
        );
        x += wideOf(c);
      }
      if (line.more === 0) continue;
      add(
        ...[line.x, p.bottom, x, y],
        ...[0, 0, 1, Math.min(999, line.more)],
        ...[p.owner, 0, seen, 2],
      );
    }
    if (n === 0) return;

    const { gl, at } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, n * FLOATS);
    gl.useProgram(this.program);
    [this.paletteTex, this.icons()].forEach((tex, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    });
    gl.uniform1i(at("uPalette"), 0);
    gl.uniform1i(at("uAtlas"), 1);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uZoom"), zoom);
    gl.uniform1f(at("uDpr"), displayDpr());
    gl.uniform1f(at("uTime"), (now - this.since) % 3600);
    gl.uniform1f(at("uLocalPlayerID"), mine);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.instances.dispose();
  }
}
