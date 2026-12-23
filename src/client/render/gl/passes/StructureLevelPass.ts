/**
 * StructureLevelPass — level numbers above structures.
 *
 * Renders level digits for structures with level > 1 in one of two fonts,
 * switchable at runtime via settings.structureLevel.classicFont:
 *   - classic: the round_6x6_modified bitmap font (white digits with a
 *     baked-in dark outline), matching the v31 StructureLayer look.
 *   - new: the overpass-bold MSDF font shared with NamePass.
 * Both fonts are loaded up front; draw() binds the active one. One instanced
 * draw call per frame.
 *
 * Only beside a token that is large enough and has room for itself, and
 * SovNation: only over the country the cursor is on, or everywhere while
 * a building is being placed or picked in the build bar. A late game has
 * hundreds of them, and all at once they hid the map.
 */

import { buildingsOf } from "../../frame/UnitStates";
import type { RendererConfig, UnitState } from "../../types";
import { DynamicInstanceBuffer } from "../DynamicBuffer";
import type { RenderSettings } from "../RenderSettings";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import type { GlyphTables } from "./name-pass/AtlasData";
import { buildGlyphTables, parseAtlasData } from "./name-pass/AtlasData";
import { buildGlyphMetricsTex } from "./name-pass/DataTextures";
import { layoutString } from "./name-pass/TextLayout";
import type { BMChar, ParsedAtlas } from "./name-pass/Types";
import { CHAR_RANGE, MAX_CHARS } from "./name-pass/Types";

import type { StructurePass } from "./StructurePass";
import {
  ATLAS_COLS,
  atlasColumns,
  tokenUniforms,
  withToken,
} from "./StructureTokens";

import { assetUrl } from "@sovnation/shared/AssetUrls";
import fragSrc from "../shaders/structure-level/structure-level.frag.glsl?raw";
import vertSrc from "../shaders/structure-level/structure-level.vert.glsl?raw";

const classicAtlasUrl = assetUrl("fonts/round_6x6_modified.png");
const msdfAtlasUrl = assetUrl("atlases/msdf-atlas.png");

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Max characters per level label (handles up to "99"). */
const MAX_LEVEL_CHARS = 4;
// worldX, worldY, cursorX, charCode, atlasIdx, ownerID, level, width of it
// all, room of its token, where that hangs from: x, y
const FLOATS_PER_INSTANCE = 11;
const BYTES_PER_INSTANCE = FLOATS_PER_INSTANCE * 4;

// ---------------------------------------------------------------------------
// round_6x6_modified bitmap font (digits only)
// ---------------------------------------------------------------------------
// Atlas-level metrics, taken from resources/fonts/round_6x6_modified.xml.
const FONT_SIZE = 16;
const FONT_BASE = 16;
const FONT_SCALE_W = 208;
const FONT_SCALE_H = 114;

/**
 * Digit glyph metrics for round_6x6_modified. Level labels only ever contain
 * digits, which sit in a uniform 16×16 grid at y=64 (x = digit·16) and share
 * xadvance=14, xoffset=0, yoffset=0. See resources/fonts/round_6x6_modified.xml.
 */
function buildDigitChars(): BMChar[] {
  const chars: BMChar[] = [];
  for (let d = 0; d <= 9; d++) {
    chars.push({
      id: 48 + d,
      char: String(d),
      width: 16,
      height: 16,
      xoffset: 0,
      yoffset: 0,
      xadvance: 14,
      x: d * 16,
      y: 64,
      page: 0,
    });
  }
  return chars;
}

/** Per-font GPU + CPU resources. */
interface FontBundle {
  glyph: GlyphTables;
  metricsTex: WebGLTexture;
  fontSize: number;
  base: number;
  atlasScaleH: number;
  distanceRange: number;
  atlasTex: WebGLTexture | null;
  atlasReady: boolean;
}

// ---------------------------------------------------------------------------
// StructureLevelPass
// ---------------------------------------------------------------------------

