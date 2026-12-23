/**
 * RailroadPass — the railroads, built and planned.
 *
 * Every railroad is a ribbon of straight pieces along its line
 * (frame/RailLine.ts, utils/RailRibbon.ts), an instance each, for those that
 * the camera sees. Up close every railroad shows, two tracks side by side so
 * that trains pass each other, with girders over water; from further away the
 * dashed line of a map, for the countries that matter now only.
 *
 * Also renders ghost railroad paths (semi-transparent) for build-mode preview.
 *
 * Data flow:
 *   LaidRail (RailroadCache)  → ribbons → instances
 *   GhostPreviewData          → ribbons too
 *   R8UI terrainTex           → water under a bridge
 *   R16UI tileTex (shared)    → owner lookup for rail color
 *   RGBA32F paletteTex        → player color lookup
 *   RGBA32F effectTex (shared) → per-owner railroad cosmetic effect
 */

import { type LaidRail, laidRail } from "../../frame/RailroadCache";
import type { GhostPreviewData, TerrainRect } from "../../types";
import { DynamicInstanceBuffer } from "../DynamicBuffer";
import type { Tracks } from "../places/Crossings";
import type { RenderSettings } from "../RenderSettings";
import { COMES } from "../seasons/Soil";
import railroadFragSrc from "../shaders/railroad/railroad.frag.glsl?raw";
import railroadVertSrc from "../shaders/railroad/railroad.vert.glsl?raw";
import laidSrc from "../shaders/seasons/laid.glsl?raw";
import {
  getPaletteSize,
  MAX_TRAIL_COLORS,
  RAILROAD_EFFECT_BLOCK,
} from "../utils/ColorUtils";
import { createProgram, createTexture2D, shaderSrc } from "../utils/GlUtils";
import { ACROSS, RIBBON_FLOATS, ribbon } from "../utils/RailRibbon";
import { TILE_DEFINES } from "../utils/TileCodec";
import type { LaidPicture } from "./SeasonsPass";

/**
 * At rest, tracks are part of the countryside: none from afar, a hint of one
 * from NEAR.from on, plain steel and wood at NEAR.full.
 */
const NEAR = { from: 4, hint: 0.3, hintAt: 5.5, full: 14, most: 0.72 };

function nearness(zoom: number): number {
  const ramp = (a: number, b: number) =>
    Math.min(1, Math.max(0, (zoom - a) / (b - a)));
  const { from, hint, hintAt, full, most } = NEAR;
  return hint * ramp(from, hintAt) + (most - hint) * ramp(hintAt, full);
}

/** From so many pixels of the screen a tile on, tracks are drawn as finely as
 *  the trains on them, twelve pixels a tile; before that, six. */
const FINE_ZOOM = 11.5;

/** Tiles around the view that are made ready too, so that not every move of
 *  the camera asks for more. */
const AROUND = 40;
/** Tiles beyond its tracks that tell which railroad a plan would join. */
const JOINS = 1.2;

interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** A railroad's instances, and where they are. */
interface Drawn extends Rect {
  rail: LaidRail;
  /** How much of it was laid then. */
  head: number;
  pieces: Float32Array;
}

const UNIFORMS = [
  "uCamera",
  "uMapSize",
  "uZoom",
  "uTime",
  "uPart",
  "uRailAlpha",
  "uRailFade",
  "uRailThickness",
  "uGhostOwnerID",
  "uLocalPlayerID",
  "uLocalRailColor",
  "uHoverOwner",
  "uRevealAll",
  "uRestAlpha",
  "uNear",
  "uJoins",
  "uCovered",
  "uSecond",
] as const;

export class RailroadPass {
  private readonly program: WebGLProgram;
  private readonly u: Record<
    (typeof UNIFORMS)[number],
    WebGLUniformLocation | null
  >;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly instances: DynamicInstanceBuffer;
  private count = 0;
  private terrainTex: WebGLTexture;
  private ownsTerrainTex = true;

  /** Placing or picking a building: every rail shows. */
  private revealAll = false;
  private localPlayerID = 0;
  private localRailColor: [number, number, number] = [0.75, 0.75, 0.75];
  /** Hovered territory's owner (0 = none) — shows that player's railroad effect. */
  private hoverOwner = 0;

  /**
   * The caller's own (RailroadCache's), changed in place: which tiles there
   * are tracks over, and every railroad by its id.
   */
  private state: Uint8Array | null = null;
  private rails: ReadonlyMap<number, LaidRail> = new Map();
  private railsChanged = false;
  private readonly drawn = new Map<number, Drawn>();

