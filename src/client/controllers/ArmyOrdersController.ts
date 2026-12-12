import { Cell } from "@sovnation/engine-api/game/GameTypes";
/**
 * ArmyOrdersController — SovNation living army: shows where my army goes.
 *
 * For every army of mine on the march after a G (the engine's
 * ArmyFieldUpdate.armies), a faint dashed arrow runs from the marching
 * block (ringed) to its target, with a small label "troops · time left".
 * While G holds a block, its ring is gold and its arrow ends at the cursor.
 *
 * The engine sends each block's centre only every few ticks: between two
 * updates the drawing glides on at the block's measured speed and eases
 * toward it, so it never stops and jumps. Each army keeps its own SVG
 * elements from frame to frame (matched by order id), so the marching
 * dashes run on and arrows fade in and out instead of popping.
 *
 * H shows a banner ("the whole army to the borders") and lights my army
 * for a moment, so the order is seen to take effect.
 */
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import {
  ArmyHoldEvent,
  MouseMoveEvent,
  SpreadArmyEvent,
} from "../InputHandler";
import { MapRenderer } from "../render/gl";
import { TransformHandler } from "../TransformHandler";
import { translateText } from "../Utils";
import { GameView } from "../view";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Numbers per army in the engine's flat list. */
const STRIDE = 9;
/** Time constant (ms) of the drawn block easing toward where it should be. */
const EASE_MS = 180;
/** Time constant (ms) of the arrow's end easing toward its target. */
const END_EASE_MS = 110;
/** Fade in / out of an army's drawing (ms). */
const FADE_MS = 260;
/** The glide between updates goes on at most this long (ms). */
const GLIDE_MAX_MS = 900;
/** A centre that moves more than this (tiles) at once has not marched. */
const JUMP_TILES = 20;
/** How long H's banner and glow stay (ms). */
const SPREAD_SHOW_MS = 2600;

interface Army {
  id: number;
  target: number;
  troops: number;
  held: boolean;
  /** The engine's centre of the marching mass (tiles), when it came. */
  x: number;
  y: number;
  at: number;
  /** Measured speed (tiles per ms). */
  vx: number;
  vy: number;
  /** The drawn centre and arrow end (tiles), easing. */
  drawX: number;
  drawY: number;
  endX: number;
  endY: number;
  /** Game ticks left when the update came, and that tick. */
  eta: number;
  etaTick: number;
  /** Half-size of the block in tiles, and the drawn one easing to it. */
  reach: number;
  drawReach: number;
  alpha: number;
  gone: boolean;
  el: ArmyEls | null;
}

