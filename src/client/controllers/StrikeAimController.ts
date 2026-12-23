/**
 * StrikeAimController — SovNation: while an order of the Operations board
 * waits for its spot, shows how far it reaches (circles on the map) and,
 * beside the pointer, what a click there would do or why it would do
 * nothing. What it says is what the click does: both ask MapOrders.
 */

import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { AIRLIFT_RANGE } from "@sovnation/engine-lib/game/Airlift";
import {
  GUERRILLA_RADIUS,
  MERCENARY_AIM_RADIUS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import {
  BOMB_SPREAD,
  BOMBER_RANGE,
  LANDING_SPACING,
  SALVO_RANGE,
  SALVO_SPREAD,
} from "@sovnation/engine-lib/game/StrikeRules";
import type { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { BuildBarChangedEvent } from "../hud/BuildCategories";
import { influenceDesk } from "../hud/Influence";
import {
  aimedTile,
  ClickOrder,
  isInfluence,
  readOrder,
} from "../hud/MapOrders";
import { refusalText } from "../hud/Refusal";
import {
  airBases,
  AimReading,
  bomberBase,
  DEFENCE_COAST_REACH,
  lineText,
} from "../hud/Strikes";
import { MouseMoveEvent } from "../InputHandler";
import type { MapRenderer } from "../render/gl";
import type { Zone, ZoneCircle } from "../render/gl/passes/ZonePass";
import type { TransformHandler } from "../TransformHandler";
import { armedOrder, UIState } from "../UIState";
import type { GameView, PlayerView, UnitView } from "../view";

const GOOD = [0.16, 0.78, 0.45] as const;
const BAD = [0.93, 0.26, 0.25] as const;
const REACH = [1, 1, 1] as const;

/** The reading is worked out again at most this often (ms). */
const READ_EVERY = 70;
/** The tag flips to the other side of the pointer near an edge (px). */
const EDGE = 12;

export class StrikeAimController implements Controller {
  private pointer: { x: number; y: number } | null = null;
  /** The pointer is on a panel: it aims at nothing. */
  private overHud = false;
  private tag: HTMLDivElement | null = null;
  private tagKey = "";
  private lastRead = 0;
  private aiming = false;
  private stopListening: (() => void) | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transformHandler: TransformHandler,
    private readonly view: MapRenderer,
    private readonly ui: UIState,
  ) {}

  init() {
    this.eventBus.on(MouseMoveEvent, (e) => {
      this.pointer = { x: e.x, y: e.y };
      const crossed = this.overHud !== e.overHud;
      this.overHud = e.overHud;
      if (!this.aiming) return;
      if (crossed) this.update();
      this.placeTag();
      if (performance.now() - this.lastRead >= READ_EVERY) this.update();
    });
    this.eventBus.on(BuildBarChangedEvent, () => this.update());
    // The engine says what an Influence would do a moment after it is asked.
    this.stopListening = influenceDesk(this.game).listen(() => {
      const order = this.order();
      if (order !== null && isInfluence(order)) this.update();
    });
  }

  tick() {
    // Ships move and missiles reload under a still pointer.
    if (this.order() !== null || this.aiming) this.update();
  }

  dispose() {
    this.stop();
    this.stopListening?.();
    this.tag?.remove();
    this.tag = null;
  }

  private order(): ClickOrder | null {
    const order = armedOrder(this.ui);
    return order === "march" ? null : order;
  }

  private stop() {
    if (!this.aiming) return;
    this.aiming = false;
    this.view.setZones("aim", []);
    this.tag?.classList.remove("is-on");
    this.tagKey = "";
  }

  private update() {
    const order = this.order();
    const me = this.game.myPlayer();
    if (order === null || me === null || !me.isAlive()) {
      this.stop();
      return;
    }
    this.aiming = true;
    this.lastRead = performance.now();
    const ctx = { game: this.game, me, ui: this.ui, eventBus: this.eventBus };
    const pointed = this.overHud ? null : this.pointedTile();
    const tile = pointed === null ? null : aimedTile(ctx, order, pointed);
    const reading = tile === null ? null : readOrder(ctx, order, tile);
    this.view.setZones("aim", this.zones(me, order, tile, reading));
    this.showTag(reading);
  }

  private pointedTile(): TileRef | null {
    const p = this.pointer;
    if (p === null) return null;
    const cell = this.transformHandler.screenToWorldCoordinates(p.x, p.y);
    if (!this.game.isValidCoord(cell.x, cell.y)) return null;
    return this.game.ref(cell.x, cell.y);
  }

  /** What the order reaches, then what it would hit under the pointer. */
  private zones(
    me: PlayerView,
    order: ClickOrder,
    tile: TileRef | null,
    reading: AimReading | null,
  ): Zone[] {
    const zones: Zone[] = [];
    const reach = this.reach(me, order);
    if (reach.length > 0) {
      zones.push({ circles: reach, color: REACH, fill: 0.03, line: 0.4 });
    }
    const spread = this.spread(order);
    if (tile !== null && spread > 0) {
      const good = reading !== null && reading.refusal === null;
      const at = good ? (reading.at ?? tile) : tile;
      zones.push({
        circles: [this.circle(at, spread)],
        color: good ? GOOD : BAD,
        fill: 0.16,
        line: 0.95,
      });
    }
    return zones;
  }

  private circle(tile: TileRef, r: number): ZoneCircle {
    return { x: this.game.x(tile), y: this.game.y(tile), r };
  }

  private reach(me: PlayerView, order: ClickOrder): ZoneCircle[] {
    const around = (units: readonly UnitView[], r: number) =>
      units.map((u) => this.circle(u.tile(), r));
    switch (order) {
      case "salvo":
        return around(
          me
            .units(UnitType.Submarine)
            .filter((s) => s.isActive() && !s.isInCooldown()),
          SALVO_RANGE,
        );
      case "bombers":
        return around(
          me
            .units(UnitType.Bomber)
            .filter(
              (b) =>
                !b.isInCooldown() &&
                b.targetTile() === undefined &&
                bomberBase(this.game, b) !== undefined,
            ),
          BOMBER_RANGE,
        );
      case "airlift":
      case "assault":
        return around(airBases(me), AIRLIFT_RANGE);
      default:
        return [];
    }
  }

  /** The round spot under the pointer: about what the order touches. */
  private spread(order: ClickOrder): number {
    switch (order) {
      case "salvo":
        return SALVO_SPREAD;
      case "bombers":
        return BOMB_SPREAD;
      case "saturation":
        return this.game.config().nukeMagnitudes(UnitType.AtomBomb).outer;
      case "landing":
        return LANDING_SPACING;
      case "defend":
        return DEFENCE_COAST_REACH / 2;
      case "mercenaries":
        return MERCENARY_AIM_RADIUS;
      case "guerrilla":
        return GUERRILLA_RADIUS;
      default:
        return 0;
    }
  }

  private showTag(reading: AimReading | null) {
    if (reading === null || this.pointer === null) {
      this.tag?.classList.remove("is-on");
      this.tagKey = "";
      return;
    }
    if (this.tag === null) {
      this.tag = document.createElement("div");
      this.tag.className = "sov-aim-tag";
      document.body.appendChild(this.tag);
    }
    const refused = reading.refusal !== null;
    const lines = refused
      ? [refusalText(reading.refusal!)]
      : [
          lineText("strikes.aim", reading.title),
          reading.detail ? lineText("strikes.aim", reading.detail) : "",
          reading.warning ? lineText("strikes.aim", reading.warning) : "",
        ];
    const key = `${refused}|${lines.join("|")}`;
    if (key !== this.tagKey) {
      this.tagKey = key;
      const [title, detail = "", warning = ""] = lines;
      this.tag.replaceChildren(
        ...[
          ["b", title],
          ["span", detail],
          ["i", warning],
        ]
          .filter(([, text]) => text !== "")
          .map(([name, text]) => {
            const el = document.createElement(name);
            el.textContent = text;
            return el;
          }),
      );
      this.tag.dataset.kind = refused ? "bad" : "good";
    }
    this.tag.classList.add("is-on");
    this.placeTag();
  }

  private placeTag() {
    const p = this.pointer;
    if (this.tag === null || p === null) return;
    const w = this.tag.offsetWidth;
    const h = this.tag.offsetHeight;
    const x = p.x + 26 + w > window.innerWidth - EDGE ? p.x - 20 - w : p.x + 26;
    const y = Math.max(EDGE, p.y - h - 6);
    this.tag.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
}
