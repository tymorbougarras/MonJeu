/**
 * HullMarksPass — on the deck of the ship pointed at or selected, a white
 * mark for each ship of war it sank, a shorter one for each troop ship. One
 * ship at a time, for as long as it is asked about: nothing stays on the map.
 */

import type { FamousShip } from "../../types";
import type { Course } from "../units/Courses";
import { drawnSize } from "../units/UnitLooks";
import { displayDpr } from "../utils/Dpr";
import { createProgram } from "../utils/GlUtils";

import fragSrc from "../shaders/hull-marks/hull-marks.frag.glsl?raw";
import vertSrc from "../shaders/hull-marks/hull-marks.vert.glsl?raw";

/** What it reads of a FamousShip. */
export type HullMarks = Pick<
  FamousShip,
  "unit" | "unitType" | "sunk" | "boats"
>;

/** As many as a deck has room for. */
export const MOST_MARKS = 12;
/** Parts of the ship's length. */
const STEP = 0.05;
const WIDE = 0.026;
const TALL = 0.056;
const SHORT = 0.03;
/** How far to the side of the deck they are, clear of its turrets. */
const ASIDE = 0.075;
/** The dark band they are painted on, this much larger. */
const BAND = 0.02;
const WHITE = [1, 0.96, 0.87] as const;
const INK = [0.14, 0.11, 0.17] as const;
/** From farther away (CSS pixels a tile) the ship is a medal. */
const FROM = 2;

/** Where the ship is now, and which way it points: between two ticks. */
export function placeOf(c: Course, along: number) {
  const by = c.heading - c.lastHeading;
  // The short way round.
  const turn = Math.atan2(Math.sin(by), Math.cos(by));
  return {
    x: c.lastX + (c.x - c.lastX) * along + 0.5,
    y: c.lastY + (c.y - c.lastY) * along + 0.5,
    way: c.lastHeading + turn * along,
  };
}

/** How many of each fit. */
export function marksOn({ sunk, boats }: Pick<HullMarks, "sunk" | "boats">) {
  const tall = Math.min(sunk, MOST_MARKS);
  return { tall, short: Math.min(boats, MOST_MARKS - tall) };
}

export class HullMarksPass {
  private readonly program: WebGLProgram;
  private readonly at: Record<
    "Camera" | "Ship" | "Turn" | "Size" | "First" | "Step" | "Aside" | "Color",
    WebGLUniformLocation | null
  >;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private marks: HullMarks | null = null;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    /** Where a unit is drawn, if it shows. */
    private readonly courseNow: (unitID: number) => Course | undefined,
  ) {
    this.program = createProgram(gl, vertSrc, fragSrc, "HullMarksPass");
    const at = (name: string) => gl.getUniformLocation(this.program, name);
    this.at = {
      Camera: at("uCamera"),
      Ship: at("uShip"),
      Turn: at("uTurn"),
      Size: at("uSize"),
      First: at("uFirst"),
      Step: at("uStep"),
      Aside: at("uAside"),
      Color: at("uColor"),
    };
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const corners = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  show(marks: HullMarks | null): void {
    this.marks = marks;
  }

  draw(camera: Float32Array, zoom: number, along: number): void {
    const { gl, at, marks } = this;
    if (marks === null) return;
    const css = zoom / displayDpr();
    const course = css < FROM ? undefined : this.courseNow(marks.unit);
    const { tall, short } = marksOn(marks);
    const all = tall + short;
    if (course === undefined || all === 0) return;
    const { length } = drawnSize(marks.unitType, css);
    const { x, y, way } = placeOf(course, along);
    const step = STEP * length;
    const first = (-(all - 1) / 2) * step;

    gl.useProgram(this.program);
    gl.uniformMatrix3fv(at.Camera, false, camera);
    gl.uniform2f(at.Ship, x, y);
    gl.uniform2f(at.Turn, Math.cos(way), Math.sin(way));
    gl.uniform1f(at.Step, step);
    gl.uniform1f(at.Aside, ASIDE * length);
    gl.bindVertexArray(this.vao);
    const row = (from: number, count: number, wide: number, high: number) => {
      if (count === 0) return;
      gl.uniform1f(at.First, from);
      gl.uniform2f(at.Size, wide * length, high * length);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    };
    gl.uniform3f(at.Color, ...INK);
    row(0, 1, (all - 1) * STEP + WIDE + BAND, TALL + BAND);
    gl.uniform3f(at.Color, ...WHITE);
    row(first, tall, WIDE, TALL);
    row(first + tall * step, short, WIDE, SHORT);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteBuffer(this.quad);
    this.gl.deleteVertexArray(this.vao);
  }
}
