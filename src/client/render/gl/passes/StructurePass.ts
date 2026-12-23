/**
 * StructurePass — the token of each building: a thick piece in its country's
 * colour, with a silhouette and a size of its own for each kind, and an icon
 * sampled from a pre-built atlas (generate-sprite-atlases.mjs).
 *
 * From afar it is a pip, up close a pin beside the building, whose
 * picture (PlacesPass) says the rest: the icon alone, unless something is
 * going on there. It only shows where there is room for it (TokenRoom.ts): a
 * late game has over a thousand buildings.
 *
 * One instanced draw call per frame.
 *
 * Data flow:
 *   FrameSnapshot.units → filter structures → instance VBO → GPU
 */

import { buildingsOf, worksAt } from "../../frame/UnitStates";
import type { GhostPreviewData, RendererConfig, UnitState } from "../../types";
import { DynamicInstanceBuffer } from "../DynamicBuffer";
import { HANG, type Hang, type Pins } from "../places/Pins";
import { stageOf } from "../places/Stages";
import type { RenderSettings } from "../RenderSettings";
import type { Building } from "../study/PinLayout";
import {
  getPaletteSize,
  MAX_TRAIL_COLORS,
  STRUCTURES_EFFECT_BLOCK,
} from "../utils/ColorUtils";
import { displayDpr } from "../utils/Dpr";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import { MAX_COVERED } from "./name-pass";
import { groupCounts } from "./PinGroups";
import { hasOutage, Ring, ringOf, Under } from "./StructureRings";
import {
  ATLAS_COLS,
  atlasColumns,
  PIN_POINT,
  STRUCTURE_ORDER,
  tokenBox,
  tokenUniforms,
  WEIGHTS,
  withShapes,
  withToken,
} from "./StructureTokens";
import { roomOf, ROOMY } from "./TokenRoom";

import type { Config } from "@sovnation/engine-lib/configuration/Config";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import structureFragSrc from "../shaders/structure/structure.frag.glsl?raw";
import structureVertSrc from "../shaders/structure/structure.vert.glsl?raw";

const iconAtlasUrl = assetUrl("atlases/icon-atlas.png");

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Per-instance: x, y, ownerID, state, atlasIdx, markedForDeletion, level, room.
// State: a kind of ring and how much of it is lit (StructureRings.ts). Then
// where its pin hangs from: x, y (Pins.ts), and how many it stands for
// (PinGroups.ts).
const FLOATS_PER_INSTANCE = 11;
const HANGS = 8;
const COUNTS = 10;
const BYTES_PER_INSTANCE = FLOATS_PER_INSTANCE * 4;
/** Ticks between two looks at a building whose ring is still, and at whether
 *  any is on fire. */
const LOOKS_EVERY = 5;
/** How new a building site of the player's is, for token.glsl, then how many
 *  ticks the building stands out once done, the last ones shrinking. */
const SITE = 0.6;
const NEW_TICKS = 60;
/** In the place of the mark: not there yet. */
const AWAITED = -1;
/** Ticks the sign of a click on the map lasts (ghostLeave.ts, half a second):
 *  the pin of what was ordered there comes after it, never on it. */
const SIGN_TICKS = 6;
const SHRINKS = 15;
/** Seconds a pin takes to move most of the way when its building grows, and
 *  where it is as good as there, tiles. */
const GLIDE = 0.12;
const THERE = 0.02;
/** How far from the point it hangs from the middle of a pin is, tiles, from the
 *  zoom on that houses show: what has to be clear of the next one. */
const PIN_MIDDLE = 3;
/** Seconds between two looks at the room of all pips, of all pins, while they
 *  move, and without a tick before the game must be standing still. */
const PIPS_EVERY = 0.5;
const PINS_EVERY = 1;
const STILL = 1;
/** A pin speaks for those within so many times its own width, and is counted
 *  again each time the zoom has changed by a step. */
const SPEAKS = 3;
const ZOOM_STEPS = 6;

// ---------------------------------------------------------------------------
// StructurePass
// ---------------------------------------------------------------------------