  /** The floods that this picture has. */
  private covered: LaidPicture | null = null;

  private ghostOwnerID = 0;
  private ghosts: Drawn[] = [];
  /** Where the tracks are that a plan would join: x, y, how far around. */
  private joins: [number, number, number] = [0, 0, 0];
  // BuildPreviewController re-emits the same rail arrays every animation frame
  // while only the structure's sub-tile cursor position changes. Keep their
  // identities so ribbons are only made for a new worker result.
  private lastGhostRailPaths: GhostPreviewData["ghostRailPaths"] | null = null;
  private lastOverlappingRailroads:
    | GhostPreviewData["overlappingRailroads"]
    | null = null;

  /** What the instances are of, until any of it changes; null: do it again. */
  private ready: Rect | null = null;

  /** Wall-clock start, for uTime (seconds) — matches TrailPass so the
   *  railroad effect animates at the same pace as the trail effects. */
  private readonly startTime = performance.now();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly tileTex: WebGLTexture,
    private readonly paletteTex: WebGLTexture,
    private readonly effectTex: WebGLTexture,
    terrainBytesOrTex: Uint8Array | WebGLTexture,
    private readonly settings: RenderSettings,
  ) {
    this.program = createProgram(
      gl,
      shaderSrc(railroadVertSrc, { ACROSS }),
      shaderSrc(railroadFragSrc.replace("#include_laid", laidSrc), {
        PALETTE_SIZE: getPaletteSize(),
        RAILROAD_EFFECT_ROW_BASE: RAILROAD_EFFECT_BLOCK * MAX_TRAIL_COLORS,
        FINE_ZOOM,
        COMES,
        ...TILE_DEFINES,
      }),
      "RailroadPass",
    );
    this.u = Object.fromEntries(
      UNIFORMS.map((name) => [name, gl.getUniformLocation(this.program, name)]),
    ) as typeof this.u;
    gl.useProgram(this.program);
    const units = ["uTileTex", "uPalette", "uTerrainTex", "uEffect", "uLaid"];
    units.forEach((name, i) => {
      gl.uniform1i(gl.getUniformLocation(this.program, name), i);
    });

    // R8UI terrain texture (static, uploaded once for bridge detection; reuses shared texture if provided)
    if (!(terrainBytesOrTex instanceof Uint8Array)) {
      this.terrainTex = terrainBytesOrTex;
      this.ownsTerrainTex = false;
    } else {
      this.terrainTex = createTexture2D(gl, {
        width: mapW,
        height: mapH,
        internalFormat: gl.R8UI,
        format: gl.RED_INTEGER,
        type: gl.UNSIGNED_BYTE,
        data: terrainBytesOrTex,
        filter: gl.NEAREST,
      });
    }

    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    // Along a piece, and across it.
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, -1, 1, -1, 0, 1, 1, -1, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const buffer = gl.createBuffer()!;
    this.instances = new DynamicInstanceBuffer(gl, buffer, 512, RIBBON_FLOATS);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const stride = RIBBON_FLOATS * 4;
    const attributes: [number, number, boolean, number][] = [
      [4, gl.FLOAT, false, 0],
      [1, gl.FLOAT, false, 16],
      [4, gl.BYTE, false, 20],
      [4, gl.UNSIGNED_BYTE, false, 24],
    ];
    attributes.forEach(([size, type, normalized, offset], i) => {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, size, type, normalized, stride, offset);
      gl.vertexAttribDivisor(i + 1, 1);
    });
    gl.bindVertexArray(null);
  }

  /** Railroads were built, laid further or taken up. */
  uploadRailroadState(
    state: Uint8Array,
    rails: ReadonlyMap<number, LaidRail>,
  ): void {
    this.state = state;
    this.rails = rails;
    this.railsChanged = true;
  }

  /** Whether tracks run over a tile, or just beside its middle: a railroad has
   *  two of them. */
  railAt(x: number, y: number): boolean {
    const { state: s, mapW } = this;
    if (s === null) return false;
    const i = y * mapW + x;
    return (s[i] | s[i - 1] | s[i + 1] | s[i - mapW] | s[i + mapW]) !== 0;
  }

  setLocalPlayer(smallID: number): void {
    this.localPlayerID = smallID;
  }

  /** Rail color for the local player (0–1 RGB). */
  setLocalRailColor(r: number, g: number, b: number): void {
    this.localRailColor = [r, g, b];
  }

  /** Hovered territory's owner (0 = none) — shows that player's railroad effect. */
  setHighlightOwner(ownerID: number): void {
    this.hoverOwner = ownerID;
  }

  setRevealAll(all: boolean): void {
    this.revealAll = all;
  }

  /**
   * Sub-upload terrain bytes for regions that changed (water-nuke
   * conversions). Keeps the R8UI water-detection texture in sync with the
   * simulation. Each rect's bytes are stored row-major, concatenated in
   * `bytes` in rect order; one texSubImage2D per rect.
   */
  applyTerrainRects(rects: readonly TerrainRect[], bytes: Uint8Array): void {
    if (rects.length === 0) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    let offset = 0;
    for (const r of rects) {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        r.x,
        r.y,
        r.w,
        r.h,
        gl.RED_INTEGER,
        gl.UNSIGNED_BYTE,
        bytes,
        offset,
      );
      offset += r.w * r.h;
    }
  }

  updateGhostPreview(data: GhostPreviewData | null): void {
    this.ghostOwnerID = data?.ownerID ?? 0;
    const paths = data?.ghostRailPaths ?? null;
    const overlaps = data?.overlappingRailroads ?? null;
    if (paths !== this.lastGhostRailPaths) {
      this.lastGhostRailPaths = paths;
      this.ghosts = (paths ?? [])
        .filter((path) => path.length > 0)
        .map((path) => drawnOf(laidRail(path, this.mapW), true));
      this.ready = null;
    }
    if (overlaps !== this.lastOverlappingRailroads) {
      this.lastOverlappingRailroads = overlaps;
      this.joins = this.around(overlaps ?? []);
    }
  }

  /** What holds the tracks laid for these tiles: x, y, how far around. */
  private around(tiles: readonly number[]): [number, number, number] {
    if (tiles.length === 0) return [0, 0, 0];
    const some = new Set(tiles);
    const points: [number, number][] = [];
    for (const { tiles: all, line } of this.rails.values()) {
      for (let i = 0; i < all.length; i++) {
        if (some.has(all[i])) points.push([line.xs[i], line.ys[i]]);
      }
    }
    if (points.length === 0) return [0, 0, 0];
    const n = points.length;
    const x = points.reduce((sum, p) => sum + p[0], 0) / n;
    const y = points.reduce((sum, p) => sum + p[1], 0) / n;
    const far = Math.max(...points.map((p) => Math.hypot(p[0] - x, p[1] - y)));
    return [x + 0.5, y + 0.5, far + JOINS];
  }

  /** All the tracks there are, and where: what goes over them asks. */
  laid(): ReadonlyMap<number, Tracks> {
    if (this.railsChanged) {
      this.follow();
      this.ready = null;
    }
    return this.drawn;
  }

  /** Draw the railroad overlay. Must be called with alpha blending enabled.
   *  `between`: draws what lies on the bed of the tracks, under their rails;
   *  it is told how much of them shows. `laid`: what floods there are. */
  draw(
    cameraMatrix: Float32Array,
    zoom: number,
    between: (shows: number) => void = () => {},
    laid: LaidPicture | null = null,
  ): void {
    const rs = this.settings.railroad;
    this.covered = laid;

    // Fade out as zoom drops below railMinZoom; fully invisible at railMinZoom - railFadeRange
    const fadeRange = Math.max(rs.railFadeRange, 0);
    const fadeStart = rs.railMinZoom - fadeRange;
    const fade =
      fadeRange <= 0
        ? zoom >= rs.railMinZoom
          ? 1
          : 0
        : Math.min(1, Math.max(0, (zoom - fadeStart) / fadeRange));
    if (fade <= 0) return;

    this.gather(cameraMatrix);
    if (this.count === 0) return;

    this.use(cameraMatrix, zoom, fade);
    if (zoom < rs.railDetailZoom) {
      this.drawPart(-1);
      return;
    }
    // Where tracks meet, all their beds lie under all their rails.
    this.drawPart(0);
    between(nearness(zoom) * fade);
    this.use(cameraMatrix, zoom, fade);
    this.drawPart(1);
  }

  private drawPart(part: number): void {
    const { gl } = this;
    gl.uniform1i(this.u.uPart, part);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
  }

  private use(cameraMatrix: Float32Array, zoom: number, fade: number): void {
    const { gl } = this;
    const rs = this.settings.railroad;
    const { u } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(u.uCamera, false, cameraMatrix);
    gl.uniform2f(u.uMapSize, this.mapW, this.mapH);
    gl.uniform1f(u.uZoom, zoom);
    gl.uniform1f(u.uTime, (performance.now() - this.startTime) / 1000);
    gl.uniform1f(u.uRailAlpha, rs.railAlpha);
    gl.uniform1f(u.uRailFade, fade);
    gl.uniform1f(u.uRailThickness, rs.railThickness);
    gl.uniform1f(u.uGhostOwnerID, this.ghostOwnerID);
    gl.uniform1f(u.uLocalPlayerID, this.localPlayerID);
    gl.uniform1f(u.uHoverOwner, this.hoverOwner);
    gl.uniform1f(u.uRevealAll, this.revealAll ? 1 : 0);
    gl.uniform1f(u.uRestAlpha, rs.railRestAlpha);
    gl.uniform1f(u.uNear, nearness(zoom));
    gl.uniform3f(u.uJoins, ...this.joins);
    gl.uniform3f(u.uLocalRailColor, ...this.localRailColor);
    const { covered, tileTex, paletteTex, terrainTex, effectTex } = this;
    gl.uniform1i(u.uCovered, covered === null ? 0 : 1);
    gl.uniform1f(u.uSecond, covered?.second ?? 0);

    const laid = covered?.picture ?? effectTex;
    [tileTex, paletteTex, terrainTex, effectTex, laid].forEach((tex, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    });
    gl.activeTexture(gl.TEXTURE0);

    gl.bindVertexArray(this.vao);
  }

  /** Makes the instances of what the camera sees, unless they are there. */
  private gather(cameraMatrix: Float32Array): void {
    const view = seen(cameraMatrix, this.mapW, this.mapH);
    const { ready } = this;
    if (
      !this.railsChanged &&
      ready !== null &&
      view.minX >= ready.minX &&
      view.minY >= ready.minY &&
      view.maxX <= ready.maxX &&
      view.maxY <= ready.maxY
    ) {
      return;
    }
    if (this.railsChanged) this.follow();
    const area = {
      minX: view.minX - AROUND,
      minY: view.minY - AROUND,
      maxX: view.maxX + AROUND,
      maxY: view.maxY + AROUND,
    };
    this.ready = area;
    this.count = 0;
    for (const d of this.drawn.values()) this.add(d, area);
    // Plans lie over what is there.
    for (const d of this.ghosts) this.add(d, area);
    if (this.count === 0) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances.buffer);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      0,
      this.instances.float32,
      0,
      this.count * RIBBON_FLOATS,
    );
  }

  private add(d: Drawn, area: Rect): void {
    if (
      d.maxX < area.minX ||
      d.minX > area.maxX ||
      d.maxY < area.minY ||
      d.minY > area.maxY
    ) {
      return;
    }
    const n = d.pieces.length / RIBBON_FLOATS;
    this.instances.ensureCapacity(this.count + n);
    this.instances.float32.set(d.pieces, this.count * RIBBON_FLOATS);
    this.count += n;
  }

  /** Makes the ribbons of the railroads that are new or laid further. */
  private follow(): void {
    this.railsChanged = false;
    for (const id of this.drawn.keys()) {
      if (!this.rails.has(id)) this.drawn.delete(id);
    }
    for (const [id, rail] of this.rails) {
      const d = this.drawn.get(id);
      if (d?.rail === rail && d.head === rail.head) continue;
      this.drawn.set(id, drawnOf(rail));
    }
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
    this.instances.dispose();
    if (this.ownsTerrainTex) gl.deleteTexture(this.terrainTex);
    // Don't delete tileTex, paletteTex, or effectTex — shared with other passes
  }
}

function drawnOf(rail: LaidRail, planned = false): Drawn {
  const { xs, ys } = rail.line;
  const at: Rect = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  for (let i = 0; i < xs.length; i++) {
    at.minX = Math.min(at.minX, xs[i] - 1);
    at.minY = Math.min(at.minY, ys[i] - 1);
    at.maxX = Math.max(at.maxX, xs[i] + 2);
    at.maxY = Math.max(at.maxY, ys[i] + 2);
  }
  return { ...at, rail, head: rail.head, pieces: ribbon(rail, planned) };
}

/** The tiles in view: the camera only moves and scales. */
function seen(camera: Float32Array, mapW: number, mapH: number): Rect {
  const [sx, , , , sy, , tx, ty] = camera;
  if (!sx || !sy) return { minX: 0, minY: 0, maxX: mapW, maxY: mapH };
  const x = [(-1 - tx) / sx, (1 - tx) / sx];
  const y = [(-1 - ty) / sy, (1 - ty) / sy];
  return {
    minX: Math.max(0, Math.min(...x)),
    minY: Math.max(0, Math.min(...y)),
    maxX: Math.min(mapW, Math.max(...x)),
    maxY: Math.min(mapH, Math.max(...y)),
  };
}
