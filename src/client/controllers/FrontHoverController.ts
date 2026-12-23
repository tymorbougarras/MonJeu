/**
 * FrontHoverController — SovNation: with the pointer near a border it can
 * attack, on either side of the line, the border around lights up like a
 * button, and a sentence beside the pointer tells what this very click would
 * do: who goes, when they are there, against whom, and which way the line
 * would move (GroundForecast.ts in the engine works it out).
 * A click on the player's own land near the line attacks there too
 * (see frontTargetNear and ClientGameRunner.inputEvent).
 */

import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { Cell, type ClickForecast } from "@sovnation/engine-api/game/GameTypes";
import { ColumnState } from "@sovnation/engine-api/game/GameUpdates";
import { FRONTS_MOST } from "@sovnation/engine-lib/game/Balance";
import { verdictOf } from "@sovnation/engine-lib/game/Contact";
import {
  FRONT_SEARCH_RADIUS,
  frontSegment,
} from "@sovnation/engine-lib/game/Front";
import { shutFront } from "@sovnation/engine-lib/game/ShutFront";
import { spawnImmunityBlocksAttack } from "@sovnation/engine-lib/game/SpawnImmunity";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, render, type TemplateResult } from "lit";
import { Controller } from "../Controller";
import { mayClose } from "../hud/Refusal";
import { ArmyHoldEvent, MouseMoveEvent } from "../InputHandler";
import type { MapRenderer } from "../render/gl";
import { attackLabelAt } from "../render/gl/passes/WorldTextPass";
import type { RegionMask } from "../render/types";
import { TransformHandler } from "../TransformHandler";
import { armedOrder, UIState } from "../UIState";
import { translateText } from "../Utils";
import { GameView, PlayerView } from "../view";
import {
  type AttackingTroopsController,
  roughly,
} from "./AttackingTroopsController";

/** How near the border the pointer has to be, in tiles, zoomed in. */
export const FRONT_HOVER_RADIUS = 10;
/** ...and in screen pixels zoomed out, so a far view still finds it. */
const FRONT_HOVER_PX = 28;
/** The engine is asked what a click would do no more often than that. */
const ASK_MS = 250;
/** No answer after that long: there will be none. */
const LOST_MS = 3000;

/** The hover reach in tiles at `scale` (screen pixels per tile). */
export function frontHoverRadius(scale: number): number {
  const r = Math.round(FRONT_HOVER_PX / Math.max(0.05, scale));
  return Math.max(FRONT_HOVER_RADIUS, Math.min(FRONT_SEARCH_RADIUS, r));
}

/**
 * Who a press at `tile` attacks: the owner of the land there when it is
 * attackable, or, on the player's own land, the attackable neighbour whose
 * border is nearest within `radius` (0 for the wilderness). Null when the
 * press attacks nobody. `building`: a build menu is open.
 */
export function frontTargetNear(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
  radius: number,
  building = false,
): number | null {
  if (!game.isLand(tile) || game.isImpassable(tile)) return null;
  const mine = me.smallID();
  const attackable = (owner: number) => {
    if (owner === mine) return false;
    if (owner === 0) return true;
    const other = game.playerBySmallID(owner);
    return (
      other.isPlayer() &&
      !me.isFriendly(other as PlayerView) &&
      !(other as PlayerView).isFriendly(me) &&
      // The opening truce, or a peace: a border nobody can cross is not a
      // button.
      !spawnImmunityBlocksAttack(me, other as PlayerView, game) &&
      me.peaceUntil(other as PlayerView) <= game.ticks()
    );
  };
  const owner = game.ownerID(tile);
  if (owner !== mine) return attackable(owner) ? owner : null;
  // Choosing what to build: a press on our own land is not an attack.
  if (building) return null;
  // Own land: the nearest of our border tiles with attackable land beside.
  const fx = game.x(tile);
  const fy = game.y(tile);
  const buf: TileRef[] = [0, 0, 0, 0];
  const map = game as unknown as GameMap;
  for (let r = 0; r <= radius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = fx + dx;
        const y = fy + dy;
        if (!game.isValidCoord(x, y)) continue;
        const t = game.ref(x, y);
        if (game.ownerID(t) !== mine) continue;
        const n = map.neighbors4(t, buf);
        for (let i = 0; i < n; i++) {
          const nb = buf[i];
          if (!game.isLand(nb) || game.isImpassable(nb)) continue;
          const o = game.ownerID(nb);
          if (attackable(o)) return o;
        }
        // What an open military bridge joins to it.
        for (const far of map.crossings(t)) {
          const o = game.ownerID(far);
          if (attackable(o)) return o;
        }
      }
    }
  }
  return null;
}
/** Those of `front` from where an attack on `target` gets through: no flood,
 *  fire nor sandstorm there. Of a flooded border, what bridges keep dry. */
