/**
 * TrainPass — the trains, seen from near: engines and cars of four ages
 * (units/Trains.ts), each on its own bogies (units/Rails.ts).
 *
 * Their pictures are their own (scripts/sovnation/train_atlas.py), for 32
 * headings and three sizes, twelve pixels a tile for the largest: as fine as
 * the rails they run on. Everything else is as for the planes (PlanePass.ts).
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import { DynamicInstanceBuffer } from "../DynamicBuffer";
import trainVertSrc from "../shaders/unit/train.vert.glsl?raw";
import { type Course, putCourse } from "../units/Courses";
import type { Vehicle } from "../units/Rails";
import { CARS } from "../units/Trains";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import { withPictures } from "../utils/UnitShaders";

const trainAtlasUrl = assetUrl("atlases/train-atlas.png");

/** The atlas's other numbers: directions, tiles across a cell. */
export const TRAIN_HEADINGS = 32;
export const TRAIN_SPAN = 4;

/**
 * Per-instance data (64 bytes), all floats: how it glides (Course), its owner,
 * how much of it is there as the tick comes and at its end, and which car,
 * with a number of its own after the point.
 */
const FLOATS = 16;
const BYTES = FLOATS * 4;

export class TrainPass {
  readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buf: DynamicInstanceBuffer;
  private readonly atlasTex: WebGLTexture;
  private count = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    quadBuf: WebGLBuffer,
    /** What the units' fragment shader is made of, for trains. */
    frag: string,
  ) {
    this.program = createProgram(
      gl,
      shaderSrc(withPictures(trainVertSrc), {
        CARS: CARS.length,
        HEADINGS: TRAIN_HEADINGS,
        SPAN: TRAIN_SPAN,
      }),
      frag,
      "TrainPass",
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
    img.src = trainAtlasUrl;
    await img.decode();
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, img);
  }

  /** Starts a list of them: once a tick, or when the units are told again. */
  begin(): void {
    this.count = 0;
  }

  add(v: Vehicle, c: Course): void {
    const { from, to } = v.shows;
    if (from <= 0 && to <= 0) return;
    this.buf.ensureCapacity(this.count + 1);
    const { float32: d } = this.buf;
    const o = this.count++ * FLOATS;
    putCourse(d, o, c);
    d[o + 12] = v.owner;
    d[o + 13] = from;
    d[o + 14] = to;
    d[o + 15] = v.car.model + (v.id & 255) / 256;
  }

  /** All of them have been added. */
  end(): void {
    if (this.count === 0) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.buffer);
    gl.bufferSubData(
      ...[gl.ARRAY_BUFFER, 0, this.buf.float32, 0, this.count * FLOATS],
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
