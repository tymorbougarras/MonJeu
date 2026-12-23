/**
 * PlanePass — the planes, seen from near: leaning into their turns, at their
 * height above their shadow (units/Flights.ts says where and how).
 *
 * Their pictures are their own (scripts/sovnation/plane_atlas.py): each plane
 * leaning five ways, for 32 headings and three sizes. Everything else is as
 * for the other units, whose fragment shader and uniforms they share: UnitPass
 * fills this pass once a tick and draws it over the ships and the trains. From
 * afar planes are specks and medals like the rest, and UnitPass draws them.
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import {
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_FIGHTER_JET,
  UT_TRANSPORT_PLANE,
} from "../../types";
import { DynamicInstanceBuffer } from "../DynamicBuffer";
import planeVertSrc from "../shaders/unit/plane.vert.glsl?raw";
import { type Course, putCourse } from "../units/Courses";
import type { Flying } from "../units/Flights";
import type { Slide } from "../units/Glide";
import { UNIT_LOOKS } from "../units/UnitLooks";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import { withPictures } from "../utils/UnitShaders";

const planeAtlasUrl = assetUrl("atlases/plane-atlas.png");

/** In the order of the atlas (plane_atlas.py). */
export const PLANES = [
  UT_CARGO_PLANE,
  UT_FIGHTER_JET,
  UT_BOMBER,
  UT_TRANSPORT_PLANE,
] as const;
/** The atlas's other numbers: ways it leans, directions. */
export const LEANS = 5;
export const PLANE_HEADINGS = 32;
/** Size of a plane on the ground, against the same in the air. */
const ON_GROUND = 0.86;

/**
 * Per-instance data (96 bytes), all floats: how it glides (Course), leans and
 * climbs (Slide), four numbers for each two; its owner, how much of it is
 * there as the tick comes and at its end, and which plane, with a number of
 * its own after the point.
 */
const FLOATS = 24;
const BYTES = FLOATS * 4;

/** The shader's order: to, its speed, from, its speed. */
function put(d: Float32Array, o: number, s: Slide): void {
  d[o] = s.to;
  d[o + 1] = s.speed;
  d[o + 2] = s.last;
  d[o + 3] = s.lastSpeed;
}

export class PlanePass {
  readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buf: DynamicInstanceBuffer;
  private readonly atlasTex: WebGLTexture;
  private count = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    quadBuf: WebGLBuffer,
    /** What the units' fragment shader is made of. */
    frag: string,
  ) {
    this.program = createProgram(
      gl,
      shaderSrc(withPictures(planeVertSrc), {
        PLANES: PLANES.length,
        LEANS,
        HEADINGS: PLANE_HEADINGS,
        ON_GROUND,
      }),
      frag,
      "PlanePass",
    );
    gl.useProgram(this.program);
    gl.uniform3fv(
      gl.getUniformLocation(this.program, "uLook"),
      PLANES.flatMap((type) => {
        const { size, least, lift } = UNIT_LOOKS[type];
        return [size, least, lift];
      }),
    );

    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.buf = new DynamicInstanceBuffer(gl, gl.createBuffer()!, 256, FLOATS);
    for (let i = 0; i < FLOATS / 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, BYTES, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);

    // Until the atlas is there: one empty pixel
    this.atlasTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texImage2D(
      ...[gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE],
      new Uint8Array(4),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    void this.loadAtlas();
  }

  private async loadAtlas(): Promise<void> {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = planeAtlasUrl;
    await img.decode();
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, img);
  }

  /** Starts a list of them: once a tick, or when the units are told again. */
  begin(): void {
    this.count = 0;
  }

  /** `from`: how much of it is there as the tick comes. */
  add(f: Flying, c: Course, from: number): void {
    const plane = (PLANES as readonly string[]).indexOf(f.type);
    if (plane < 0) return;
    this.buf.ensureCapacity(this.count + 1);
    const { float32: d } = this.buf;
    const o = this.count++ * FLOATS;
    putCourse(d, o, c);
    put(d, o + 12, f.bank);
    put(d, o + 16, f.height);
    d[o + 20] = f.owner;
    d[o + 21] = from;
    d[o + 22] = f.there;
    d[o + 23] = plane + (f.id & 255) / 256;
  }

  /** All of them have been added. */
  end(): void {
    if (this.count === 0) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.buffer);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      0,
      this.buf.float32,
      0,
      this.count * FLOATS,
    );
  }

  /** `bind`: sets the program and all that the units share; `shadow`: tells
   *  whether what is drawn next is a shadow. */
  draw(bind: () => void, shadow: ((on: boolean) => void) | null): void {
    if (this.count === 0) return;
    const gl = this.gl;
    bind();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.bindVertexArray(this.vao);
    if (shadow !== null) {
      shadow(true);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
      shadow(false);
    }
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    this.buf.dispose();
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.atlasTex);
  }
}
