/**
 * FleetMapController — SovNation: where my missions at sea are. One small
 * token each, in the colour "Ma flotte" gives it; a click on it opens the
 * mission there. The waters it holds only show while the player looks at the
 * mission in the panel or is about to give that order: no circle ever stays on
 * the map by itself.
 */

import type { FleetOrder } from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Cell } from "@sovnation/engine-api/game/GameTypes";
import { PASSAGE_RANGE } from "@sovnation/engine-lib/game/Passages";
import { HUNT_RANGE } from "@sovnation/engine-lib/game/SeaRules";
import type { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import {
  FleetPlannedEvent,
  type FleetPlan,
  FleetPointedEvent,
  ShowFleetEvent,
} from "../hud/FleetShares";
import { drawing } from "../hud/layers/WheelItems";
import { FLEET_LOOKS, missionTitle } from "../hud/SeaOrders";
import { AlternateViewEvent } from "../InputHandler";
import type { MapRenderer } from "../render/gl";
import type { Zone } from "../render/gl/passes/ZonePass";
import { playCue } from "../sound/CuePlayer";
import type { TransformHandler } from "../TransformHandler";
import type { GameView } from "../view";

/** The two orders that hold waters: how far around their place (tiles), in the
 *  colour of the wheel. */
const WATERS: Partial<Record<FleetOrder, Pick<Zone, "color"> & { r: number }>> =
  {
    hunt: { r: HUNT_RANGE, color: [0.04, 0.52, 1] },
    hold: { r: PASSAGE_RANGE, color: [0.45, 0.4, 0.95] },
  };

interface Token {
  el: HTMLButtonElement;
  place: TileRef;
}

export class FleetMapController implements Controller {
  private readonly tokens = new Map<number, Token>();
  private layer: HTMLDivElement | null = null;
  private frame: number | null = null;
  /** The mission looked at in the panel, and the token under the pointer. */
  private pointed: number | null = null;
  private hovered: number | null = null;
  private plan: FleetPlan | null = null;
  private hidden = false;
  private shown = "";

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transformHandler: TransformHandler,
    private readonly view: MapRenderer,
  ) {}

  init() {
    this.eventBus.on(FleetPointedEvent, (e) => {
      this.pointed = e.mission;
      this.tick();
    });
    this.eventBus.on(FleetPlannedEvent, (e) => {
      this.plan = e.plan;
      this.tick();
    });
    this.eventBus.on(AlternateViewEvent, (e) => {
      this.hidden = e.alternateView;
      this.tick();
    });
  }

  tick() {
    const seen = !this.hidden && !this.transformHandler.onGlobe();
    const me = this.game.myPlayer();
    const missions = seen && me?.isAlive() ? me.fleetMissions() : [];
    for (const mission of missions) {
      const { id, order, place } = mission;
      const token = this.tokens.get(id) ?? this.makeToken(id);
      const { icon, tone } = FLEET_LOOKS[order];
      token.place = place;
      if (token.el.dataset.order !== order) {
        token.el.dataset.order = order;
        token.el.dataset.tone = tone;
        token.el.style.setProperty("--icon", `url("${drawing(icon)}")`);
      }
      token.el.title = missionTitle(this.game, mission);
      token.el.classList.toggle("is-on", id === this.pointed);
    }
    if (!missions.some((m) => m.id === this.hovered)) this.hovered = null;
    for (const [id, { el }] of this.tokens) {
      if (missions.some((m) => m.id === id)) continue;
      el.remove();
      this.tokens.delete(id);
    }
    if (this.tokens.size > 0) this.frame ??= requestAnimationFrame(this.follow);
    const id = this.hovered ?? this.pointed;
    const looked = missions.find((m) => m.id === id) ?? null;
    this.show(seen ? (this.plan ?? looked) : null);
  }

  dispose() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.layer?.remove();
    this.layer = null;
    this.tokens.clear();
    this.show(null);
  }

  /** The waters of that order, and no others. */
  private show(at: { order: FleetOrder; place: TileRef } | null) {
    const key = at === null ? "" : `${at.order} ${at.place}`;
    if (key === this.shown) return;
    this.shown = key;
    const waters = at === null ? undefined : WATERS[at.order];
    if (at === null || waters === undefined) {
      this.view.setZones("fleet", []);
      return;
    }
    const x = this.game.x(at.place) + 0.5;
    const y = this.game.y(at.place) + 0.5;
    const { r, color } = waters;
    this.view.setZones("fleet", [
      { circles: [{ x, y, r }], color, fill: 0.12, line: 0.8 },
    ]);
  }

  private makeToken(id: number): Token {
    if (this.layer === null) {
      this.layer = document.createElement("div");
      this.layer.className = "fleet-tokens";
      // Under the HUD, over the map.
      document.body.prepend(this.layer);
    }
    const el = document.createElement("button");
    el.type = "button";
    el.tabIndex = -1;
    el.className = "fleet-token";
    el.addEventListener("click", () => {
      playCue("ui/tick");
      this.eventBus.emit(new ShowFleetEvent(id));
    });
    const hover = (on: number | null) => () => {
      this.hovered = on;
      this.tick();
    };
    el.addEventListener("pointerenter", hover(id));
    el.addEventListener("pointerleave", hover(null));
    this.layer.append(el);
    const token = { el, place: 0 };
    this.tokens.set(id, token);
    return token;
  }

  /** The tokens follow the camera, frame by frame. */
  private follow = () => {
    this.frame = null;
    if (this.tokens.size === 0) return;
    this.frame = requestAnimationFrame(this.follow);
    for (const { el, place } of this.tokens.values()) {
      const { x, y } = this.transformHandler.worldToScreenCoordinates(
        new Cell(this.game.x(place) + 0.5, this.game.y(place) + 0.5),
      );
      const isOut =
        x < -30 ||
        y < -30 ||
        x > window.innerWidth + 30 ||
        y > window.innerHeight + 30;
      el.style.display = isOut ? "none" : "";
      if (isOut) continue;
      // Not `transform`: its `scale` would move it too.
      el.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    }
  };
}
