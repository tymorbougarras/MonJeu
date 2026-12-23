import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isFlooded } from "@sovnation/engine-lib/game/Seasons";
import {
  eventCentre,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { Controller } from "../Controller";
import type { HereView } from "../hud/here/Look";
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
import { landscapes, NIGHTS, type Landscape } from "../sound/Landscapes";
import {
  ASLEEP,
  BY_NIGHT,
  PLACES,
  type Place,
  wildAt,
  WORKS,
} from "../sound/Places";
import { worldEventTouchesMe } from "../TouchesMe";
import { GameView } from "../view";

export type { Place };

/** What the map draws: the weather over what is in view, and what there is at
 *  a point. */
export interface Sky extends Partial<HereView> {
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

const PLACE_TYPES: readonly UnitType[] = [...PLACES.keys()];

/** Zoom (pixels a tile) between which the high wind gives way to the ground,
 *  and between which a place comes out of the landscape. */
const SKY = { from: 0.7, to: 2.5 };
const PLACE = { from: 2.5, to: 9 };

/** Every place there is would be a din: the two nearest speak. */
const VOICES = 2;
/** What is left of the landscape behind a place right under the eye. */
const BEHIND = 0.45;
/** Somebody else's town, against mine, for whoever leans right over it. What
 *  happens between others is far quieter (sound/Ear.ts): this only lasts. */
const THEIRS = { from: 5, to: 12, level: 0.5 };
/** A wood, a reef or a waterfall, against a place of mine. */
const WILD = 0.8;
/** What is left at night of a place that sleeps. */
const SLEEPS = 0.35;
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
  if (kind === WorldEventKind.Locusts) return "amb/locusts";
  const storm = stormOf(kind);
  return storm && STORMS[storm];
}
/** They stay on the ground: birds go on over them. */
const LOW: ReadonlySet<Place> = new Set<Place>(["amb/flood", "amb/locusts"]);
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

/** Cosine of the sun's angle under which the night begins, and is whole. */
const DUSK = 0.02;
const DARK = -0.15;

/**
 * The world under the map: a hush from space, wind when it is seen whole, then
 * the sea and the country in view, by the part of the world it is in
 * (sound/Landscapes.ts) and by the hour, under its weather, then what the
 * player leans over (sound/Places.ts): what they built first, more softly what
 * others did, or the wood and the reef that grow there. sound/Beds.ts does the
 * melting.
 *
 * It costs a few lookups, five times a second.
 */
export class AmbienceController implements Controller {
  private mode: DayNightMode = loadDayNightMode();
  private clock: ReturnType<typeof setInterval> | null = null;
  /** Beds this has turned up, to turn down what is gone. */
  private up = new Set<Place>();
  /** The wild place in the middle at the last look: one that is only flown
   *  over isn't worth fetching. */
  private passing: Place | null = null;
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

  /** Whether the night is more than half there, in the middle of the screen. */
  isDark(): boolean {
    return this.darkness() > 0.5;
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
      const dark = this.darkness();
      const places = near > 0 ? this.places(near) : [];
      const wild = this.wild(near * WILD);
      if (places.length === 0 && wild !== null) places.push(wild);
      for (const p of places) this.byHour(want, p, dark);
      const loudest = places.reduce((m, p) => Math.max(m, p.level), 0);
      const storms = this.storms();
      const raging = storms
        .filter((s) => !LOW.has(s.bed))
        .reduce((m, s) => Math.max(m, s.level), 0);
      const open = this.weather(want, zoom) * (1 - (1 - SHELTERED) * raging);
      this.landscape(want, low * open * (1 - (1 - BEHIND) * loudest), dark);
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

  /** Brings a place as it is at that hour, over what is already heard. */
  private byHour(
    want: Map<Place, { level: number; pan: number }>,
    { bed, level, pan }: { bed: Place; level: number; pan: number },
    dark: number,
  ): void {
    const louder = (name: Place, l: number) => {
      if (l > (want.get(name)?.level ?? 0)) want.set(name, { level: l, pan });
    };
    const night = BY_NIGHT[bed];
    if (night === undefined) {
      const left = ASLEEP.has(bed) ? 1 - (1 - SLEEPS) * dark : 1;
      louder(bed, level * left);
      return;
    }
    // Equal power: dusk is as loud as noon.
    louder(bed, level * Math.sqrt(1 - dark));
    louder(night, level * Math.sqrt(dark));
  }

  /** What grows or lives in the middle of the screen. */
  private wild(
    level: number,
  ): { bed: Place; level: number; pan: number } | null {
    if (level <= 0 || this.sky === null) return null;
    const { left, top, right, bottom } = this.ear.view();
    const bed = wildAt(this.sky, (left + right) / 2, (top + bottom) / 2);
    const stays = bed !== null && bed === this.passing;
    this.passing = bed;
    return stays ? { bed, level, pan: 0 } : null;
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
    if (sky.snow > 0) {
      want.set("amb/snow", { level: near * Math.sqrt(sky.snow), pan });
    }
    const { left, top, right, bottom } = this.ear.view();
    const above = this.sky?.skyAt?.((left + right) / 2, (top + bottom) / 2);
    if (above?.aurora) want.set("amb/aurora", { level: near, pan: 0 });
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
    dark: number,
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
        const tile = this.game.ref(x, y);
        const frozen = this.game.isSolidIce(tile);
        if (this.game.isWater(tile) && !frozen && !this.game.isDryRiver(tile)) {
          sea++;
          seaSide += u * 2 - 1;
        } else {
          // One walks there: no waves on the ice, nor on the bed of a river.
          land++;
          if (season !== null)
            wet += Number(isFlooded(this.game, tile, season));
          const here = frozen ? "amb/cold" : this.landAt(x, y, season);
          lands.set(here, (lands.get(here) ?? 0) + 1);
        }
      }
    }
    const all = sea + land;
    if (all === 0) return;
    if (sea > 0) {
      // Equal power: half and half is as loud as either alone.
      const share = level * Math.sqrt(sea / all);
      const pan = (seaSide / sea) * 0.5;
      this.byHour(want, { bed: "amb/sea", level: share, pan }, dark);
    }
    if (land === 0) return;
    if (wet > 0) {
      const banks = Math.sqrt(Math.min(1, (BANKS * wet) / all));
      want.set("amb/flood", { level: level * banks, pan: 0 });
    }
    const widest = [...lands].sort((a, b) => b[1] - a[1]).slice(0, COUNTRIES);
    const heard = widest.reduce((sum, [, n]) => sum + n, 0);
    const ground = level * Math.sqrt(land / all);
    for (const [bed, n] of widest) {
      const share = n / heard;
      for (const [at, part] of [
        [bed, 1 - dark],
        [NIGHTS[bed], dark],
      ] as const) {
        const l = ground * Math.sqrt(share * part);
        if (l > (want.get(at)?.level ?? 0)) want.set(at, { level: l, pan: 0 });
      }
    }
  }

  /** 0 by day, 1 at night, in the middle of the screen, for the sun the map
   *  is lit by. */
  private darkness(): number {
    const { left, top, right, bottom } = this.ear.view();
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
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
    const others =
      THEIRS.level * span(this.ear.scale(), THEIRS.from, THEIRS.to);
    const best = new Map<Place, { d: number; tile: TileRef; mine: boolean }>();
    for (const { unit, distSquared } of this.game.nearbyUnits(
      this.game.ref(cx, cy),
      reach,
      PLACE_TYPES,
      undefined,
      true,
    )) {
      const bed = unit.isUnderConstruction() ? WORKS : PLACES.get(unit.type())!;
      const mine = me !== null && unit.owner() === me;
      // Never the way to find a submarine that hides.
      if (!mine && unit.type() === UnitType.Submarine) continue;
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