export class StructurePass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private program: WebGLProgram;
  private localPlayerID = 0;

  private uCamera: WebGLUniformLocation;
  private sendToken: ReturnType<typeof tokenUniforms>;
  private uWorldZoom: WebGLUniformLocation;
  private uIconFills: WebGLUniformLocation;
  private uCovered: WebGLUniformLocation;
  private uCoveredCount: WebGLUniformLocation;
  private uGhostAlpha: WebGLUniformLocation;
  private uOutlineColor: WebGLUniformLocation;
  private uAltView: WebGLUniformLocation;
  private uHighlightMask: WebGLUniformLocation;
  private uHighlightOutlineW: WebGLUniformLocation;
  private uHighlightDimAlpha: WebGLUniformLocation;
  private uFillDarken: WebGLUniformLocation;
  private uBorderDarken: WebGLUniformLocation;
  private uIconAlpha: WebGLUniformLocation;
  private uIconColor: WebGLUniformLocation;
  private uIconDarken: WebGLUniformLocation;
  private uTime: WebGLUniformLocation;
  // Anchored at construction so the uniform stays small (float32 precision).
  private readonly startTime = performance.now();
  /** smallID of the hovered territory's owner (0 = none) — gates the effect. */
  private hoverOwner = 0;
  private placing = false;

  private vao: WebGLVertexArrayObject;
  private instanceBuf: DynamicInstanceBuffer;
  private ghostInstanceBuf: WebGLBuffer;

  private paletteTex: WebGLTexture;
  private effectTex: WebGLTexture;
  private atlasTex: WebGLTexture;
  private affiliationTex: WebGLTexture | null = null;
  private altView = false;

  private instanceCount = 0;

  /** unitType string → atlas column index */
  private readonly typeToAtlasCol: ReadonlyMap<string, number>;
  private mapW: number;

  /** Build-button hover highlight: bitmask of atlas columns (0 = off). */
  private highlightMask = 0;

  /** Ghost preview state (null = no ghost). */
  private ghost: GhostPreviewData | null = null;
  /** Scratch buffer for the single ghost instance (avoids allocation). */
  private ghostBuf = new Float32Array(FLOATS_PER_INSTANCE);

  constructor(
    gl: WebGL2RenderingContext,
    header: RendererConfig,
    paletteTex: WebGLTexture,
    effectTex: WebGLTexture,
    settings: RenderSettings,
    private readonly config: Config,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.mapW = header.mapWidth;
    this.paletteTex = paletteTex;
    this.effectTex = effectTex;

    this.typeToAtlasCol = atlasColumns(header.unitTypes);

    // Compile shaders
    this.program = createProgram(
      gl,
      shaderSrc(withToken(structureVertSrc), {
        ATLAS_COLS,
        MAX_COVERED,
        BUILDING: Ring.Building,
        OUTAGE: Ring.Outage,
        POWER_CUT: Ring.PowerCut,
        CLOSED: Ring.Closed,
        BURNING: Ring.Burning,
      }),
      shaderSrc(withShapes(structureFragSrc), {
        PIN_POINT,
        PALETTE_SIZE: getPaletteSize(),
        ATLAS_COLS,
        // First row of the structures block in the shared effect palette.
        STRUCT_EFFECT_ROW_BASE: STRUCTURES_EFFECT_BLOCK * MAX_TRAIL_COLORS,
      }),
      "StructurePass",
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera")!;
    this.sendToken = tokenUniforms(gl, this.program);
    this.uWorldZoom = gl.getUniformLocation(this.program, "uWorldZoom")!;
    this.uIconFills = gl.getUniformLocation(this.program, "uIconFills")!;
    this.uCovered = gl.getUniformLocation(this.program, "uCovered")!;
    this.uCoveredCount = gl.getUniformLocation(this.program, "uCoveredCount")!;
    this.uGhostAlpha = gl.getUniformLocation(this.program, "uGhostAlpha")!;
    this.uOutlineColor = gl.getUniformLocation(this.program, "uOutlineColor")!;
    this.uAltView = gl.getUniformLocation(this.program, "uAltView")!;
    this.uHighlightMask = gl.getUniformLocation(
      this.program,
      "uHighlightMask",
    )!;
    this.uHighlightOutlineW = gl.getUniformLocation(
      this.program,
      "uHighlightOutlineW",
    )!;
    this.uHighlightDimAlpha = gl.getUniformLocation(
      this.program,
      "uHighlightDimAlpha",
    )!;
    this.uFillDarken = gl.getUniformLocation(this.program, "uFillDarken")!;
    this.uBorderDarken = gl.getUniformLocation(this.program, "uBorderDarken")!;
    this.uIconAlpha = gl.getUniformLocation(this.program, "uIconAlpha")!;
    this.uIconColor = gl.getUniformLocation(this.program, "uIconColor")!;
    this.uIconDarken = gl.getUniformLocation(this.program, "uIconDarken")!;
    this.uTime = gl.getUniformLocation(this.program, "uTime")!;

    // Texture unit bindings + ghost defaults
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uPalette"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uAtlas"), 1);
    gl.uniform1i(gl.getUniformLocation(this.program, "uAffiliation"), 2);
    gl.uniform1i(gl.getUniformLocation(this.program, "uEffect"), 3);
    gl.uniform1f(this.uGhostAlpha, 1.0);
    gl.uniform3f(this.uOutlineColor, 0, 0, 0);
    gl.uniform1i(this.uHighlightMask, 0);

    // Create placeholder atlas texture (1×1 white pixel)
    // Replaced asynchronously once SVGs load
    this.atlasTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([255, 255, 255, 255]),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // Start async atlas build
    void this.loadAtlas();

    // --- Instance buffers ---
    const instanceGlBuf = gl.createBuffer()!;
    this.instanceBuf = new DynamicInstanceBuffer(
      gl,
      instanceGlBuf,
      2048,
      FLOATS_PER_INSTANCE,
    );

    // Separate tiny buffer for ghost (avoids corrupting real instance data)
    this.ghostInstanceBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostInstanceBuf);
    gl.bufferData(gl.ARRAY_BUFFER, BYTES_PER_INSTANCE, gl.DYNAMIC_DRAW);

    // --- VAO ---
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);

    // Attribute 0: unit quad [0,0]→[1,1]
    const quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Attribute 1: per-instance vec4 (x, y, ownerID, state)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf.buffer);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 0);
    gl.vertexAttribDivisor(1, 1);

    // Attribute 2: per-instance vec4 (atlasIdx, markedForDeletion, level, room)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 16);
    gl.vertexAttribDivisor(2, 1);

    // Attribute 3: per-instance vec3, where its pin hangs from, its number
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, BYTES_PER_INSTANCE, 32);
    gl.vertexAttribDivisor(3, 1);

    gl.bindVertexArray(null);
  }

  private async loadAtlas(): Promise<void> {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = iconAtlasUrl;
    await img.decode();
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
  }

  setLocalPlayer(smallID: number): void {
    this.localPlayerID = smallID;
  }

  /** Whether the player has a building in hand (SovNation, see worldZoom). */
  setPlacing(placing: boolean): void {
    this.placing = placing;
  }

  /** Hovered territory's owner (0 = none): its buildings all show, with
   *  that player's structures effect. */
  setHighlightOwner(ownerID: number): void {
    this.hoverOwner = ownerID;
  }

  /** What each country is under as a whole: its tokens tell it together. */
  setUnder(under: (country: number, tick: number) => Under): void {
    this.under = under;
  }
  private under = (_country: number, _tick: number) => Under.Nothing;

  /** Whether the land of a tile is on fire. */
  setBurning(burning: (x: number, y: number) => boolean): void {
    this.burning = burning;
  }
  private burning = (_x: number, _y: number) => false;

  /** The icons of the buildings, one column a kind (STRUCTURE_ORDER). */
  get icons(): WebGLTexture {
    return this.atlasTex;
  }

  /** Every building there is, for the study view. */
  buildings(): Building[] {
    const d = this.instanceBuf.float32;
    return Array.from({ length: this.instanceCount }, (_, slot) => {
      const off = slot * FLOATS_PER_INSTANCE;
      return {
        ...{ slot, x: d[off], y: d[off + 1], owner: d[off + 2] },
        ...{ state: d[off + 3], kind: d[off + 4], stage: stageOf(d[off + 6]) },
      };
    });
  }

  /** Changes when one comes, goes, grows or changes hands, or when something
   *  else happens to it; not as its reload goes on (`stateAt`). */
  sum(): number {
    const d = this.instanceBuf.float32;
    let sum = this.instanceCount;
    for (let slot = 0; slot < this.instanceCount; slot++) {
      const off = slot * FLOATS_PER_INSTANCE;
      const what =
        d[off + 4] * 64 + stageOf(d[off + 6]) * 16 + (d[off + 3] | 0);
      sum = (Math.imul(sum, 31) + this.ids[slot]) | 0;
      sum = (Math.imul(sum, 31) + d[off + 2] * 4096 + what) | 0;
    }
    return sum;
  }

  /** Its ring, and how much of it is lit. */
  stateAt(slot: number): number {
    return this.instanceBuf.float32[slot * FLOATS_PER_INSTANCE + 3];
  }

  /** Which building each place in the buffer holds. */
  private ids: number[] = [];
  /** The player's building sites, by id, with when they were first seen, and
   *  when those that are done were. */
  private readonly sites = new Map<number, number>();
  private readonly done = new Map<number, number>();
  /** Places where an EMP missile struck, dark or already coming back. */
  private readonly outages = new Map<number, { dark: boolean; off: boolean }>();

  updateStructures(units: Map<number, UnitState>, tick = 0): void {
    this.outages.clear();
    // The least important first, so that nothing hides a city.
    const starts = new Uint32Array(ATLAS_COLS + 1);
    for (const unit of buildingsOf(units)) {
      const col = this.typeToAtlasCol.get(unit.unitType);
      if (unit.isActive && col !== undefined) starts[WEIGHTS[col] + 1]++;
    }
    for (let i = 0; i < ATLAS_COLS; i++) starts[i + 1] += starts[i];
    const count = starts[ATLAS_COLS];
    this.instanceBuf.ensureCapacity(count);

    for (const unit of buildingsOf(units)) {
      if (!unit.isActive) continue;
      const atlasIdx = this.typeToAtlasCol.get(unit.unitType);
      if (atlasIdx === undefined) continue;

      const slot = starts[WEIGHTS[atlasIdx]]++;
      this.ids[slot] = unit.id;
      const off = slot * FLOATS_PER_INSTANCE;
      const x = unit.pos % this.mapW;
      const y = (unit.pos - x) / this.mapW;

      this.instanceBuf.float32[off + 0] = x;
      this.instanceBuf.float32[off + 1] = y;
      this.dress(unit, slot, tick);
      this.instanceBuf.float32[off + 4] = atlasIdx;
      const hang = this.hungAt(unit.id);
      this.instanceBuf.float32[off + HANGS] = hang.x;
      this.instanceBuf.float32[off + HANGS + 1] = hang.y;
      this.instanceBuf.float32[off + COUNTS] = this.counts.get(unit.id) ?? 1;
    }

    this.instanceCount = count;
    this.makeRoom();
    this.send(0, count - 1);
  }

  /** Where the icons hang, and what this pass knows of it. */
  private pins: Pins | null = null;
  private pinned = -1;
  /** Those that are on their way: where they are by now. */
  private readonly gliding = new Map<number, Hang>();
  private glidAt = 0;
  /** Counts the times that any of them moved. */
  hung = 0;

  setPins(pins: Pins): void {
    this.pins = pins;
  }

  /** Where the pin of a building hangs from at the moment. */
  hungAt(id: number): Readonly<Hang> {
    return this.gliding.get(id) ?? this.pins?.get(id) ?? HANG;
  }

  /** Once a frame: pins move aside for what is built where they hang. */
  private glide(): void {
    const { pins, gliding } = this;
    if (pins === null) return;
    const now = performance.now() / 1000;
    const news = pins.version !== this.pinned;
    // The game stands still, and no tick will do it.
    const waiting = this.pinsMoved || this.placesMoved;
    if (waiting && now - this.spreadAt > STILL) this.spread();
    if (!news && gliding.size === 0) return;
    const step = 1 - Math.exp(-Math.min(0.1, now - this.glidAt) / GLIDE);
    this.glidAt = now;
    this.pinned = pins.version;
    this.pinsMoved ||= news;
    const d = this.instanceBuf.float32;
    let from = Infinity;
    let to = -1;
    for (let slot = 0; slot < this.instanceCount; slot++) {
      const id = this.ids[slot];
      if (!news && !gliding.has(id)) continue;
      const off = slot * FLOATS_PER_INSTANCE;
      const at = off + HANGS;
      const goal = pins.get(id);
      const [dx, dy] = [goal.x - d[at], goal.y - d[at + 1]];
      if (dx === 0 && dy === 0) continue;
      // Never through its building; and nobody saw a town being laid out.
      const there =
        Math.abs(dx) + Math.abs(dy) < THERE ||
        goal.y < 0 !== d[at + 1] < 0 ||
        (d[at + 1] === HANG.y && d[off + 6] % 1 === 0);
      d[at] = there ? goal.x : d[at] + dx * step;
      d[at + 1] = there ? goal.y : d[at + 1] + dy * step;
      if (there) gliding.delete(id);
      else gliding.set(id, { x: d[at], y: d[at + 1] });
      from = Math.min(from, slot);
      to = slot;
    }
    if (to >= 0) this.hung++;
    this.send(from, to);
  }

  /** Room of each building by its id, as a pip over it and as a pin beside
   *  it, and what that was worked out from. */
  private readonly pipRooms = new Map<number, number>();
  private readonly pinRooms = new Map<number, number>();
  /** They stand in this order, what matters most first. */
  private order: { x: number; y: number; id: number }[] = [];
  private roomsOf = "";
  private roomsOfMine = 0;
  /** What has changed since, and when it was last looked at. */
  private placesMoved = false;
  private pinsMoved = false;
  private pipsAt = 0;
  private pinsAt = 0;
  private spreadAt = 0;

  /**
   * The building whose token is under that point of the map (tiles, and parts
   * of them), at `zoom` CSS pixels a tile; null where none is drawn. A pip is
   * a few pixels wide: `within` of its middle is on it too.
   */
  at(x: number, y: number, zoom: number, within = 7): number | null {
    const d = this.instanceBuf.float32;
    const ss = this.settings.structure;
    const view = {
      ...{ zoom, mine: this.localPlayerID, hovered: this.hoverOwner },
      every: this.placing || this.highlightMask !== 0,
    };
    // No token is wider than that, nor hangs farther off.
    const reach = Math.max(within, ss.iconSize) / zoom + 24;
    let found: number | null = null;
    let least = 1;
    for (let slot = 0; slot < this.instanceCount; slot++) {
      const off = slot * FLOATS_PER_INSTANCE;
      const dx = d[off] + 0.5 - x;
      const dy = d[off + 1] + 0.5 - y;
      if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
      const { size, across, down, shown } = tokenBox(ss, view, {
        ...{ owner: d[off + 2], column: d[off + 4] },
        ...{ level: d[off + 6], room: d[off + 7] },
        hang: { x: d[off + HANGS], y: d[off + HANGS + 1] },
      });
      // Taken or switched off: drawn whatever stands beside it.
      if (!shown && d[off + 5] < 2 && d[off + 3] !== Ring.Outage) continue;
      const far =
        (Math.hypot(dx + across, dy + down) * zoom) /
        Math.max(within, size / 2);
      if (far > least) continue;
      least = far;
      found = this.ids[slot];
    }
    return found;
  }

  /** How many buildings each pin speaks for, by its id, where not itself
   *  alone, and what that was worked out from. */
  private counts = new Map<number, number>();
  private countedFor = "";
  private roomsKnown = 0;

  /** Before it is drawn: who is hidden at this zoom, and behind whom. */
  private count(zoom: number): void {
    const step = Math.round(Math.log2(zoom) * ZOOM_STEPS);
    const every = this.placing || this.highlightMask !== 0;
    const key = `${step}:${this.roomsKnown}:${this.hoverOwner}:${every}`;
    if (key === this.countedFor) return;
    this.countedFor = key;
    const d = this.instanceBuf.float32;
    const ss = this.settings.structure;
    const view = {
      ...{ zoom, mine: this.localPlayerID, hovered: this.hoverOwner, every },
    };
    const counts = groupCounts(
      Array.from({ length: this.instanceCount }, (_, slot) => {
        const off = slot * FLOATS_PER_INSTANCE;
        const [x, y, owner, kind] = [
          d[off],
          d[off + 1],
          d[off + 2],
          d[off + 4],
        ];
        const { size, shown } = tokenBox(ss, view, {
          ...{ owner, column: kind, level: d[off + 6], room: d[off + 7] },
          hang: { x: d[off + HANGS], y: d[off + HANGS + 1] },
        });
        const reach = (SPEAKS * size) / zoom;
        return { x, y, kind, owner, shown, reach };
      }),
    );
    this.counts.clear();
    counts.forEach((count, slot) => {
      if (count > 1) this.counts.set(this.ids[slot], count);
      d[slot * FLOATS_PER_INSTANCE + COUNTS] = count;
    });
    this.send(0, this.instanceCount - 1);
  }

  /** How far a building is from the nearest that matters more, tiles. */
  roomOf(id: number): number {
    return Math.min(this.pipRooms.get(id) ?? 0, this.pinRooms.get(id) ?? ROOMY);
  }

  /** After an update: whether the rooms have to be worked out again. */
  private makeRoom(): void {
    const { ids, instanceCount: count, localPlayerID: mine } = this;
    const d = this.instanceBuf.float32;
    // Most updates change a ring or a reload, not what stands where.
    let sum = mine;
    let own = mine;
    for (let slot = 0; slot < count; slot++) {
      const off = slot * FLOATS_PER_INSTANCE;
      const what = ids[slot] * 8 + Math.floor(d[off + 6]);
      if (d[off + 2] === mine) own = (Math.imul(own, 31) + what) | 0;
      sum = (Math.imul(sum, 31) + what) | 0;
    }
    const key = `${count}:${sum}:${own}`;
    if (key !== this.roomsOf) {
      this.roomsOf = key;
      this.placesMoved = true;
      // The player's own are seen to come and go on the spot.
      if (own !== this.roomsOfMine) this.pipsAt = -Infinity;
      this.roomsOfMine = own;
      // The first ones ever show at once.
      if (this.pipRooms.size === 0) this.spread();
    }
    for (let slot = 0; slot < count; slot++) {
      d[slot * FLOATS_PER_INSTANCE + 7] = this.roomOf(ids[slot]);
    }
  }

  /**
   * Once a tick, a part of its own: who stands apart from whom, where that has
   * changed. As pips over their buildings, from afar: somewhere in the world a
   * country always builds, and twice a second does for what isn't the
   * player's. The next time as pins beside them, which move all the time: once
   * a second does for those.
   */
  spread(): void {
    const now = performance.now() / 1000;
    this.spreadAt = now;
    if (this.placesMoved && now - this.pipsAt > PIPS_EVERY) {
      this.placesMoved = false;
      this.pipsAt = now;
      this.pinsMoved = true;
      this.pinsAt = -Infinity;
      this.sortPlaces();
      this.reckon(this.pipRooms, this.order);
    } else if (this.pinsMoved && now - this.pinsAt > PINS_EVERY) {
      this.pinsMoved = false;
      this.pinsAt = now;
      this.reckon(this.pinRooms, this.order.map(this.pinOf));
    } else return;
    const d = this.instanceBuf.float32;
    for (let slot = 0; slot < this.instanceCount; slot++) {
      d[slot * FLOATS_PER_INSTANCE + 7] = this.roomOf(this.ids[slot]);
    }
    // count() goes by them, and sends it all.
    this.roomsKnown++;
  }

  /** Mine first, then by kind and by size. */
  private sortPlaces(): void {
    const { ids, instanceCount: count, localPlayerID: mine } = this;
    const d = this.instanceBuf.float32;
    this.order = Array.from({ length: count }, (_, slot) => {
      const off = slot * FLOATS_PER_INSTANCE;
      const own = d[off + 2] === mine && mine !== 0 ? 1e6 : 0;
      const rank = own + WEIGHTS[d[off + 4]] * 1000 + Math.floor(d[off + 6]);
      return { x: d[off], y: d[off + 1], id: ids[slot], rank };
    }).sort((a, b) => b.rank - a.rank || a.id - b.id);
  }

  /** The middle of a building's pin, on the map. */
  private readonly pinOf = (b: { x: number; y: number; id: number }) => {
    const hang = this.pins?.get(b.id) ?? HANG;
    const way = hang.y < 0 ? -PIN_MIDDLE : PIN_MIDDLE;
    return {
      x: Math.max(0, b.x + hang.x),
      y: Math.max(0, b.y + hang.y + way),
    };
  };

  private reckon(
    into: Map<number, number>,
    places: readonly { x: number; y: number }[],
  ): void {
    into.clear();
    roomOf(places).forEach((room, i) => into.set(this.order[i].id, room));
  }

  /**
   * Once a tick: rings turn, start and end between two updates, and nothing
   * else tells. `switched`: a building was switched off or on again;
   * `served`: one stopped working, or works again, whatever the reason.
   */
  turnRings(
    units: ReadonlyMap<number, UnitState>,
    tick: number,
  ): { switched: boolean; served: boolean } {
    const d = this.instanceBuf.float32;
    let from = Infinity;
    let to = -1;
    let switched = false;
    let served = false;
    for (let slot = 0; slot < this.instanceCount; slot++) {
      const off = slot * FLOATS_PER_INSTANCE;
      const was = this.outages.get(slot);
      const idle =
        d[off + 3] === Ring.None &&
        d[off + 5] < 2 &&
        d[off + 6] % 1 === 0 &&
        was === undefined;
      const due = (slot + tick) % LOOKS_EVERY === 0;
      if (idle && !due) continue;
      const unit = units.get(this.ids[slot]);
      if (unit === undefined) continue;
      if (due) this.smell(unit.id, d[off], d[off + 1]);
      if (this.dress(unit, slot, tick)) {
        from = Math.min(from, slot);
        to = slot;
      }
      const is = this.outages.get(slot);
      if ((is?.dark ?? false) !== (was?.dark ?? false)) switched = true;
      if ((is?.off ?? false) !== (was?.off ?? false)) served = true;
    }
    this.send(from, to);
    return { switched, served };
  }

  /** Writes what of a building changes by itself; false when nothing did. */
  private dress(unit: UnitState, slot: number, tick: number): boolean {
    const d = this.instanceBuf.float32;
    const off = slot * FLOATS_PER_INSTANCE;
    if (hasOutage(unit, tick)) {
      this.outages.set(slot, {
        dark: tick < (unit.disabledEnd ?? 0),
        off: !worksAt(unit, tick),
      });
    } else this.outages.delete(slot);
    const [owner, ring, mark] = [d[off + 2], d[off + 3], d[off + 5]];
    const level = d[off + 6];
    // SovNation: a captured structure keeps its old owner's colour while
    // it converts, with a gold ring filling as it does (2 + progress in
    // the deletion slot).
    const start = unit.conversionStart ?? null;
    const end = unit.conversionEnd ?? null;
    const converting =
      start !== null && end !== null && end > start && tick < end;
    d[off + 2] =
      converting && unit.lastOwnerID !== null ? unit.lastOwnerID : unit.ownerID;
    const under = this.under(unit.ownerID, tick);
    const now = ringOf(unit, tick, this.config, under);
    // A fire goes first, but for what it cannot change.
    const busy = now >= Ring.Building && now < Ring.Reloading;
    const alight =
      !busy && Math.floor(now) !== Ring.Demolition && this.fires.has(unit.id);
    d[off + 3] = alight ? Ring.Burning : now;
    d[off + 5] = converting
      ? 2 + Math.min(0.999, Math.max(0, (tick - start) / (end - start)))
      : unit.markedForDeletion !== false
        ? 1
        : 0;
    d[off + 6] = unit.level + this.newness(unit, tick);
    const begun = this.sites.get(unit.id) ?? -Infinity;
    if (d[off + 5] === 0 && tick - begun < SIGN_TICKS) d[off + 5] = AWAITED;
    return (
      d[off + 2] !== owner ||
      d[off + 3] !== ring ||
      d[off + 5] !== mark ||
      d[off + 6] !== level
    );
  }

  /** Those that were on fire when last looked at. */
  private readonly fires = new Set<number>();

  private smell(id: number, x: number, y: number): void {
    if (this.burning(x, y)) this.fires.add(id);
    else this.fires.delete(id);
  }

  /** How new a building of the player's is: 0 to just under 1. */
  private newness(unit: UnitState, tick: number): number {
    const { sites, done } = this;
    if (unit.ownerID !== this.localPlayerID) return 0;
    if (unit.underConstruction) {
      if (!sites.has(unit.id)) sites.set(unit.id, tick);
      return SITE;
    }
    if (sites.delete(unit.id)) done.set(unit.id, tick);
    const since = tick - (done.get(unit.id) ?? -Infinity);
    if (since < NEW_TICKS) {
      return Math.min(0.99, (NEW_TICKS - since) / SHRINKS);
    }
    done.delete(unit.id);
    return 0;
  }

  /** Sends these places of the buffer, both ends included. */
  private send(from: number, to: number): void {
    if (to < from) return;
    const { gl } = this;
    const first = from * FLOATS_PER_INSTANCE;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf.buffer);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      first * 4,
      this.instanceBuf.float32,
      first,
      (to - from + 1) * FLOATS_PER_INSTANCE,
    );
  }

  updateGhostPreview(data: GhostPreviewData | null): void {
    this.ghost = data;
  }

  setAltView(active: boolean): void {
    this.altView = active;
  }

  /** Highlight structures of the given types (null/empty = off). Dims all other types. */
  setHighlightTypes(unitTypes: string[] | null): void {
    let mask = 0;
    if (unitTypes) {
      for (const t of unitTypes) {
        const col = this.typeToAtlasCol.get(t);
        if (col !== undefined) mask |= 1 << col;
      }
    }
    this.highlightMask = mask;
  }
  setAffiliationTex(tex: WebGLTexture): void {
    this.affiliationTex = tex;
  }

  /**
   * `covered`: the parts of the map under the names (NamePass.covered); null
   * for the one being placed alone.
   */
  draw(
    cameraMatrix: Float32Array,
    zoom: number,
    covered: Float32Array | null,
  ): void {
    const hasGhost =
      this.ghost !== null && this.typeToAtlasCol.has(this.ghost.ghostType);
    const count = covered === null ? 0 : this.instanceCount;
    if (count === 0 && !hasGhost) return;
    this.glide();
    if (count > 0) this.count(zoom / displayDpr());

    const gl = this.gl;
    gl.useProgram(this.program);

    const ss = this.settings.structure;
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    // Every building while aiming or picking a type.
    const every = this.placing || this.highlightMask !== 0;
    this.sendToken(ss, {
      ...{ zoom, every },
      ...{ mine: this.localPlayerID, hovered: this.hoverOwner },
    });
    // A spectator has none to look at but the others'.
    const all = every || this.localPlayerID === 0 || !ss.crowdControl;
    gl.uniform1f(this.uWorldZoom, all ? 0 : ss.worldZoom);
    const fills = STRUCTURE_ORDER.map(
      (type) => (ss.shapes[type] ?? ss.shapes.Resource).iconFill,
    );
    gl.uniform1fv(this.uIconFills, fills);
    const recoloured = this.altView && this.settings.altView.recolorStructures;
    const boxes = covered?.length ?? 0;
    if (covered !== null && boxes > 0) gl.uniform4fv(this.uCovered, covered);
    gl.uniform1i(this.uCoveredCount, boxes / 4);

    gl.uniform1i(this.uAltView, recoloured ? 1 : 0);
    gl.uniform1i(this.uHighlightMask, this.highlightMask);
    gl.uniform1f(this.uHighlightOutlineW, ss.highlightOutlineWidth);
    gl.uniform1f(this.uHighlightDimAlpha, ss.highlightDimAlpha);
    gl.uniform1f(this.uFillDarken, ss.fillDarken);
    gl.uniform1f(this.uBorderDarken, ss.borderDarken);
    gl.uniform1f(this.uIconAlpha, ss.iconAlpha);
    gl.uniform3f(this.uIconColor, ss.iconR, ss.iconG, ss.iconB);
    gl.uniform1f(this.uIconDarken, ss.iconDarken);
    // Seconds; drives the structures-effect gradient scroll / transition cycle.
    gl.uniform1f(this.uTime, (performance.now() - this.startTime) / 1000);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);

    if (this.affiliationTex) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.affiliationTex);
    }

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.effectTex);

    gl.bindVertexArray(this.vao);

    // --- Real structures ---
    if (count > 0) {
      gl.uniform1f(this.uGhostAlpha, 1.0);
      gl.uniform3f(this.uOutlineColor, 0, 0, 0);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    }

    // --- Ghost structure (1 translucent instance with outline) ---
    if (hasGhost) {
      const g = this.ghost!;
      const atlasIdx = this.typeToAtlasCol.get(g.ghostType)!;

      // Temporarily rebind instance attrs to ghost buffer
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostInstanceBuf);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 0);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 16);
      gl.vertexAttribPointer(3, 3, gl.FLOAT, false, BYTES_PER_INSTANCE, 32);

      // -- Green highlight on existing structure being upgraded --
      if (g.canUpgrade && g.upgradeTargetTile !== null) {
        const tx = g.upgradeTargetTile % this.mapW;
        const ty = (g.upgradeTargetTile - tx) / this.mapW;
        this.ghostBuf[0] = tx;
        this.ghostBuf[1] = ty;
        this.ghostBuf[2] = g.ownerID;
        this.ghostBuf[3] = 0;
        this.ghostBuf[4] = atlasIdx;
        this.ghostBuf[5] = 0;
        this.ghostBuf[6] = 1;
        this.ghostBuf[7] = ROOMY;
        this.ghostBuf[COUNTS] = 1;
        this.hangGhost(tx, ty);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.ghostBuf);

        gl.uniform1f(this.uGhostAlpha, 0.6);
        gl.uniform3f(this.uOutlineColor, 0.0, 0.8, 0.0); // green highlight
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 1);
      }

      // -- Ghost icon at cursor --
      this.ghostBuf[0] = g.tileX;
      this.ghostBuf[1] = g.tileY;
      this.ghostBuf[2] = g.ownerID;
      this.ghostBuf[3] = 0;
      this.ghostBuf[4] = atlasIdx;
      this.ghostBuf[5] = 0;
      this.ghostBuf[6] = 1;
      this.ghostBuf[7] = ROOMY;
      this.ghostBuf[COUNTS] = 1;
      this.hangGhost(g.tileX, g.tileY);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.ghostBuf);

      gl.uniform1f(this.uGhostAlpha, 0.5);
      if (g.canUpgrade) {
        gl.uniform3f(this.uOutlineColor, 0.0, 0.8, 0.0); // green tint — upgrade
      } else if (g.canBuild) {
        gl.uniform3f(this.uOutlineColor, 0, 0, 0); // no tint — valid build
      } else {
        gl.uniform3f(this.uOutlineColor, 0.8, 0.2, 0.2); // red tint — can't build
      }
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 1);

      // Restore instance attrs to main buffer
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf.buffer);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 0);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 16);
      gl.vertexAttribPointer(3, 3, gl.FLOAT, false, BYTES_PER_INSTANCE, 32);
    }
  }

  /** Over the pin of the building that stands there, or as a new one hangs. */
  private hangGhost(x: number, y: number): void {
    const d = this.instanceBuf.float32;
    let hang: Readonly<Hang> = HANG;
    for (let slot = 0; slot < this.instanceCount; slot++) {
      const off = slot * FLOATS_PER_INSTANCE;
      if (d[off] !== x || d[off + 1] !== y) continue;
      hang = { x: d[off + HANGS], y: d[off + HANGS + 1] };
    }
    this.ghostBuf[HANGS] = hang.x;
    this.ghostBuf[HANGS + 1] = hang.y;
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    this.instanceBuf.dispose();
    if (this.ghostInstanceBuf) gl.deleteBuffer(this.ghostInstanceBuf);
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.atlasTex);
  }
}
