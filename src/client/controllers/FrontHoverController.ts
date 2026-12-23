/**
 * FrontHoverController — SovNation: with the pointer near a border it can
 * attack, on either side of the line, the stretch a click would attack
 * lights up like a button. It is the very stretch the engine attacks
 * (engine-lib/game/Front), so the player sees where the blow will land,
 * wherever their troops stand: a surprise attack is always one click away.
 * A click on the player's own land near the line attacks that stretch too
 * (see frontTargetNear and ClientGameRunner.inputEvent).
 */

import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { renderTroops } from "@sovnation/engine-lib/Format";
import {
  FRONT_SEARCH_RADIUS,
  frontSegment,
} from "@sovnation/engine-lib/game/Front";
import { shutFront } from "@sovnation/engine-lib/game/ShutFront";
import { spawnImmunityBlocksAttack } from "@sovnation/engine-lib/game/SpawnImmunity";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { mayClose } from "../hud/Refusal";
import { ArmyHoldEvent, MouseMoveEvent } from "../InputHandler";
import type { MapRenderer } from "../render/gl";
import type { RegionMask } from "../render/types";
import { TransformHandler } from "../TransformHandler";
import { armedOrder, UIState } from "../UIState";
import { translateText } from "../Utils";
import { GameView, PlayerView } from "../view";

/** How near the border the pointer has to be, in tiles, zoomed in. */
export const FRONT_HOVER_RADIUS = 10;
/** ...and in screen pixels zoomed out, so a far view still finds it. */
const FRONT_HOVER_PX = 28;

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
  /** "You X · Facing Y" beside the cursor while a front is lit. */
  private odds: HTMLDivElement | null = null;
  private oddsKey = "";
  private oddsAt = 0;
  private oddsSeq = 0;

  constructor(
    private game: GameView,
    private eventBus: EventBus,
    private transformHandler: TransformHandler,
    private view: MapRenderer,
    private uiState: UIState,
  ) {}

  init() {
    this.eventBus.on(MouseMoveEvent, (e) => {
      this.pending = { x: e.x, y: e.y };
      if (this.odds !== null && this.oddsKey !== "") {
        this.odds.style.transform = `translate(${Math.round(e.x + 18)}px, ${Math.round(e.y - 40)}px)`;
      }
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
    this.showOdds(me, target, segment[Math.floor(segment.length / 2)], key);
  }

  /**
   * The forces on each side of the lit front: mine an attack from there
   * leaves with (only the troops on that front against a country; the
   * share of the whole army against tribes and free land), theirs facing.
   */
  private showOdds(me: PlayerView, target: number, at: TileRef, key: string) {
    const p = this.pending;
    if (p === null) return;
    if (this.odds === null) {
      this.odds = document.createElement("div");
      this.odds.className = "sov-front-odds";
      document.body.appendChild(this.odds);
    }
    this.odds.style.transform = `translate(${Math.round(p.x + 18)}px, ${Math.round(p.y - 40)}px)`;
    const now = performance.now();
    if (key === this.oddsKey && now - this.oddsAt < 500) return;
    this.oddsKey = key;
    this.oddsAt = now;
    const seq = ++this.oddsSeq;
    const share = me.troops() * this.uiState.attackRatio;
    const other = target === 0 ? null : this.game.playerBySmallID(target);
    const country =
      other !== null &&
      other.isPlayer() &&
      (other as PlayerView).type() !== PlayerType.Bot;
    this.game.worker
      .armyFront(me.id(), target, at)
      .then((r) => {
        if (seq !== this.oddsSeq || this.odds === null) return;
        const mine = country ? Math.min(r.mine, share) : share;
        const you = translateText("army_front.you", {
          troops: renderTroops(mine),
        });
        const them =
          target === 0
            ? ""
            : `<span class="sfo-them">${translateText("army_front.them", {
                troops: renderTroops(r.theirs),
              })}</span>`;
        const weak = country && mine < r.theirs;
        this.odds.innerHTML = `<span class="sfo-you${weak ? " sfo-weak" : ""}">${you}</span>${them ? '<span class="sfo-sep">·</span>' + them : ""}`;
        this.odds.classList.add("sfo-on");
      })
      .catch(() => {});
  }

  private hideOdds() {
    this.oddsSeq++;
    this.oddsKey = "";
    this.odds?.classList.remove("sfo-on");
  }
}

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