export function openPart(
  game: GameView,
  front: readonly TileRef[],
  target: number,
): readonly TileRef[] {
  if (!mayClose(game)) return front;
  const map = game as unknown as GameMap;
  const isClosed = (tile: TileRef) => game.closedGround(tile) !== null;
  return front.filter((t) => shutFront(map, isClosed, [t], target) === null);
}

/** Mask value the highlight pass draws as a front. */
export const FRONT_MASK_VALUE = 4;

export class FrontHoverController implements Controller {
  private lastKey = "";
  private lastAt = 0;
  private pending: { x: number; y: number } | null = null;
  /** What a click would do, beside the cursor while a front is lit. */
  private odds: HTMLDivElement | null = null;
  /** Its size, and which of the SPOTS around the cursor it is at. */
  private room = { w: 0, h: 0 };
  private spot = 0;
  /** Where it would be. */
  private over: { target: number; tile: TileRef } | null = null;
  /** Whether the engine is being asked, and when it last was. */
  private asking = false;
  private asked = -Infinity;
  /** Until it may be asked again. */
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private game: GameView,
    private eventBus: EventBus,
    private transformHandler: TransformHandler,
    private view: MapRenderer,
    private uiState: UIState,
    /** The figures beside the fronts, which the sentence leaves readable. */
    private armies?: Pick<AttackingTroopsController, "shown">,
  ) {}

  init() {
    this.eventBus.on(MouseMoveEvent, (e) => {
      this.pending = { x: e.x, y: e.y };
      this.place();
      const now = performance.now();
      if (now - this.lastAt < 60) return;
      this.lastAt = now;
      this.update();
    });
    // G held moves the army, it doesn't attack: no front glow meanwhile.
    this.eventBus.on(ArmyHoldEvent, (e) => {
      if (e.down) this.clear();
      else this.update(true);
    });
  }

  tick() {
    // Borders move under a still pointer: refresh a few times a second.
    if (this.game.ticks() % 3 === 0) this.update(true);
  }

  private clear() {
    this.hideOdds();
    if (this.lastKey === "") return;
    this.lastKey = "";
    this.view.setFrontHover(null);
  }

  private update(force = false) {
    const p = this.pending;
    const me = this.game.myPlayer();
    const ui = this.uiState;
    if (
      p === null ||
      me === null ||
      !me.isAlive() ||
      this.game.inSpawnPhase() ||
      ui.ghostStructure !== null ||
      (ui.mapTool ?? null) !== null ||
      ui.armyHold === true ||
      armedOrder(ui) !== null
    ) {
      this.clear();
      return;
    }
    const cell = this.transformHandler.screenToWorldCoordinates(p.x, p.y);
    if (!this.game.isValidCoord(cell.x, cell.y)) {
      this.clear();
      return;
    }
    const tile = this.game.ref(cell.x, cell.y);
    const scale = this.transformHandler.scale;
    const radius = frontHoverRadius(scale);
    const target = frontTargetNear(
      this.game,
      me,
      tile,
      radius,
      (ui.buildCategory ?? null) !== null,
    );
    if (target === null) {
      this.clear();
      return;
    }
    const mine = me.smallID();
    const key = `${target}|${cell.x >> 2}|${cell.y >> 2}|${radius}`;
    if (!force && key === this.lastKey) return;
    const map = this.game as unknown as GameMap;
    const segment = openPart(
      this.game,
      frontSegment(map, mine, target, tile, target === 0, radius),
      target,
    );
    if (segment.length === 0) {
      this.clear();
      return;
    }
    this.lastKey = key;
    this.view.setFrontHover(
      frontMask(map, segment, target, mine, frontGlowDepth(scale)),
    );
    if (this.over !== null && this.over.target !== target) this.hideOdds();
    this.over = { target, tile };
    this.ask();
  }

  /**
   * What a click right there would do, as the engine works it out: one
   * question at a time, ASK_MS apart at the least, and for the last place
   * pointed at.
   */
  private ask() {
    const { asking, asked } = this;
    const now = performance.now();
    if (this.timer !== null || (asking && now - asked < LOST_MS)) return;
    if (now - asked < ASK_MS) {
      this.timer = setTimeout(
        () => {
          this.timer = null;
          this.ask();
        },
        ASK_MS - now + asked,
      );
      return;
    }
    const me = this.game.myPlayer();
    const { over } = this;
    if (over === null || me === null) return;
    this.asking = true;
    this.asked = now;
    const troops = me.troops() * this.uiState.attackRatio;
    const told = (forecast: ClickForecast | null) => {
      // A later question took its place.
      if (this.asked !== now) return;
      this.asking = false;
      if (this.over?.target === over.target) this.say(forecast);
      if (this.over !== null && this.over.tile !== over.tile) this.ask();
    };
    this.game.worker
      .clickForecast(me.id(), over.target, over.tile, troops)
      .then(told, (error: unknown) => {
        console.warn("No forecast for the click:", error);
        told(null);
      });
  }

  private say(forecast: ClickForecast | null) {
    const lines = forecast === null ? [] : linesOf(forecast);
    if (lines.length === 0) {
      this.odds?.classList.remove("sfo-on");
      return;
    }
    if (this.odds === null) {
      this.odds = document.createElement("div");
      this.odds.className = "sov-front-odds";
      document.body.appendChild(this.odds);
    }
    render(lines, this.odds);
    this.room = { w: this.odds.offsetWidth, h: this.odds.offsetHeight };
    this.place();
    this.odds.classList.add("sfo-on");
  }

  /** Beside the cursor, where it hides no figure of the map; it stays on its
   *  side as long as it can. */
  private place() {
    if (this.odds === null || this.pending === null) return;
    const { w, h } = this.room;
    const { x, y } = this.pending;
    const figures = (this.armies?.shown ?? []).map((label) => {
      const at = this.transformHandler.worldToScreenCoordinates(
        new Cell(label.x, label.y),
      );
      const { x: dx, y: dy, halfW, em } = attackLabelAt(label);
      const [cx, cy] = [at.x + dx, at.y + dy];
      return { x0: cx - halfW, x1: cx + halfW, y0: cy - em, y1: cy + 2 * em };
    });
    const boxes = SPOTS.map(([right, below, off]) => ({
      left: Math.round(right ? x + ASIDE_PX : x - ASIDE_PX - w),
      top: Math.round(below ? y + ASIDE_PX + off : y - ASIDE_PX / 4 - h - off),
    }));
    const inside = ({ left, top }: { left: number; top: number }) =>
      left >= 8 &&
      top >= 8 &&
      left + w <= window.innerWidth - 8 &&
      top + h <= window.innerHeight - 8;
    const free = (i: number) => {
      const { left, top } = boxes[i];
      return (
        inside(boxes[i]) &&
        !figures.some(
          (f) => left < f.x1 && left + w > f.x0 && top < f.y1 && top + h > f.y0,
        )
      );
    };
    if (!free(this.spot)) {
      const all = [...boxes.keys()];
      const next = all.find(free) ?? all.find((i) => inside(boxes[i]));
      this.spot = next ?? 0;
    }
    const { left, top } = boxes[this.spot];
    this.odds.style.transform = `translate(${left}px, ${top}px)`;
  }

  private hideOdds() {
    this.over = null;
    this.odds?.classList.remove("sfo-on");
  }
}

