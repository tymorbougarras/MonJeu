import { Cell } from "@sovnation/engine-api/game/GameTypes";
/**
 * ArmyOrdersController — SovNation living army: what a G is moving.
 *
 * The army itself shows where it goes (its dark mass flows there, and my
 * army lights up while G is held). All this adds is a small tag with the
 * troops grabbed:
 * - while G holds a part of the army, the tag rides beside the cursor, so
 *   it moves exactly as the mouse does;
 * - once let go, it waits over the spot the troops walk to, with the time
 *   left, and fades when they arrive.
 * Nothing is drawn around the marching mass: the engine tells where it is
 * only every few ticks, and anything tied to it (a ring, an arrow) jumped.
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

/** Numbers per army in the engine's flat list. */
const STRIDE = 9;
/** Fade in / out of a tag (ms). */
const FADE_MS = 220;
/** Time constant (ms) of a tag gliding from the cursor to its spot. */
const GLIDE_MS = 90;
/** The tag's middle from the cursor's tip (px): right of its badge. */
const CURSOR_DX = 70;
const CURSOR_DY = 6;
/** The tag's middle above the spot its troops walk to (px). */
const SPOT_DY = 24;
/** The id of the tag shown from the press of G to the engine's answer. */
const PENDING = -1;
/** That tag gives up after this long without an answer (ms). */
const PENDING_MS = 1500;
/** How long H's banner and glow stay (ms). */
const SPREAD_SHOW_MS = 2600;

