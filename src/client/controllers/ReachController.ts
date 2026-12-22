/**
 * ReachController — SovNation: how far a thing reaches is told when asked
 * for, never all the time: the zone of the carrier, launcher, battery or post
 * under the pointer or of the ship that is selected; and, while an order or a
 * building waits for its place, the zones that decide where it may go. All are
 * circles but a coastal battery's: the shore it defends and the strip of water
 * under its guns come forward. No zone, flag or name ever stays on the map by
 * itself.
 */

import {
  type PlayerBuildableUnitType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { isCarrierInService } from "@sovnation/engine-lib/game/Airlift";
import { CARRIER_AIR_ZONE } from "@sovnation/engine-lib/game/Balance";
import type { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { GunZones } from "../GunZones";
import {
  AlternateViewEvent,
  MouseMoveEvent,
  UnitSelectionEvent,
} from "../InputHandler";
import { GunWaters } from "../render/frame/derive/GunWaters";
import type { MapRenderer } from "../render/gl";
import type { Zone, ZoneCircle } from "../render/gl/passes/ZonePass";
import type { TransformHandler } from "../TransformHandler";
import { type ArmedOrder, armedOrder, type UIState } from "../UIState";
import type { GameView, UnitView } from "../view";
import { CarrierTags } from "./CarrierTags";

/** What has a zone of its own to show. */
const REACHING = [
  UnitType.AircraftCarrier,
  UnitType.CoastalBattery,
  UnitType.SAMLauncher,
  UnitType.DefensePost,
] as const;
/** The pointer is on something within this many screen pixels. */
const ON_IT = 16;
/** ...and has to stay there this long (ms): crossing the map lights nothing. */
const STAYS = 160;
/** Orders that fly: every carrier may help them or shoot them down. */
const FLYING: ReadonlySet<ArmedOrder> = new Set([
  "airlift",
  "assault",
  "bombers",
]);
/** What is placed with an eye on those of the same kind. The launchers' are
 *  drawn by SAMRadiusPass. */
const PLACED_APART: ReadonlySet<PlayerBuildableUnitType> = new Set([
  UnitType.CoastalBattery,
  UnitType.DefensePost,
] as const);

/** What the player sends over water, by hand. */
const SAILING: ReadonlySet<UnitType> = new Set([
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
]);

export class ReachController implements Controller {
  private pointer: { x: number; y: number } | null = null;
  private under: { id: number; since: number } | null = null;
  private selected: readonly UnitView[] = [];
  private hidden = false;
  private shown = "";
  private readonly tags: CarrierTags;
  /** The coasts lit now, once any has been. */
  private guns: { zones: GunZones; waters: GunWaters } | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transformHandler: TransformHandler,
    private readonly view: MapRenderer,
    private readonly ui: UIState,
  ) {
    this.tags = new CarrierTags(game, transformHandler);
  }

  init() {
    this.eventBus.on(MouseMoveEvent, (e) => {
      this.pointer = { x: e.x, y: e.y };
    });
    this.eventBus.on(UnitSelectionEvent, (e) => {
      const units = e.unit === null ? e.units : [e.unit];
      this.selected = e.isSelected ? units : [];
    });
    this.eventBus.on(AlternateViewEvent, (e) => {
      this.hidden = e.alternateView;
    });
  }

  tick() {
    const seen = !this.hidden && !this.transformHandler.onGlobe();
    const looked = seen ? new Set(this.lookedAt()) : new Set<UnitView>();
    const planned = seen ? this.planned() : [];
    this.show([...new Set([...looked, ...planned])]);
    this.view.setGunAim(seen && this.isSending() ? this.pointedAt() : null);
    this.tags.show(
      [...looked].filter((u) => u.type() === UnitType.AircraftCarrier),
    );
  }

  dispose() {
    this.show([]);
    this.view.setGunAim(null);
    this.tags.dispose();
  }

  /** What the player asks about: pointed at, or selected. */
  private *lookedAt(): Generator<UnitView> {
    const pointed = this.pointed();
    if (pointed !== null) yield pointed;
    for (const u of this.selected) {
      if (u.isActive() && u.type() === UnitType.AircraftCarrier) yield u;
    }
  }

  /** What decides where the order or the building in hand may go. */
  private *planned(): Generator<UnitView> {
    const order = armedOrder(this.ui);
    if (order !== null && FLYING.has(order)) {
      yield* this.standing(UnitType.AircraftCarrier);
    }
    const { ghostStructure: ghost } = this.ui;
    const me = this.game.myPlayer();
    if (ghost !== null && PLACED_APART.has(ghost)) {
      yield* this.standing(ghost).filter((u) => u.owner() === me);
    }
  }

  /** Whether the next click may send a ship somewhere. */
  private isSending(): boolean {
    const { ghostStructure: ghost } = this.ui;
    const order = armedOrder(this.ui);
    return (
      order === "fleet" ||
      order === "landing" ||
      ghost === UnitType.TransportShip ||
      (ghost !== null && SAILING.has(ghost)) ||
      this.selected.some((u) => u.isActive() && SAILING.has(u.type()))
    );
  }

  private standing(...types: UnitType[]): UnitView[] {
    return this.game
      .units(...types)
      .filter((u) => u.isActive() && !u.isUnderConstruction());
  }

  /** What the pointer has been resting on for a moment. */
  private pointed(): UnitView | null {
    const unit = this.underPointer();
    if (unit === null) {
      this.under = null;
      return null;
    }
    const now = performance.now();
    if (this.under?.id !== unit.id()) {
      this.under = { id: unit.id(), since: now };
    }
    return now - this.under.since >= STAYS ? unit : null;
  }

  private pointedAt(): { x: number; y: number } | null {
    if (this.pointer === null) return null;
    const { x, y } = this.pointer;
    const at = this.transformHandler.screenToWorldCoordinates(x, y);
    return this.game.isValidCoord(at.x, at.y) ? at : null;
  }

  private underPointer(): UnitView | null {
    const at = this.pointedAt();
    if (at === null) return null;
    let best: UnitView | null = null;
    let near = Math.max(
      1.5,
      ON_IT / Math.max(this.transformHandler.scale, 1e-3),
    );
    for (const u of this.standing(...REACHING)) {
      const tile = u.tile();
      const d = Math.hypot(this.game.x(tile) - at.x, this.game.y(tile) - at.y);
      if (d >= near) continue;
      near = d;
      best = u;
    }
    return best;
  }

  private radiusOf(u: UnitView): number {
    const config = this.game.config();
    switch (u.type()) {
      case UnitType.AircraftCarrier:
        return CARRIER_AIR_ZONE;
      case UnitType.SAMLauncher:
        return config.samRange(u.level());
      default:
        return config.defensePostRange();
    }
  }

  private show(units: readonly UnitView[]) {
    const isGun = (u: UnitView) => u.type() === UnitType.CoastalBattery;
    this.showGuns(units.filter(isGun));
    this.showCircles(units.filter((u) => !isGun(u)));
  }

  private showGuns(batteries: readonly UnitView[]) {
    if (this.guns === null && batteries.length === 0) return;
    this.guns ??= {
      zones: new GunZones(this.game),
      waters: new GunWaters(this.game),
    };
    const { zones, waters } = this.guns;
    const changed = waters.set(zones.of(batteries, true));
    if (changed.length > 0) this.view.updateGunWaters("reach", changed);
  }

  /** One shape per country, and per state of its carriers. */
  private showCircles(units: readonly UnitView[]) {
    const me = this.game.myPlayer();
    const groups = new Map<string, { zone: Zone; at: ZoneCircle[] }>();
    for (const u of units) {
      const owner = u.owner();
      const open =
        u.type() !== UnitType.AircraftCarrier || isCarrierInService(u);
      const key = `${owner.smallID()}|${open}|${u.type()}`;
      let group = groups.get(key);
      if (group === undefined) {
        const { r, g, b } = owner.territoryColor().toRgb();
        const foe = owner !== me && (me === null || !me.isFriendly(owner));
        const at: ZoneCircle[] = [];
        const zone: Zone = {
          circles: at,
          color: open ? [r / 255, g / 255, b / 255] : [0.25, 0.27, 0.3],
          fill: open ? (foe ? 0.08 : 0.05) : 0.03,
          line: open ? (foe ? 0.6 : 0.45) : 0.4,
          dashed: !open,
        };
        groups.set(key, (group = { zone, at }));
      }
      const tile = u.tile();
      group.at.push({
        x: this.game.x(tile),
        y: this.game.y(tile),
        r: this.radiusOf(u),
      });
    }
    const key = [...groups]
      .map(([k, { at }]) => `${k}:${at.map((c) => `${c.x},${c.y},${c.r}`)}`)
      .join(";");
    if (key === this.shown) return;
    this.shown = key;
    this.view.setZones(
      "reach",
      [...groups.values()].map(({ zone }) => zone),
    );
  }
}