export class StructureLevelPass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private program: WebGLProgram;
  // Uniform locations
  private uCamera: WebGLUniformLocation;
  private sendToken: ReturnType<typeof tokenUniforms>;
  private uFontSize: WebGLUniformLocation;
  private uAtlasScaleH: WebGLUniformLocation;
  private uBase: WebGLUniformLocation;
  private uDistRange: WebGLUniformLocation;
  private uOutlineWidth: WebGLUniformLocation;
  private uLevelScale: WebGLUniformLocation;
  private uLevelOffsetY: WebGLUniformLocation;
  private uHighlightMask: WebGLUniformLocation;
  private uHighlightDimAlpha: WebGLUniformLocation;
  private uClassic: WebGLUniformLocation;

  private vao: WebGLVertexArrayObject;
  private instanceBuf: DynamicInstanceBuffer;
  private instanceCount = 0;

  // Both fonts are loaded; draw() selects per settings.structureLevel.classicFont.
  private classic: FontBundle;
  private msdf: FontBundle;
  private kernTable: Int8Array; // shared zero table — digits don't kern
  private mapW: number;

  // Reusable buffers for layoutString
  private charCodes = new Uint8Array(MAX_CHARS);
  private cursors = new Float32Array(MAX_CHARS);

  /** unitType string → atlas column index. */
  private readonly typeToAtlasCol: ReadonlyMap<string, number>;
  /** Build-button hover highlight bitmask (0 = off). */
  private highlightMask = 0;
  /** The country the cursor is on (0 = none). */
  private hoverOwner = 0;
  /** A building is being placed: every level shows. */
  private placing = false;

  // Last units uploaded + which font that layout used, so draw() can re-layout
  // when the font toggles (digit advances differ between fonts).
  private lastUnits: Map<number, UnitState> | null = null;
  private layoutClassic: boolean | null = null;
  private layoutHung = -1;

  constructor(
    gl: WebGL2RenderingContext,
    header: RendererConfig,
    settings: RenderSettings,
    /** Knows where the token of a building is, and its room. */
    private readonly tokens: StructurePass,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.mapW = header.mapWidth;

    this.typeToAtlasCol = atlasColumns(header.unitTypes);

    this.kernTable = new Int8Array(CHAR_RANGE * CHAR_RANGE); // digits don't kern

    // Classic bitmap font (round_6x6_modified) — digits only.
    const classicChars = buildDigitChars();
    const classicAtlas: ParsedAtlas = {
      fontSize: FONT_SIZE,
      base: FONT_BASE,
      scaleW: FONT_SCALE_W,
      scaleH: FONT_SCALE_H,
      distanceRange: 0,
      chars: classicChars,
      kernings: [],
    };
    this.classic = {
      glyph: buildGlyphTables(classicChars),
      metricsTex: buildGlyphMetricsTex(gl, classicAtlas),
      fontSize: classicAtlas.fontSize,
      base: classicAtlas.base,
      atlasScaleH: classicAtlas.scaleH,
      distanceRange: classicAtlas.distanceRange,
      atlasTex: null,
      atlasReady: false,
    };

    // New MSDF font (overpass-bold) — same atlas/data as NamePass.
    const msdfAtlas = parseAtlasData();
    this.msdf = {
      glyph: buildGlyphTables(msdfAtlas.chars),
      metricsTex: buildGlyphMetricsTex(gl, msdfAtlas),
      fontSize: msdfAtlas.fontSize,
      base: msdfAtlas.base,
      atlasScaleH: msdfAtlas.scaleH,
      distanceRange: msdfAtlas.distanceRange,
      atlasTex: null,
      atlasReady: false,
    };

    // Compile shaders
    this.program = createProgram(
      gl,
      shaderSrc(withToken(vertSrc), { ATLAS_COLS }),
      fragSrc,
      "StructureLevelPass",
    );

    // Texture unit bindings
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uAtlas"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uGlyphMetrics"), 1);

    // Uniform locations
    this.uCamera = gl.getUniformLocation(this.program, "uCamera")!;
    this.sendToken = tokenUniforms(gl, this.program);
    this.uFontSize = gl.getUniformLocation(this.program, "uFontSize")!;
    this.uAtlasScaleH = gl.getUniformLocation(this.program, "uAtlasScaleH")!;
    this.uBase = gl.getUniformLocation(this.program, "uBase")!;
    this.uDistRange = gl.getUniformLocation(this.program, "uDistRange")!;
    this.uOutlineWidth = gl.getUniformLocation(this.program, "uOutlineWidth")!;
    this.uLevelScale = gl.getUniformLocation(this.program, "uLevelScale")!;
    this.uLevelOffsetY = gl.getUniformLocation(this.program, "uLevelOffsetY")!;
    this.uHighlightMask = gl.getUniformLocation(
      this.program,
      "uHighlightMask",
    )!;
    this.uHighlightDimAlpha = gl.getUniformLocation(
      this.program,
      "uHighlightDimAlpha",
    )!;
    this.uClassic = gl.getUniformLocation(this.program, "uClassic")!;

    // Start async atlas loads (both fonts)
    this.loadAtlas(classicAtlasUrl, this.classic);
    this.loadAtlas(msdfAtlasUrl, this.msdf);

    // Instance buffer
    const glBuf = gl.createBuffer()!;
    this.instanceBuf = new DynamicInstanceBuffer(
      gl,
      glBuf,
      4096,
      FLOATS_PER_INSTANCE,
    );

    // VAO
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);

    // Attribute 0: unit quad [0,1]²
    const quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Attribute 1: per-instance vec4 (worldX, worldY, cursorX, charCode)
    gl.bindBuffer(gl.ARRAY_BUFFER, glBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 0);
    gl.vertexAttribDivisor(1, 1);

    // Attribute 2: per-instance vec4 (atlasIdx, ownerID, level, width)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 16);
    gl.vertexAttribDivisor(2, 1);

    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, BYTES_PER_INSTANCE, 32);
    gl.vertexAttribDivisor(3, 1);

    gl.bindVertexArray(null);
  }

  private loadAtlas(url: string, bundle: FontBundle): void {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const gl = this.gl;
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      bundle.atlasTex = tex;
      bundle.atlasReady = true;
    };
    img.src = url;
  }

  updateStructures(units: Map<number, UnitState>): void {
    this.lastUnits = units;
    this.stale = true;
  }

  /** Laid out only when they show. */
  private stale = false;

  private layOut(units: Map<number, UnitState>): void {
    this.stale = false;
    const classic = this.settings.structureLevel.classicFont;
    this.layoutClassic = classic;
    this.layoutHung = this.tokens.hung;
    const glyph = classic ? this.classic.glyph : this.msdf.glyph;

    let count = 0;
    for (const unit of buildingsOf(units)) {
      if (!unit.isActive || unit.level <= 1) continue;

      const levelStr = unit.level.toString();
      layoutString(
        levelStr,
        glyph,
        this.kernTable,
        this.charCodes,
        this.cursors,
      );

      const x = unit.pos % this.mapW;
      const y = (unit.pos - x) / this.mapW;
      const len = Math.min(levelStr.length, MAX_LEVEL_CHARS);
      const atlasIdx = this.typeToAtlasCol.get(unit.unitType) ?? 0;
      const hang = this.tokens.hungAt(unit.id);

      for (let i = 0; i < len; i++) {
        this.instanceBuf.ensureCapacity(count + 1);

        const off = count * FLOATS_PER_INSTANCE;
        const data = this.instanceBuf.float32;
        data[off + 0] = x;
        data[off + 1] = y;
        data[off + 2] = this.cursors[i];
        data[off + 3] = this.charCodes[i];
        data[off + 4] = atlasIdx;
        data[off + 5] = unit.ownerID;
        data[off + 6] = unit.level;
        data[off + 7] = this.cursors[len - 1] - this.cursors[0];
        data[off + 8] = this.tokens.roomOf(unit.id);
        data[off + 9] = hang.x;
        data[off + 10] = hang.y;
        count++;
      }
    }

    this.instanceCount = count;

    if (count > 0) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf.buffer);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.instanceBuf.float32,
        0,
        count * FLOATS_PER_INSTANCE,
      );
    }
  }

  draw(cameraMatrix: Float32Array, zoom: number): void {
    // Only to choose what to upgrade: the marks under an icon say the rest.
    const all = this.placing || this.highlightMask !== 0;
    if (!all) return;

    const classic = this.settings.structureLevel.classicFont;
    // Re-layout if the font toggled since the buffer was built — digit advances
    // (and so cursor positions) differ between the two fonts — or pins moved.
    const moved = this.stale || this.layoutHung !== this.tokens.hung;
    if (this.lastUnits !== null && (this.layoutClassic !== classic || moved)) {
      this.layOut(this.lastUnits);
    }

    const font = classic ? this.classic : this.msdf;
    if (!font.atlasReady || this.instanceCount === 0) return;

    const gl = this.gl;
    const ss = this.settings.structure;
    const sl = this.settings.structureLevel;

    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    this.sendToken(ss, {
      ...{ zoom, every: all },
      ...{ mine: this.localPlayerID, hovered: this.hoverOwner },
    });
    gl.uniform1f(this.uFontSize, font.fontSize);
    gl.uniform1f(this.uAtlasScaleH, font.atlasScaleH);
    gl.uniform1f(this.uBase, font.base);
    gl.uniform1f(this.uDistRange, font.distanceRange);
    gl.uniform1f(this.uOutlineWidth, sl.outlineWidth);
    gl.uniform1f(this.uLevelScale, sl.scale);
    gl.uniform1f(this.uLevelOffsetY, sl.offsetY);
    gl.uniform1i(this.uHighlightMask, this.highlightMask);
    gl.uniform1f(this.uHighlightDimAlpha, ss.highlightDimAlpha);
    gl.uniform1i(this.uClassic, classic ? 1 : 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, font.atlasTex!);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, font.metricsTex);

    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.instanceCount);
  }

  private localPlayerID = 0;
  setLocalPlayer(id: number): void {
    this.localPlayerID = id;
  }

  /** Hovered territory's owner (0 = none): its levels show. */
  setHighlightOwner(ownerID: number): void {
    this.hoverOwner = ownerID;
  }

  setPlacing(placing: boolean): void {
    this.placing = placing;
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

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    this.instanceBuf.dispose();
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.classic.metricsTex);
    gl.deleteTexture(this.msdf.metricsTex);
    if (this.classic.atlasTex) gl.deleteTexture(this.classic.atlasTex);
    if (this.msdf.atlasTex) gl.deleteTexture(this.msdf.atlasTex);
  }
}
