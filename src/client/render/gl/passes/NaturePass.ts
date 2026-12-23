/**
 * NaturePass — the woods, the grass and the stones of the Earth, tree by tree
 * (nature/Flora.ts), under the armies and the borders. Each pixel looks up the
 * few plants that may cover it, so the thickest jungle costs what a meadow
 * does; and it does so once: what grows in view is kept in a picture, a chunk
 * at a time, drawn again only where a tree falls, a leaf turns or the view
 * moves on. A frame costs one look at that picture.
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import { Flora, type NatureWorld, type Soil } from "../nature/Flora";
import {
  CHUNK_H,
  CHUNK_W,
  DEEP,
  layoutTable,
  PLOTS,
  TURN_H,
  TURN_W,
} from "../nature/Lattice";
import {
  ATLAS_COLS,
  ATLAS_ROWS,
  PLANT_CELL,
  PLANT_FOOT,
  PLANT_MATERIALS,
  SHADES,
} from "../nature/NatureAtlas";
import { PX } from "../places/PlaceAtlas";
import type { Bounds } from "../places/PlaceMap";
import { createProgram, shaderSrc, uniformsOf } from "../utils/GlUtils";
import {
  NO_SEASONS,
  type Seasons,
  setSeasons,
  withSeasons,
} from "../utils/Season";
import type { ArmyTintState } from "./ArmyTint";
import type { EffectLevel } from "./EffectsPass";

import worldInfo from "resources/atlases/nature-world.json";
import fragSrc from "../shaders/nature/flora.frag.glsl?raw";
import vertSrc from "../shaders/nature/flora.vert.glsl?raw";
import landFragSrc from "../shaders/nature/land.frag.glsl?raw";
import landVertSrc from "../shaders/nature/land.vert.glsl?raw";

/** Below this many screen pixels a tile, there is none; from the second on,
 *  all of it. By the map's quality. */
const SEEN: Record<EffectLevel, readonly [number, number]> = {
  full: [1.5, 2.1],
  light: [2, 2.8],
  least: [3, 4],
};
/** Milliseconds a frame it may take to work out what grows where, and its
 *  share of a frame when they are long: a slow machine waits no longer. */
const BUDGET = [1.2, 6] as const;
const SHARE = 0.07;
/** ...of which for what is not in view. */
const AHEAD = 0.25;
/** ...and while nothing of what is in view is known yet. */
const FIRST = 6;

/** Chunks drawn again a frame, for the season to show: more of them when they
 *  are small. */
const TURNED = 2;
/** Chunks a frame while another size of the cache is made ready. */
const READIED = 60;
/** Times a second that flames flicker. */
const FLICKERS = 6;
/** Seconds a chunk takes to appear when it was in view before it was known. */
const APPEARS = 0.7;

/** Numbers sent for a chunk: its place, how much of it has appeared, and the
 *  army at its four corners. */
const FIELDS = 7;

/** A view of nothing. */
const NOWHERE: Bounds = { minX: 0, minY: 0, maxX: -1, maxY: -1 };

interface Instances {
  vao: WebGLVertexArrayObject;
  buf: WebGLBuffer;
}

/** What grows around the view, already drawn: a chunk goes to the place its
 *  number has, counted round and round. */
interface Cache {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  /** Pixels of a plant to one of the cache's. */
  coarse: number;
  /** Chunks across and down. */
  wide: number;
  tall: number;
  /** The chunk in each place, -1 none, and when it was drawn, seconds. */
  holds: Int32Array;
  drawn: Float32Array;
}

