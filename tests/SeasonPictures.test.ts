import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Monsoon, riversOf } from "@sovnation/engine-lib/game/Rivers";
import { isFlooded, seasonAt } from "@sovnation/engine-lib/game/Seasons";
import {
  type ActiveWorldEvent,
  eventCentre,
  inWorldEvent,
  waterOf,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { Game } from "@sovnation/engine/game/Game";
import { beforeAll, describe, expect, it } from "vitest";
import { Laid, Soil } from "../src/client/render/gl/seasons/Soil";
import { spread } from "../src/client/render/gl/seasons/Wildfire";
import { placeOf } from "../src/client/render/gl/storms/Storms";
import { type SeasonGame, SeasonPictures } from "../src/client/SeasonPictures";
import { setupSeasons, tileNear } from "./util/Winter";

/** SovNation: what the map draws of the seasons is what the engine rules. */
let game: Game;
beforeAll(async () => {
  game = await setupSeasons([]);
});

const NOTHING: SeasonGame = {
  ticks: 9_000,
  season: null,
  events: [],
  dry: new Set(),
  dryVersion: 0,
  kept: [],
  farms: () => [],
};
const event = (
  kind: WorldEventKind,
  tile: TileRef,
  radius: number,
  more: Partial<ActiveWorldEvent> = {},
): ActiveWorldEvent => ({
  id: 3,
  kind,
  region: 0,
  tile,
  to: undefined,
  radius,
  warnAt: 9_000,
  startAt: 9_050,
  endAt: 9_950,
  ...more,
});

/** The land tiles of these cells. */
function landOf(cells: Iterable<number>): Set<TileRef> {
  const map = game.map();
  const { width } = riversOf(map);
  const out = new Set<TileRef>();
  for (const cell of cells) {
    const x = (cell % width) * 2;
    const y = Math.floor(cell / width) * 2;
    for (let i = 0; i < 4; i++) {
      const t = map.ref(x + (i & 1), y + (i >> 1));
      if (map.isLand(t)) out.add(t);
    }
  }
  return out;
}

describe("the pictures of the seasons", () => {
  it("say nothing while nothing happens", () => {
    const p = new SeasonPictures(game.map());
    expect(p.next(NOTHING)).toBeNull();
    expect(p.next({ ...NOTHING, season: seasonAt(0) })).toBeNull();
  });

  it("cover with the monsoon the banks the engine floods, and no other", () => {
    const map = game.map();
    const p = new SeasonPictures(map);
    // Late in August of the second year.
    const wet = Array.from({ length: 48 }, (_, i) => 12_000 + i * 250)
      .map((ticks) => ({ ticks, season: seasonAt(ticks) }))
      .filter(({ season }) => season.flood[Monsoon.Asia] === 4)[1];
    // The banks are sought a slice of the map at a time.
    let first = p.next({ ...NOTHING, ...wet });
    expect(first).toBeNull();
    let ticks = 0;
    while (first === null && ++ticks < 79) {
      first = p.next({ ...NOTHING, ...wet, ticks: wet.ticks + ticks });
    }
    if (first === null) throw new Error("no monsoon");
    expect(first.areas[0].since).toBeLessThan(wet.ticks / 10);
    const drawn = landOf(first.areas.flatMap((a) => a.cells));
    expect(drawn.size).toBeGreaterThan(5_000);
    let ruled = 0;
    for (let t = 0; t < map.width() * map.height(); t++) {
      if (!isFlooded(map, t, wet.season)) continue;
      ruled++;
      if (!drawn.has(t)) throw new Error(`dry at ${map.x(t)} ${map.y(t)}`);
    }
    // Beyond the rule, only the shores within the cells of the rivers.
    const rivers = riversOf(map);
    const shores = [...drawn].filter((t) => !isFlooded(map, t, wet.season));
    expect(shores.length).toBe(drawn.size - ruled);
    expect(shores.every((t) => rivers.isRiver(rivers.cellOf(t)))).toBe(true);
    // The same again: nothing to say. A rank less: only that one goes.
    expect(p.next({ ...NOTHING, ...wet })).toBeNull();
    const less = {
      ...wet.season,
      flood: [0, 3, 0] as const,
    };
    const second = p.next({
      ...NOTHING,
      ticks: wet.ticks + 250,
      season: less,
    })!;
    expect(second.areas).toEqual(first.areas.slice(0, 3));
  });

  it("covers what a flood closes, from the second it does", () => {
    const map = game.map();
    const e = event(
      WorldEventKind.Flood,
      tileNear(game, 90, 24, () => true),
      60,
    );
    const { areas } = new SeasonPictures(map).next({
      ...NOTHING,
      events: [e],
    })!;
    expect(areas).toHaveLength(1);
    expect(areas[0]).toMatchObject({ what: Laid.Flood, since: 905 });
    const drawn = landOf(areas[0].cells);
    const { x, y } = { x: map.x(e.tile), y: map.y(e.tile) };
    let ruled = 0;
    let missed = 0;
    for (let ty = y - 60; ty <= y + 60; ty++) {
      for (let tx = x - 60; tx <= x + 60; tx++) {
        const t = map.ref(tx, ty);
        if (!inWorldEvent(map, e, t, e.startAt)) continue;
        ruled++;
        if (!drawn.has(t)) missed++;
      }
    }
    expect(ruled).toBeGreaterThan(100);
    // Its very edge may cut a cell in two.
    expect(missed).toBeLessThan(ruled * 0.02);
  });

  it("tells the way a bridge keeps dry from the flood it cuts through", () => {
    const map = game.map();
    const e = event(
      WorldEventKind.Flood,
      tileNear(game, 90, 24, () => true),
      60,
    );
    const wet = () =>
      landOf(p.next({ ...NOTHING, events: [e], kept })!.areas[0].cells);
    const p = new SeasonPictures(map);
    let kept: number[] = [];
    const all = wet();
    const [first] = [...all].filter((t) => inWorldEvent(map, e, t, e.startAt));
    kept = [first];
    map.setCrossings(new Map(), [new Set(kept)]);
    try {
      expect(inWorldEvent(map, e, first, e.startAt)).toBe(false);
      const picture = p.next({ ...NOTHING, events: [e], kept })!;
      expect([...picture.kept]).toEqual([riversOf(map).cellOf(first)]);
      // The water is the same: a flood that comes now finds the bridge too.
      expect(landOf(picture.areas[0].cells)).toEqual(all);
      expect(p.next({ ...NOTHING, events: [e], kept })).toBeNull();
      const late = new SeasonPictures(map);
      const { areas } = late.next({ ...NOTHING, events: [e], kept })!;
      expect(landOf(areas[0].cells)).toEqual(all);
    } finally {
      map.setCrossings(new Map());
    }
  });

  it("empties the rivers a drought empties, and fills them again", () => {
    const map = game.map();
    const e = event(
      WorldEventKind.Drought,
      tileNear(game, 90, 24, () => true),
      80,
    );
    const dry = new Set(waterOf(map, e));
    expect(dry.size).toBeGreaterThan(20);
    const p = new SeasonPictures(map);
    const picture = p.next({
      ...NOTHING,
      events: [e],
      dry,
      dryVersion: 1,
    })!;
    const { areas } = picture;
    // Nor does it rain there while it lasts.
    expect(picture.dry).toMatchObject([{ radius: 80, from: 905, until: 995 }]);
    expect(new Set(areas.flatMap((a) => (a.open ? [] : a.cells)))).toEqual(dry);
    // The land goes along: some of it, never most of it.
    const thirsty = areas.flatMap((a) => (a.open ? a.cells : []));
    expect(thirsty.length).toBeGreaterThan(0);
    expect(thirsty.length).toBeLessThan((Math.PI * 40 * 40) / 4);
    // Stopped before its time (test panel): the rain may come back then.
    const after = p.next({ ...NOTHING, ticks: 9_500, dryVersion: 2 })!;
    expect(after.areas).toEqual([]);
    expect(after.dry).toMatchObject([{ until: 950 }]);
    const later = p.next({ ...NOTHING, ticks: 9_700, dryVersion: 3 })!;
    expect(later.dry).toEqual([]);
  });

  it("sends a storm along the engine's way, and lets it fade", () => {
    const map = game.map();
    const tile = tileNear(game, -60, 18, () => true);
    const e = event(WorldEventKind.Hurricane, tile, 50, {
      to: tileNear(game, -78, 27, () => true),
    });
    const p = new SeasonPictures(map);
    const [storm] = p.next({ ...NOTHING, events: [e] })!.storms;
    expect(storm.kind).toBe("hurricane");
    for (const tick of [9_000, 9_050, 9_300, 9_700, 9_950]) {
      const at = placeOf(storm, tick / 10);
      const centre = eventCentre(map, e, tick);
      expect(Math.abs(at.x - map.x(centre))).toBeLessThanOrEqual(1);
      expect(Math.abs(at.y - map.y(centre))).toBeLessThanOrEqual(1);
    }
    expect(p.next({ ...NOTHING, ticks: 9_960 })!.storms).toHaveLength(1);
    expect(p.next({ ...NOTHING, ticks: 10_100 })!.storms).toHaveLength(0);
  });
});

describe("a forest fire", () => {
  it("lays its smoke over all the ground the engine closes, as long", () => {
    const map = game.map();
    const tile = tileNear(game, 100, 60, (t) => map.isLand(t));
    const e = event(WorldEventKind.ForestFire, tile, 32);
    const p = new SeasonPictures(map);
    const { storms, fires, dry } = p.next({ ...NOTHING, events: [e] })!;
    expect(dry).toHaveLength(1);
    expect(fires).toHaveLength(1);
    expect(storms).toHaveLength(1);
    const [smoke] = storms;
    expect(smoke).toMatchObject({ kind: "smoke", radius: 32, over: 995 });
    expect(smoke).toMatchObject({ announced: 900, strikes: 905 });
    expect(placeOf(smoke, 950)).toEqual({ x: map.x(tile), y: map.y(tile) });
  });

  const fire = { id: 8, x: 300, y: 200, radius: 32, from: 500, until: 560 };
  const size = { width: 400, height: 300 };

  it("fills the ground the engine closes, before it is over", () => {
    const all = spread(
      fire,
      size,
      () => true,
      () => 0.5,
    );
    const disc = Math.PI * 16 * 16;
    expect(all.length).toBeGreaterThan(disc * 0.75);
    expect(all.length).toBeLessThan(disc * 1.1);
    expect(all[0].second).toBeLessThan(499);
    expect(all[all.length - 1].second).toBeLessThan(551);
    for (let i = 1; i < all.length; i++) {
      expect(all[i].second).toBeGreaterThanOrEqual(all[i - 1].second);
    }
    expect(new Set(all.map((e) => e.cell)).size).toBe(all.length);
  });

  it("starts in the woods and runs faster through them", () => {
    const wood = (x: number) => (x > 300 ? 1 : 0);
    const all = spread(fire, size, () => true, wood);
    const early = all.slice(0, all.length / 3);
    const inWood = early.filter((e) => (e.cell % 400) * 2 > 300).length;
    expect(inWood).toBeGreaterThan(early.length * 0.8);
  });

  it("stays on land and on the map", () => {
    const corner = { ...fire, x: 2, y: 2 };
    const all = spread(
      corner,
      size,
      (cx) => cx > 3,
      () => 0,
    );
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((e) => e.cell % 400 > 3)).toBe(true);
  });

  it("never asks a cell's clock to go round before it is swept away", () => {
    // Soil keeps seconds in a byte: 60 s of fire and 120 of ashes fit.
    const soil = new Soil(
      {
        width: 400,
        height: 300,
        frost: new Uint8Array(120_000),
        equator: 150,
      } as ConstructorParameters<typeof Soil>[0],
      () => true,
    );
    soil.lay(Laid.Fire, [5], 497);
    soil.settle(680);
    expect(soil.at(5)).toBe(Laid.Fire);
    soil.lift([5], 680);
    soil.settle(690);
    expect(soil.at(5)).toBe(Laid.None);
  });
});