interface Army {
  id: number;
  target: number;
  troops: number;
  held: boolean;
  /** Game ticks left when the update came, and that tick. */
  eta: number;
  etaTick: number;
  /** Where the tag is drawn (screen px), or null before its first frame. */
  x: number | null;
  y: number;
  /** Whether the tag was last drawn at the cursor (it then glides away). */
  wasHeld: boolean;
  alpha: number;
  gone: boolean;
  el: HTMLDivElement | null;
  text: string;
  /** When it was made (the pending tag's patience). */
  born: number;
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
  private layer: HTMLDivElement | null = null;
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
      // The held tag rides the mouse itself, not the next frame.
      if (this.holding) this.place();
    });
    this.eventBus.on(ArmyHoldEvent, (e) => {
      this.holding = e.down;
      // Pressed: a tag answers at once, before the engine says how many
      // troops were grabbed. It goes if none were, or when G is let go.
      this.armies = this.armies.filter((a) => {
        if (a.id !== PENDING) return true;
        a.el?.remove();
        return false;
      });
      if (e.down && !this.armies.some((a) => a.held && !a.gone)) {
        this.armies.push({
          id: PENDING,
          target: 0,
          troops: -1,
          held: true,
          eta: 0,
          etaTick: this.game.ticks(),
          x: null,
          y: 0,
          wasHeld: false,
          alpha: 0,
          gone: false,
          el: null,
          text: "",
          born: performance.now(),
        });
      }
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
      let army = this.armies.find((o) => o.id === id && !o.gone);
      if (army === undefined) {
        const held = a[i + 8] === 1;
        // The engine's answer to the press: the waiting tag becomes it.
        const waiting = held
          ? this.armies.find((o) => o.id === PENDING)
          : undefined;
        if (waiting !== undefined) {
          this.armies = this.armies.filter((o) => o !== waiting);
        }
        army = {
          id,
          target: a[i + 1],
          troops: a[i + 2],
          held,
          eta: a[i + 5],
          etaTick: u.tick,
          x: waiting?.x ?? null,
          y: waiting?.y ?? 0,
          wasHeld: waiting?.wasHeld ?? false,
          alpha: waiting?.alpha ?? 0,
          gone: false,
          el: waiting?.el ?? null,
          text: waiting?.text ?? "",
          born: now,
        };
        this.armies.push(army);
        continue;
      }
      army.target = a[i + 1];
      army.troops = a[i + 2];
      army.held = a[i + 8] === 1;
      army.eta = a[i + 5];
      army.etaTick = u.tick;
    }
    for (const army of this.armies) {
      if (army.id !== PENDING && !seen.has(army.id)) army.gone = true;
    }
    this.wake();
  }

  private wake() {
    if (this.raf !== null) return;
    if (this.armies.length === 0) {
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
    const fade = dt / FADE_MS;
    for (const a of this.armies) {
      if (a.id === PENDING && now - a.born > PENDING_MS) a.gone = true;
      a.alpha = a.gone
        ? Math.max(0, a.alpha - fade)
        : Math.min(1, a.alpha + fade);
      if (a.gone && a.alpha <= 0) a.el?.remove();
    }
    this.armies = this.armies.filter((a) => !(a.gone && a.alpha <= 0));
    this.place(dt);
    if (this.armies.length > 0) {
      this.raf = requestAnimationFrame((t) => this.frame(t));
    } else {
      this.clear();
    }
  }

  private ensureLayer(): HTMLDivElement {
    if (this.layer !== null) return this.layer;
    const layer = document.createElement("div");
    layer.className = "sov-army-orders";
    layer.setAttribute("aria-hidden", "true");
    document.body.appendChild(layer);
    this.layer = layer;
    return layer;
  }

  private clear() {
    for (const a of this.armies) a.el = null;
    this.layer?.replaceChildren();
  }

  private tag(a: Army): HTMLDivElement {
    if (a.el !== null && a.el.isConnected) return a.el;
    const el = document.createElement("div");
    el.className = "sao-tag";
    this.ensureLayer().appendChild(el);
    a.el = el;
    a.text = "";
    return el;
  }

  /**
   * Puts every tag where it belongs: beside the cursor while G holds its
   * troops, over the spot they walk to otherwise. `dt` (a frame) lets a
   * tag just let go glide to its spot; without it (a mouse move) the held
   * tags alone follow the mouse.
   */
  private place(dt = -1) {
    const tickNow = this.game.ticks();
    const glide = dt < 0 ? 0 : 1 - Math.exp(-dt / GLIDE_MS);
    for (const a of this.armies) {
      const held = this.holding && a.held && !a.gone && this.mouse !== null;
      if (dt < 0 && !held) continue;
      if (a.id === PENDING && !held && a.x === null) continue;
      const el = this.tag(a);
      let x: number;
      let y: number;
      if (held) {
        x = this.mouse!.x + CURSOR_DX;
        y = this.mouse!.y + CURSOR_DY;
        a.x = x;
        a.y = y;
        a.wasHeld = true;
      } else if (a.id === PENDING) {
        // No answer yet and G let go: it fades where it was.
        x = a.x!;
        y = a.y;
      } else {
        const to = this.transformHandler.worldToScreenCoordinates(
          new Cell(this.game.x(a.target) + 0.5, this.game.y(a.target) + 0.5),
        );
        x = to.x;
        y = to.y - SPOT_DY;
        if (a.x !== null && a.wasHeld) {
          // Let go: from the cursor to its spot, in one short glide.
          a.x += (x - a.x) * glide;
          a.y += (y - a.y) * glide;
          if (Math.abs(x - a.x) + Math.abs(y - a.y) < 0.5) a.wasHeld = false;
          x = a.x;
          y = a.y;
        } else {
          a.x = x;
          a.y = y;
        }
      }
      el.classList.toggle("sao-held", held);
      el.style.opacity = a.alpha.toFixed(3);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      const left = Math.max(0, a.eta - (tickNow - a.etaTick));
      // Under a second left: the troops only, no "0 s".
      const eta = (left * this.msPerTick) / 1000;
      const text =
        a.troops < 0
          ? "…"
          : eta < 0.5 || held
            ? renderTroops(a.troops)
            : `${renderTroops(a.troops)} · ${formatEta(eta)}`;
      if (a.text !== text) {
        a.text = text;
        el.textContent = text;
      }
    }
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
    this.layer?.remove();
    this.layer = null;
    this.view.setArmyFocus(0, false);
  }
}
