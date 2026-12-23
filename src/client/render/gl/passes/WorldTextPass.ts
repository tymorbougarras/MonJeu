/**
 * WorldTextPass — MSDF-rendered text in world space.
 *
 * One pass, one MSDF atlas, several callers:
 *  - Conquest popups: "+ 500" gold text at conquered player locations (fade only)
 *  - Bonus popups:    "+ 45K" income text at port tiles (rises upward + fades)
 *  - Ghost cost label: persistent build-cost number under the ghost cursor
 */

import type { Config } from "@sovnation/engine-lib/configuration/Config";
import type { BonusEvent, ConquestFx } from "../../types";
import type { Rgb } from "../effects/recipes";
import type { RenderSettings } from "../RenderSettings";
import { displayDpr } from "../utils/Dpr";
import { createProgram } from "../utils/GlUtils";
import type { GlyphTables } from "./name-pass/AtlasData";
import { buildGlyphTables, parseAtlasData } from "./name-pass/AtlasData";
import { buildGlyphMetricsTex } from "./name-pass/DataTextures";
import { layoutString } from "./name-pass/TextLayout";
import { CHAR_RANGE, MAX_CHARS } from "./name-pass/Types";

import { renderNumber } from "@sovnation/engine-lib/Format";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import fragSrc from "../shaders/world-text/world-text.frag.glsl?raw";
import vertSrc from "../shaders/world-text/world-text.vert.glsl?raw";

const atlasUrl = assetUrl("atlases/msdf-atlas.png");

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// worldX, worldY, cursorX, charCode, alpha, colorR, colorG, colorB, scale, outlineWidth
const FLOATS_PER_INSTANCE = 10;
const BYTES_PER_INSTANCE = FLOATS_PER_INSTANCE * 4;
const CONQUEST_LIFETIME_MS = 2500;
/** Tiles below conquered name location (matches upstream DynamicUILayer). */
const CONQUEST_Y_OFFSET = 8;
/** World-space font size for conquest popups. */
const CONQUEST_SCALE = 6;
const CONQUEST_OUTLINE_WIDTH = 2.0;
const WORD_LIFETIME_MS = 2200;
/** Matches player-name outline width for a consistent UI look. */
const GHOST_COST_OUTLINE_WIDTH = 1.4;
/**
 * Screen-relative em scale for attack troop labels. Pre-divided by the current
 * zoom each frame so the on-screen label size stays constant regardless of
 * how far the camera is zoomed.
 */
const ATTACK_LABEL_SCREEN_SCALE = 18.0;
/** Its second line, against the first. */
const ATTACK_LABEL_SMALL = 0.82;
/** Letters that small have no outline of their own: the text is written four
 *  times in the dark first, that far around (CSS pixels). */
const ATTACK_LABEL_EDGE = 1.2;
const ATTACK_LABEL_DARK = [0.06, 0.05, 0.05] as const;
/** How far it stands from the front, in its own height, whichever the side. */
const ATTACK_LABEL_AWAY = 2;

/** The name of a battle: "BATTLE OF" against the place under it, whose size
 *  the title says; never smaller than this many CSS pixels. */
const TITLE_SMALL = 0.42;
const TITLE_SMALL_LEAST = 10;
const TITLE_GAP = 0.8;
const TITLE_OUTLINE = 1.7;
/** Seconds: with the drum of its sound, the letters from the middle out. */
const TITLE_SMALL_AT = 0.3;
const TITLE_GREAT_AT = 0.5;
const TITLE_LETTER = 0.035;
const TITLE_FADE = 0.25;
const TITLE_LEAVES = 1.2;
/** How much wider the letters stand when they come, and all along. */
const TITLE_WIDE = 0.16;
const TITLE_TRACK = 1.06;

// ---------------------------------------------------------------------------
// Active popup tracking
// ---------------------------------------------------------------------------

