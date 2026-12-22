import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { Controller } from "../Controller";
import {
  loadDayNightMode,
  sunFor,
  type DayNightMode,
} from "../render/gl/utils/SunPosition";
import { setBed } from "../sound/CuePlayer";
import { span, type Ear } from "../sound/Ear";
import type { BedName } from "../sound/Sounds";
import { GameView } from "../view";

type Place = Extract<BedName, `amb/${string}`>;

const PLACES: ReadonlyMap<UnitType, Place> = new Map([
  [UnitType.City, "amb/city"],
  [UnitType.Factory, "amb/factory"],
  [UnitType.Port, "amb/port"],
  [UnitType.Fishery, "amb/port"],
  [UnitType.Airport, "amb/airport"],
  [UnitType.Farm, "amb/farm"],
  [UnitType.GrainFields, "amb/farm"],
  [UnitType.Plantation, "amb/farm"],
  [UnitType.LumberCamp, "amb/forest"],
  [UnitType.MissileSilo, "amb/silo"],
  [UnitType.SAMLauncher, "amb/radar"],
  [UnitType.OilWell, "amb/pump"],
  [UnitType.GasField, "amb/pump"],
  [UnitType.GoldMine, "amb/mine"],
  [UnitType.UraniumMine, "amb/mine"],
  [UnitType.RareEarthMine, "amb/mine"],
]);
const PLACE_TYPES: readonly UnitType[] = [...PLACES.keys()];

/** Zoom (pixels a tile) between which the high wind gives way to the ground,
 *  and between which a place comes out of the landscape. */
const SKY = { from: 0.7, to: 2.5 };
const PLACE = { from: 2.5, to: 9 };

/** Every place there is would be a din: the two nearest speak. */
const VOICES = 2;
/** What is left of the landscape behind a place right under the eye. */
const BEHIND = 0.45;
/** A place is heard this far from the middle of the screen, in half-screens. */
const REACH = 0.9;
/** And never from further than this, in tiles. */
const REACH_TILES = 60;

/** Points looked at across and down the screen to tell sea from land. */
const LOOK = 7;

/** Milliseconds between two looks. Its own clock, not the game's ticks: the
 *  camera still moves while the game is paused. */
const EVERY_MS = 200;

/** Cosine of the sun's angle under which crickets sing, and are all out. */
const DUSK = 0.02;
const DARK = -0.15;

/**
 * The world under the map: wind when it is seen whole, then sea or land, then
 * the place the player leans over (sound/Beds.ts does the melting).
 *
 * It costs a few lookups, five times a second.
 */
export class AmbienceController implements Controller {
  private mode: DayNightMode = loadDayNightMode();
  private clock: ReturnType<typeof setInterval> | null = null;
  /** Beds this has turned up, to turn down what is gone. */
  private up = new Set<Place>();

  constructor(
    private readonly game: GameView,
    private readonly ear: Ear,
  ) {}

  init(): void {
    window.addEventListener("sov-day-night", this.onDayNight);
    this.clock = setInterval(() => this.look(), EVERY_MS);
  }

  dispose(): void {
    if (this.clock !== null) clearInterval(this.clock);
    this.clock = null;
    window.removeEventListener("sov-day-night", this.onDayNight);
    this.bring(new Map());
  }

  private onDayNight = (e: Event): void => {
    this.mode = (e as CustomEvent<DayNightMode>).detail;
  };

  private look(): void {
    const want = new Map<Place, { level: number; pan: number }>();
    const zoom = this.ear.scale();
    const low = span(zoom, SKY.from, SKY.to);
    if (low < 1) want.set("amb/sky", { level: 1 - low, pan: 0 });
    if (low > 0) {
      const near = span(zoom, PLACE.from, PLACE.to);
      const places = near > 0 ? this.places(near) : [];
      for (const p of places) want.set(p.bed, p);
      const loudest = places.reduce((m, p) => Math.max(m, p.level), 0);
      this.landscape(want, low * (1 - (1 - BEHIND) * loudest));
    }
    this.bring(want);
  }

  private bring(want: Map<Place, { level: number; pan: number }>): void {
    for (const bed of this.up) if (!want.has(bed)) setBed(bed, 0);
    for (const [bed, { level, pan }] of want) setBed(bed, level, pan);
    this.up = new Set(want.keys());
  }

  private landscape(
    want: Map<Place, { level: number; pan: number }>,
    level: number,
  ): void {
    const { left, top, right, bottom } = this.ear.view();
    let sea = 0;
    let land = 0;
    let seaSide = 0;
    for (let i = 0; i < LOOK; i++) {
      for (let j = 0; j < LOOK; j++) {
        const u = (i + 0.5) / LOOK;
        const x = Math.floor(left + u * (right - left));
        const y = Math.floor(top + ((j + 0.5) / LOOK) * (bottom - top));
        if (!this.game.isValidCoord(x, y)) continue;
        if (this.game.isWater(this.game.ref(x, y))) {
          sea++;
          seaSide += u * 2 - 1;
        } else land++;
      }
    }
    const all = sea + land;
    if (all === 0) return;
    if (sea > 0) {
      // Equal power: half and half is as loud as either alone.
      want.set("amb/sea", {
        level: level * Math.sqrt(sea / all),
        pan: (seaSide / sea) * 0.5,
      });
    }
    if (land === 0) return;
    const dark = this.darkness((left + right) / 2, (top + bottom) / 2);
    const ground = level * Math.sqrt(land / all);
    if (dark < 1) {
      want.set("amb/land", { level: ground * Math.sqrt(1 - dark), pan: 0 });
    }
    if (dark > 0) {
      want.set("amb/night", { level: ground * Math.sqrt(dark), pan: 0 });
    }
  }

  /** 0 by day, 1 at night, for the sun the map is lit by. */
  private darkness(x: number, y: number): number {
    const sun = sunFor(this.mode, new Date(), this.game.ticks() / 10);
    if (sun.mode !== "sun") return sun.mode === "night" ? 1 : 0;
    const lon = (x / this.game.width()) * 2 * Math.PI - Math.PI;
    const lat = (0.5 - y / this.game.height()) * Math.PI;
    const height =
      Math.sin(lat) * Math.sin(sun.declination) +
      Math.cos(lat) * Math.cos(sun.declination) * Math.cos(lon - sun.longitude);
    return Math.max(0, Math.min(1, (DUSK - height) / (DUSK - DARK)));
  }

  private places(near: number): { bed: Place; level: number; pan: number }[] {
    const { left, top, right, bottom } = this.ear.view();
    const cx = Math.floor((left + right) / 2);
    const cy = Math.floor((top + bottom) / 2);
    if (!this.game.isValidCoord(cx, cy)) return [];
    const reach = Math.min(REACH_TILES, ((bottom - top) / 2) * REACH);
    const best = new Map<Place, { d: number; tile: TileRef }>();
    for (const { unit, distSquared } of this.game.nearbyUnits(
      this.game.ref(cx, cy),
      reach,
      PLACE_TYPES,
    )) {
      if (unit.isUnderConstruction()) continue;
      const bed = PLACES.get(unit.type())!;
      const d = Math.sqrt(distSquared) / reach;
      if (d >= 1 || d >= (best.get(bed)?.d ?? 1)) continue;
      best.set(bed, { d, tile: unit.tile() });
    }
    return [...best]
      .sort((a, b) => a[1].d - b[1].d)
      .slice(0, VOICES)
      .map(([bed, { d, tile }], i) => ({
        bed,
        level: (near * (1 - d * d)) / (i + 1),
        pan: this.ear.at(tile)?.pan ?? 0,
      }));
  }
}