export class NaturePass {
  private flora: Flora | null = null;
  private readonly program: WebGLProgram;
  private readonly uniforms: (name: string) => WebGLUniformLocation | null;
  private readonly land: WebGLProgram;
  private readonly landUniforms: (name: string) => WebGLUniformLocation | null;
  private readonly quad: WebGLBuffer;
  /** Chunks in view, and those to draw into the cache. */
  private readonly inView: Instances;
  private readonly toDraw: Instances;
  private layout: WebGLTexture | null = null;
  private plots: WebGLTexture | null = null;
  private atlas: WebGLTexture | null = null;
  private palette: WebGLTexture | null = null;
  private cache: Cache | null = null;
  /** The next one, while it is made ready. */
  private coming: Cache | null = null;
  private readonly most: number;
  private count = 0;
  /** What is sent of each chunk, kept from one time to the next. */
  private numbered = new Float32Array(0);
  /** When each chunk appeared, seconds; 0 before that. */
  private born = new Float32Array(0);
  /** The chunks in view, what they were found by, and until when some of
   *  them are still coming up. */
  private at: number[] = [];
  private was = "";
  private fading = 0;
  private turn = 0;
  private last = 0;
  private zoom = 1;
  private range = SEEN.full;
  private seasons: Seasons = NO_SEASONS;
  private army: ArmyTintState | null = null;
  private gone = false;
  private readonly start = performance.now();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    /** Any picture, for a season without frost. */
    private readonly spare: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly soil: Soil,
  ) {
    const rows = Math.ceil(mapH / CHUNK_H) * PLOTS[0];
    this.program = createProgram(
      gl,
      shaderSrc(vertSrc, { CHUNK_W, CHUNK_H, PX }),
      shaderSrc(withSeasons(fragSrc), {
        PX,
        TURN_W,
        TURN_H,
        ROWS: rows,
        COLS: ATLAS_COLS,
        CELL_W: PLANT_CELL[0],
        CELL_H: PLANT_CELL[1],
        FOOT_X: PLANT_FOOT[0],
        FOOT_Y: PLANT_FOOT[1],
        ATLAS_W: ATLAS_COLS * PLANT_CELL[0],
        ATLAS_H: ATLAS_ROWS * PLANT_CELL[1],
        SHADES,
        M_SHADOW: PLANT_MATERIALS.indexOf("shadow"),
        M_EMBER: PLANT_MATERIALS.indexOf("ember"),
      }),
      "NaturePass",
    );
    this.uniforms = uniformsOf(gl, this.program);
    this.land = createProgram(
      gl,
      shaderSrc(landVertSrc, { CHUNK_W, CHUNK_H }),
      landFragSrc,
      "NaturePass.land",
    );
    this.landUniforms = uniformsOf(gl, this.land);
    this.most = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    this.inView = this.instances();
    this.toDraw = this.instances();
  }

  private instances(): Instances {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    const buf = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, FIELDS * 4, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, FIELDS * 4, 12);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
    return { vao, buf };
  }

  /** Only the Earth is known tree by tree: fetched when a game is on it. */
  async load(): Promise<Flora | null> {
    const [world, atlas, palette] = await Promise.all(
      ["world", "atlas", "palette"].map((name) =>
        picture(assetUrl(`atlases/nature-${name}.png`)),
      ),
    );
    if (this.gone) return null;
    const { gl } = this;
    this.layout = this.numbers(
      gl.RGBA16UI,
      TURN_W * (DEEP / 4),
      TURN_H,
      gl.RGBA_INTEGER,
      layoutTable().data,
    );
    this.atlas = this.colours(atlas);
    this.palette = this.colours(palette);
    const known: NatureWorld = {
      wide: world.width,
      tall: world.height,
      data: world.data,
      lands: worldInfo.lands,
    };
    const flora = new Flora(this.soil, known, this.mapW, this.mapH);
    this.plots = this.numbers(
      gl.R16UI,
      flora.cols,
      flora.height,
      gl.RED_INTEGER,
      flora.plots,
    );
    this.born = new Float32Array(flora.wide * flora.tall);
    this.flora = flora;
    if (this.scars !== null) this.restore(this.scars);
    return flora;
  }

  /** A save's scars, until the woods they are in are known. */
  private scars: Uint8Array | null = null;

  /** Bombs fell on all these tiles. */
  blasted(tiles: readonly number[]): void {
    this.flora?.harms.blasted(tiles, this.flora.now);
  }

  /** A missile: it breaks what is close, no more. */
  struck(x: number, y: number, far: number): void {
    this.flora?.harms.blast(x, y, far * 0.6, this.flora.now);
  }

  /** A fire of the season reaches that ground, so many tiles around. */
  burn(x: number, y: number, radius: number): void {
    this.flora?.harms.burn(x, y, radius, this.flora.now);
  }

  /** What a fire finds there: 0 bare ground or grass, 1 a thick wood. */
  burnable(x: number, y: number): number {
    return this.flora?.burnable(x, y) ?? 0;
  }

  /** What bombs had burnt when the game was saved: 1 or more where they did. */
  restore(mask: Uint8Array): void {
    this.scars = this.flora === null ? mask : null;
    this.flora?.restore(mask);
  }

  private numbers(
    internal: GLenum,
    w: number,
    h: number,
    format: GLenum,
    data: Uint16Array,
  ): WebGLTexture {
    const { gl } = this;
    const tex = this.texture();
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      internal,
      w,
      h,
      0,
      format,
      gl.UNSIGNED_SHORT,
      data,
    );
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    return tex;
  }

  private colours({ width, height, data }: ImageData): WebGLTexture {
    const { gl } = this;
    const tex = this.texture();
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(data.buffer),
    );
    return tex;
  }

  private texture(): WebGLTexture {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
    }
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
      gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    }
    return tex;
  }

  setLevel(level: EffectLevel): void {
    this.range = SEEN[level];
  }

  /** Where the troops stand. */
  setArmy(army: ArmyTintState): void {
    this.army = army;
  }

  setSeasons(seasons: Seasons): void {
    this.seasons = seasons;
  }

  /** Seconds of the game. */
  tick(clock: number): void {
    this.flora?.tick(clock);
  }

  hide(): void {
    this.count = 0;
  }

  /** Works out what grows in view, and draws what is not in the cache yet.
   *  Leaves no target bound. */
  prepare(view: Bounds, zoom: number): void {
    const { flora } = this;
    this.zoom = zoom;
    if (flora === null) return;
    const clock = performance.now();
    const usual = Math.min(
      BUDGET[1],
      Math.max(BUDGET[0], (clock - this.last) * SHARE),
    );
    this.last = clock;
    if (zoom <= this.range[0]) {
      this.hide();
      // The rest of the world meanwhile: it is there when one comes nearer.
      const until = clock + usual * 0.5;
      this.send(flora, flora.work(NOWHERE, until), NOWHERE);
      return;
    }
    const budget = this.count === 0 ? FIRST : usual;
    this.send(flora, flora.work(view, clock + budget, AHEAD), view);
    const cell = (v: number, side: number, end: number) =>
      Math.min(end - 1, Math.max(0, Math.floor(v / side)));
    const x0 = cell(view.minX, CHUNK_W, flora.wide);
    const x1 = cell(view.maxX, CHUNK_W, flora.wide);
    const y0 = cell(view.minY, CHUNK_H, flora.tall);
    const y1 = cell(view.maxY, CHUNK_H, flora.tall);
    this.fits(x1 - x0 + 1, y1 - y0 + 1);
    const now = this.seconds();
    // Nothing moved, grew or marched: what was sent last still holds.
    const most = 0.8 - 0.4 * between(5, 9, zoom);
    const is = [x0, y0, x1, y1, flora.version, this.army?.version, most];
    if (is.join() === this.was && now > this.fading && this.count > 0) {
      this.bringUp(flora, this.at);
      return;
    }
    this.was = is.join();
    const at: number[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) if (flora.shows(x, y)) at.push(x, y);
    }
    this.at = at;
    this.count = at.length / 2;
    if (this.count === 0) return;
    this.bringUp(flora, at);
    const covered = this.covered(x0, y0, x1, y1, most);
    const wide = x1 - x0 + 2;
    const data = this.room(this.count);
    for (let k = 0, o = 0; k < at.length; k += 2, o += FIELDS) {
      const x = at[k];
      const y = at[k + 1];
      const corner = (y - y0) * wide + x - x0;
      const seen = (now - this.born[y * flora.wide + x]) / APPEARS;
      data[o] = x;
      data[o + 1] = y;
      data[o + 2] = seen < 1 ? seen : 1;
      data[o + 3] = covered[corner];
      data[o + 4] = covered[corner + 1];
      data[o + 5] = covered[corner + wide];
      data[o + 6] = covered[corner + wide + 1];
    }
    this.give(this.inView, this.count);
  }

  /** How much of the trees the army takes the place of, at each corner of the
   *  chunks in view: a dark ground is troops, nothing may be taken for it. */
  private covered(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    most: number,
  ): Float32Array {
    const { army } = this;
    const wide = x1 - x0 + 2;
    const all = new Float32Array(wide * (y1 - y0 + 2));
    if (army === null) return all;
    for (let y = y0, c = 0; y <= y1 + 1; y++) {
      const j = y * CHUNK_H;
      for (let x = x0; x <= x1 + 1; x++, c++) {
        const i = x * CHUNK_W;
        const dark =
          army.denseAt(i - 4, j - 4) +
          army.denseAt(i + 4, j - 4) +
          army.denseAt(i - 4, j + 4) +
          army.denseAt(i + 4, j + 4);
        if (dark > 0) all[c] = most * between(0.08, 0.6, dark / 4);
      }
    }
    return all;
  }

  /** Room for the numbers of so many chunks. */
  private room(count: number): Float32Array {
    if (this.numbered.length < count * FIELDS) {
      this.numbered = new Float32Array(count * FIELDS * 2);
    }
    return this.numbered;
  }

  /** What `room` was filled with. */
  private give({ buf }: Instances, count: number): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.numbered,
      gl.DYNAMIC_DRAW,
      0,
      count * FIELDS,
    );
  }

  /** A cache as large as the view, of the size plants are seen in. */
  private fits(wide: number, tall: number): void {
    // How many of its pixels there are to one of the screen's.
    const blur = PX / this.zoom;
    let coarse = blur > 2.4 ? 4 : blur > 1.35 ? 2 : 1;
    const side = Math.max(wide * CHUNK_W, tall * CHUNK_H) * PX;
    while (coarse < 4 && side / coarse > this.most) coarse *= 2;
    const holds = (c: Cache | null) =>
      c?.coarse === coarse && c.wide > wide && c.tall > tall;
    if (holds(this.coming)) return;
    if (this.coming !== null) this.drop(this.coming);
    this.coming = null;
    if (holds(this.cache)) return;
    // Some more than asked, for the next step back.
    this.coming = this.cacheOf(coarse, wide + 2, tall + 2);
  }

  private cacheOf(coarse: number, wide: number, tall: number): Cache {
    const { gl } = this;
    const tex = this.texture();
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
      gl.texParameteri(gl.TEXTURE_2D, side, gl.REPEAT);
    }
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      (wide * CHUNK_W * PX) / coarse,
      (tall * CHUNK_H * PX) / coarse,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const n = wide * tall;
    return {
      tex,
      fbo,
      coarse,
      wide,
      tall,
      holds: new Int32Array(n).fill(-1),
      drawn: new Float32Array(n),
    };
  }

  private drop(c: Cache): void {
    this.gl.deleteFramebuffer(c.fbo);
    this.gl.deleteTexture(c.tex);
  }

  /** The chunks in view are in the cache, as they look now. */
  private bringUp(flora: Flora, at: readonly number[]): void {
    const { coming, cache } = this;
    if (coming !== null) {
      // The old one goes on being shown meanwhile, unless there is none.
      const list = this.missing(coming, flora, at);
      const now = cache === null ? list : list.slice(0, READIED * 2);
      this.paint(coming, now);
      if (now.length === list.length) {
        if (cache !== null) this.drop(cache);
        this.cache = coming;
        this.coming = null;
      }
      if (cache === null || this.coming === null) return;
      // Too small for all of the view: what it can't hold shows later.
      if (cache.wide * cache.tall < at.length / 2) return;
    }
    if (this.cache === null) return;
    const list = this.missing(this.cache, flora, at);
    const now = this.seconds();
    // A few of the others, by turns: leaves turn and snow falls.
    const few = Math.min(at.length / 2, TURNED * this.cache.coarse);
    for (let k = 0; k < few; k++) {
      this.turn = (this.turn + 1) % (at.length / 2);
      const [x, y] = [at[this.turn * 2], at[this.turn * 2 + 1]];
      const place = placeOf(this.cache, x, y);
      if (now - this.cache.drawn[place] > 2) list.push(x, y);
    }
    this.paint(this.cache, list);
  }

  private missing(c: Cache, flora: Flora, at: readonly number[]): number[] {
    const now = this.seconds();
    const out: number[] = [];
    for (let k = 0; k < at.length; k += 2) {
      const [x, y] = [at[k], at[k + 1]];
      const key = y * flora.wide + x;
      const place = placeOf(c, x, y);
      if (
        c.holds[place] !== key ||
        (flora.hot[key] !== 0 && now - c.drawn[place] > 1 / FLICKERS)
      ) {
        out.push(x, y);
      }
    }
    return out;
  }

  /** These chunks look different now: so may the ones their crowns reach. */
  private forget(flora: Flora, chunks: readonly number[]): void {
    for (const c of [this.cache, this.coming]) {
      if (c === null) continue;
      for (const key of chunks) {
        const i = key % flora.wide;
        const j = (key - i) / flora.wide;
        for (let y = Math.max(0, j - 1); y <= j + 1; y++) {
          for (let x = Math.max(0, i - 1); x <= i + 1; x++) {
            const place = placeOf(c, x, y);
            if (c.holds[place] === y * flora.wide + x) c.holds[place] = -1;
          }
        }
      }
    }
  }

  private seconds(): number {
    return (performance.now() - this.start) / 1000;
  }

  private paint(c: Cache, at: readonly number[]): void {
    if (at.length === 0) return;
    const { gl, uniforms: u, flora } = this;
    const now = this.seconds();
    for (let k = 0; k < at.length; k += 2) {
      const place = placeOf(c, at[k], at[k + 1]);
      c.holds[place] = at[k + 1] * flora!.wide + at[k];
      c.drawn[place] = now;
    }
    const data = this.room(at.length / 2);
    for (let k = 0, o = 0; k < at.length; k += 2, o += FIELDS) {
      data[o] = at[k];
      data[o + 1] = at[k + 1];
      data[o + 2] = 1;
      data.fill(0, o + 3, o + FIELDS);
    }
    this.give(this.toDraw, at.length / 2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
    gl.viewport(
      0,
      0,
      (c.wide * CHUNK_W * PX) / c.coarse,
      (c.tall * CHUNK_H * PX) / c.coarse,
    );
    gl.disable(gl.BLEND);
    gl.useProgram(this.program);
    gl.uniform2f(u("uSlots"), c.wide, c.tall);
    gl.uniform1f(u("uNow"), now);
    gl.uniform1i(u("uCoarse"), c.coarse);
    setSeasons(gl, u, this.seasons, 4, this.spare);
    const textures: [string, WebGLTexture | null][] = [
      ["uLayout", this.layout],
      ["uPlots", this.plots],
      ["uAtlas", this.atlas],
      ["uPalette", this.palette],
    ];
    textures.forEach(([name, tex], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(u(name), i);
    });
    gl.bindVertexArray(this.toDraw.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, at.length / 2);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private send(flora: Flora, chunks: readonly number[], view: Bounds): void {
    if (chunks.length === 0) return;
    this.forget(flora, chunks);
    const now = this.seconds();
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.plots);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, flora.cols);
    for (const key of chunks) {
      const i = key % flora.wide;
      const j = (key - i) / flora.wide;
      if (this.born[key] === 0) {
        // Out of view, nobody sees it come.
        const seen =
          (i + 1) * CHUNK_W > view.minX &&
          i * CHUNK_W < view.maxX &&
          (j + 1) * CHUNK_H > view.minY &&
          j * CHUNK_H < view.maxY;
        this.born[key] = seen ? now : -APPEARS;
        if (seen) this.fading = now + APPEARS;
      }
      PLOTS.forEach((n, wide) => {
        const y = (wide === 0 ? 0 : flora.rows) + j * n;
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          i * n,
          y,
          n,
          n,
          gl.RED_INTEGER,
          gl.UNSIGNED_SHORT,
          flora.plots,
          y * flora.cols + i * n,
        );
      });
    }
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }

  draw(camera: Float32Array): void {
    const { gl, landUniforms: u, zoom, cache } = this;
    if (this.count === 0 || cache === null) return;
    gl.useProgram(this.land);
    gl.uniformMatrix3fv(u("uCamera"), false, camera);
    gl.uniform2f(u("uSlots"), cache.wide, cache.tall);
    const [from, to] = this.range;
    // The further, the more of the country's colour comes through.
    const thick = 0.46 + 0.36 * between(3.4, 7, zoom);
    gl.uniform1f(u("uThick"), between(from, to, zoom) * thick);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, cache.tex);
    gl.uniform1i(u("uCache"), 0);
    gl.bindVertexArray(this.inView.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    gl.bindVertexArray(null);
  }

  /** All that grows, for whoever asks; null until it is known. */
  get living(): Flora | null {
    return this.flora;
  }

  dispose(): void {
    const { gl } = this;
    this.gone = true;
    gl.deleteProgram(this.program);
    gl.deleteProgram(this.land);
    for (const { vao, buf } of [this.inView, this.toDraw]) {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buf);
    }
    gl.deleteBuffer(this.quad);
    for (const c of [this.cache, this.coming]) if (c !== null) this.drop(c);
    for (const t of [this.layout, this.plots, this.atlas, this.palette]) {
      gl.deleteTexture(t);
    }
  }
}

/** 0 at `a` and under, 1 at `b` and over. */
const between = (a: number, b: number, v: number): number =>
  Math.min(1, Math.max(0, (v - a) / (b - a)));

function placeOf(c: Cache, x: number, y: number): number {
  return (y % c.tall) * c.wide + (x % c.wide);
}

/** The bare numbers of a picture. */
async function picture(url: string): Promise<ImageData> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
