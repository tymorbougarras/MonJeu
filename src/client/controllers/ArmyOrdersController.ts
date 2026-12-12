import { Cell } from "@sovnation/engine-api/game/GameTypes";
/**
 * ArmyOrdersController — SovNation living army: shows where my army goes.
 *
 * For every army of mine on the march after a G (the engine's
 * ArmyFieldUpdate.armies), a dashed arrow runs from the marching mass to
 * its target, with a label "troops · time left". While G is held down
 * (UIState.armyHold) the arrow of the army following the cursor ends at
 * the cursor itself, and my army lights up on the map (the tint's focus).
 *
 * Drawn in an SVG over the map (no pointer events), refreshed every frame
 * only while there is something to show.
 */
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { ArmyHoldEvent, MouseMoveEvent } from "../InputHandler";
import { MapRenderer } from "../render/gl";
import { TransformHandler } from "../TransformHandler";
import { translateText } from "../Utils";
import { GameView } from "../view";

const SVG_NS = "http://www.w3.org/2000/svg";
/** How fast a drawn army centre catches up with the engine's (per ms). */
const FOLLOW = 0.008;

interface Army {
  target: number;
  troops: number;
  /** The engine's centre of the marching mass, in tiles. */
  x: number;
  y: number;
  /** The drawn centre, easing toward (x, y). */
  drawX: number;
  drawY: number;
  /** Game ticks left when the update came, and that tick. */
  eta: number;
  etaTick: number;
  /** Half-size of the block in tiles, and the drawn one easing to it. */
  reach: number;
  drawReach: number;
}

/** Seconds as "9 s" or "1 min 05". */
export function formatEta(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return translateText("army_orders.seconds", { s });
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, "0");
  return translateText("army_orders.minutes", { m, s: r });
}

