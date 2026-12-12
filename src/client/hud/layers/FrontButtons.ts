import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Cell } from "@sovnation/engine-api/game/GameTypes";
import type { EventBus } from "@sovnation/shared/EventBus";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { Controller } from "../../Controller";
import { MouseMoveEvent } from "../../InputHandler";
import type { TransformHandler } from "../../TransformHandler";
import { SendAttackIntentEvent } from "../../Transport";
import type { UIState } from "../../UIState";
import { translateText } from "../../Utils";
import type { GameView, PlayerView } from "../../view";

/** A front: one stretch of the border you share with a neighbour. */
interface Front {
  /** The tile in the middle of the stretch, where its button sits. */
  tile: TileRef;
  size: number;
}

/** Stretches shorter than this get no button (a few stray tiles). */
const MIN_FRONT_TILES = 3;
/** At most this many buttons for one neighbour, the longest fronts. */
const MAX_FRONTS = 6;
/** Fronts are recomputed this often while a neighbour is targeted. */
const REFRESH_MS = 1000;
/** The buttons stay this long after the cursor leaves the neighbour. */
const LINGER_MS = 2500;

/**
 * SovNation single-front attacks. Point at a neighbour and a pixel button
 * appears in the middle of each stretch of border you share with it — a
 * stretch ends at the sea or at a third country. Each press sends your
 * attack ratio of troops to that front only; pressing again reinforces it.
 */
@customElement("sov-front-buttons")
export class FrontButtons extends LitElement implements Controller {
  game!: GameView;
  eventBus!: EventBus;
  transformHandler!: TransformHandler;
  uiState!: UIState;

  @state() private fronts: Front[] = [];
  private target: PlayerView | null = null;
  private lastSeenTarget = 0;
  private lastRefresh = 0;
  private computing = false;
  private overButton = false;
  private raf = 0;

  createRenderRoot() {
    return this;
  }

  init() {
    this.eventBus.on(MouseMoveEvent, (e) => this.onMouseMove(e));
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (this.fronts.length > 0) this.requestUpdate();
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
  }

  tick() {
    const now = performance.now();
    if (
      this.target !== null &&
      !this.overButton &&
      now - this.lastSeenTarget > LINGER_MS
    ) {
      this.target = null;
      this.fronts = [];
      return;
    }
    if (this.target !== null && now - this.lastRefresh > REFRESH_MS) {
      void this.refresh();
    }
  }

  private attackable(p: PlayerView): boolean {
    const me = this.game.myPlayer();
    return (
      me !== null &&
      me.isAlive() &&
      p !== me &&
      p.isAlive() &&
      !me.isFriendly(p) &&
      !this.game.inSpawnPhase()
    );
  }

  private onMouseMove(e: MouseMoveEvent) {
    if (this.game === undefined) return;
    const cell = this.transformHandler.screenToWorldCoordinates(e.x, e.y);
    if (!this.game.isValidCoord(cell.x, cell.y)) return;
    const owner = this.game.owner(this.game.ref(cell.x, cell.y));
    if (!owner.isPlayer()) return;
    const player = owner as PlayerView;
    if (!this.attackable(player)) return;
    this.lastSeenTarget = performance.now();
    if (this.target !== player) {
      this.target = player;
      this.fronts = [];
      void this.refresh();
    }
  }

  /** Splits the border shared with the target into fronts. */
  private async refresh() {
    const me = this.game.myPlayer();
    const target = this.target;
    if (me === null || target === null || this.computing) return;
    this.computing = true;
    this.lastRefresh = performance.now();
    try {
      const { borderTiles } = await me.borderTiles();
      if (this.target !== target) return;
      const theirs = target.smallID();
      const shared = new Set<TileRef>();
      for (const t of borderTiles) {
        if (this.game.neighbors(t).some((n) => this.game.ownerID(n) === theirs))
          shared.add(t);
      }
      this.fronts = this.splitIntoFronts(shared);
    } finally {
      this.computing = false;
    }
  }

  private splitIntoFronts(shared: Set<TileRef>): Front[] {
    const g = this.game;
    const seen = new Set<TileRef>();
    const fronts: Front[] = [];
    for (const start of shared) {
      if (seen.has(start)) continue;
      seen.add(start);
      const queue = [start];
      let sx = 0;
      let sy = 0;
      for (let qi = 0; qi < queue.length; qi++) {
        const t = queue[qi];
        const x = g.x(t);
        const y = g.y(t);
        sx += x;
        sy += y;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((dx === 0 && dy === 0) || !g.isValidCoord(x + dx, y + dy))
              continue;
            const n = g.ref(x + dx, y + dy);
            if (shared.has(n) && !seen.has(n)) {
              seen.add(n);
              queue.push(n);
            }
          }
        }
      }
      if (queue.length < MIN_FRONT_TILES) continue;
      // The button sits on a real border tile, the one nearest the middle.
      const cx = sx / queue.length;
      const cy = sy / queue.length;
      let best = queue[0];
      let bestD = Infinity;
      for (const t of queue) {
        const d = (g.x(t) - cx) ** 2 + (g.y(t) - cy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      fronts.push({ tile: best, size: queue.length });
    }
    return fronts.sort((a, b) => b.size - a.size).slice(0, MAX_FRONTS);
  }

  private press(front: Front) {
    const me = this.game.myPlayer();
    if (me === null || this.target === null) return;
    this.eventBus.emit(
      new SendAttackIntentEvent(
        this.target.id(),
        me.troops() * this.uiState.attackRatio,
        front.tile,
      ),
    );
  }

  render() {
    if (this.fronts.length === 0 || this.target === null) return nothing;
    const label = translateText("sovnation.attack_front", {
      name: this.target.displayName(),
    });
    return html`${this.fronts.map((f) => {
      const p = this.transformHandler.worldToScreenCoordinates(
        new Cell(this.game.x(f.tile) + 0.5, this.game.y(f.tile) + 0.5),
      );
      return html`<button
        type="button"
        class="sn-front-btn"
        style="left:${p.x}px; top:${p.y}px"
        title=${label}
        aria-label=${label}
        @pointerenter=${() => (this.overButton = true)}
        @pointerleave=${() => {
          this.overButton = false;
          this.lastSeenTarget = performance.now();
        }}
        @click=${() => this.press(f)}
      >
        <span class="sn-front-icon" aria-hidden="true"></span>
      </button>`;
    })}`;
  }
}
