/**
 * FrontHoverController — SovNation: with the pointer near a border it can
 * attack, the stretch a click would attack lights up like a button, on both
 * sides of the line. It is the very stretch the engine attacks
 * (engine-lib/game/Front), so the player sees where the blow will land,
 * wherever their troops stand: a surprise attack is always one click away.
 */

import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { frontSegment } from "@sovnation/engine-lib/game/Front";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { MouseMoveEvent } from "../InputHandler";
import type { MapRenderer } from "../render/gl";
import type { RegionMask } from "../render/types";
import { TransformHandler } from "../TransformHandler";
import { UIState } from "../UIState";
import { GameView, PlayerView } from "../view";

/** How near the border the pointer has to be, in tiles. */
export const FRONT_HOVER_RADIUS = 10;
/** Mask value the highlight pass draws as a front. */
export const FRONT_MASK_VALUE = 4;

export class FrontHoverController implements Controller {
  private lastKey = "";
  private lastAt = 0;
  private pending: { x: number; y: number } | null = null;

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
      const now = performance.now();
      if (now - this.lastAt < 60) return;
      this.lastAt = now;
      this.update();
    });
  }

  tick() {
    // Borders move under a still pointer: refresh a few times a second.
    if (this.game.ticks() % 3 === 0) this.update(true);
  }

  private clear() {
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
      ui.marchArmed === true ||
      ui.fleetArmed === true ||
      ui.airliftArmed === true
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
    if (!this.game.isLand(tile) || this.game.isImpassable(tile)) {
      this.clear();
      return;
    }
    const target = this.game.ownerID(tile);
    const mine = me.smallID();
    if (target === mine) {
      this.clear();
      return;
    }
    if (target !== 0) {
      const other = this.game.playerBySmallID(target);
      if (
        !other.isPlayer() ||
        me.isFriendly(other as PlayerView) ||
        (other as PlayerView).isFriendly(me)
      ) {
        this.clear();
        return;
      }
    }
    const key = `${target}|${cell.x >> 2}|${cell.y >> 2}`;
    if (!force && key === this.lastKey) return;
    const map = this.game as unknown as GameMap;
    const segment = frontSegment(
      map,
      mine,
      target,
      tile,
      target === 0,
      FRONT_HOVER_RADIUS,
    );
    if (segment.length === 0) {
      this.clear();
      return;
    }
    this.lastKey = key;
    this.view.setFrontHover(frontMask(map, segment, target));
  }
}

/** How deep the glow reaches across the line, in tiles. */
const FRONT_GLOW_DEPTH = 4;

/**
 * The lit band of a front: the owner's segment tiles (FRONT_MASK_VALUE)
 * and the target's land behind them, fading over FRONT_GLOW_DEPTH tiles
 * (FRONT_MASK_VALUE + 1 for the first half, + 2 beyond).
 */
export function frontMask(
  map: GameMap,
  segment: readonly TileRef[],
  target: number,
): RegionMask {
  const depth = new Map<TileRef, number>();
  for (const t of segment) depth.set(t, 0);
  const buf: TileRef[] = [0, 0, 0, 0];
  let layer: TileRef[] = [...segment];
  for (let d = 1; d <= FRONT_GLOW_DEPTH && layer.length > 0; d++) {
    const next: TileRef[] = [];
    for (const t of layer) {
      const n = map.neighbors4(t, buf);
      for (let i = 0; i < n; i++) {
        const nb = buf[i];
        if (depth.has(nb) || map.ownerID(nb) !== target || !map.isLand(nb)) {
          continue;
        }
        depth.set(nb, d);
        next.push(nb);
      }
    }
    layer = next;
  }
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
        : d <= FRONT_GLOW_DEPTH / 2
          ? FRONT_MASK_VALUE + 1
          : FRONT_MASK_VALUE + 2;
    data[(map.y(t) - y0) * w + (map.x(t) - x0)] = v;
  }
  return { x0, y0, w, h, data };
}