interface ActivePopup {
  x: number;
  y: number;
  text: string;
  startMs: number;
  lifetimeMs: number;
  riseSpeed: number; // world units per second (0 = no rise)
  colorR: number;
  colorG: number;
  colorB: number;
  scale: number;
  outlineWidth: number;
}

/**
 * The figure beside a front (AttackingTroopsController, which pushes them all
 * each frame, where they are then).
 */
export interface AttackTroopLabel {
  x: number;
  y: number;
  text: string;
  /** A second line, smaller; "" for none. */
  small: string;
  /** From the front to where it stands beside it: 1 long, or 0. */
  sideX: number;
  sideY: number;
  colorR: number;
  colorG: number;
  colorB: number;
}

/** Where the lines of an AttackTroopLabel stand from the tile it is about:
 *  their middle, half their width, and the first line's em. In CSS pixels. */
export function attackLabelAt(label: AttackTroopLabel) {
  const em = ATTACK_LABEL_SCREEN_SCALE;
  const long = Math.max(label.text.length, label.small.length);
  const halfW = (long * 0.3 + 0.5) * em;
  const x = label.sideX * (halfW + 0.7 * em);
  const y = label.sideY * ATTACK_LABEL_AWAY * em;
  return { x, y, halfW, em };
}

/** The name of a place of the map, shown for a moment over it. */
export interface MapTitle {
  /** The tile it is about, and how far over it (below 0) it stands, CSS px. */
  x: number;
  y: number;
  lift: number;
  /** Two lines: what it is, then where. */
  small: string;
  great: string;
  /** Of the great line: height in CSS pixels, and colour, 0..1. */
  px: number;
  color: readonly [r: number, g: number, b: number];
  /** How long it stays before it fades. */
  seconds: number;
  /** For who wants less movement: it only fades. */
  calm: boolean;
}

interface TitleLine {
  text: string;
  /** Size, and how far under the great line; CSS pixels. */
  px: number;
  down: number;
  /** Second it begins to come. */
  from: number;
  color: MapTitle["color"];
}

function linesOf({ small, great, px, color }: MapTitle): TitleLine[] {
  return [
    {
      text: small,
      px: Math.max(TITLE_SMALL_LEAST, px * TITLE_SMALL),
      down: -px * TITLE_GAP,
      from: TITLE_SMALL_AT,
      color: [1, 1, 1],
    },
    { text: great, px, down: 0, from: TITLE_GREAT_AT, color },
  ];
}

function formatGold(gold: number): string {
  if (gold >= 1_000_000) return (gold / 1_000_000).toFixed(1) + "M";
  if (gold >= 1_000) return (gold / 1_000).toFixed(1) + "K";
  return gold.toString();
}

// ---------------------------------------------------------------------------
// WorldTextPass
// ---------------------------------------------------------------------------

export class WorldTextPass {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private maxInstances = 512;

  // Uniform locations
  private uCamera: WebGLUniformLocation;
  private uZoom: WebGLUniformLocation;
  private uMinScreenScale: WebGLUniformLocation;
  private uDistRange: WebGLUniformLocation;

  private vao: WebGLVertexArrayObject;
  private instanceBuf: WebGLBuffer;
  private instanceData: Float32Array;
  private instanceCount = 0;

  private glyphMetricsTex: WebGLTexture;
  private atlasTex: WebGLTexture | null = null;
  private atlasReady = false;

  // CPU-side glyph tables for layoutString
  private glyph: GlyphTables;
  private kernTable: Int8Array;

  // Reusable buffers for layoutString
  // Sixteen bits: the great Œ is letter 338.
  private charCodes = new Uint16Array(MAX_CHARS);
  private cursors = new Float32Array(MAX_CHARS);

  private distanceRange: number;
  private fontSize: number;
  private atlasScaleH: number;
  private base: number;

  // Active popups (both conquest and bonus, unified)
  private active: ActivePopup[] = [];

  // Persistent ghost-cost label (separate from popup lifecycle; doesn't fade).
  private ghostCostLabel: {
    x: number;
    y: number;
    text: string;
    topText?: string;
    colorR: number;
    colorG: number;
    colorB: number;
  } | null = null;

