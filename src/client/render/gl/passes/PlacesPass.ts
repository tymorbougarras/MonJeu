/**
 * PlacesPass — the towns, fields and works of the world, drawn from their plan
 * (places/PlaceMap.ts): the ground first, under the armies and the borders,
 * then what stands on it, the northernmost first. Two draw calls; nothing is
 * planned, sent or drawn out of view, and nothing at all from so far away that
 * a house is less than a pixel.
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import type { KnownWays } from "../../../view/MotionPlanResolver";
import { buildingsOf } from "../../frame/UnitStates";
import type { MemorialVisual, UnitState, WonderVisual } from "../../types";
import { STRUCTURE_TYPES, UT_CITY } from "../../types";
import { BRIGHTEST, DIMMEST } from "../countries/Fortunes";
import { CELL } from "../effects/FrontLines";
import {
  type InfluenceBoard,
  isCalledUp,
  type Shown,
  withInfluence,
} from "../influence/InfluenceBoard";
import type { Flora, Soil } from "../nature/Flora";
import type { Keeper } from "../nature/Sights";
import {
  type Crossing,
  Crossings,
  type Gate,
  signOf,
  type Tracks,
} from "../places/Crossings";
import { HEM } from "../places/Estate";
import { inDepth } from "../places/order";
import { PAINT_ROWS, paintsOf } from "../places/Paints";
import type { Pins } from "../places/Pins";
import { PICTURES, PLACE_MATERIALS, PX } from "../places/PlaceAtlas";
import {
  type Bounds,
  LONG_AGO,
  PlaceMap,
  type Planned,
  SINKS,
  type Square,
} from "../places/PlaceMap";
import {
  type Claims,
  Ground,
  Held,
  type Land,
  overlap,
  type Patch,
  ROAM,
  type Rect,
  type Site,
  type Span,
  Spare,
  type Standing,
  type Thing,
} from "../places/Plan";
import type { Ravages } from "../places/Ravages";
import { WILD_FROM_ZOOM } from "../places/Wild";
import type { Scar } from "../traces/WarScars";
import { getPaletteSize } from "../utils/ColorUtils";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import {
  NO_SEASONS,
  type Seasons,
  setSeasons,
  withSeasons,
} from "../utils/Season";
import type { Daylight } from "../utils/SunPosition";
import { TILE_DEFINES } from "../utils/TileCodec";
import { CrossingPass, GATES_FROM_ZOOM } from "./CrossingPass";
import type { EffectLevel } from "./EffectsPass";
import { RoadLayer } from "./RoadLayer";
import type { LaidPicture } from "./SeasonsPass";

import groundFragSrc from "../shaders/places/ground.frag.glsl?raw";
import groundVertSrc from "../shaders/places/ground.vert.glsl?raw";
import standingFragSrc from "../shaders/places/standing.frag.glsl?raw";
import standingVertSrc from "../shaders/places/standing.vert.glsl?raw";
import type { Strip } from "../units/Flights";

/** Below this many screen pixels a tile, the map shows tokens only. */
export const PLACES_FROM_ZOOM = 1.1;
const FLOATS = 8;
const FRAMES_A_SECOND = 5;
/** While places are being laid out, what is in view is sent this often, s. */
const RESEND = 0.3;
/** Milliseconds of planning a frame, or this share of a slow one. */
const BUDGET = 2;
const SHARE = 0.05;
const MOST = 8;
/** Ticks between two looks at what new rails run through. */
const RAILS_EVERY = 5;
/** What lies over what, on the ground: fields first, squares last. */
const LAYERS: readonly (readonly Ground[])[] = [
  [Ground.Fields, Ground.Wheat, Ground.Rows, Ground.Bloom, Ground.Pond],
  [Ground.Rubble, Ground.Yard],
  [Ground.Pier, Ground.Down, Ground.Up],
  [Ground.Runway, Ground.RunwayUp, Ground.Plaza],
];
const layerOf = new Map(LAYERS.flatMap((l, i) => l.map((k) => [k, i])));

/** Zoom from which roads have level crossings: that of the drawn tracks
 *  (railDetailZoom). */
const CROSSINGS_FROM_ZOOM = 4;