interface ArmyEls {
  g: SVGGElement;
  ringShadow: SVGCircleElement;
  ring: SVGCircleElement;
  lineShadow: SVGPathElement;
  line: SVGPathElement;
  head: SVGPathElement;
  label: SVGGElement;
  labelRect: SVGRectElement;
  labelText: SVGTextElement;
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
  private banner: HTMLDivElement | null = null;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private glowTimer: ReturnType<typeof setTimeout> | null = null;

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
      this.wake();
    });
    this.eventBus.on(SpreadArmyEvent, () => this.showSpread());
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
      this.mine = myID;
      this.view.setArmyFocus(myID, false);
    }
    const steps =
      this.game.updatesSinceLastTick()?.[GameUpdateType.ArmyField] ?? [];
    if (steps.length === 0) return;
    const me = this.game.myPlayer()?.smallID();
    const u = steps[steps.length - 1];
    const a = u.armies ?? [];
    const seen = new Set<number>();
    for (let i = 0; i + STRIDE - 1 < a.length; i += STRIDE) {
      if (a[i] !== me) continue;
      const id = a[i + 7];
      seen.add(id);
      const x = a[i + 3];
      const y = a[i + 4];
      let army = this.armies.find((o) => o.id === id && !o.gone);
      if (army === undefined) {
        const tx = this.game.x(a[i + 1]) + 0.5;
        const ty = this.game.y(a[i + 1]) + 0.5;
        army = {
          id,
          target: a[i + 1],
          troops: a[i + 2],
          held: a[i + 8] === 1,
          x,
          y,
          at: now,
          vx: 0,
          vy: 0,
          drawX: x,
          drawY: y,
          endX: tx,
          endY: ty,
          eta: a[i + 5],
          etaTick: u.tick,
          reach: a[i + 6],
          drawReach: a[i + 6],
          alpha: 0,
          gone: false,
          el: null,
        };
        this.armies.push(army);
        continue;
      }
      const dt = now - army.at;
      if (dt > 30) {
        const dx = x - army.x;
        const dy = y - army.y;
        if (Math.hypot(dx, dy) > JUMP_TILES) {
          // Part of the block arrived or joined: not a march.
          army.vx = 0;
          army.vy = 0;
        } else {
          army.vx = army.vx * 0.4 + (dx / dt) * 0.6;
          army.vy = army.vy * 0.4 + (dy / dt) * 0.6;
        }
      }
      army.x = x;
      army.y = y;
      army.at = now;
      army.target = a[i + 1];
      army.troops = a[i + 2];
      army.held = a[i + 8] === 1;
      army.eta = a[i + 5];
      army.etaTick = u.tick;
      army.reach = a[i + 6];
    }
    for (const army of this.armies) if (!seen.has(army.id)) army.gone = true;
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
    const dt = Math.min(100, Math.max(0, now - this.lastFrame));
    this.lastFrame = now;
    const k = 1 - Math.exp(-dt / EASE_MS);
    const ke = 1 - Math.exp(-dt / END_EASE_MS);
    const cursor = this.cursorTile();
    for (const a of this.armies) {
      // Glide on at the measured speed since the last update, then ease.
      const ahead = Math.min(GLIDE_MAX_MS, now - a.at);
      const px = a.x + a.vx * ahead;
      const py = a.y + a.vy * ahead;
      a.drawX += (px - a.drawX) * k;
      a.drawY += (py - a.drawY) * k;
      a.drawReach += (a.reach - a.drawReach) * k;
      const follows = this.holding && a.held && cursor !== null;
      const tx = follows ? cursor!.x : this.game.x(a.target) + 0.5;
      const ty = follows ? cursor!.y : this.game.y(a.target) + 0.5;
      a.endX += (tx - a.endX) * ke;
      a.endY += (ty - a.endY) * ke;
      const fade = dt / FADE_MS;
      a.alpha = a.gone
        ? Math.max(0, a.alpha - fade)
        : Math.min(1, a.alpha + fade);
    }
    for (const a of this.armies) {
      if (a.gone && a.alpha <= 0) a.el?.g.remove();
    }
    this.armies = this.armies.filter((a) => !(a.gone && a.alpha <= 0));
    this.draw();
    if (this.armies.length > 0 || this.holding) {
      this.raf = requestAnimationFrame((t) => this.frame(t));
    } else {
      this.clear();
    }
  }

  private cursorTile(): { x: number; y: number } | null {
    if (this.mouse === null) return null;
    return this.transformHandler.screenToWorldCoordinatesFloat(
      this.mouse.x,
      this.mouse.y,
    );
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
    for (const a of this.armies) a.el = null;
    if (this.svg !== null) this.svg.replaceChildren();
  }

  private screen(x: number, y: number) {
    return this.transformHandler.worldToScreenCoordinates(new Cell(x, y));
  }

  private els(svg: SVGSVGElement, a: Army): ArmyEls {
    if (a.el !== null && a.el.g.isConnected) return a.el;
    const make = <K extends keyof SVGElementTagNameMap>(
      tag: K,
      cls: string,
      parent: Element,
    ): SVGElementTagNameMap[K] => {
      const e = document.createElementNS(SVG_NS, tag);
      e.setAttribute("class", cls);
      parent.appendChild(e);
      return e;
    };
    const g = make("g", "sao-army", svg);
    const ringShadow = make("circle", "sao-group-shadow", g);
    const ring = make("circle", "sao-group", g);
    const lineShadow = make("path", "sao-shadow", g);
    const line = make("path", "sao-line", g);
    const head = make("path", "sao-head", g);
    const label = make("g", "sao-label", g);
    const labelRect = make("rect", "", label);
    labelRect.setAttribute("height", "26");
    labelRect.setAttribute("rx", "13");
    const labelText = make("text", "", label);
    labelText.setAttribute("text-anchor", "middle");
    labelText.setAttribute("dominant-baseline", "central");
    a.el = {
      g,
      ringShadow,
      ring,
      lineShadow,
      line,
      head,
      label,
      labelRect,
      labelText,
    };
    return a.el;
  }

  private draw() {
    const svg = this.ensureSvg();
    const tickNow = this.game.ticks();
    const tickMs = this.msPerTick;
    const scale = this.transformHandler.scale;
    for (const a of this.armies) {
      const e = this.els(svg, a);
      const from = this.screen(a.drawX, a.drawY);
      const to = this.screen(a.endX, a.endY);
      const held = this.holding && a.held;
      e.g.style.opacity = a.alpha.toFixed(3);
      // The block, ringed: gold and solid while G holds it.
      const r = Math.max(14, a.drawReach * scale + 5);
      for (const c of [e.ringShadow, e.ring]) {
        c.setAttribute("cx", from.x.toFixed(1));
        c.setAttribute("cy", from.y.toFixed(1));
        c.setAttribute("r", r.toFixed(1));
      }
      e.ring.classList.toggle("sao-held", held);
      this.arrow(e, from, to, r);
      const left = Math.max(0, a.eta - (tickNow - a.etaTick));
      // Under a second left: the troops only, no "0 s".
      const eta = (left * tickMs) / 1000;
      const text =
        eta < 0.5 || held
          ? renderTroops(a.troops)
          : `${renderTroops(a.troops)} · ${formatEta(eta)}`;
      if (e.labelText.textContent !== text) {
        e.labelText.textContent = text;
        // Sized from an estimate (8 px a character at 15 px), no layout read.
        e.labelRect.setAttribute("width", (text.length * 8 + 20).toFixed(0));
      }
      const w = Number(e.labelRect.getAttribute("width"));
      const ly = from.y - r - 16;
      e.labelRect.setAttribute("x", (from.x - w / 2).toFixed(1));
      e.labelRect.setAttribute("y", (ly - 13).toFixed(1));
      e.labelText.setAttribute("x", from.x.toFixed(1));
      e.labelText.setAttribute("y", ly.toFixed(1));
    }
    let spot = svg.querySelector<SVGCircleElement>(".sao-ring");
    const waiting =
      this.holding &&
      this.mouse !== null &&
      !this.armies.some((a) => a.held && !a.gone);
    if (waiting) {
      // Pressed: the grab is on its way to the engine; mark the spot.
      if (spot === null) {
        spot = document.createElementNS(SVG_NS, "circle");
        spot.setAttribute("class", "sao-ring");
        spot.setAttribute("r", "18");
        svg.appendChild(spot);
      }
      spot.setAttribute("cx", this.mouse!.x.toFixed(1));
      spot.setAttribute("cy", this.mouse!.y.toFixed(1));
    } else {
      spot?.remove();
    }
  }

  private arrow(
    e: ArmyEls,
    from: { x: number; y: number },
    to: { x: number; y: number },
    start: number,
  ) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    // Fades out as the block nears its goal instead of vanishing.
    const show = Math.max(0, Math.min(1, (len - start - 12) / 40));
    for (const p of [e.lineShadow, e.line, e.head]) {
      p.style.opacity = show.toFixed(3);
    }
    if (show <= 0) return;
    const ux = dx / len;
    const uy = dy / len;
    const sx = from.x + ux * (start + 2);
    const sy = from.y + uy * (start + 2);
    const ex = to.x - ux * 10;
    const ey = to.y - uy * 10;
    const line = `M${sx.toFixed(1)} ${sy.toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)}`;
    const head = `M${(to.x - ux * 13 - uy * 7).toFixed(1)} ${(to.y - uy * 13 + ux * 7).toFixed(1)} L${to.x.toFixed(1)} ${to.y.toFixed(1)} L${(to.x - ux * 13 + uy * 7).toFixed(1)} ${(to.y - uy * 13 - ux * 7).toFixed(1)}`;
    e.lineShadow.setAttribute("d", line);
    e.line.setAttribute("d", line);
    e.head.setAttribute("d", head);
  }

  /** H: a banner says what happens, and my army lights up a moment. */
  private showSpread() {
    const me = this.game.myPlayer();
    if (me === null || !me.isAlive() || this.game.inSpawnPhase()) return;
    const attacks = me
      .incomingAttacks()
      .filter((a) => a.troops > 0 && !a.retreating).length;
    const text =
      attacks > 0
        ? translateText("army_orders.spread_defend", {
            troops: renderTroops(me.troops()),
            count: attacks,
          })
        : translateText("army_orders.spread", {
            troops: renderTroops(me.troops()),
          });
    let b = this.banner;
    if (b === null) {
      b = document.createElement("div");
      b.className = "sov-army-banner";
      b.setAttribute("role", "status");
      document.body.appendChild(b);
      this.banner = b;
    }
    b.replaceChildren();
    const key = document.createElement("kbd");
    key.textContent = "H";
    const span = document.createElement("span");
    span.textContent = text;
    b.append(key, span);
    b.classList.remove("sab-out");
    // Restart the entrance even when it is already showing.
    b.classList.remove("sab-in");
    void b.offsetWidth;
    b.classList.add("sab-in");
    if (this.bannerTimer !== null) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => {
      this.bannerTimer = null;
      b.classList.remove("sab-in");
      b.classList.add("sab-out");
    }, SPREAD_SHOW_MS);
    this.view.setArmyFocus(me.smallID(), true);
    if (this.glowTimer !== null) clearTimeout(this.glowTimer);
    this.glowTimer = setTimeout(() => {
      this.glowTimer = null;
      this.view.setArmyFocus(this.game.myPlayer()?.smallID() ?? 0, false);
    }, SPREAD_SHOW_MS);
  }

  dispose() {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    if (this.bannerTimer !== null) clearTimeout(this.bannerTimer);
    if (this.glowTimer !== null) clearTimeout(this.glowTimer);
    this.banner?.remove();
    this.banner = null;
    this.svg?.remove();
    this.svg = null;
    this.view.setArmyFocus(0, false);
  }
}
