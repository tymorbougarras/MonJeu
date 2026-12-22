/**
 * CarrierTagsController — SovNation: every aircraft carrier shows whose it is
 * from any distance, by a tag with the flag and the name of the country, the
 * flag alone from far away. How far it reaches is ReachController's to tell.
 */

import { Cell, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isCarrierInService } from "@sovnation/engine-lib/game/Airlift";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import type { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { AlternateViewEvent } from "../InputHandler";
import type { TransformHandler } from "../TransformHandler";
import type { GameView, PlayerView, UnitView } from "../view";

/** From this scale (screen pixels per tile) the country's name shows too. */
const NAME_SCALE = 1.1;
/** The tag stands this far over the ship (tiles, and screen pixels). */
const OVER_TILES = 5;
const OVER_PX = 10;

interface Tag {
  el: HTMLDivElement;
  carrier: UnitView;
  owner: PlayerView;
}

export class CarrierTagsController implements Controller {
  private readonly tags = new Map<number, Tag>();
  private layer: HTMLDivElement | null = null;
  private frame: number | null = null;
  private hidden = false;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transformHandler: TransformHandler,
  ) {}

  init() {
    this.eventBus.on(AlternateViewEvent, (e) => {
      this.hidden = e.alternateView;
    });
  }

  tick() {
    const carriers = this.game
      .units(UnitType.AircraftCarrier)
      .filter((c) => c.isActive() && !c.isUnderConstruction());
    this.updateTags(carriers);
  }

  dispose() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.layer?.remove();
    this.layer = null;
    this.tags.clear();
  }

  private updateTags(carriers: readonly UnitView[]) {
    const seen = new Set<number>();
    for (const carrier of carriers) {
      seen.add(carrier.id());
      const owner = carrier.owner();
      const tag = this.tags.get(carrier.id());
      if (tag !== undefined && tag.owner === owner) {
        tag.el.classList.toggle("is-shut", !isCarrierInService(carrier));
        continue;
      }
      tag?.el.remove();
      this.tags.set(carrier.id(), {
        el: this.makeTag(owner),
        carrier,
        owner,
      });
    }
    for (const [id, tag] of this.tags) {
      if (seen.has(id)) continue;
      tag.el.remove();
      this.tags.delete(id);
    }
    if (this.tags.size > 0) this.frame ??= requestAnimationFrame(this.follow);
  }

  private makeTag(owner: PlayerView): HTMLDivElement {
    if (this.layer === null) {
      this.layer = document.createElement("div");
      this.layer.className = "sov-carrier-tags";
      // Under the HUD, over the map.
      document.body.prepend(this.layer);
    }
    const el = document.createElement("div");
    const me = this.game.myPlayer();
    el.className = "sov-carrier-tag";
    el.dataset.side =
      owner === me ? "mine" : me?.isFriendly(owner) ? "friend" : "foe";
    const color = document.createElement("i");
    color.style.background = owner.territoryColor().toHex();
    el.append(color);
    if (owner.cosmetics.flag) {
      const flag = document.createElement("img");
      flag.src = assetUrl(owner.cosmetics.flag);
      flag.alt = "";
      el.append(flag);
    }
    const name = document.createElement("span");
    name.textContent = owner.displayName();
    el.append(name);
    this.layer.append(el);
    return el;
  }

  /** The tags follow their ships and the camera, frame by frame. */
  private follow = () => {
    this.frame = null;
    if (this.layer === null || this.tags.size === 0) return;
    this.frame = requestAnimationFrame(this.follow);
    // From space the ships do not show.
    const hidden = this.hidden || this.transformHandler.onGlobe();
    this.layer.classList.toggle("hidden", hidden);
    if (hidden) return;
    const scale = this.transformHandler.scale;
    this.layer.classList.toggle("is-far", scale < NAME_SCALE);
    for (const { el, carrier } of this.tags.values()) {
      const tile = carrier.tile();
      const at = this.transformHandler.worldToScreenCoordinates(
        new Cell(this.game.x(tile) + 0.5, this.game.y(tile) - OVER_TILES),
      );
      const off =
        at.x < -80 ||
        at.y < -20 ||
        at.x > window.innerWidth + 80 ||
        at.y > window.innerHeight + 40;
      el.style.display = off ? "none" : "";
      if (off) continue;
      el.style.transform = `translate(${at.x.toFixed(1)}px, ${(at.y - OVER_PX).toFixed(1)}px) translate(-50%, -100%)`;
    }
  };
}
