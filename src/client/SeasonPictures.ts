import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  FLOOD_RANKS,
  Monsoon,
  riversOf,
} from "@sovnation/engine-lib/game/Rivers";
import type { Season } from "@sovnation/engine-lib/game/Seasons";
import {
  type ActiveWorldEvent,
  inFlood,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { smooth } from "./render/gl/places/Dice";
import type { LaidArea, SeasonPicture } from "./render/gl/seasons/Picture";
import { Laid } from "./render/gl/seasons/Soil";
import type { Fire } from "./render/gl/seasons/Wildfire";
import { type DrySpell, RETURNS } from "./render/gl/sky/DrySpells";
import { type Storm, stormOf, turnOf } from "./render/gl/storms/Storms";

/** Ticks a storm is still known for once it is over, while it goes. */
const LINGERS = 60;
/** Tiles round a farm where its land may thirst, and cells from a river. */
const FARM_NEAR = 4;
const FARM_FAR = 13;
/** Where thirst shows: this much of what it could, by patches. */
const THIRST = 0.56;

/** Cells looked at in a tick while the banks are sought: all of the map takes
 *  six seconds at the start of a game, and no tick is held up by it. */
const EACH_TICK = 35_000;
/** Seconds within which what a resumed game finds has been there a while. */
const AT_FIRST = 8;

/** What of the game it is drawn from. */
export interface SeasonGame {
  ticks: number;
  season: Season | null;
  /** Announced or raging (LiveWorldEvents). */
  events: readonly ActiveWorldEvent[];
  /** Cells of the rivers that have run dry, and a number that changes with
   *  them (SeaIce). */
  dry: ReadonlySet<number>;
  dryVersion: number;
  /** The land that military bridges keep out of the floods, another array
   *  each time it changes. */
  kept: readonly TileRef[];
  /** The tiles of all farms, asked for when a drought comes. */
  farms: () => readonly number[];
}

/**
 * SeasonPictures — what the engine's seasons do, turned into what the map
 * draws of it (SeasonsPass, StormsPass): the banks the monsoon covers and
 * those of a flood, the rivers that ran dry and the thirsty land along them,
 * the fires, the storms on their way. It decides nothing: the rules are the
 * engine's own functions.
 */
export class SeasonPictures {
  private flood = "";
  private dryVersion = 0;
  private known: readonly ActiveWorldEvent[] = [];
  private areas = new Map<string, LaidArea>();
  private storms: Storm[] = [];
  private fires: Fire[] = [];
  /** By the id of their event, for as long as the clouds take to come back. */
  private spells = new Map<number, DrySpell>();
  private keptTiles: readonly TileRef[] = [];
  private kept: ReadonlySet<number> = new Set();
  /** The banks of each monsoon by rank, its rivers with the first. */
  private readonly banks = Array.from({ length: 3 }, () =>
    Array.from({ length: FLOOD_RANKS + 1 }, (): number[] => []),
  );
  private searched = 0;
  private begun: number | null = null;

  constructor(private readonly map: GameMap) {}

  /** All of it, or null when nothing changed since last time. */
  next(game: SeasonGame): SeasonPicture | null {
    const now = game.ticks / 10;
    // What a resumed game finds there has been there for a while.
    this.begun ??= now;
    const since = now - this.begun < AT_FIRST ? Math.max(0, now - 10) : now;
    let changed = this.syncMonsoon(game.season, since);
    if (game.dryVersion !== this.dryVersion) {
      this.dryVersion = game.dryVersion;
      this.put("dry", Laid.Dry, [...game.dry], since);
      changed = true;
    }
    if (this.storms.some((s) => s.over * 10 + LINGERS < game.ticks)) {
      this.storms = this.storms.filter(
        (s) => s.over * 10 + LINGERS >= game.ticks,
      );
      changed = true;
    }
    for (const [id, { until }] of this.spells) {
      if (now > until + RETURNS) this.spells.delete(id);
    }
    if (this.syncEvents(game)) changed = true;
    if (game.kept !== this.keptTiles) {
      const rivers = riversOf(this.map);
      this.keptTiles = game.kept;
      const before = this.kept.size;
      this.kept = new Set(game.kept.map((t) => rivers.cellOf(t)));
      if (before + this.kept.size > 0) changed = true;
    }
    if (!changed) return null;
    return {
      storms: this.storms,
      areas: [...this.areas.values()],
      fires: this.fires,
      dry: [...this.spells.values()],
      kept: this.kept,
    };
  }

  /** Something lies there from now on, or nothing any more. */
  private put(
    name: string,
    what: Laid,
    cells: readonly number[],
    since: number,
    open?: true,
  ): void {
    for (const key of this.areas.keys()) {
      if (key.startsWith(`${name}@`)) this.areas.delete(key);
    }
    if (cells.length === 0) return;
    const key = `${name}@${since}`;
    this.areas.set(key, { key, what, cells, since, open });
  }

  private syncMonsoon(season: Season | null, since: number): boolean {
    // From the first tick on: craters are no rivers.
    const found = season !== null && this.findBanks();
    const flood = season?.flood ?? [0, 0, 0];
    const reach = flood.join();
    if (reach === this.flood || (this.flood === "" && !flood.some(Boolean))) {
      this.flood = reach;
      return false;
    }
    if (season !== null && !found) return false;
    this.flood = reach;
    for (const zone of [Monsoon.Asia, Monsoon.Amazon]) {
      for (let rank = 1; rank <= FLOOD_RANKS; rank++) {
        const name = `monsoon-${zone}-${rank}`;
        const there = [...this.areas.keys()].some((k) =>
          k.startsWith(`${name}@`),
        );
        const wet = rank <= flood[zone];
        if (wet === there) continue;
        this.put(name, Laid.Flood, wet ? this.banks[zone][rank] : [], since);
      }
    }
    return true;
  }

  /** Looks on for the banks; whether all are found. */
  private findBanks(): boolean {
    const rivers = riversOf(this.map);
    const all = rivers.width * rivers.height;
    if (this.searched >= all) return true;
    const end = Math.min(all, this.searched + EACH_TICK);
    for (let cell = this.searched; cell < end; cell++) {
      const rank = rivers.rank(cell);
      if (rank > 0) this.banks[rivers.monsoon(cell)][rank].push(cell);
      // The river is as muddy as its banks.
      else if (rivers.isRiver(cell)) {
        this.banks[rivers.monsoonAt(this.tileOf(cell))][1].push(cell);
      }
    }
    this.searched = end;
    return end >= all;
  }

  private tileOf(cell: number): number {
    const { width } = riversOf(this.map);
    const x = cell % width;
    return this.map.ref(x * 2, ((cell - x) / width) * 2);
  }

  private syncEvents(game: SeasonGame): boolean {
    const { events } = game;
    if (events === this.known) return false;
    const before = this.known;
    this.known = events;
    let changed = false;
    for (const e of before) {
      if (events.some((k) => k.id === e.id)) continue;
      if (e.kind === WorldEventKind.ForestFire) {
        this.fires = this.fires.filter((f) => f.id !== e.id);
      }
      const spell = this.spells.get(e.id);
      if (spell !== undefined) {
        const until = Math.min(spell.until, game.ticks / 10);
        this.spells.set(e.id, { ...spell, until });
      }
      this.put(`event-${e.id}`, Laid.None, [], 0);
      changed = true;
    }
    for (const e of events) {
      if (before.some((k) => k.id === e.id)) continue;
      if (this.begin(e, game)) changed = true;
    }
    return changed;
  }

  /** An event the screen has just been told of. */
  private begin(e: ActiveWorldEvent, game: SeasonGame): boolean {
    const { map } = this;
    const x = map.x(e.tile);
    const y = map.y(e.tile);
    const from = e.startAt / 10;
    const until = e.endAt / 10;
    const fire = e.kind === WorldEventKind.ForestFire;
    const kind = fire ? "smoke" : stormOf(e.kind);
    if (kind !== null) {
      const to = e.to ?? e.tile;
      let toX = map.x(to);
      // The short way round the Earth, as eventCentre goes.
      if (toX - x > map.width() / 2) toX -= map.width();
      else if (x - toX > map.width() / 2) toX += map.width();
      const storm: Storm = {
        id: e.id,
        kind,
        x,
        y,
        toX,
        toY: map.y(to),
        radius: e.radius,
        turn: turnOf(y, map.height()),
        announced: e.warnAt / 10,
        strikes: from,
        over: until,
      };
      this.storms = [...this.storms.filter((s) => s.id !== e.id), storm];
      // Under its smoke, the fire itself.
      if (!fire) return true;
    }
    if (fire || e.kind === WorldEventKind.Drought) {
      this.spells.set(e.id, { x, y, radius: e.radius, from, until });
    }
    switch (e.kind) {
      case WorldEventKind.Flood:
        this.put(`event-${e.id}`, Laid.Flood, this.floodOf(e), from);
        return true;
      case WorldEventKind.Drought:
        this.put(
          `event-${e.id}`,
          Laid.Dry,
          this.thirstOf(e, game.farms()),
          from,
          true,
        );
        return true;
      case WorldEventKind.ForestFire:
        this.fires = [
          ...this.fires,
          { id: e.id, x, y, radius: e.radius, from, until },
        ];
        return true;
      default:
        return false;
    }
  }

  /** The cells of its zone. */
  private *cellsOf(e: ActiveWorldEvent): Generator<number> {
    const { map } = this;
    const { width, height } = riversOf(map);
    const x = map.x(e.tile);
    const y = map.y(e.tile);
    const reach = Math.ceil(e.radius / 2);
    for (let cy = (y >> 1) - reach; cy <= (y >> 1) + reach; cy++) {
      if (cy < 0 || cy >= height) continue;
      for (let cx = (x >> 1) - reach; cx <= (x >> 1) + reach; cx++) {
        if (cx < 0 || cx >= width) continue;
        if (Math.hypot(cx * 2 + 1 - x, cy * 2 + 1 - y) > e.radius) continue;
        yield cy * width + cx;
      }
    }
  }

  /** What a flood covers: the banks the engine closes, and the river. The
   *  ways that bridges keep dry are apart, for those come and go. */
  private floodOf(e: ActiveWorldEvent): number[] {
    const { map } = this;
    const rivers = riversOf(map);
    return [...this.cellsOf(e)].filter((cell) => {
      if (rivers.isRiver(cell)) return true;
      if (rivers.rank(cell) === 0) return false;
      const first = this.tileOf(cell);
      return [0, 1, map.width(), map.width() + 1].some((step) =>
        inFlood(map, e, first + step, e.startAt),
      );
    });
  }

  /** Where the land shows its thirst: the banks and round the farms. */
  private thirstOf(e: ActiveWorldEvent, farms: readonly number[]): number[] {
    const { map } = this;
    const rivers = riversOf(map);
    const near = farms.filter(
      (f) => map.euclideanDistSquared(f, e.tile) < e.radius ** 2,
    );
    return [...this.cellsOf(e)].filter((cell) => {
      if (rivers.isRiver(cell)) return false;
      const tile = this.tileOf(cell);
      if (!map.isLand(tile)) return false;
      const x = map.x(tile);
      const y = map.y(tile);
      if (smooth(x / 11, y / 11, 951) < THIRST) return false;
      if (rivers.rank(cell) > 0) return true;
      return near.some((f) => {
        const far = Math.hypot(map.x(f) - x, map.y(f) - y);
        return far > FARM_NEAR && far < FARM_FAR;
      });
    });
  }
}