/** What shows of a square of the map. */
interface Sorted {
  readonly version: number;
  /** What was asked for: how near, how much. */
  readonly asked: string;
  readonly spans: readonly Span[];
  /** By layer, the lowest first. */
  readonly layers: readonly (readonly Patch[])[];
  readonly things: readonly Thing[];
}

/** Zooms at which more of what stands is sent. */
const NEAR = [1.5, 2.1, 2.9, 4];
/** What of the wild and the traffic is drawn, by the map's quality. */
interface Scenery {
  /** The most dispensable thing that is still there, 0 none of them. */
  spare: Spare | 0;
  /** How much nearer than at full quality one has to be to see it. */
  nearer: number;
  /** Zooms from which cars drive, and cables hang. */
  cars: number;
  cables: number;
}
/** Fortunes.lights as a texture (CountriesPass). */
export interface LampsTexture {
  readonly texture: WebGLTexture;
  readonly wide: number;
  readonly rows: number;
}

const SCENERY: Record<EffectLevel, Scenery> = {
  full: { spare: Spare.Early, nearer: 1, cars: 2.7, cables: 2.5 },
  light: { spare: Spare.Late, nearer: 1.5, cars: 4.2, cables: 3.5 },
  least: { spare: 0, nearer: Infinity, cars: Infinity, cables: Infinity },
};

function isSite(u: UnitState): boolean {
  return u.isActive && STRUCTURE_TYPES.has(u.unitType);
}