  // Persistent attack-troop labels. Controller pushes the full list each frame
  // (already interpolated), so we just iterate and render.
  private attackTroopLabels: AttackTroopLabel[] = [];

  private titles: (MapTitle & { startMs: number })[] = [];
  /** The name of the ship pointed at: there at once, for as long as asked. */
  private shipName: MapTitle | null = null;

  // Settings reference
  private settings: RenderSettings;

  // Map width for tile→x/y conversion
  private mapW = 0;

  // Pluggable time source (same pattern as FxPass)
  private timeFn: () => number = () => performance.now();
  private now(): number {
    return this.timeFn();
  }

  constructor(
    gl: WebGL2RenderingContext,
    settings: RenderSettings,
    private config: Config,
  ) {
    this.gl = gl;
    this.settings = settings;

    // Parse atlas data (shared with NamePass/StructureLevelPass)
    const atlas = parseAtlasData();
    this.glyph = buildGlyphTables(atlas.chars);
    this.kernTable = new Int8Array(CHAR_RANGE * CHAR_RANGE);
    this.distanceRange = atlas.distanceRange;
    this.fontSize = atlas.fontSize;
    this.atlasScaleH = atlas.scaleH;
    this.base = atlas.base;

    // Compile shaders
    this.program = createProgram(gl, vertSrc, fragSrc, "WorldTextPass");

    // Texture unit bindings
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uAtlas"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uGlyphMetrics"), 1);

    // Static uniforms
    gl.uniform1f(
      gl.getUniformLocation(this.program, "uFontSize")!,
      this.fontSize,
    );
    gl.uniform1f(
      gl.getUniformLocation(this.program, "uAtlasScaleH")!,
      this.atlasScaleH,
    );
    gl.uniform1f(gl.getUniformLocation(this.program, "uBase")!, this.base);

    // Dynamic uniform locations
    this.uCamera = gl.getUniformLocation(this.program, "uCamera")!;
    this.uZoom = gl.getUniformLocation(this.program, "uZoom")!;
    this.uMinScreenScale = gl.getUniformLocation(
      this.program,
      "uMinScreenScale",
    )!;
    this.uDistRange = gl.getUniformLocation(this.program, "uDistRange")!;

    // Glyph metrics data texture
    this.glyphMetricsTex = buildGlyphMetricsTex(gl, atlas);

    // Start async MSDF atlas load
    this.loadAtlas();

    // Instance buffer
    this.instanceData = new Float32Array(
      this.maxInstances * FLOATS_PER_INSTANCE,
    );
    this.instanceBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.instanceData.byteLength,
      gl.DYNAMIC_DRAW,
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

    // Per-instance attributes from instance buffer
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    // Attribute 1: vec4 (worldX, worldY, cursorX, charCode) at offset 0
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 0);
    gl.vertexAttribDivisor(1, 1);
    // Attribute 2: vec4 (alpha, colorR, colorG, colorB) at offset 16
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, BYTES_PER_INSTANCE, 16);
    gl.vertexAttribDivisor(2, 1);
    // Attribute 3: vec2 (scale, outlineWidth) at offset 32
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, BYTES_PER_INSTANCE, 32);
    gl.vertexAttribDivisor(3, 1);

    gl.bindVertexArray(null);
  }

  private loadAtlas(): void {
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
      this.atlasTex = tex;
      this.atlasReady = true;
    };
    img.src = atlasUrl;
  }

  setMapWidth(w: number): void {
    this.mapW = w;
  }

  // -------------------------------------------------------------------------
  // Event input
  // -------------------------------------------------------------------------

  applyConquestEvents(events: ConquestFx[]): void {
    const now = this.now();
    for (const evt of events) {
      const startMs = now - (evt.tickAge ?? 0) * this.config.msPerTick();
      if (now - startMs >= CONQUEST_LIFETIME_MS) continue;
      this.active.push({
        x: evt.x,
        y: evt.y + CONQUEST_Y_OFFSET,
        text: "+ " + formatGold(evt.gold),
        startMs,
        lifetimeMs: CONQUEST_LIFETIME_MS,
        riseSpeed: 0,
        colorR: 1,
        colorG: 1,
        colorB: 1,
        scale: CONQUEST_SCALE,
        outlineWidth: CONQUEST_OUTLINE_WIDTH,
      });
    }
  }

  /** A word that rises from (x, y) and fades, like the gold of a port. */
  addWord(x: number, y: number, text: string, color: Rgb): void {
    const s = this.settings.bonusPopup;
    this.active.push({
      x,
      y: y + s.yOffset,
      text,
      startMs: this.now(),
      lifetimeMs: WORD_LIFETIME_MS,
      riseSpeed: s.riseSpeed,
      colorR: color[0],
      colorG: color[1],
      colorB: color[2],
      scale: s.scale,
      outlineWidth: s.outlineWidth,
    });
  }

  applyBonusEvents(events: BonusEvent[]): void {
    if (this.mapW === 0) return;
    const now = this.now();
    const s = this.settings.bonusPopup;
    for (const evt of events) {
      if (evt.gold === 0) continue;
      const x = evt.tile % this.mapW;
      const y = Math.floor(evt.tile / this.mapW);
      const sign = evt.gold >= 0 ? "+" : "-";
      this.active.push({
        x,
        y: y + s.yOffset,
        text: sign + " " + formatGold(Math.abs(evt.gold)),
        startMs: now,
        lifetimeMs: s.lifetimeMs,
        riseSpeed: s.riseSpeed,
        colorR: s.colorR,
        colorG: s.colorG,
        colorB: s.colorB,
        scale: s.scale,
        outlineWidth: s.outlineWidth,
      });
    }
  }

  /**
   * Set or clear the ghost-cost label rendered under the build cursor.
   * `null` clears it. Called from Renderer.updateGhostPreview.
   */
  setGhostCostLabel(
    label: {
      tileX: number;
      tileY: number;
      cost: number;
      canAfford: boolean;
      canPlace: boolean;
      topText?: string;
    } | null,
  ): void {
    if (label === null) {
      this.ghostCostLabel = null;
      return;
    }
    // Color precedence: red (can't afford) > gray (can't place here) > white (OK).
    let r = 1,
      g = 1,
      b = 1;
    if (!label.canAfford) {
      g = 0.3;
      b = 0.3;
    } else if (!label.canPlace) {
      r = 0.6;
      g = 0.6;
      b = 0.6;
    }

    // The vertex shader adds +0.5 to (x, y) for tile-center alignment, so we
    // pass raw tile coords here — same convention as the other popup entries.
    // Y offset is applied in rebuildInstances (zoom-relative).
    this.ghostCostLabel = {
      x: label.tileX,
      y: label.tileY,
      // cost 0 means "no cost line" (multiplier-badge-only label).
      text: label.cost > 0 ? renderNumber(label.cost) : "",
      topText: label.topText,
      colorR: r,
      colorG: g,
      colorB: b,
    };
  }

  /**
   * Replace the set of attack-troop labels. Controller pushes the full list
   * each frame with interpolated positions; empty array clears them.
   */
  setAttackTroopLabels(labels: AttackTroopLabel[]): void {
    this.attackTroopLabels = labels;
  }

  /** One at a time: a new one takes the place of the last. */
  showTitle(title: MapTitle): void {
    this.titles = [{ ...title, startMs: this.now() }];
  }

  /** Each frame, where the ship is: only its great line shows. */
  setShipName(
    name: Pick<MapTitle, "x" | "y" | "lift" | "great" | "px" | "color"> | null,
  ): void {
    this.shipName =
      name === null
        ? null
        : { ...name, small: "", seconds: Infinity, calm: true };
  }

  // -------------------------------------------------------------------------
  // Tick — cull expired, rebuild instance buffer
  // -------------------------------------------------------------------------

  tick(
    zoom: number,
    bounds?: { minX: number; minY: number; maxX: number; maxY: number },
  ): void {
    if (
      this.active.length === 0 &&
      this.ghostCostLabel === null &&
      this.attackTroopLabels.length === 0 &&
      this.titles.length === 0 &&
      this.shipName === null
    ) {
      this.instanceCount = 0;
      return;
    }
    const now = this.now();

    // Remove expired popups (swap-remove)
    for (let i = this.active.length - 1; i >= 0; i--) {
      if (now - this.active[i].startMs >= this.active[i].lifetimeMs) {
        this.active[i] = this.active[this.active.length - 1];
        this.active.pop();
      }
    }

    if (this.titles.length > 0) {
      this.titles = this.titles.filter(
        (t) => now - t.startMs < (t.seconds + TITLE_LEAVES) * 1000,
      );
    }

    this.rebuildInstances(now, zoom, bounds);
  }

  /** Puts a line of a title in the buffer; the number of letters so far. */
  private titleLine(
    t: MapTitle,
    { text, px, down, from, color }: TitleLine,
    seconds: number,
    perPx: number,
    count: number,
  ): number {
    const left = 1 - (seconds - t.seconds) / TITLE_LEAVES;
    const alpha = Math.min(1, left);
    if (alpha <= 0 || seconds <= from) return count;
    layoutString(
      text,
      this.glyph,
      this.kernTable,
      this.charCodes,
      this.cursors,
    );
    const len = Math.min(text.length, MAX_CHARS);
    const calm = t.calm;
    const come = Math.max(0, 1 - (seconds - from) / 0.9);
    const track = TITLE_TRACK + (calm ? 0 : TITLE_WIDE * come ** 2);
    for (let i = 0; i < len; i++) {
      if (this.charCodes[i] === 0) continue;
      const late = calm ? 0 : Math.abs(i - (len - 1) / 2) * TITLE_LETTER;
      const there = Math.min(1, (seconds - from - late) / TITLE_FADE);
      if (there <= 0) continue;
      if (count >= this.maxInstances) this.growBuffer();
      const off = count * FLOATS_PER_INSTANCE;
      this.instanceData[off + 0] = t.x;
      this.instanceData[off + 1] = t.y + (t.lift + down) * perPx;
      this.instanceData[off + 2] = this.cursors[i] * track;
      this.instanceData[off + 3] = this.charCodes[i];
      this.instanceData[off + 4] = alpha * there;
      this.instanceData[off + 5] = color[0];
      this.instanceData[off + 6] = color[1];
      this.instanceData[off + 7] = color[2];
      this.instanceData[off + 8] = px * perPx;
      this.instanceData[off + 9] = TITLE_OUTLINE;
      count++;
    }
    return count;
  }

  private rebuildInstances(
    now: number,
    zoom: number,
    bounds?: { minX: number; minY: number; maxX: number; maxY: number },
  ): void {
    let count = 0;
    // `zoom` is screen-px-per-world-unit, whatever the quality's scale.
    // Multiply screen-relative scales by dpr to keep a constant CSS-pixel size.
    const dpr = displayDpr();

    for (const popup of this.active) {
      const elapsed = now - popup.startMs;
      const alpha = Math.max(0, 1 - elapsed / popup.lifetimeMs);
      if (alpha <= 0) continue;

      // Rise animation: move upward over time
      const riseY =
        popup.riseSpeed > 0
          ? popup.y - (elapsed / 1000) * popup.riseSpeed
          : popup.y;

      if (bounds) {
        const halfW = (popup.text.length * 0.6 + 0.5) * popup.scale;
        const halfH = popup.scale;
        if (
          popup.x + halfW < bounds.minX ||
          popup.x - halfW > bounds.maxX ||
          riseY + halfH < bounds.minY ||
          riseY - halfH > bounds.maxY
        ) {
          continue;
        }
      }

      layoutString(
        popup.text,
        this.glyph,
        this.kernTable,
        this.charCodes,
        this.cursors,
      );
      const len = Math.min(popup.text.length, MAX_CHARS);

      for (let i = 0; i < len; i++) {
        if (this.charCodes[i] === 0) continue;
        if (count >= this.maxInstances) {
          this.growBuffer();
        }

        const off = count * FLOATS_PER_INSTANCE;
        this.instanceData[off + 0] = popup.x;
        this.instanceData[off + 1] = riseY;
        this.instanceData[off + 2] = this.cursors[i];
        this.instanceData[off + 3] = this.charCodes[i];
        this.instanceData[off + 4] = alpha;
        this.instanceData[off + 5] = popup.colorR;
        this.instanceData[off + 6] = popup.colorG;
        this.instanceData[off + 7] = popup.colorB;
        this.instanceData[off + 8] = popup.scale;
        this.instanceData[off + 9] = popup.outlineWidth;
        count++;
      }
    }

    // Attack troop labels — persistent, no fade. Controller interpolates
    // positions before pushing. Scale is divided by zoom so the label keeps
    // a constant on-screen size regardless of how zoomed-in the camera is.
    const px = dpr / Math.max(zoom, 0.0001);
    const attackScale = ATTACK_LABEL_SCREEN_SCALE * px;
    const edge = ATTACK_LABEL_EDGE * px;
    for (const label of this.attackTroopLabels) {
      const at = attackLabelAt(label);
      const halfW = at.halfW * px;
      const x = label.x + at.x * px;
      const y = label.y + at.y * px;
      if (
        bounds &&
        (x + halfW < bounds.minX ||
          x - halfW > bounds.maxX ||
          y + 2 * attackScale < bounds.minY ||
          y - attackScale > bounds.maxY)
      ) {
        continue;
      }
      const color = [label.colorR, label.colorG, label.colorB] as const;
      for (const [text, down, scale] of [
        [label.text, 0, attackScale],
        [label.small, attackScale, attackScale * ATTACK_LABEL_SMALL],
      ] as const) {
        layoutString(
          text,
          this.glyph,
          this.kernTable,
          this.charCodes,
          this.cursors,
        );
        const len = Math.min(text.length, MAX_CHARS);
        for (let copy = 0; copy < 5; copy++) {
          const last = copy === 4;
          const dx = last ? 0 : copy & 1 ? edge : -edge;
          const dy = last ? 0 : copy & 2 ? edge : -edge;
          const [r, g, b] = last ? color : ATTACK_LABEL_DARK;
          for (let i = 0; i < len; i++) {
            if (this.charCodes[i] === 0) continue;
            if (count >= this.maxInstances) this.growBuffer();
            this.instanceData.set(
              [
                ...[x + dx, y + down + dy, this.cursors[i], this.charCodes[i]],
                ...[1, r, g, b, scale, 0],
              ],
              count * FLOATS_PER_INSTANCE,
            );
            count++;
          }
        }
      }
    }

    // Ghost cost label — persistent, no fade or rise. layoutString already
    // centers cursors around 0, so passing the tile coord places the text
    // centered on the tile (vertex shader adds the +0.5 tile-center offset).
    // Scale is divided by zoom so the chip keeps a constant on-screen size.
    const label = this.ghostCostLabel;
    if (label) {
      const invZoom = 1 / Math.max(zoom, 0.0001);
      const ghostScale = this.settings.ghostCost.screenScale * dpr * invZoom;
      const ghostY =
        label.y + this.settings.ghostCost.screenYOffset * dpr * invZoom;
      const halfW =
        (Math.max(label.text.length, label.topText?.length ?? 0) * 0.6 + 0.5) *
        ghostScale;
      const halfH = ghostScale;

      if (
        !bounds ||
        (label.x + halfW >= bounds.minX &&
          label.x - halfW <= bounds.maxX &&
          ghostY + halfH >= bounds.minY &&
          ghostY - halfH <= bounds.maxY)
      ) {
        if (label.topText) {
          const topY = label.y - 30 * dpr * invZoom;
          layoutString(
            label.topText,
            this.glyph,
            this.kernTable,
            this.charCodes,
            this.cursors,
          );
          const len = Math.min(label.topText.length, MAX_CHARS);
          for (let i = 0; i < len; i++) {
            if (this.charCodes[i] === 0) continue;
            if (count >= this.maxInstances) this.growBuffer();

            const off = count * FLOATS_PER_INSTANCE;
            this.instanceData[off + 0] = label.x;
            this.instanceData[off + 1] = topY;
            this.instanceData[off + 2] = this.cursors[i];
            this.instanceData[off + 3] = this.charCodes[i];
            this.instanceData[off + 4] = 1;
            this.instanceData[off + 5] = label.colorR;
            this.instanceData[off + 6] = label.colorG;
            this.instanceData[off + 7] = label.colorB;
            this.instanceData[off + 8] = ghostScale;
            this.instanceData[off + 9] = GHOST_COST_OUTLINE_WIDTH;
            count++;
          }
        }

        if (label.text) {
          layoutString(
            label.text,
            this.glyph,
            this.kernTable,
            this.charCodes,
            this.cursors,
          );
          const len = Math.min(label.text.length, MAX_CHARS);
          for (let i = 0; i < len; i++) {
            if (this.charCodes[i] === 0) continue;
            if (count >= this.maxInstances) this.growBuffer();

            const off = count * FLOATS_PER_INSTANCE;
            this.instanceData[off + 0] = label.x;
            this.instanceData[off + 1] = ghostY;
            this.instanceData[off + 2] = this.cursors[i];
            this.instanceData[off + 3] = this.charCodes[i];
            this.instanceData[off + 4] = 1;
            this.instanceData[off + 5] = label.colorR;
            this.instanceData[off + 6] = label.colorG;
            this.instanceData[off + 7] = label.colorB;
            this.instanceData[off + 8] = ghostScale;
            this.instanceData[off + 9] = GHOST_COST_OUTLINE_WIDTH;
            count++;
          }
        }
      }
    }

    const perPx = dpr / Math.max(zoom, 0.0001);
    if (this.shipName !== null) {
      const [, great] = linesOf(this.shipName);
      count = this.titleLine(this.shipName, great, 1000, perPx, count);
    }
    for (const t of this.titles) {
      const seconds = (now - t.startMs) / 1000;
      for (const line of linesOf(t)) {
        count = this.titleLine(t, line, seconds, perPx, count);
      }
    }

    this.instanceCount = count;
  }

  private growBuffer(): void {
    this.maxInstances *= 2;
    const newData = new Float32Array(this.maxInstances * FLOATS_PER_INSTANCE);
    newData.set(this.instanceData);
    this.instanceData = newData;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.instanceData.byteLength,
      gl.DYNAMIC_DRAW,
    );
  }

  // -------------------------------------------------------------------------
  // Draw
  // -------------------------------------------------------------------------

  draw(cameraMatrix: Float32Array, zoom: number): void {
    if (!this.atlasReady || this.instanceCount === 0) return;
    if (zoom < this.settings.bonusPopup.cullZoom) return;

    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uZoom, zoom);
    const dpr = displayDpr();
    gl.uniform1f(
      this.uMinScreenScale,
      this.settings.bonusPopup.minScreenScale * dpr,
    );
    gl.uniform1f(this.uDistRange, this.distanceRange);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex!);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphMetricsTex);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      0,
      this.instanceData,
      0,
      this.instanceCount * FLOATS_PER_INSTANCE,
    );

    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.instanceCount);
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  /** Override the time source. Default: performance.now (wall clock). */
  setTimeFn(fn: () => number): void {
    this.timeFn = fn;
  }

  clear(): void {
    this.active.length = 0;
    this.attackTroopLabels = [];
    this.titles = [];
    this.shipName = null;
    this.instanceCount = 0;
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteBuffer(this.instanceBuf);
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.glyphMetricsTex);
    if (this.atlasTex) gl.deleteTexture(this.atlasTex);
  }
}
