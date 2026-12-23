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
import { burntOf, type Sight, type Sights } from "../nature/Sights";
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

import sightInfo from "resources/atlases/nature-sights.json";
import worldInfo from "resources/atlases/nature-world.json";
import fragSrc from "../shaders/nature/flora.frag.glsl?raw";
import vertSrc from "../shaders/nature/flora.vert.glsl?raw";
import landFragSrc from "../shaders/nature/land.frag.glsl?raw";
import landVertSrc from "../shaders/nature/land.vert.glsl?raw";
import looksSrc from "../shaders/nature/looks.glsl?raw";
import sightFragSrc from "../shaders/nature/sight.frag.glsl?raw";
import sightVertSrc from "../shaders/nature/sight.vert.glsl?raw";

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
/** Frames between two looks at what is not in view yet, and how far around it
 *  that goes, tiles. */
const AHEAD = 12;
const AROUND = 60;
/** From afar, only the middle of the view: half of it, tiles. */
const MIDDLE = [420, 240];
/** ...and while nothing of what is in view is known yet. */
const FIRST = 6;

/** Seconds between two lots of chunks drawn again for the season to show, and
 *  how many lots all of the view is. */
const TURNS = 1;
const LOTS = 12;
/** Seconds between two looks at where the army stands. */
const MARCHES = 1;
/** Chunks a frame while another size of the cache is made ready. */
const READIED = 60;
/** A chunk that is not to be seen lies there. */
const NOWHERE = -1e5;
/** Times a second that flames flicker. */
const FLICKERS = 6;
/** ...and that water moves where it falls, from that many screen pixels a tile
 *  on. */
const FALLS = 6;
const FALLS_FROM = 6;
/** Numbers to a part of a sight: sight.vert.glsl. */
const PART = 12;
/** Seconds a chunk takes to appear when it was in view before it was known. */
const APPEARS = 0.7;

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
  /** The chunk in each place, -1 none or one that has changed since, the one
   *  whose picture is still there, and when it was drawn, seconds. */
  holds: Int32Array;
  shows: Int32Array;
  drawn: Float32Array;
}