export class PlacesPass {
  private readonly map: PlaceMap;
  private readonly start = performance.now();
  private readonly ground: WebGLProgram;
  private readonly standing: WebGLProgram;
  private readonly groundUniforms: (
    name: string,
  ) => WebGLUniformLocation | null;
  private readonly standingUniforms: (
    name: string,
  ) => WebGLUniformLocation | null;
  private readonly groundVao: WebGLVertexArrayObject;
  private readonly standingVao: WebGLVertexArrayObject;
  private readonly roofVao: WebGLVertexArrayObject;
  private readonly groundBuf: WebGLBuffer;
  private readonly standingBuf: WebGLBuffer;
  private readonly roofBuf: WebGLBuffer;
  private readonly quad: WebGLBuffer;
  private readonly atlas: WebGLTexture;
  private readonly table: WebGLTexture;
  private readonly paints: WebGLTexture;
  private readonly roads: RoadLayer;
  /** Where the roads go over tracks. */
  private readonly crossings: Crossings;
  private readonly crossingPass: CrossingPass;
  /** The arms that have a building where their sign would stand. */
  private bare: ReadonlySet<Gate> = new Set();
  private tracks: () => ReadonlyMap<number, Tracks> = () => new Map();
  /** The buildings the plan knows about. */
  private readonly sites = new Map<number, Site>();
  private told = false;
  private levies: readonly Shown[] = [];
  /** Whose towns were dark when the buildings were last looked at. */
  private called: ReadonlySet<number> = new Set();
  /** Rows of tiles where rails changed since the plan was told. */
  private railsFrom = Infinity;
  private railsTo = -1;
  private atlasReady = false;
  private groundCount = 0;
  private standingCount = 0;
  private roofCount = 0;
  /** The building that follows the cursor. */
  private ghost: Thing | null = null;
  /** What the buffers hold: the squares in view and their versions. */
  private held = -1;
  private seen = "";
  private sentAt = 0;
  private lastFrame = performance.now();
  private zoom = 1;
  private scenery = SCENERY.full;
  private seasons = NO_SEASONS;
  private data = new Float32Array(1024 * FLOATS);

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly paletteTex: WebGLTexture,
    /** R8UI, bit 7: land. */
    private readonly terrainTex: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly land: Land,
  ) {
    this.map = new PlaceMap(land, mapW, mapH, () => this.now());
    const defines = {
      OWNER_MASK: TILE_DEFINES.OWNER_MASK,
      PX,
      ROAM,
      FRAMES_A_SECOND,
      SINKS,
      LONG_AGO,
      HEM,
      CELL,
      BRIGHTEST,
      DIMMEST,
      PALETTE_SIZE: getPaletteSize(),
      ...Object.fromEntries(
        PLACE_MATERIALS.map((name, i) => [`M_${name.toUpperCase()}`, i]),
      ),
    };
    this.ground = createProgram(
      gl,
      shaderSrc(groundVertSrc, defines),
      shaderSrc(withSeasons(groundFragSrc), defines),
      "PlacesPass.ground",
    );
    this.standing = createProgram(
      gl,
      shaderSrc(withInfluence(withSeasons(standingVertSrc)), defines),
      shaderSrc(standingFragSrc, defines),
      "PlacesPass.standing",
    );
    this.groundUniforms = uniformsOf(gl, this.ground);
    this.standingUniforms = uniformsOf(gl, this.standing);

    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    [this.groundVao, this.groundBuf] = this.instances();
    [this.standingVao, this.standingBuf] = this.instances();
    [this.roofVao, this.roofBuf] = this.instances();

    const table = new Float32Array(PICTURES.length * 8);
    for (const p of PICTURES) {
      table.set(
        [...p.at, p.foot[0], p.foot[1], p.frames, p.plot[1]],
        p.index * 8,
      );
    }
    this.table = createTexture2D(gl, {
      width: 2,
      height: PICTURES.length,
      internalFormat: gl.RGBA32F,
      format: gl.RGBA,
      type: gl.FLOAT,
      data: table,
    });
    this.paints = createTexture2D(gl, {
      width: PLACE_MATERIALS.length,
      height: PAINT_ROWS,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: paintsOf(),
    });
    this.atlas = createTexture2D(gl, {
      width: 1,
      height: 1,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: new Uint8Array(4),
    });
    this.roads = new RoadLayer(
      gl,
      this.quad,
      tileTex,
      this.paints,
      mapW,
      mapH,
      defines,
    );
    this.crossings = new Crossings(mapW);
    this.crossingPass = new CrossingPass(
      gl,
      this.quad,
      this.paints,
      mapW,
      mapH,
      defines,
    );
    void this.loadAtlas();
  }

  private instances(): [WebGLVertexArrayObject, WebGLBuffer] {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const buf = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    return [vao, buf];
  }

  private async loadAtlas(): Promise<void> {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = assetUrl("atlases/place-atlas.png");
    await img.decode();
    const gl = this.gl;
    // Numbers, not colours: nobody may touch them on the way.
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(
      gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,
      gl.BROWSER_DEFAULT_WEBGL,
    );
    this.atlasReady = true;
  }

  private now(): number {
    return (performance.now() - this.start) / 1000;
  }

  /** The countries whose people are under arms: their towns are dark. */
  private calledUp(tick: number): ReadonlySet<number> {
    if (this.levies.length === 0 && this.called.size === 0) return this.called;
    return new Set(
      this.levies
        .filter((s) => isCalledUp(s, tick / 10))
        .map((s) => s.visual.target),
    );
  }

  /** Whether that changed since the buildings were last looked at. */
  isLevyNews(tick: number): boolean {
    const now = this.calledUp(tick);
    if (now.size !== this.called.size) return true;
    for (const country of now) if (!this.called.has(country)) return true;
    return false;
  }

  /** The game's buildings as they stand at this tick. */
  update(units: ReadonlyMap<number, UnitState>, tick: number): void {
    const { sites } = this;
    // Told at almost every tick late in the game; a site rarely changed.
    let changed = !this.told;
    const called = this.calledUp(tick);
    this.called = called;
    this.told = true;
    let n = 0;
    for (const u of buildingsOf(units)) {
      if (!isSite(u)) continue;
      n++;
      const was = sites.get(u.id);
      const off =
        (u.disabledEnd ?? 0) > tick ||
        (u.unitType === UT_CITY && called.has(u.ownerID));
      const x = u.pos % this.mapW;
      const y = (u.pos - x) / this.mapW;
      if (
        was?.level === u.level &&
        was.owner === u.ownerID &&
        was.rising === u.underConstruction &&
        was.off === off &&
        was.x === x &&
        was.y === y
      ) {
        continue;
      }
      changed = true;
      sites.set(u.id, {
        id: u.id,
        type: u.unitType,
        level: u.level,
        x,
        y,
        owner: u.ownerID,
        rising: u.underConstruction,
        off,
      });
    }
    if (n !== sites.size) {
      changed = true;
      for (const id of sites.keys()) {
        const u = units.get(id);
        if (u === undefined || !isSite(u)) sites.delete(id);
      }
    }
    if (changed) this.map.update(sites);
  }

  /** Who holds which ground: for those who look for some that is free. */
  get claims(): Claims {
    return this.map.claims;
  }

  /** Where the icon of each building hangs, out of the way of all that. */
  get pins(): Pins {
    return this.map.pins;
  }

  /** The ground of all that people have built in that rectangle: buildings,
   *  streets and roads. In tiles. */
  builtIn(x: number, y: number, w: number, h: number): Rect[] {
    const all = { x: x * PX, y: y * PX, w: w * PX, h: h * PX };
    return this.map.claims
      .hits(all)
      .filter((c) => c.held <= Held.House)
      .map((c) => ({ x: c.x / PX, y: c.y / PX, w: c.w / PX, h: c.h / PX }));
  }

  /** The wonders of the world, with who has each. */
  setMemorials(stones: readonly MemorialVisual[]): void {
    this.map.setMemorials(stones);
  }

  setInfluences(list: readonly Shown[]): void {
    this.levies = list.filter((s) => s.visual.kind === "mobilization");
    this.map.setInfluences(list);
  }

  /** The wonders of the world, with who has each. */
  setWonders(wonders: readonly WonderVisual[]): void {
    this.map.setWonders(wonders);
  }

  /** Once a tick, with the ground that is fought over (TracesPass). */
  tick(tick: number, torn: Iterable<Scar>): void {
    this.map.tick(tick, torn);
    if (tick % RAILS_EVERY !== 0 || this.railsTo < this.railsFrom) return;
    this.map.railsLaid(this.railsFrom, this.railsTo);
    // What stands over them is drawn after the trains.
    this.seats = new WeakMap();
    this.held = -1;
    this.railsFrom = Infinity;
    this.railsTo = -1;
  }

  /** Tracks were laid or taken up in these rows. */
  railsLaid(from = 0, to = this.mapH - 1): void {
    // A line grows for a second: looked at a few times on the way, not at
    // each of its steps.
    // Tracks lie a little beside their tiles too (RailroadPass.railAt).
    this.railsFrom = Math.min(this.railsFrom, Math.max(0, from - 1));
    this.railsTo = Math.max(this.railsTo, Math.min(this.mapH - 1, to + 1));
  }

  /** What the materials look like: a style a row (Paints.ts). */
  materials(): WebGLTexture {
    return this.paints;
  }

  tileTaken(x: number, y: number, from: number): void {
    this.map.taken(x, y, from);
  }

  /** Where that airport has its runways, once somebody has looked at it. */
  runways(airport: number): Strip[] {
    return this.map.runways(airport);
  }

  /** What stands at that point of the map (tiles, and parts of them), of all
   *  that this map quality shows at that zoom. */
  standingAt(x: number, y: number, zoom: number): Standing | null {
    const { spare: most, nearer } = this.scenery;
    if (zoom < PLACES_FROM_ZOOM) return null;
    return this.map.standingAt(x, y, ({ least, spare }) =>
      spare === undefined
        ? least <= zoom
        : spare <= most && Math.max(least, WILD_FROM_ZOOM) * nearer <= zoom,
    );
  }

  /** All that plants have to make room for (NaturePass). */
  soil(): Soil & Keeper {
    const { map, land } = this;
    return {
      land,
      claims: map.claims,
      clear: (wild) => map.clear(wild),
      get ravages() {
        return map.ravages;
      },
    };
  }

  /** What grows, once that is known: it gives way to what is built, and the
   *  wild leaves the woods alone. */
  setWoods(woods: Flora): void {
    this.map.woods = woods;
    this.map.claims.onChange = (ground) => woods.changed(ground);
  }

  /** Something blew up there, felt that far around, tiles. */
  struck(x: number, y: number, far: number): void {
    this.map.ravages.struck(x, y, far);
  }

  /** The woods burn there: so do the houses beside them, a little. */
  singed(x: number, y: number): void {
    this.map.ravages.singed(x, y);
  }

  /** What war has done so far: it outlives the pass. */
  setRavages(ravages: Ravages): void {
    this.map.ravages = ravages;
  }

  /** Shows the building being placed where it would stand, or none. */
  setGhost(planned: Planned | null): void {
    this.ghost = planned && this.map.planned(planned);
  }

  /** How much of the wild there is (the map's quality). */
  setLevel(level: EffectLevel): void {
    this.scenery = SCENERY[level];
    this.seen = "";
  }

  /** Woods turn and roofs whiten with them. */
  setSeasons(seasons: Seasons): void {
    this.seasons = seasons;
  }

  /** Where to ask for all the tracks there are (RailroadPass). */
  setTracks(tracks: () => ReadonlyMap<number, Tracks>): void {
    this.tracks = tracks;
  }

  /** Once a tick: the trains that come to the crossings in view. */
  tickCrossings(
    units: ReadonlyMap<number, UnitState>,
    ways: KnownWays,
    tick: number,
    tailOf: (engine: number) => number | undefined,
  ): void {
    this.crossings.tick(units, ways, tick, tailOf);
  }

  /** Draws nothing until the next prepare(). */
  hide(): void {
    this.groundCount = this.standingCount = this.roofCount = 0;
    this.roads.send([]);
    this.crossings.clear();
    this.crossingPass.send([]);
    this.seen = "";
  }

  /** Plans and sends what is in view. Call before the draws. `game`: seconds
   *  of the game. */
  prepare(view: Bounds, zoom: number, game: number): void {
    this.zoom = zoom;
    if (zoom < PLACES_FROM_ZOOM) {
      this.hide();
      return;
    }
    this.gather(view, zoom);
    this.crossings.step(game);
    this.roads.sendCars();
    this.crossingPass.send(this.crossings.all, this.bare);
  }

  private gather(view: Bounds, zoom: number): void {
    const now = performance.now();
    const share = (now - this.lastFrame) * SHARE;
    this.lastFrame = now;
    const budget = Math.min(MOST, Math.max(BUDGET, share));
    const { nearer } = this.scenery;
    const wildFrom = WILD_FROM_ZOOM * nearer;
    const most = zoom < wildFrom ? 0 : this.scenery.spare;
    this.map.work(view, zoom, budget, wildFrom);
    // Towers reach up into view from below it.
    const wide = {
      minX: view.minX - 12,
      minY: view.minY - 12,
      maxX: view.maxX + 12,
      maxY: view.maxY + 12,
    };
    // Small things are not even sent while the map is too far off for them.
    const near = NEAR.findIndex((z) => zoom < z);
    const from = near < 0 ? Infinity : NEAR[near];
    const { ghost } = this;
    const planned = ghost && `${ghost.picture.index},${ghost.x},${ghost.y}`;
    const seen = `${near}|${most}|${planned}|${ghost?.state}|${this.map.framing(wide)}`;
    const held = this.map.changes(wide);
    if (seen === this.seen) {
      if (held === this.held || this.now() - this.sentAt < RESEND) return;
    }
    this.seen = seen;
    this.held = held;
    this.sentAt = this.now();
    const shown = ({ least, spare }: { least: number; spare?: Spare }) =>
      spare === undefined
        ? least * 0.85 < from
        : spare <= most && least * 0.85 * nearer < from;
    const asked = `${near}|${most}|${nearer}`;
    const squares = [...this.map.inside(wide)].map(([, s]) =>
      this.sorted(s, asked, shown),
    );
    const spans = squares.flatMap((s) => s.spans);
    if (zoom < CROSSINGS_FROM_ZOOM || zoom < this.scenery.cars) {
      this.crossings.clear();
    } else this.crossings.look(spans, this.tracks());
    this.roads.send(spans, this.crossings.queues);
    const patches = LAYERS.flatMap((_, i) =>
      squares.flatMap((s) => s.layers[i]),
    );
    const things = inDepth(squares.map((s) => s.things));
    this.bare = noRoomForSigns(this.crossings.all, things);
    // Over all the rest: it is what the player looks at.
    if (ghost !== null) things.push(ghost);
    const roofs = roofsOf(things, this.seatOf);
    const over = new Set(roofs);
    const under = things.filter((t) => !over.has(t));
    this.groundCount = patches.length;
    this.standingCount = under.length;
    this.roofCount = roofs.length;
    const longest = Math.max(patches.length, things.length);
    const need = longest * FLOATS;
    if (this.data.length < need) this.data = new Float32Array(need * 1.5);
    const { data, gl } = this;
    patches.forEach((p, i) => {
      // One that is taken up again carries when, below zero.
      const when = p.gone !== 0 ? -p.gone : p.born;
      const more = p.only + 4096 * Math.round(p.least * 4);
      const at = i * FLOATS;
      data[at] = p.x;
      data[at + 1] = p.y;
      data[at + 2] = p.w;
      data[at + 3] = p.h;
      data[at + 4] = looksOf(p);
      data[at + 5] = more;
      data[at + 6] = p.seed;
      data[at + 7] = when;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.groundBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      data.subarray(0, patches.length * FLOATS),
      gl.DYNAMIC_DRAW,
    );
    this.sendThings(this.standingBuf, under);
    this.sendThings(this.roofBuf, roofs);
  }

  private sendThings(buf: WebGLBuffer, things: readonly Thing[]): void {
    const { data, gl } = this;
    things.forEach((t, i) => {
      const [fx, fy] = t.picture.foot;
      const at = i * FLOATS;
      data[at] = Math.round(t.x - fx);
      data[at + 1] = Math.round(t.y - fy);
      data[at + 2] = t.picture.index + 1024 * t.afloat;
      data[at + 3] = dressOf(t);
      data[at + 4] = t.seed;
      data[at + 5] = t.least;
      data[at + 6] = t.born;
      data[at + 7] = t.gone;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      data.subarray(0, things.length * FLOATS),
      gl.DYNAMIC_DRAW,
    );
  }

  private readonly sortedSquares = new WeakMap<Square, Sorted>();
  /** Where each thing stands, until its square or the tracks change. */
  private seats = new WeakMap<Thing, Seat>();

  private readonly seatOf = (t: Thing): Seat => {
    let seat = this.seats.get(t);
    if (seat === undefined) {
      seat = seatOf(t, (x, y) => this.land.taken(x, y));
      this.seats.set(t, seat);
    }
    return seat;
  };

  /** What shows of a square; most don't change between two sends. */
  private sorted(
    square: Square,
    asked: string,
    shown: (what: { least: number; spare?: Spare }) => boolean,
  ): Sorted {
    const { version } = square;
    const was = this.sortedSquares.get(square);
    if (was?.version === version && was.asked === asked) return was;
    if (was?.version !== version) {
      for (const t of square.things) this.seats.delete(t);
    }
    const layers: Patch[][] = LAYERS.map(() => []);
    for (const p of square.patches) {
      if (shown(p)) layers[layerOf.get(p.kind)!].push(p);
    }
    const sorted = {
      version,
      asked,
      spans: square.spans.filter(shown),
      layers,
      things: square.things.filter(shown),
    };
    this.sortedSquares.set(square, sorted);
    return sorted;
  }

  /** The ground, darkened by the night with the rest of the land. */
  drawGround(camera: Float32Array): void {
    this.drawPatches(camera);
    this.roads.drawRoads(camera, this.now(), this.zoom);
  }

  private drawPatches(camera: Float32Array): void {
    if (this.groundCount === 0) return;
    const { gl, groundUniforms: u } = this;
    gl.useProgram(this.ground);
    gl.uniformMatrix3fv(u("uCamera"), false, camera);
    gl.uniform1f(u("uNow"), this.now());
    setSeasons(gl, u, this.seasons, 3, this.paints);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.uniform1i(u("uTiles"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.paints);
    gl.uniform1i(u("uPaints"), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex);
    gl.uniform1i(u("uTerrain"), 2);
    gl.uniform1f(u("uZoom"), this.zoom);
    gl.bindVertexArray(this.groundVao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.groundCount);
    gl.bindVertexArray(null);
  }

  /** What stands on it, in its own light; `game`: seconds of the game. */
  drawStanding(
    camera: Float32Array,
    light: Daylight,
    game: number,
    influences: InfluenceBoard,
    laid: LaidPicture | null,
  ): void {
    const { roads, scenery, zoom } = this;
    roads.drawBridges(camera, this.now(), zoom, game, light);
    if (zoom > scenery.cars) {
      roads.drawCars(camera, this.now(), zoom, game, light, laid);
    }
    this.drawThings(
      this.standingVao,
      this.standingCount,
      ...([camera, light, game, influences] as const),
    );
    if (zoom > scenery.cables) {
      roads.drawCables(camera, this.now(), zoom, light);
    }
  }

  /** What people drive on over the tracks, between their bed and their rails;
   *  `shows`: how much of them does. */
  drawDecks(camera: Float32Array, shows: number, light: Daylight): void {
    this.crossingPass.drawDecks(camera, this.zoom, shows, light);
  }

  /** The arms of the crossings, once the trains are drawn. */
  drawGates(camera: Float32Array, light: Daylight, game: number): void {
    if (this.zoom < GATES_FROM_ZOOM * this.scenery.nearer) return;
    this.crossingPass.drawGates(camera, this.zoom, game, light);
  }

  /** How bright the windows are: by square of the map, then by country. */
  private lamps: LampsTexture | null = null;
  setLamps(lamps: LampsTexture): void {
    this.lamps = lamps;
  }

  /** What stands over tracks, once the trains are drawn: they go through it,
   *  or behind it. */
  drawRoofs(
    camera: Float32Array,
    light: Daylight,
    game: number,
    influences: InfluenceBoard,
  ): void {
    this.drawThings(
      this.roofVao,
      this.roofCount,
      ...([camera, light, game, influences] as const),
    );
  }

  private drawThings(
    vao: WebGLVertexArrayObject,
    count: number,
    camera: Float32Array,
    { sun, ambient, night }: Daylight,
    game: number,
    influences: InfluenceBoard,
  ): void {
    if (count === 0 || !this.atlasReady) return;
    const { gl, standingUniforms: u } = this;
    gl.useProgram(this.standing);
    gl.uniformMatrix3fv(u("uCamera"), false, camera);
    gl.uniform1f(u("uNow"), this.now());
    setSeasons(gl, u, this.seasons, 5, this.paints);
    gl.uniform1f(u("uZoom"), this.zoom);
    gl.uniform2f(u("uMapSize"), this.mapW, this.mapH);
    gl.uniform1i(u("uSunMode"), sun.mode === "sun" ? 1 : 0);
    if (sun.mode === "sun") {
      gl.uniform2f(u("uSun"), sun.longitude, sun.declination);
    }
    gl.uniform1f(u("uAmbient"), ambient);
    gl.uniform1f(u("uNightAmbient"), night);
    const textures: [string, WebGLTexture][] = [
      ["uTiles", this.tileTex],
      ["uTable", this.table],
      ["uAtlas", this.atlas],
      ["uPalette", this.paletteTex],
      ["uPaints", this.paints],
    ];
    // None: any texture of the same kind will do.
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, this.lamps?.texture ?? this.paints);
    gl.uniform1i(u("uLamps"), 6);
    gl.uniform2i(u("uLampsAt"), this.lamps?.wide ?? 0, this.lamps?.rows ?? 0);
    textures.forEach(([name, tex], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(u(name), i);
    });
    // 5 is the frost, 6 the lamps.
    influences.use(u, 7, game);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    this.roads.dispose();
    this.crossingPass.dispose();
    gl.deleteProgram(this.ground);
    gl.deleteProgram(this.standing);
    gl.deleteVertexArray(this.groundVao);
    gl.deleteVertexArray(this.standingVao);
    gl.deleteVertexArray(this.roofVao);
    const { quad, groundBuf, standingBuf, roofBuf } = this;
    for (const b of [quad, groundBuf, standingBuf, roofBuf]) gl.deleteBuffer(b);
    for (const t of [this.atlas, this.table, this.paints]) gl.deleteTexture(t);
  }
}

/** The arms whose sign would stand in the wall of a building, or behind it:
 *  they do without. */
export function noRoomForSigns(
  crossings: readonly Crossing[],
  things: readonly Thing[],
): Set<Gate> {
  const bare = new Set<Gate>();
  for (const { gates } of crossings) {
    for (const gate of gates) {
      const [x, y] = signOf(gate);
      const inside = (t: Thing) => {
        if (t.wild || t.roam || t.boat || t.y < y) return false;
        const { at, foot } = t.picture;
        const left = t.x - foot[0];
        return t.y - foot[1] < y && left - SIGN < x && x < left + at[2] + SIGN;
      };
      if (things.some(inside)) bare.add(gate);
    }
  }
  return bare;
}

/** Where a thing stands. */
export interface Seat {
  /** What its picture covers. */
  area: Rect;
  /** Whether trains go in under it, or behind. */
  tracks: boolean;
}

/** `rails`: whether there are any on a tile. */
export function seatOf(
  t: Thing,
  rails: (x: number, y: number) => boolean,
): Seat {
  const area = areaOf(t);
  return {
    area,
    tracks: !t.roam && !t.boat && hasRails(area, t.y, rails),
  };
}

/** Pixels: wider than most pictures. */
const COLUMN = 64;
/** Half as wide as the sign of a crossing. */
const SIGN = 2;

/** What trains go in under, or behind, and what stands before that; `things`:
 *  the northernmost first, as what comes out. */
export function roofsOf(
  things: readonly Thing[],
  seat: (t: Thing) => Seat,
): Thing[] {
  const roofs: Thing[] = [];
  // Those of each column, and those drawn further back than they stand, out of
  // the order of the others.
  const columns = new Map<number, Thing[]>();
  const back: Thing[] = [];
  for (const t of things) {
    // A halt is open: it has tracks beside it, not under it.
    if (t.station && t.picture.name.endsWith("_halt")) continue;
    const { area, tracks } = seat(t);
    const covers = (roof: Thing) => overlap(seat(roof).area, area);
    const from = Math.floor(area.x / COLUMN);
    const to = Math.floor((area.x + area.w - 1) / COLUMN);
    let over = tracks || back.some(covers);
    for (let c = from; c <= to && !over; c++) {
      const column = columns.get(c);
      if (column === undefined) continue;
      for (let i = column.length - 1; i >= 0 && !over; i--) {
        // Nothing so far north reaches down to it.
        if (column[i].y <= t.y - TALLEST) break;
        over = covers(column[i]);
      }
    }
    if (!over) continue;
    roofs.push(t);
    if (t.behind) {
      back.push(t);
      continue;
    }
    for (let c = from; c <= to; c++) {
      const column = columns.get(c);
      if (column === undefined) columns.set(c, [t]);
      else column.push(t);
    }
  }
  return roofs;
}

/** Whether tracks run behind or through what has this picture and stands on
 *  that row, not before it. */
function hasRails(
  { x, y, w }: Rect,
  south: number,
  rails: (x: number, y: number) => boolean,
): boolean {
  const toX = Math.floor((x + w - 1) / PX);
  const toY = Math.floor((south - PX / 2) / PX);
  for (let ty = Math.floor(y / PX); ty <= toY; ty++) {
    for (let tx = Math.floor(x / PX); tx <= toX; tx++) {
      if (rails(tx, ty)) return true;
    }
  }
  return false;
}
/** No picture is taller, rows. */
const TALLEST = Math.max(...PICTURES.map((p) => p.foot[1]));

function areaOf({ picture: { at, foot }, x, y }: Thing): Rect {
  return { x: x - foot[0], y: y - foot[1], w: at[2], h: at[3] };
}

/** What ground.vert.glsl unpacks. */
function looksOf(p: Patch): number {
  return (
    p.kind +
    (p.dress << 4) +
    (p.wide << 6) +
    (p.material << 9) +
    (p.style << 15) +
    (p.wild ? 1 << 21 : 0)
  );
}

/** ...and standing.vert.glsl. */
function dressOf(t: Thing): number {
  return (
    t.style +
    (t.state << 6) +
    (t.wild ? 256 : 0) +
    ((t.roam ?? 0) << 9) +
    (t.rare ? 8192 : 0) +
    (t.boat ? 16384 : 0) +
    (t.station ? 32768 : 0)
  );
}
