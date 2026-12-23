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
import type { Course } from "../units/Courses";
import type { Flying } from "../units/Flights";
import { headingByte, UNIT_LOOKS } from "../units/UnitLooks";
import { createProgram, shaderSrc } from "../utils/GlUtils";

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
 * Per-instance data (28 bytes):
 *   float x, y, ownerID — 12 bytes
 *   float lastX, lastY  —  8 bytes, where it was a tick ago
 *   uint8 which plane, how much of it is there, heading, heading a tick ago
 *   uint8 lean, lean a tick ago (128: none), height, height a tick ago
 */
const FLOATS = 7;
const BYTES = FLOATS * 4;

const leanByte = (bank: number) => Math.round(128 + bank * 127);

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
    flagComes: number,
  ) {
    this.program = createProgram(
      gl,
      shaderSrc(planeVertSrc, {
        PLANES: PLANES.length,
        LEANS,
        HEADINGS: PLANE_HEADINGS,
        ON_GROUND,
        FLAG_COMES: flagComes,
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
    const attribute = (i: number, n: number, type: number, at: number) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, type, false, BYTES, at);
      gl.vertexAttribDivisor(i, 1);
    };
    attribute(1, 3, gl.FLOAT, 0);
    attribute(2, 2, gl.FLOAT, 12);
    attribute(3, 4, gl.UNSIGNED_BYTE, 20);
    attribute(4, 4, gl.UNSIGNED_BYTE, 24);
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

  add(f: Flying, c: Course): void {
    const plane = (PLANES as readonly string[]).indexOf(f.type);
    if (plane < 0) return;
    this.buf.ensureCapacity(this.count + 1);
    const { float32, uint8 } = this.buf;
    const o = this.count++ * FLOATS;
    float32[o] = c.x;
    float32[o + 1] = c.y;
    float32[o + 2] = f.owner;
    float32[o + 3] = c.lastX;
    float32[o + 4] = c.lastY;
    const b = o * 4 + 20;
    uint8[b] = plane;
    uint8[b + 1] = f.there * 255;
    uint8[b + 2] = headingByte(c.heading);
    uint8[b + 3] = headingByte(c.lastHeading);
    uint8[b + 4] = leanByte(f.bank);
    uint8[b + 5] = leanByte(f.lastBank);
    uint8[b + 6] = f.height * 255;
    uint8[b + 7] = f.lastHeight * 255;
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