export class NaturePass {
  private flora: Flora | null = null;
  private readonly program: WebGLProgram;
  private readonly uniforms: (name: string) => WebGLUniformLocation | null;
  private readonly land: WebGLProgram;
  private readonly landUniforms: (name: string) => WebGLUniformLocation | null;
  private readonly sight: WebGLProgram;
  private readonly sightUniforms: (name: string) => WebGLUniformLocation | null;
  private readonly quad: WebGLBuffer;
  /** Chunks in view, and those to draw into the cache. */
  private readonly inView: Instances;
  private readonly toDraw: Instances;
  /** Known places (nature/Sights.ts), a part to each chunk they lie in. */
  private readonly parts: Instances;
  private sightAtlas: WebGLTexture | null = null;
  private fell = 0;
  /** Another cache is being made ready, or was a frame ago. */
  private partly = false;
  private still = false;
  private layout: WebGLTexture | null = null;
  private plots: WebGLTexture | null = null;
  private atlas: WebGLTexture | null = null;
  private palette: WebGLTexture | null = null;
  private cache: Cache | null = null;
  /** The next one, while it is made ready. */
  private coming: Cache | null = null;
  private readonly largest: number;
  private count = 0;
  /** When each chunk appeared, seconds; 0 before that. */
  private born = new Float32Array(0);
  /** The chunks in view, what they were found by, and until when some of
   *  them are still coming up. */
  private at: number[] = [];
  private was = "";
  private fading = 0;
  /** Some of the chunks in view are to be drawn again. */
  private dirty = true;
  /** How thick the army stands at the corners of each: when that was last
   *  asked, of what, and how much of the trees it takes at most. */
  private readonly armyBuf: WebGLBuffer;
  private marched = -1;
  private asked = 0;
  private most = 0;
  /** When flames and leaves were last drawn again, seconds. */
  private flared = 0;
  private turned = 0;
  private turn = 0;
  private frame = 0;
  private last = 0;
  private zoom = 1;
  private range = SEEN.full;
  private seasons: Seasons = NO_SEASONS;
  private army: ArmyTintState | null = null;
  private gone = false;
  private readonly start = performance.now();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    /** A picture of colours (setSeasons), until the frost is there. */
    private readonly spare: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly soil: Soil,
    private readonly sights: Sights,
  ) {
    const rows = Math.ceil(mapH / CHUNK_H) * PLOTS[0];
    this.program = createProgram(
      gl,
      shaderSrc(vertSrc, { CHUNK_W, CHUNK_H, PX }),
      shaderSrc(withLooks(fragSrc), {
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
    this.sight = createProgram(
      gl,
      shaderSrc(sightVertSrc, { CHUNK_W, CHUNK_H, PX }),
      shaderSrc(withLooks(sightFragSrc), {
        PX,
        SHADES,
        SIGHTS_W: sightInfo.size[0],
        SIGHTS_H: sightInfo.size[1],
        M_SHADOW: PLANT_MATERIALS.indexOf("shadow"),
        M_FALL: PLANT_MATERIALS.indexOf("fall"),
        M_WATER: PLANT_MATERIALS.indexOf("turq"),
      }),
      "NaturePass.sight",
    );
    this.sightUniforms = uniformsOf(gl, this.sight);
    this.largest = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    this.inView = this.instances([3]);
    this.toDraw = this.instances([2]);
    this.parts = this.instances([4, 4, 4]);
    this.armyBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.inView.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.armyBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
  }

  /** `sizes`: of what each instance is told, one after the other. */
  private instances(sizes: readonly number[]): Instances {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    const buf = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const all = sizes.reduce((n, size) => n + size, 0) * 4;
    let from = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, size, gl.FLOAT, false, all, from);
      gl.vertexAttribDivisor(1 + i, 1);
      from += size * 4;
    });
    gl.bindVertexArray(null);
    return { vao, buf };
  }

  /** Only the Earth is known tree by tree: fetched when a game is on it. */
  async load(): Promise<Flora | null> {
    const [world, atlas, palette, sights] = await Promise.all(
      ["world", "atlas", "palette", "sights"].map((name) =>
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
    this.sightAtlas = this.colours(sights);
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

  /** Whether water falls, or only seems to. */
  setStill(still: boolean): void {
    this.still = still;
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
    const { flora } = this;
    if (flora === null) return;
    flora.tick(clock);
    // One of the known places a turn: is it built on, does it heal.
    const other = this.sights.tend(clock, flora.harms);
    if (!other) return;
    this.forget(flora, this.sights.chunksOf(other));
    this.was = "";
  }

  hide(): void {
    this.count = 0;
    this.was = "";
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
      // What one is most likely to come nearer to.
      const x = (view.minX + view.maxX) / 2;
      const y = (view.minY + view.maxY) / 2;
      this.lookAhead(flora, {
        minX: Math.max(view.minX, x - MIDDLE[0]),
        maxX: Math.min(view.maxX, x + MIDDLE[0]),
        minY: Math.max(view.minY, y - MIDDLE[1]),
        maxY: Math.min(view.maxY, y + MIDDLE[1]),
      });
      return;
    }
    const budget = this.count === 0 ? FIRST : usual;
    this.send(flora, flora.work(view, clock + budget), view);
    this.lookAhead(flora, {
      minX: view.minX - AROUND,
      minY: view.minY - AROUND,
      maxX: view.maxX + AROUND,
      maxY: view.maxY + AROUND,
    });
    const cell = (v: number, side: number, end: number) =>
      Math.min(end - 1, Math.max(0, Math.floor(v / side)));
    const x0 = cell(view.minX, CHUNK_W, flora.wide);
    const x1 = cell(view.maxX, CHUNK_W, flora.wide);
    const y0 = cell(view.minY, CHUNK_H, flora.tall);
    const y1 = cell(view.maxY, CHUNK_H, flora.tall);
    this.fits(x1 - x0 + 1, y1 - y0 + 1);
    const now = this.seconds();
    const is = `${x0} ${y0} ${x1} ${y1} ${flora.version}`;
    const moved = is !== this.was;
    if (moved) {
      this.was = is;
      const at: number[] = [];
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (flora.shows(x, y) || this.sights.shows(y * flora.wide + x)) {
            at.push(x, y);
          }
        }
      }
      this.at = at;
      this.count = at.length / 2;
      this.dirty = true;
    }
    if (this.count === 0) return;
    this.bringUp(flora, now);
    const partly = this.coming !== null;
    if (moved || partly || this.partly || this.fading > 0) {
      this.partly = partly;
      this.tell(flora, now);
      // Told once more after the last has come, or it stays half there.
      if (now >= this.fading) this.fading = 0;
    }
    // Where nobody marched, what was sent last still holds.
    const most = 0.8 - 0.4 * between(5, 9, zoom);
    const { army } = this;
    const version = army?.places.version ?? 0;
    const marched = version !== this.marched && now - this.asked > MARCHES;
    if (!moved && !marched && most === this.most) return;
    this.most = most;
    this.marched = version;
    this.asked = now;
    this.thinOut(army, x0, y0, x1, y1);
  }

  /** The next chunk around, now and then. */
  private lookAhead(flora: Flora, view: Bounds): void {
    this.frame = (this.frame + 1) % AHEAD;
    if (this.frame === 0) this.send(flora, flora.ahead(view), null);
  }

  /** The chunks in view, and how much of each is there. */
  private tell(flora: Flora, now: number): void {
    const { gl, at, count: n, cache } = this;
    const data = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const [x, y] = [at[k * 2], at[k * 2 + 1]];
      data[k * 3] = x;
      data[k * 3 + 1] = y;
      const key = y * flora.wide + x;
      const born = this.born[key];
      // Its place in the cache still has the trees of somewhere else, as after
      // a jump across the world: nowhere, until its own are drawn.
      if (cache !== null && cache.shows[placeOf(cache, x, y)] !== key) {
        data[k * 3] = NOWHERE;
      }
      data[k * 3 + 2] = Math.min(1, (now - born) / APPEARS);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inView.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }

  /** How much of the trees the army takes the place of, at each corner of the
   *  chunks in view: a dark ground is troops, nothing may be taken for it. */
  private thinOut(
    army: ArmyTintState | null,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): void {
    const { gl, at, count: n, most } = this;
    const wide = x1 - x0 + 2;
    const all = new Float32Array(wide * (y1 - y0 + 2));
    for (let y = y0, c = 0; army !== null && y <= y1 + 1; y++) {
      const j = y * CHUNK_H;
      for (let x = x0; x <= x1 + 1; x++, c++) {
        const i = x * CHUNK_W;
        const dark =
          army.places.denseAt(i - 4, j - 4) +
          army.places.denseAt(i + 4, j - 4) +
          army.places.denseAt(i - 4, j + 4) +
          army.places.denseAt(i + 4, j + 4);
        if (dark > 0) all[c] = most * between(0.04, 0.36, dark / 4);
      }
    }
    const data = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) {
      const c = (at[k * 2 + 1] - y0) * wide + at[k * 2] - x0;
      data[k * 4] = all[c];
      data[k * 4 + 1] = all[c + 1];
      data[k * 4 + 2] = all[c + wide];
      data[k * 4 + 3] = all[c + wide + 1];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.armyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }

  /** A cache as large as the view, of the size plants are seen in. */
  private fits(wide: number, tall: number): void {
    // How many of its pixels there are to one of the screen's.
    const blur = PX / this.zoom;
    let coarse = blur > 2.4 ? 4 : blur > 1.35 ? 2 : 1;
    const side = Math.max(wide * CHUNK_W, tall * CHUNK_H) * PX;
    while (coarse < 4 && side / coarse > this.largest) coarse *= 2;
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
      shows: new Int32Array(n).fill(-1),
      drawn: new Float32Array(n),
    };
  }

  private drop(c: Cache): void {
    this.gl.deleteFramebuffer(c.fbo);
    this.gl.deleteTexture(c.tex);
  }

  /** The chunks in view are in the cache, as they look now. */
  private bringUp(flora: Flora, now: number): void {
    const { coming, cache, at } = this;
    if (coming !== null) {
      // The old one goes on being shown meanwhile, unless there is none.
      const list = this.missing(coming, flora, at);
      const first = cache === null ? list : list.slice(0, READIED * 2);
      this.paint(coming, first);
      if (first.length === list.length) {
        if (cache !== null) this.drop(cache);
        this.cache = coming;
        this.coming = null;
      }
      this.dirty = true;
      if (cache === null || this.coming === null) return;
      // Too small for all of the view: what it can't hold shows later.
      if (cache.wide * cache.tall < at.length / 2) return;
    }
    if (this.cache === null) return;
    const burns = flora.fires > 0 && now - this.flared > 1 / FLICKERS;
    const turns = now - this.turned > TURNS;
    if (this.dirty || burns || turns) {
      this.dirty = false;
      if (burns) this.flared = now;
      const list = this.missing(this.cache, flora, at);
      if (turns) this.leaves(this.cache, list, now);
      this.paint(this.cache, list);
    }
    if (this.still || this.zoom < FALLS_FROM || this.range !== SEEN.full) {
      return;
    }
    if (now - this.fell < 1 / FALLS) return;
    this.fell = now;
    this.place(this.cache, at, ({ falls }) => falls);
  }

  /** Some more chunks, by turns: leaves turn and snow falls. */
  private leaves(c: Cache, list: number[], now: number): void {
    const { at } = this;
    const n = at.length / 2;
    this.turned = now;
    for (let k = Math.ceil(n / LOTS); k > 0; k--) {
      this.turn = (this.turn + 1) % n;
      const [x, y] = [at[this.turn * 2], at[this.turn * 2 + 1]];
      if (now - c.drawn[placeOf(c, x, y)] > 2) list.push(x, y);
    }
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
    this.dirty = true;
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
      c.shows[place] = c.holds[place];
      c.drawn[place] = now;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.toDraw.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(at), gl.DYNAMIC_DRAW);
    this.onto(c);
    gl.useProgram(this.program);
    gl.uniform2f(u("uSlots"), c.wide, c.tall);
    gl.uniform1f(u("uNow"), now);
    gl.uniform1i(u("uCoarse"), c.coarse);
    setSeasons(gl, u, this.seasons, 4, this.spare);
    this.reads(u, [
      ["uLayout", this.layout],
      ["uPlots", this.plots],
      ["uAtlas", this.atlas],
      ["uPalette", this.palette],
    ]);
    gl.bindVertexArray(this.toDraw.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, at.length / 2);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.place(c, at);
  }

  /** Draws the known places of these chunks over what grows there. */
  private place(
    c: Cache,
    at: readonly number[],
    which: (s: Sight) => boolean = () => true,
  ): void {
    const { gl, sights, sightUniforms: u, flora } = this;
    const data: number[] = [];
    const [cw, ch] = [CHUNK_W * PX, CHUNK_H * PX];
    for (let k = 0; k < at.length; k += 2) {
      const [i, j] = [at[k], at[k + 1]];
      for (const s of sights.in(j * flora!.wide + i) ?? []) {
        if (!s.stands || !which(s)) continue;
        data.push(
          Math.max(s.x, i * cw),
          Math.max(s.y, j * ch),
          Math.min(s.x + s.w, (i + 1) * cw),
          Math.min(s.y + s.h, (j + 1) * ch),
          ...[s.x, s.y, ...s.from, i, j, burntOf(s), s.isle ? 1 : 0],
        );
      }
    }
    if (data.length === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.parts.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    this.onto(c);
    gl.useProgram(this.sight);
    gl.uniform2f(u("uSlots"), c.wide, c.tall);
    gl.uniform1f(u("uNow"), this.still ? 0 : this.seconds());
    gl.uniform1i(u("uCoarse"), c.coarse);
    setSeasons(gl, u, this.seasons, 4, this.spare);
    this.reads(u, [
      ["uSights", this.sightAtlas],
      ["uPalette", this.palette],
    ]);
    gl.bindVertexArray(this.parts.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, data.length / PART);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private onto(c: Cache): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
    gl.viewport(
      0,
      0,
      (c.wide * CHUNK_W * PX) / c.coarse,
      (c.tall * CHUNK_H * PX) / c.coarse,
    );
    gl.disable(gl.BLEND);
  }

  private reads(
    u: (name: string) => WebGLUniformLocation | null,
    textures: readonly (readonly [string, WebGLTexture | null])[],
  ): void {
    const { gl } = this;
    textures.forEach(([name, tex], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(u(name), i);
    });
  }

  private send(
    flora: Flora,
    chunks: readonly number[],
    view: Bounds | null,
  ): void {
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
          view !== null &&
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
    gl.deleteProgram(this.sight);
    for (const { vao, buf } of [this.inView, this.toDraw, this.parts]) {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buf);
    }
    gl.deleteBuffer(this.quad);
    gl.deleteBuffer(this.armyBuf);
    for (const c of [this.cache, this.coming]) if (c !== null) this.drop(c);
    const { layout, plots, atlas, palette, sightAtlas } = this;
    for (const t of [layout, plots, atlas, palette, sightAtlas]) {
      gl.deleteTexture(t);
    }
  }
}

const withLooks = (source: string): string =>
  withSeasons(source).replace("#include_looks", looksSrc);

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
