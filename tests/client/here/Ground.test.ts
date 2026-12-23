import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { riversOf } from "@sovnation/engine-lib/game/Rivers";
import { Ground } from "@sovnation/engine-lib/game/Seasons";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { describe, expect, test, vi } from "vitest";
import { groundAt } from "../../../src/client/hud/here/Ground";
import { inlandWater } from "../../../src/client/hud/here/Where";
import { bareView, country, fakeGame, lookAt, W, type Fake } from "./scene";

const at = (f: Fake, rest = {}) =>
  groundAt(lookAt(fakeGame(f), 2700, 420, rest));
const texts = (f: Fake) => at(f).lines.map(({ text }) => text);
const sea = { land: () => false };

describe("the ground under the cursor", () => {
  test("is named by its relief, and a plain has nothing to add", () => {
    expect(at({}).title).toBe("here.land.plain");
    expect(texts({})).toEqual([]);
    expect(at({ terrain: TerrainType.Mountain }).title).toBe(
      "here.land.mountain",
    );
    expect(at({ terrain: TerrainType.Highland }).title).toBe(
      "here.land.highland",
    );
  });

  test("is named by what grows there, its relief beside it", () => {
    const view = bareView({
      natureAt: () =>
        ({
          ...{ kind: "tree", name: "nature.oak", state: null },
          wood: "nature.oaks",
        }) as never,
    });
    const sheet = at({ terrain: TerrainType.Highland }, { view });
    expect(sheet.title).toBe("nature.oaks");
    expect(sheet.kind).toBe("here.land.highland");
    expect(sheet.lines[0].text).toBe("nature.oak");
    // From too far no tree is drawn, and none is told.
    expect(at({}, { view, scale: 1 }).title).toBe("here.land.plain");
  });

  test("a famous place is told by its name alone, on its river too", () => {
    const natureAt = (kind: string) => () =>
      ({ kind, name: "nature.x", wood: null, state: null }) as never;
    const sight = bareView({ natureAt: natureAt("sight") });
    const reeds = bareView({ natureAt: natureAt("bush") });
    const there = at({ terrain: TerrainType.Mountain }, { view: sight });
    expect(there.title).toBe("nature.x");
    expect(there.kind).toBe("here.land.mountain");
    expect(there.where).toBeNull();
    expect(there.lines).toEqual([]);
    const falls = at({ ...sea, dry: true }, { view: sight });
    expect(falls.title).toBe("nature.x");
    expect(falls.kind).toBe("here.sea.dry");
    // Nothing else that grows is told over the water.
    expect(at({ ...sea, dry: true }, { view: reeds }).title).toBe(
      "here.sea.dry",
    );
  });

  test("says what the season does there, and for how long", () => {
    const [snow] = at({ ground: Ground.Snow }).lines;
    expect(snow.text).toBe("here.land.snow");
    expect(snow.left).toBeGreaterThan(60);
    expect(snow.left).toBeLessThan(600);
    expect(texts({ ground: Ground.Mud })).toEqual(["here.land.mud"]);
    const [polar] = at({ ground: Ground.Polar }).lines;
    expect(polar.text).toBe("here.land.polar");
    expect(polar.left ?? null).toBeNull();
  });

  test("tells the way a bridge keeps dry in a flood", () => {
    expect(texts({ keptDry: true })).toEqual(["here.land.kept_dry"]);
  });

  test("tells ice, broken ice and open water apart", () => {
    expect(texts({ ...sea, ground: Ground.Snow, ice: true })).toEqual([
      "here.sea.ice",
    ]);
    expect(texts({ ...sea, ground: Ground.Snow })).toEqual(["here.sea.broken"]);
    expect(texts(sea)).toEqual([]);
  });

  test("explains a river a drought emptied", () => {
    const f: Fake = {
      ...{ ...sea, dry: true, ticks: 100 },
      events: [
        { kind: WorldEventKind.Drought, tile: 420 * W + 2700, endAt: 700 },
      ],
    };
    const sheet = at(f);
    expect(sheet.title).toBe("here.sea.dry");
    expect(sheet.lines.map(({ text, left }) => [text, left])).toEqual([
      ["here.event.dry_river", 60],
      ["here.sea.dry_ways", undefined],
    ]);
    // Next to it, the water that is still there says nothing of it.
    expect(at({ ...f, dry: false }).lines).toEqual([]);
  });

  test("sees a river out of its bed from its banks", () => {
    const game = fakeGame({ land: (x) => x < 2699 || x > 2701 });
    const river = vi.spyOn(riversOf(game as never), "isRiver");
    const rains = vi.fn((tile: number) =>
      game.isLand(tile) ? { kind: "monsoon", since: 0, until: 90_000 } : null,
    );
    Object.assign(game, { seasonEventAt: rains });
    const said = () => groundAt(lookAt(game)).lines.map(({ text }) => text);
    river.mockReturnValue(true);
    expect(said()).toEqual(["here.sea.high"]);
    // A sea does not rise.
    river.mockReturnValue(false);
    expect(said()).toEqual([]);
    river.mockRestore();
  });

  test("tells how slowly my armies go there, and only mine", () => {
    const me = country("Tunisia");
    const more = (owner: typeof me) =>
      at({ me, owner, terrain: TerrainType.Mountain }).more.map((l) => l.text);
    expect(more(me)).toContain("here.land.march");
    expect(more(country("Italy", 2))).not.toContain("here.land.march");
  });
});

describe("inland water", () => {
  const kind = (wet: (x: number, y: number) => boolean) => {
    const game = fakeGame({ land: (x, y) => !wet(x, y) });
    return inlandWater(game, game.ref(1000, 1000));
  };

  test("is a river when it is long and narrow", () => {
    expect(kind((_, y) => y >= 1000 && y < 1003)).toBe("river");
    // One the map cuts short is one too.
    expect(kind((x, y) => y === 1000 && x > 980 && x < 1030)).toBe("river");
  });

  test("is a lake when it is small and round", () => {
    expect(kind((x, y) => Math.hypot(x - 1000, y - 1000) < 8)).toBe("lake");
  });

  test("is not called one or the other when it is large", () => {
    expect(kind((x, y) => Math.hypot(x - 1000, y - 1000) < 60)).toBe("inland");
  });
});