/** Where the sentence goes from the cursor, the best first; `off`: so much
 *  further up or down, over a figure that runs under the cursor (CSS px). */
const SPOTS: readonly [right: boolean, below: boolean, off: number][] = [
  [true, false, 0],
  [false, false, 0],
  [true, true, 0],
  [false, true, 0],
  [true, false, 30],
  [true, true, 40],
];
/** ...and how far from it. */
const ASIDE_PX = 18;

/** The sentence of a click: who goes and when, then against whom. */
function linesOf(f: ClickForecast): TemplateResult[] {
  const line = (key: string, params: Record<string, string | number> = {}) =>
    html`<div>${translateText(key, params)}</div>`;
  if (f.full) {
    const fronts = FRONTS_MOST;
    return [line("events_display.attack_too_many_fronts", { fronts })];
  }
  if (f.sent < 1) return [line("events_display.attack_no_troops_here")];
  const seconds = Math.round(f.seconds);
  const lines = [
    line(
      `click_forecast.${f.joined < 1 ? "sent" : "joined"}${seconds > 0 ? "_in" : ""}`,
      { troops: roughly(f.sent + f.joined), seconds },
    ),
  ];
  if (f.battle === null) return lines;
  const { theirs, post, ratio } = f.battle;
  const way = WAYS[verdictOf(ratio)];
  const against = translateText(
    `click_forecast.${post ? "against_post" : "against"}`,
    { troops: roughly(theirs) },
  );
  lines.push(
    html`<div>
      ${against}
      <b data-way=${way}>${translateText(`click_forecast.${way}`)}</b>
    </div>`,
  );
  return lines;
}

