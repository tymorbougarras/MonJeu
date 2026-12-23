import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isFlooded } from "@sovnation/engine-lib/game/Seasons";
import {
  eventCentre,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { Controller } from "../Controller";
import {
  stormOf,
  strengthOf,
  type StormKind,
} from "../render/gl/storms/Storms";
import {
  loadDayNightMode,
  sunFor,
  type DayNightMode,
} from "../render/gl/utils/SunPosition";
import { setBed, setSoloBed, soloBed } from "../sound/CuePlayer";
import { span, type Ear } from "../sound/Ear";
import { CRICKETS, landscapes, type Landscape } from "../sound/Landscapes";
import type { BedName } from "../sound/Sounds";
import { worldEventTouchesMe } from "../TouchesMe";
import { GameView } from "../view";

export type Place = Extract<BedName, `amb/${string}`>;

/** The weather over what is in view, as it is drawn. */
export interface Sky {
  /** How much of the screen is under each, 0–1, and on which side most of it
   *  is (-1 left … 1 right). Null when none is drawn. */
  skyInView(): {
    rain: number;
    snow: number;
    storm: number;
    lean: number;
  } | null;
}

/** The only one heard, wherever the camera is, for as long as the solo test
 *  panel holds it; null when it doesn't. */
export function holdAmbience(place: Place | null): void {
  setSoloBed(place);
}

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
/** Zoom between which the weather comes down from the sky, and what is left of
 *  the country under it: birds wait for the end of a shower, and snow muffles
 *  everything. */
const WEATHER = { from: 0.7, to: 3 };
const SHELTERED = 0.45;
/** What the great storms of a season are heard as, for as long as they rage:
 *  a hurricane howls over the rain, sand flies on the wind of the desert, and
 *  a cold wave brings the wind of the north. */
const STORMS: Readonly<Record<StormKind, Place>> = {
  hurricane: "amb/storm",
  sea: "amb/storm",
  sand: "amb/desert",
  cold: "amb/cold",
};
/** What an event is heard as for as long as it stays; null, not that way. */
function bedOf(kind: number): Place | null {
  if (kind === WorldEventKind.Flood) return "amb/flood";
  const storm = stormOf(kind);
  return storm && STORMS[storm];
}
/** The banks a monsoon covers are narrow: they say this much more than the
 *  part of the view they take. */
const BANKS = 5;
/** Bad weather leans to its side of the screen, never all the way. */
const LEANS = 0.5;

/** A place is heard this far from the middle of the screen, in half-screens. */
const REACH = 0.9;
/** And never from further than this, in tiles. */
const REACH_TILES = 60;

/** Points looked at across and down the screen to tell sea from land, and one
 *  part of the world from another: the two widest of them are heard. */
const LOOK = 7;
const COUNTRIES = 2;

/** Milliseconds between two looks. Its own clock, not the game's ticks: the
 *  camera still moves while the game is paused. */
const EVERY_MS = 200;

/** Cosine of the sun's angle under which crickets sing, and are all out. */
const DUSK = 0.02;
const DARK = -0.15;

/**
 * The world under the map: a hush from space, wind when it is seen whole, then
 * the sea and the country in view, by the part of the world it is in
 * (sound/Landscapes.ts), under its weather, then the place the player leans
 * over (sound/Beds.ts does the melting): one of theirs, for somebody else's
 * town is a murmur.
 *
 * It costs a few lookups, five times a second.
 */
export class AmbienceController implements Controller {
  private mode: DayNightMode = loadDayNightMode();
  private clock: ReturnType<typeof setInterval> | null = null;
  /** Beds this has turned up, to turn down what is gone. */
  private up = new Set<Place>();
  private readonly landAt: ReturnType<typeof landscapes>;

  constructor(
    private readonly game: GameView,
    private readonly ear: Ear,
    private readonly sky: Sky | null = null,
  ) {
    this.landAt = landscapes(game);
  }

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
    const held = soloBed();
    if (held !== null) {
      this.bring(want.set(held as Place, { level: 1, pan: 0 }));
      return;
    }
    const space = this.ear.space();
    if (space !== null) {
      want.set("amb/sky", { level: 1 - space, pan: 0 });
      want.set("amb/space", { level: space, pan: 0 });
      this.bring(want);
      return;
    }
    const zoom = this.ear.scale();
    const low = span(zoom, SKY.from, SKY.to);
    if (low < 1) want.set("amb/sky", { level: 1 - low, pan: 0 });
    if (low > 0) {
      const near = span(zoom, PLACE.from, PLACE.to);
      const places = near > 0 ? this.places(near) : [];
      for (const p of places) want.set(p.bed, p);
      const loudest = places.reduce((m, p) => Math.max(m, p.level), 0);
      const storms = this.storms();
      // The birds go on over a flood.
      const raging = storms
        .filter((s) => s.bed !== "amb/flood")
        .reduce((m, s) => Math.max(m, s.level), 0);
      const open = this.weather(want, zoom) * (1 - (1 - SHELTERED) * raging);
      this.landscape(want, low * open * (1 - (1 - BEHIND) * loudest));
      for (const s of storms) {
        if (s.level > (want.get(s.bed)?.level ?? 0)) want.set(s.bed, s);
      }
    }
    this.bring(want);
  }

  private bring(want: Map<Place, { level: number; pan: number }>): void {
    for (const bed of this.up) if (!want.has(bed)) setBed(bed, 0);
    for (const [bed, { level, pan }] of want) setBed(bed, level, pan);
    this.up = new Set(want.keys());
  }

  /** Brings the rain and the storm; returns what they leave of the rest. */
  private weather(
    want: Map<Place, { level: number; pan: number }>,
    zoom: number,
  ): number {
    const sky = this.sky?.skyInView() ?? null;
    if (sky === null) return 1;
    const near = span(zoom, WEATHER.from, WEATHER.to);
    const pan = sky.lean * LEANS;
    const storm = near * Math.sqrt(sky.storm);
    // The storm brings its own rain.
    const rain = near * Math.sqrt(Math.max(0, sky.rain - sky.storm));
    if (storm > 0) want.set("amb/storm", { level: storm, pan });
    if (rain > 0) want.set("amb/rain", { level: rain, pan });
    const over = near * Math.min(1, Math.max(sky.rain, sky.storm, sky.snow));
    return 1 - (1 - SHELTERED) * over;
  }

  /** The season's great storms and floods, where they are drawn and as
   *  strong. */
  private storms(): { bed: Place; level: number; pan: number }[] {
    const { game } = this;
    const now = game.ticks();
    const storms: { bed: Place; level: number; pan: number }[] = [];
    for (const e of game.worldEvents.all()) {
      const bed = bedOf(e.kind);
      if (bed === null || e.radius === 0) continue;
      const at = this.ear.at(eventCentre(game, e, now), {
        size: e.radius,
        others: !worldEventTouchesMe(game, e),
      });
      if (at === null) continue;
      const level =
        at.gain *
        strengthOf(
          { announced: e.warnAt, strikes: e.startAt, over: e.endAt },
          now,
        );
      storms.push({ bed, level, pan: at.pan * LEANS });
    }
    return storms;
  }

  private landscape(
    want: Map<Place, { level: number; pan: number }>,
    level: number,
  ): void {
    const { left, top, right, bottom } = this.ear.view();
    let sea = 0;
    let land = 0;
    let wet = 0;
    const lands = new Map<Landscape, number>();
    const season = this.game.config().seasonAt(this.game.ticks());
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
        } else {
          land++;
          if (season !== null) {
            wet += Number(isFlooded(this.game, this.game.ref(x, y), season));
          }
          const here = this.landAt(x, y, season);
          lands.set(here, (lands.get(here) ?? 0) + 1);
        }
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
    if (wet > 0) {
      const banks = Math.sqrt(Math.min(1, (BANKS * wet) / all));
      want.set("amb/flood", { level: level * banks, pan: 0 });
    }
    const dark = this.darkness((left + right) / 2, (top + bottom) / 2);
    const widest = [...lands].sort((a, b) => b[1] - a[1]).slice(0, COUNTRIES);
    const heard = widest.reduce((sum, [, n]) => sum + n, 0);
    const ground = level * Math.sqrt(land / all);
    let night = 0;
    for (const [bed, n] of widest) {
      const share = n / heard;
      const asleep = dark * CRICKETS[bed];
      night += share * asleep;
      if (asleep < 1) {
        const awake = ground * Math.sqrt(share * (1 - asleep));
        want.set(bed, { level: awake, pan: 0 });
      }
    }
    if (night > 0) {
      want.set("amb/night", { level: ground * Math.sqrt(night), pan: 0 });
    }
  }

  /** 0 by day, 1 at night, for the sun the map is lit by. */
  private darkness(x: number, y: number): number {
    const sun = sunFor(
      this.mode,
      new Date(),
      this.game.ticks() / 10,
      this.game.config().seasonAt(this.game.ticks())?.year,
    );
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
    const me = this.game.myPlayer();
    const others = this.ear.others();
    const best = new Map<Place, { d: number; tile: TileRef; mine: boolean }>();
    for (const { unit, distSquared } of this.game.nearbyUnits(
      this.game.ref(cx, cy),
      reach,
      PLACE_TYPES,
    )) {
      if (unit.isUnderConstruction()) continue;
      const bed = PLACES.get(unit.type())!;
      const mine = me !== null && unit.owner() === me;
      const d = Math.sqrt(distSquared) / reach;
      if (d >= 1 || (!mine && others === 0)) continue;
      const was = best.get(bed);
      if (was !== undefined && (was.mine === mine ? d >= was.d : was.mine)) {
        continue;
      }
      best.set(bed, { d, tile: unit.tile(), mine });
    }
    return [...best]
      .sort(([, a], [, b]) => Number(b.mine) - Number(a.mine) || a.d - b.d)
      .slice(0, VOICES)
      .map(([bed, { d, tile, mine }], i) => ({
        bed,
        level: ((mine ? near : others) * (1 - d * d)) / (i + 1),
        pan: this.ear.at(tile)?.pan ?? 0,
      }));
  }
}
