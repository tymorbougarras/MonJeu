/**
 * GlobeNames — writes the names of the great powers on the ball, in the
 * game's own letters: a row of a texture for each, one curved strip each.
 */

import letterUrl from "../../../fonts/sovnation/SovSerifL.woff2?url";
import { GlobePowers, MOST_POWERS, type PowerSource } from "./GlobePowers";
import { GlobeProgram, Instances, type Uniforms } from "./GlobeProgram";
import { GLOBE_SHADERS } from "./GlobeShaders";

const FAMILY = "SovGlobe";
/** Twice the font's own pixels, so that each letter keeps them whole. */
const LETTER = 48;
const ROW_W = 1024;
const ROW_H = 64;
const EDGE = 4;
/** Pieces each strip bends in. */
const BENDS = 12;
const FLOATS = 12;
const CHOOSE_EVERY_S = 1.5;

let letters: Promise<unknown> | null = null;
function loadLetters(): Promise<unknown> {
  letters ??= new FontFace(FAMILY, `url(${letterUrl})`)
    .load()
    .then((f) => document.fonts.add(f))
    // Without it the names are written in the browser's serif letters.
    .catch((e: unknown) => console.warn("globe letters", e));
  return letters;
}

function strip(): Float32Array {
  const v: number[] = [];
  for (let i = 0; i < BENDS; i++) {
    const a = i / BENDS;
    const b = (i + 1) / BENDS;
    v.push(a, 1, b, 1, a, 0, a, 0, b, 1, b, 0);
  }
  return new Float32Array(v);
}

export class GlobeNames {
  private readonly program: GlobeProgram;
  private readonly strips: Instances;
  private readonly tex: WebGLTexture;
  private readonly pen: CanvasRenderingContext2D;
  private readonly powers: GlobePowers;
  /** What each row says and how much of it is used, 0..1. */
  private readonly rows: { text: string; wide: number }[] = [];
  private chosenAt = -Infinity;
  private ready = false;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
  ) {
    this.program = new GlobeProgram(
      gl,
      GLOBE_SHADERS.namesVert,
      GLOBE_SHADERS.names,
      "names",
    );
    this.strips = new Instances(gl, MOST_POWERS, FLOATS, strip());
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 4, gl.RGBA8, ROW_W, ROW_H * MOST_POWERS);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = ROW_W;
    canvas.height = ROW_H;
    this.pen = canvas.getContext("2d", { willReadFrequently: true })!;
    this.powers = new GlobePowers(mapW, mapH, (name) => this.wide(name));
    void loadLetters().then(() => {
      this.ready = true;
      this.chosenAt = -Infinity;
    });
  }

  /** Half the width of a name whose letters are half a unit high. */
  private wide(name: string): number {
    this.pen.font = `${LETTER}px ${FAMILY}, serif`;
    const w = Math.min(ROW_W, this.pen.measureText(name).width + 4 * EDGE);
    return w / ROW_H;
  }

  private write(row: number, text: string, mine: boolean): void {
    const { pen, gl } = this;
    pen.clearRect(0, 0, ROW_W, ROW_H);
    pen.font = `${LETTER}px ${FAMILY}, serif`;
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.lineJoin = "miter";
    const room = ROW_W - 4 * EDGE;
    const wide = Math.min(room, pen.measureText(text).width);
    pen.lineWidth = 2 * EDGE;
    pen.strokeStyle = "rgba(14, 14, 26, 0.95)";
    pen.strokeText(text, ROW_W / 2, ROW_H / 2, room);
    pen.fillStyle = mine ? "#ffe08a" : "#ffffff";
    pen.fillText(text, ROW_W / 2, ROW_H / 2, room);
    this.rows[row] = { text, wide: (wide + 4 * EDGE) / ROW_W };
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      row * ROW_H,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pen.canvas,
    );
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /** Chooses, writes and draws. `now`: seconds. */
  draw(from: PowerSource, sheet: Uniforms, shown: number, now: number): void {
    if (!this.ready || shown <= 0) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    if (now - this.chosenAt > CHOOSE_EVERY_S) {
      this.chosenAt = now;
      this.powers.choose(from);
      let wrote = false;
      for (const p of this.powers.powers.values()) {
        if (this.rows[p.row]?.text === p.name) continue;
        this.write(p.row, p.name, p.mine);
        wrote = true;
      }
      if (wrote) gl.generateMipmap(gl.TEXTURE_2D);
    }
    this.powers.move(now);
    this.strips.clear();
    for (const p of this.powers.powers.values()) {
      const { wide } = this.rows[p.row];
      const across = (p.half * wide * ROW_W) / ROW_H;
      this.strips.push(
        p.lon,
        p.lat,
        across,
        p.half,
        0.5 - wide / 2,
        p.row / MOST_POWERS,
        0.5 + wide / 2,
        (p.row + 1) / MOST_POWERS,
        p.shown,
        0,
        0,
        0,
      );
    }
    this.strips.upload();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    this.program.use(sheet, { uLetters: 0 });
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.strips.draw(gl.TRIANGLES, BENDS * 6);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  dispose(): void {
    this.program.dispose();
    this.strips.dispose();
    this.gl.deleteTexture(this.tex);
  }
}