const WAYS: Readonly<Record<ColumnState, string>> = {
  [ColumnState.Advances]: "advances",
  [ColumnState.Holds]: "holds",
  [ColumnState.FallsBack]: "falls_back",
};

/** How deep the glow reaches across the line, in tiles, zoomed in. */
const FRONT_GLOW_DEPTH = 4;
/** ...and in screen pixels zoomed out, so the band stays easy to see. */
const FRONT_GLOW_PX = 9;

export function frontGlowDepth(scale: number): number {
  const d = Math.round(FRONT_GLOW_PX / Math.max(0.05, scale));
  return Math.max(FRONT_GLOW_DEPTH, Math.min(24, d));
}

/**
 * The lit band of a front: the owner's segment tiles (FRONT_MASK_VALUE),
 * the target's land behind them fading over `glow` tiles (FRONT_MASK_VALUE
 * + 1 for the first half, + 2 beyond) and a thinner fade on the owner's
 * side, so the line reads like a button on both sides.
 */
export function frontMask(
  map: GameMap,
  segment: readonly TileRef[],
  target: number,
  owner: number = -1,
  glow: number = FRONT_GLOW_DEPTH,
): RegionMask {
  const depth = new Map<TileRef, number>();
  for (const t of segment) depth.set(t, 0);
  const buf: TileRef[] = [0, 0, 0, 0];
  const spread = (side: number, reach: number) => {
    let layer: TileRef[] = [...segment];
    for (let d = 1; d <= reach && layer.length > 0; d++) {
      const next: TileRef[] = [];
      const light = (nb: TileRef) => {
        if (depth.has(nb) || map.ownerID(nb) !== side || !map.isLand(nb)) {
          return;
        }
        // Scaled to the target side's depth, so both fade alike.
        depth.set(nb, Math.max(1, Math.round((d * glow) / reach)));
        next.push(nb);
      };
      for (const t of layer) {
        const n = map.neighbors4(t, buf);
        for (let i = 0; i < n; i++) light(buf[i]);
        // From one bank of a military bridge to the other.
        if (d === 1) map.crossings(t).forEach(light);
      }
      layer = next;
    }
  };
  spread(target, glow);
  if (owner >= 0) spread(owner, Math.max(1, Math.round(glow / 2)));
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const t of depth.keys()) {
    x0 = Math.min(x0, map.x(t));
    y0 = Math.min(y0, map.y(t));
    x1 = Math.max(x1, map.x(t));
    y1 = Math.max(y1, map.y(t));
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const data = new Uint8Array(w * h);
  for (const [t, d] of depth) {
    const v =
      d === 0
        ? FRONT_MASK_VALUE
        : d <= glow / 2
          ? FRONT_MASK_VALUE + 1
          : FRONT_MASK_VALUE + 2;
    data[(map.y(t) - y0) * w + (map.x(t) - x0)] = v;
  }
  return { x0, y0, w, h, data };
}