export class ArmyOrdersController implements Controller {
  private armies: Army[] = [];
  private svg: SVGSVGElement | null = null;
  private raf: number | null = null;
  private lastFrame = 0;
  private mouse: { x: number; y: number } | null = null;
  private holding = false;
  /** Measured wall-clock ms per game tick (game speed and lag included). */
  private msPerTick = 100;
  private lastTickAt = 0;
  private lastTick = -1;
  private mine = 0;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transformHandler: TransformHandler,
    private readonly view: MapRenderer,
  ) {}

  init() {
    this.eventBus.on(MouseMoveEvent, (e) => {
      this.mouse = { x: e.x, y: e.y };
    });
    this.eventBus.on(ArmyHoldEvent, (e) => {
      this.holding = e.down;
      // Only the part grabbed is marked (its ring), not the whole army.
      const me = this.game.myPlayer();
      this.view.setArmyFocus(me?.smallID() ?? 0, false);
      this.wake();
    });
  }

  tick() {
    const now = performance.now();
    const t = this.game.ticks();
    if (this.lastTick >= 0 && t > this.lastTick) {
      const per = (now - this.lastTickAt) / (t - this.lastTick);
      if (per > 0 && per < 2000) this.msPerTick += (per - this.msPerTick) * 0.2;
    }
    this.lastTick = t;
    this.lastTickAt = now;
    const myID = this.game.myPlayer()?.smallID() ?? 0;
    if (myID !== this.mine) {
      // My army reads stronger than the others' on the map.
      this.mine = myID;
      this.view.setArmyFocus(myID, false);
    }
    const steps =
      this.game.updatesSinceLastTick()?.[GameUpdateType.ArmyField] ?? [];
    if (steps.length === 0) return;
    const me = this.game.myPlayer()?.smallID();
    const u = steps[steps.length - 1];
    const next: Army[] = [];
    const a = u.armies ?? [];
    for (let i = 0; i + 6 < a.length; i += 7) {
      if (a[i] !== me) continue;
      const target = a[i + 1];
      // Keep the drawn centre of the army already shown for that target
      // (or the nearest one), so the arrow glides instead of jumping.
      const old =
        this.armies.find((o) => o.target === target) ??
        this.armies[next.length];
      next.push({
        target,
        troops: a[i + 2],
        x: a[i + 3],
        y: a[i + 4],
        drawX: old?.drawX ?? a[i + 3],
        drawY: old?.drawY ?? a[i + 4],
        eta: a[i + 5],
        etaTick: u.tick,
        reach: a[i + 6],
        drawReach: old?.drawReach ?? a[i + 6],
      });
    }
    this.armies = next;
    this.wake();
  }

  private wake() {
    if (this.raf !== null) return;
    if (this.armies.length === 0 && !this.holding) {
      this.clear();
      return;
    }
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private frame(now: number) {
    this.raf = null;
    const dt = Math.min(100, now - this.lastFrame);
    this.lastFrame = now;
    const k = 1 - Math.exp(-FOLLOW * dt);
    for (const a of this.armies) {
      a.drawX += (a.x - a.drawX) * k;
      a.drawY += (a.y - a.drawY) * k;
      a.drawReach += (a.reach - a.drawReach) * k;
    }
    this.draw();
    if (this.armies.length > 0 || this.holding) {
      this.raf = requestAnimationFrame((t) => this.frame(t));
    } else {
      this.clear();
    }
  }

  private ensureSvg(): SVGSVGElement {
    if (this.svg !== null) return this.svg;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.classList.add("sov-army-orders");
    svg.setAttribute("aria-hidden", "true");
    document.body.appendChild(svg);
    this.svg = svg;
    return svg;
  }

  private clear() {
    if (this.svg !== null) this.svg.replaceChildren();
  }

  private screen(x: number, y: number) {
    return this.transformHandler.worldToScreenCoordinates(new Cell(x, y));
  }

  private draw() {
    const svg = this.ensureSvg();
    svg.replaceChildren();
    const tickNow = this.game.ticks();
    const tickMs = this.msPerTick;
    this.armies.forEach((a, i) => {
      const from = this.screen(a.drawX, a.drawY);
      // The army following the cursor (the last G) points at the cursor.
      const follows =
        this.holding && i === this.armies.length - 1 && this.mouse !== null;
      const to = follows
        ? this.mouse!
        : this.screen(this.game.x(a.target) + 0.5, this.game.y(a.target) + 0.5);
      // The block itself, ringed: brighter while G holds it.
      const scale = this.transformHandler.scale;
      const r = Math.max(16, a.drawReach * scale + 6);
      this.group(svg, from.x, from.y, r, follows);
      this.arrow(svg, from, to, r);
      const left = Math.max(0, a.eta - (tickNow - a.etaTick));
      // Under a second left: the troops only, no "0 s".
      const eta = (left * tickMs) / 1000;
      const label =
        eta < 0.5
          ? renderTroops(a.troops)
          : `${renderTroops(a.troops)} · ${formatEta(eta)}`;
      this.label(svg, from.x, from.y - r - 18, label);
    });
    if (this.holding && this.armies.length === 0 && this.mouse !== null) {
      // Pressed: the order is on its way to the engine; mark the spot.
      this.ring(svg, this.mouse.x, this.mouse.y);
    }
  }

  private group(
    svg: SVGSVGElement,
    x: number,
    y: number,
    r: number,
    held: boolean,
  ) {
    for (const cls of [
      "sao-group-shadow",
      held ? "sao-group sao-held" : "sao-group",
    ]) {
      const c = document.createElementNS(SVG_NS, "circle");
      c.setAttribute("cx", x.toFixed(1));
      c.setAttribute("cy", y.toFixed(1));
      c.setAttribute("r", r.toFixed(1));
      c.setAttribute("class", cls);
      svg.appendChild(c);
    }
  }

  private arrow(
    svg: SVGSVGElement,
    from: { x: number; y: number },
    to: { x: number; y: number },
    start = 10,
  ) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < start + 24) return;
    const ux = dx / len;
    const uy = dy / len;
    // Leave room for the head; start at the block's ring.
    const sx = from.x + ux * start;
    const sy = from.y + uy * start;
    const ex = to.x - ux * 14;
    const ey = to.y - uy * 14;
    const line = `M${sx.toFixed(1)} ${sy.toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)}`;
    const head = `M${(to.x - ux * 18 - uy * 11).toFixed(1)} ${(to.y - uy * 18 + ux * 11).toFixed(1)} L${to.x.toFixed(1)} ${to.y.toFixed(1)} L${(to.x - ux * 18 + uy * 11).toFixed(1)} ${(to.y - uy * 18 - ux * 11).toFixed(1)}`;
    for (const [d, cls] of [
      [line, "sao-shadow"],
      [line, "sao-line"],
      [head, "sao-head-shadow"],
      [head, "sao-head"],
    ] as const) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      p.setAttribute("class", cls);
      svg.appendChild(p);
    }
  }

  private label(svg: SVGSVGElement, x: number, y: number, text: string) {
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "sao-label");
    const t = document.createElementNS(SVG_NS, "text");
    t.setAttribute("x", x.toFixed(1));
    t.setAttribute("y", y.toFixed(1));
    t.setAttribute("text-anchor", "middle");
    t.setAttribute("dominant-baseline", "central");
    t.textContent = text;
    // A pill behind the text, sized from an estimate (8.5 px a character
    // at 16 px) so no layout read is needed each frame.
    const w = text.length * 8.5 + 22;
    const r = document.createElementNS(SVG_NS, "rect");
    r.setAttribute("x", (x - w / 2).toFixed(1));
    r.setAttribute("y", (y - 14).toFixed(1));
    r.setAttribute("width", w.toFixed(1));
    r.setAttribute("height", "28");
    r.setAttribute("rx", "14");
    g.appendChild(r);
    g.appendChild(t);
    svg.appendChild(g);
  }

  private ring(svg: SVGSVGElement, x: number, y: number) {
    const c = document.createElementNS(SVG_NS, "circle");
    c.setAttribute("cx", x.toFixed(1));
    c.setAttribute("cy", y.toFixed(1));
    c.setAttribute("r", "18");
    c.setAttribute("class", "sao-ring");
    svg.appendChild(c);
  }

  dispose() {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.svg?.remove();
    this.svg = null;
    this.view.setArmyFocus(0, false);
  }
}
