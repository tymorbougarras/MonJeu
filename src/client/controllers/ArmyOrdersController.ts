/**
 * ArmyOrdersController — SovNation living army: what key G is doing.
 *
 * The army itself shows where it goes: its soldiers walk to the cursor
 * (ArmySwarm). This adds, only while G is held:
 * - a ring around the cursor that fills with the share of the army absorbed;
 * - beside it, what letting go will do, that share and the troops it makes,
 *   and over a country the troops facing them, in green or red.
 * Both answer the very press of the key, and leave when it is let go.
 * The army is heard marching all the way (sound/MarchSound.ts).
 *
 * H shows a banner ("the whole army to the borders") and lights my army
 * for a moment, so the order is seen to take effect.
 */
import {
  ColumnState,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { verdictOf } from "@sovnation/engine-lib/game/Contact";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { attackRefusal, closedFront, showRefusal } from "../hud/Refusal";
import {
  ArmyHoldEvent,
  MouseMoveEvent,
  SpreadArmyEvent,
} from "../InputHandler";
import { Platform } from "../Platform";
import { MapRenderer } from "../render/gl";
import { playCue } from "../sound/CuePlayer";
import type { Ear } from "../sound/Ear";
import { MarchSound } from "../sound/MarchSound";
import { SendArmyIntentEvent } from "../Transport";
import { UIState } from "../UIState";
import { UserSettings } from "../UserSettings";
import { formatKeyForDisplay, renderPercent, translateText } from "../Utils";
import { GameView, PlayerView } from "../view";
import { roughly } from "./AttackingTroopsController";

/** How long H's banner and glow stay (ms). */
const SPREAD_SHOW_MS = 2600;
/** Where H's banner stands when nothing else does (px, as in hud-army.css). */
const BANNER_TOP = 96;
/** The ring around the cursor: its radius (px), as drawn in hud-army.css. */
const RING_R = 24;
const RING_LENGTH = 2 * Math.PI * RING_R;
/** Time constant (ms) of the ring and the numbers catching up. */
const EASE_MS = 90;
/**
 * Troops still held this many ticks after G is up belong to a G from before
 * a save or a reconnection: nobody will let them go, so they are called off.
 */
const ORPHAN_TICKS = 20;
/** How long the gauge takes to leave (ms), as in hud-army.css. */
const LEAVE_MS = 220;
/** Less of them than that still on the way: they are all there. */
const ALL_HERE = 0.02;

/** Why a country is not to be attacked for now (Refusal.ts). */
const NO_ENEMY: ReadonlySet<string> = new Set(["ally", "at_peace", "truce"]);

/** What the gauge shows, eased toward what the engine last said. */
interface Gauge {
  root: HTMLDivElement;
  ring: SVGCircleElement;
  label: HTMLElement;
  share: HTMLElement;
  odds: HTMLElement;
  come: HTMLElement;
}

const SVG = "http://www.w3.org/2000/svg";

/** An army on the map, for the ear: a crowd, my own. */
const ARMY = { size: 30, least: 0.7 };

export class ArmyOrdersController implements Controller {
  private readonly march = new MarchSound();
  /** The last army let go runs into somebody's line. */
  private charge = false;
  /** Where it was let go. */
  private goal = 0;
  private gauge: Gauge | null = null;
  private holding = false;
  private mouse: { x: number; y: number } | null = null;
  private share = 0;
  private troops = 0;
  private toShare = 0;
  private toTroops = 0;
  private raf: number | null = null;
  private lastFrame = 0;
  private leaving: ReturnType<typeof setTimeout> | null = null;
  private mine = 0;
  /** Ticks the engine has held my troops with G not pressed here. */
  private orphan = 0;
  private banner: HTMLDivElement | null = null;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private glowTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly view: MapRenderer,
    private readonly uiState: UIState,
    private readonly ear: Ear,
  ) {}

  init() {
    this.eventBus.on(MouseMoveEvent, (e) => {
      this.mouse = { x: e.x, y: e.y };
      // The gauge rides the mouse itself, not the next frame.
      if (this.holding) this.place();
    });
    this.eventBus.on(ArmyHoldEvent, (e) =>
      e.down ? this.start() : this.end(e.cancelled),
    );
    this.eventBus.on(SpreadArmyEvent, () => this.showSpread());
  }

  tick() {
    const myID = this.game.myPlayer()?.smallID() ?? 0;
    if (myID !== this.mine) {
      this.mine = myID;
      this.view.setArmyFocus(myID, false);
    }
    const pulls =
      this.game.updatesSinceLastTick()?.[GameUpdateType.ArmyPull] ?? [];
    for (const u of pulls) {
      if (u.owner !== myID || myID === 0) continue;
      if (u.sent !== null) {
        this.explain(u.sent);
        this.charge = u.sent.strike > 0 && !u.sent.boat;
        this.goal = u.sent.tile;
        if (u.sent.strike > 0) playCue("order/attack");
        else if (u.sent.strike === 0) playCue("order/expand");
      }
      if (u.landed.length > 0) {
        this.march.arrive(
          this.landedShare(u.landed),
          this.charge,
          this.ear.at(u.landed[0], ARMY),
        );
      } else if (u.done) this.march.stop();
      else if (!this.holding && u.walking) {
        // Let go, they are heard where they go, for as long as it is in view.
        const near = this.ear.at(this.goal, ARMY)?.gain ?? 0;
        this.march.walk(this.toShare, true, near);
      }
      const h = u.held;
      if (h === null || this.holding) this.orphan = 0;
      else if (++this.orphan > ORPHAN_TICKS) {
        this.orphan = 0;
        this.eventBus.emit(new SendArmyIntentEvent(0, h.at, "cancel"));
      }
      if (h === null || !this.holding) continue;
      this.toTroops = h.troops;
      this.toShare = h.total > 0 ? Math.min(1, h.troops / h.total) : 0;
      this.say(h);
      this.march.walk(this.toShare, u.walking);
    }
  }

  /** Let go over land they can't go to: says why, as a click there does. */
  private explain(sent: { tile: number; strike: number; boat: boolean }) {
    const me = this.game.myPlayer();
    if (me === null || sent.boat || sent.strike >= 0) return;
    if (this.game.owner(sent.tile) === me) return;
    const refusal = attackRefusal(this.game, me, sent.tile);
    if (refusal !== null && refusal.key !== "out_of_reach") {
      showRefusal(refusal);
    }
  }

  private landedShare(landed: readonly number[]): number {
    let troops = 0;
    for (let i = 1; i < landed.length; i += 2) troops += landed[i];
    const all = this.game.myPlayer()?.troops() ?? 0;
    return Math.min(1, troops / Math.max(1, all));
  }

  /** G pressed: the gauge answers at once, empty, before the engine does. */
  private start() {
    const me = this.game.myPlayer();
    if (me === null || !me.isAlive() || this.game.inSpawnPhase()) return;
    this.holding = true;
    this.share = this.troops = this.toShare = this.toTroops = 0;
    if (this.leaving !== null) clearTimeout(this.leaving);
    this.leaving = null;
    const g = this.ensureGauge();
    g.root.className = "sov-army-gauge";
    g.root.dataset.kind = "absorb";
    g.label.textContent = translateText("army_orders.gather");
    g.odds.textContent = g.come.textContent = "";
    this.draw();
    this.place();
    void g.root.offsetWidth;
    g.root.classList.add("sag-on");
    // Nothing was grabbed (off the map, a replay): no gauge either. Known
    // once every listener has run (ClientGameRunner's says so).
    queueMicrotask(() => {
      if (this.holding && this.uiState.armyHold !== true) this.end(true);
    });
    this.march.start();
    if (this.raf === null) {
      this.lastFrame = performance.now();
      this.raf = requestAnimationFrame((t) => this.frame(t));
    }
  }

  private end(cancelled: boolean) {
    if (!this.holding) return;
    this.holding = false;
    // Let go, they march on until they are there (tick).
    if (cancelled) this.march.stop();
    const g = this.gauge;
    if (g === null) return;
    g.root.classList.remove("sag-on");
    g.root.classList.add(cancelled ? "sag-cancel" : "sag-drop");
    this.leaving = setTimeout(() => {
      this.leaving = null;
      this.gauge?.root.remove();
      this.gauge = null;
    }, LEAVE_MS);
  }

  /** What letting go would do now, and against how many. */
  private say(h: {
    at: number;
    troops: number;
    here: number;
    phase: number;
    strike: number;
    facing: number;
    odds: number;
    boat: boolean;
    barred: boolean;
  }) {
    const g = this.gauge;
    if (g === null) return;
    let kind = "move";
    let label = translateText("army_orders.move");
    let odds = "";
    const no = this.notThere(h);
    if (no !== null) {
      kind = "bad";
      label = no;
    } else if (h.strike > 0) {
      const other = this.game.playerBySmallID(h.strike);
      const name = other.isPlayer() ? (other as PlayerView).displayName() : "";
      kind = verdictOf(h.odds) === ColumnState.Advances ? "good" : "bad";
      label = translateText("army_orders.attack", { name });
      // Its border is gone, or closed for now: there is nobody to count.
      if (h.facing >= 0) {
        odds = translateText("army_orders.facing", {
          troops: renderTroops(h.facing),
        });
      }
    } else if (h.strike === 0) {
      kind = "take";
      label = translateText("army_orders.take");
    } else if (h.barred) {
      kind = "bad";
      label = translateText("army_orders.barred");
    } else if (h.boat) {
      kind = "sail";
      label = translateText("army_orders.sail");
    } else if (h.phase === 0) {
      kind = "absorb";
      label = translateText("army_orders.gather");
    }
    g.root.dataset.kind = kind;
    if (g.label.textContent !== label) g.label.textContent = label;
    if (g.odds.textContent !== odds) g.odds.textContent = odds;
    // How many of them have come, and how many are still on the way.
    const coming = h.troops - h.here;
    const come =
      coming > h.troops * ALL_HERE
        ? translateText("army_orders.come", {
            here: roughly(h.here),
            coming: roughly(coming),
          })
        : "";
    if (g.come.textContent !== come) g.come.textContent = come;
  }

  /** Why those let go here attack nobody although it is someone else's land:
   *  a friend, a peace, the truce, or a front that nobody gets through. */
  private notThere(h: { at: number; strike: number; boat: boolean }) {
    const { game } = this;
    const me = game.myPlayer();
    if (me === null || !game.isLand(h.at) || game.owner(h.at) === me) {
      return null;
    }
    if (h.strike >= 0) {
      const by = closedFront(game, me, h.at);
      return by === null ? null : translateText(`here.attack.shut_${by}`);
    }
    if (h.boat || !game.owner(h.at).isPlayer()) return null;
    const why = attackRefusal(game, me, h.at)?.key ?? "";
    return NO_ENEMY.has(why) ? translateText(`here.refuse.${why}`) : null;
  }

  private frame(now: number) {
    this.raf = null;
    if (!this.holding) return;
    const dt = Math.min(200, Math.max(0, now - this.lastFrame));
    this.lastFrame = now;
    const k = 1 - Math.exp(-dt / EASE_MS);
    this.share += (this.toShare - this.share) * k;
    this.troops += (this.toTroops - this.troops) * k;
    this.draw();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private draw() {
    const g = this.gauge;
    if (g === null) return;
    const text = `${renderPercent(this.share * 100)} · ${renderTroops(this.troops)}`;
    if (g.share.textContent !== text) g.share.textContent = text;
    g.ring.style.strokeDashoffset = (RING_LENGTH * (1 - this.share)).toFixed(1);
  }

  private place() {
    const g = this.gauge;
    if (g === null || this.mouse === null) return;
    const { x, y } = this.mouse;
    g.root.style.transform = `translate(${x}px, ${y}px)`;
    // Near the right edge the numbers go to the other side.
    g.root.classList.toggle("sag-left", x > window.innerWidth - 260);
  }

  private ensureGauge(): Gauge {
    if (this.gauge !== null) return this.gauge;
    const root = document.createElement("div");
    root.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "-32 -32 64 64");
    svg.setAttribute("class", "sag-ring");
    const circle = (cls: string) => {
      const c = document.createElementNS(SVG, "circle");
      c.setAttribute("r", String(RING_R));
      c.setAttribute("class", cls);
      svg.appendChild(c);
      return c;
    };
    circle("sag-back");
    const ring = circle("sag-fill");
    ring.style.strokeDasharray = RING_LENGTH.toFixed(1);
    const card = document.createElement("div");
    card.className = "sag-card";
    const line = (cls: string) => {
      const el = document.createElement("span");
      el.className = cls;
      card.appendChild(el);
      return el;
    };
    this.gauge = {
      root,
      ring,
      label: line("sag-label"),
      share: line("sag-share"),
      come: line("sag-come"),
      odds: line("sag-odds"),
    };
    root.append(svg, card);
    document.body.appendChild(root);
    return this.gauge;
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
    key.textContent = formatKeyForDisplay(
      new UserSettings().keybinds(Platform.isMac).spreadArmy,
    );
    const span = document.createElement("span");
    span.textContent = text;
    b.append(key, span);
    b.style.top = `${this.bannerTop()}px`;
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

  /** Under whatever message already stands at the top (HeadsUpMessage). */
  private bannerTop(): number {
    let top = BANNER_TOP;
    document
      .querySelectorAll("heads-up-message :is(.sov-banner, .sov-flash)")
      .forEach((el) => {
        const { bottom } = el.getBoundingClientRect();
        if (bottom < window.innerHeight / 2) top = Math.max(top, bottom + 10);
      });
    return Math.round(top);
  }

  dispose() {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    if (this.bannerTimer !== null) clearTimeout(this.bannerTimer);
    if (this.glowTimer !== null) clearTimeout(this.glowTimer);
    if (this.leaving !== null) clearTimeout(this.leaving);
    this.march.stop();
    this.holding = false;
    this.banner?.remove();
    this.banner = null;
    this.gauge?.root.remove();
    this.gauge = null;
    this.view.setArmyFocus(0, false);
  }
}
