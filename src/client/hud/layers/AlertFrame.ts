import { Cell } from "@sovnation/engine-api/game/GameTypes";
import type { EventBus } from "@sovnation/shared/EventBus";
import { LitElement } from "lit";
import { customElement } from "lit/decorators.js";
import { Controller } from "../../Controller";
import type { TransformHandler } from "../../TransformHandler";
import { UserSettings } from "../../UserSettings";
import { GameView } from "../../view";
import {
  type Danger,
  edgeToward,
  LASTS,
  paintDanger,
  type Rgb8,
} from "../danger/DangerArt";
import { DangerEvent, DangerWatch, type Threat } from "../danger/DangerWatch";

/** Side of one painted cell, screen pixels, on a window 900 pixels high. */
const CELL = 3;
/** Milliseconds between two pictures: it moves in steps, like the map. */
const STEP = 66;
/** Reduced motion: one still picture, at this moment of its life, seconds. */
const STILL_AT = 1.3;
/** At most this many at once; the oldest gives way. */
const AT_ONCE = 2;
/** Behind a country we know nothing of. */
const UNKNOWN: Rgb8 = [196, 60, 52];

interface Live {
  danger: Danger;
  /** performance.now() */
  born: number;
}

/**
 * The edge of the screen when we are in danger: a drawing for each kind
 * (DangerArt), thickest on the side it comes from. Under the panels, over the
 * map; nothing is drawn, and nothing runs, when nothing threatens.
 */
@customElement("alert-frame")
export class AlertFrame extends LitElement implements Controller {
  public game: GameView;
  public transformHandler?: TransformHandler;
  public eventBus?: EventBus;
  private readonly userSettings = new UserSettings();
  private readonly watch = new DangerWatch();
  private live: Live[] = [];
  private canvas: HTMLCanvasElement | null = null;
  private image: ImageData | null = null;
  private frame: number | null = null;
  private painted = -Infinity;

  createRenderRoot() {
    return this;
  }

  tick() {
    if (!this.game) return;
    for (const threat of this.watch.tick(this.game)) this.raise(threat);
  }

  dispose() {
    this.stop();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.stop();
  }

  /** Shows one, whatever the game says (also the solo test panel's gallery). */
  raise(threat: Threat) {
    const [dx, dy] = this.toward(threat);
    const { innerWidth: w, innerHeight: h } = window;
    const wide = Math.max(Math.abs(dx), (Math.abs(dy) * w) / h);
    this.eventBus?.emit(new DangerEvent(threat, wide === 0 ? 0 : dx / wide));
    if (!this.userSettings.alertFrame()) return;
    const canvas = this.canvas ?? this.open();
    const c = threat.by?.territoryColor().toRgb();
    this.live = this.live.filter((l) => l.danger.kind !== threat.kind);
    this.live.push({
      danger: {
        kind: threat.kind,
        color: c === undefined ? UNKNOWN : [c.r, c.g, c.b],
        at: edgeToward(dx, dy, canvas.width, canvas.height),
      },
      born: performance.now(),
    });
    this.live = this.live.slice(-AT_ONCE);
    this.painted = -Infinity;
    this.frame ??= requestAnimationFrame(this.paint);
  }

  /** The side of the screen it comes from, from the middle: nowhere, [0, 0]. */
  private toward(threat: Threat): readonly [number, number] {
    const place = this.onScreen(threat.place);
    const from = this.onScreen(threat.from);
    const target = place ?? from;
    if (target === null) return [0, 0];
    const { innerWidth: w, innerHeight: h } = window;
    const seen =
      target.x > w * 0.1 &&
      target.x < w * 0.9 &&
      target.y > h * 0.1 &&
      target.y < h * 0.9;
    // In sight: the side it arrives from. Out of sight: the side to look at.
    return seen && place !== null && from !== null
      ? [from.x - place.x, from.y - place.y]
      : [target.x - w / 2, target.y - h / 2];
  }

  private onScreen(tile: number | null): { x: number; y: number } | null {
    if (tile === null || this.transformHandler === undefined) return null;
    const cell = new Cell(this.game.x(tile), this.game.y(tile));
    const at = this.transformHandler.worldToScreenCoordinates(cell);
    return Number.isFinite(at.x) && Number.isFinite(at.y) ? at : null;
  }

  private open(): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    const { innerWidth: w, innerHeight: h } = window;
    const cell = Math.max(CELL, Math.round((CELL * h) / 900));
    canvas.width = Math.max(1, Math.ceil(w / cell));
    canvas.height = Math.max(1, Math.ceil(h / cell));
    canvas.className = "danger-frame";
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: `${canvas.width * cell}px`,
      height: `${canvas.height * cell}px`,
      zIndex: "2",
      pointerEvents: "none",
      imageRendering: "pixelated",
    });
    this.canvas = canvas;
    this.image =
      canvas.getContext("2d")?.createImageData(canvas.width, canvas.height) ??
      null;
    this.appendChild(canvas);
    return canvas;
  }

  private readonly paint = (): void => {
    this.frame = null;
    const now = performance.now();
    this.live = this.live.filter(
      ({ danger, born }) => now - born < LASTS[danger.kind] * 1000,
    );
    if (this.live.length === 0) {
      this.stop();
      return;
    }
    this.frame = requestAnimationFrame(this.paint);
    const { canvas, image } = this;
    if (canvas === null || image === null || now - this.painted < STEP) return;
    const still = document.documentElement.classList.contains("reduce-motion");
    if (still && this.painted !== -Infinity) return;
    this.painted = now;
    const cells = new Uint32Array(image.data.buffer);
    cells.fill(0);
    const { width, height } = canvas;
    for (const { danger, born } of this.live) {
      const t = still ? STILL_AT : (now - born) / 1000;
      paintDanger({ cells, width, height }, danger, t);
    }
    canvas.getContext("2d")?.putImageData(image, 0, 0);
  };

  private stop() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.live = [];
    this.canvas?.remove();
    this.canvas = null;
    this.image = null;
  }
}
