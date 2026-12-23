import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  ClosedBy,
  WORLD_EVENTS,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { render } from "lit";
import { describe, expect, test } from "vitest";
import { tell } from "../../../src/client/hud/here/Here";
import { sheetCard, shownLines } from "../../../src/client/hud/here/HereCard";
import type { Sheet } from "../../../src/client/hud/here/Look";
import { effectsOf, eventsAt } from "../../../src/client/hud/here/Weather";
import {
  bareView,
  country,
  fakeGame,
  fakeUnit,
  lookAt,
  W,
  type Fake,
} from "./scene";

const none = () => null;
const me = country("Tunisia");
const italy = country("Italy", 2);
const at = 420 * W + 2700;
const herd = bareView({
  beastAt: () => ({ kind: "deer", does: "eat", n: 3, x: 0, y: 0 }) as never,
});

describe("what the corner card tells", () => {
  const told = (f: Fake, rest = {}, wonder: () => Sheet | null = none) =>
    tell(lookAt(fakeGame({ me, ...f }), 2700, 420, rest), wonder)!;

  test("a ship before everything else, and the ground when there is nothing", () => {
    const ship = fakeUnit(UnitType.Warship, italy, 2701, 420);
    const sea = { land: () => false };
    expect(told({ ...sea, units: [ship] }).subject?.key).toBe("u7");
    expect(told(sea).subject?.key).toBe("sea");
    // From space, only countries.
    expect(tell(lookAt(fakeGame(sea), 9, 9, { scale: 0 }), none)).toBeNull();
  });

  test("a train is under the cursor where it is drawn, not where the game has it", () => {
    const train = fakeUnit(UnitType.Train, italy, 2720, 420);
    const seen = (x: number) =>
      told(
        { units: [train] },
        { view: bareView({ drawnAt: () => ({ x, y: 420.5 }) }) },
      ).subject?.key;
    expect(seen(2700.5)).toBe("u7");
    expect(seen(2740.5)).not.toBe("u7");
  });

  test("an animal on my land; under the country on another's", () => {
    const mine = told({ owner: me }, { view: herd });
    expect(mine.subject?.key).toBe("beast-deer");
    expect(mine.subject?.owner).toBe(me);
    const theirs = told({ owner: italy }, { view: herd });
    expect(theirs.subject).toBeNull();
    expect(theirs.country).toBe(italy);
    expect(theirs.lines[0].text).toBe("here.beast.deer · here.does_beast.eat");
  });

  test("what lies in the water, and what the war did to it", () => {
    const seen = {
      ...{ kind: "reef", name: "sea.reef", state: "bleached" },
      onIce: false,
    };
    const view = bareView({ seaAt: () => seen as never });
    const { subject, lines, more } = told({ land: () => false }, { view });
    expect(subject?.title).toBe("sea.reef");
    expect(lines.map((l) => l.text)).toEqual(["sea.state.bleached"]);
    expect(more.map((l) => l.text)).toContain("here.house.only_looks");
  });

  test("nothing that the ice or a drought hides, and seals only on ice", () => {
    const named = (onIce: boolean, water: Fake) => {
      const thing = { kind: "beast", name: "sea.any", state: null, onIce };
      const view = bareView({ seaAt: () => thing as never });
      return told({ land: () => false, ...water }, { view }).subject?.title;
    };
    expect(named(false, {})).toBe("sea.any");
    expect(named(false, { ice: true })).not.toBe("sea.any");
    expect(named(false, { dry: true })).not.toBe("sea.any");
    expect(named(true, { ice: true })).toBe("sea.any");
    expect(named(true, {})).not.toBe("sea.any");
  });

  test("four lines at once, the rest when the cursor stays", () => {
    const events = [
      WorldEventKind.Drought,
      WorldEventKind.Heatwave,
      WorldEventKind.Epidemic,
      WorldEventKind.Locusts,
      WorldEventKind.Volcano,
    ].map((kind) => ({ kind, tile: at }));
    const all = told({ owner: me, events });
    expect(shownLines(all, false)).toHaveLength(4);
    expect(shownLines(all, true).length).toBeGreaterThan(4);
    expect(shownLines(all, true).length).toBeLessThanOrEqual(8);
    // Under another country's block there is room for two.
    expect(told({ owner: italy, events }).lines).toHaveLength(2);
  });

  test("who gets over a bridge, and what stops them", () => {
    const spain = country("Spain", 3);
    const bridge = fakeUnit(UnitType.MilitaryBridge, italy, 2700, 420, {
      targetTile: () => at + 6,
    });
    const over = (f: Fake = {}, to = spain) => {
      const owners = (x: number) => (x > 2703 ? to : italy);
      const { lines } = told({ units: [bridge], owners, ticks: 100, ...f });
      return lines.map(({ text, left }) => [text, left]);
    };
    const said = (key: string, left?: number | null) => [
      `here.bridge.${key}`,
      left,
    ];
    expect(over()).toContainEqual(said("joins"));
    expect(over({ keptDry: true })).toContainEqual(said("dry"));
    expect(
      over({ closed: ClosedBy.Fire, season: { kind: "fire", until: 400 } }),
    ).toContainEqual(said("shut", 30));
    const peace = country("Portugal", 4);
    const friend = country("Greece", 5);
    Object.assign(italy, {
      peaceUntil: (p: object) => (p === peace ? 1100 : 0),
      isFriendly: (p: object) => p === friend,
    });
    expect(over({}, peace)).toContainEqual(said("barred", 100));
    expect(over({}, friend)).toContainEqual(said("friends"));
    Object.assign(italy, { peaceUntil: () => 0, isFriendly: () => false });
  });

  test("a submarine under water to its own side only", () => {
    const hidden = { targetable: () => false };
    const sub = (owner: typeof me) =>
      told({
        land: () => false,
        units: [fakeUnit(UnitType.Submarine, owner, 2700, 420, hidden)],
      }).subject?.key;
    expect(sub(me)).toBe("u7");
    expect(sub(italy)).toBe("sea");
  });

  test("in a replay, the ship and its hull, not what it is up to", () => {
    const ship = {
      ...fakeUnit(UnitType.Warship, italy, 2700, 420),
      ...{ hasHealth: () => true, health: () => 800 },
      ...{ targetable: undefined, warshipState: undefined },
    } as never;
    const { subject, lines } = told({ replay: true, units: [ship] });
    expect(subject?.meter).toEqual({ share: null, label: "800" });
    expect(lines).toEqual([]);
    expect(told({ replay: true, owner: italy }).country).toBe(italy);
  });
});

describe("the events told at a spot", () => {
  const kinds = (kind: WorldEventKind, f: Fake = {}) =>
    eventsAt(fakeGame({ ...f, events: [{ kind, tile: at }] }), at).length;
  const sea = { land: () => false };

  test("are those that matter there", () => {
    expect(kinds(WorldEventKind.Drought)).toBe(1);
    expect(kinds(WorldEventKind.Drought, sea)).toBe(0);
    expect(kinds(WorldEventKind.Drought, { ...sea, dry: true })).toBe(1);
    expect(kinds(WorldEventKind.Pirates)).toBe(0);
    expect(kinds(WorldEventKind.Pirates, sea)).toBe(1);
    expect(kinds(WorldEventKind.SeaIce, sea)).toBe(0);
    expect(kinds(WorldEventKind.SeaIce, { ...sea, ice: true })).toBe(1);
  });

  test("begin and end when the engine says", () => {
    const f = (ticks: number) =>
      eventsAt(
        fakeGame({
          ticks,
          events: [
            {
              ...{ kind: WorldEventKind.Heatwave, tile: at },
              ...{ startAt: 100, endAt: 200 },
            },
          ],
        }),
        at,
      ).length;
    expect([99, 100, 199, 200].map(f)).toEqual([0, 1, 1, 0]);
  });

  test("ruin a harvest only where something is grown", () => {
    const info = WORLD_EVENTS[WorldEventKind.Drought];
    expect(effectsOf(info, true, true)).toContain("here.does.harvest");
    expect(effectsOf(info, true, false)).not.toContain("here.does.harvest");
    // Ash, and storms, ground the planes of a carrier as well.
    const ash = WORLD_EVENTS[WorldEventKind.Volcano];
    expect(effectsOf(ash, false, false)).toContain("here.does.planes");
  });
});

describe("the card of one thing", () => {
  function card(sheet: Partial<Sheet>, land: typeof me | null = null) {
    const box = document.createElement("div");
    const full = { key: "k", icon: "ship", title: "Ship", owner: null };
    const lines = [{ icon: "sword", text: "Fights", who: italy, left: 75 }];
    render(
      sheetCard(
        { ...full, lines: [], more: [], ...sheet } as Sheet,
        lines as never,
        fakeGame({ me }),
        land,
      ),
      box,
    );
    return box;
  }
  const said = (box: Element) => box.textContent!.replace(/\s+/g, " ").trim();

  test("names its country, and the one whose land it is on", () => {
    const text = said(card({ owner: italy }, me));
    expect(text).toMatch(/^Ship Italy/);
    expect(text).toContain("here.on_land here.your_land");
    expect(card({ owner: italy }, italy).querySelector(".sov-here-land")).toBe(
      null,
    );
  });

  test("says mine is mine, without my name nor my colour twice", () => {
    const box = card({ owner: me });
    expect(said(box)).toContain("unit_info.you");
    expect(said(box)).not.toContain("Tunisia");
    expect(box.querySelector(".sov-unit-owner .sov-unit-swatch")).toBeNull();
  });

  test("puts the time left at the end of its line, and who it speaks of", () => {
    const line = card({}).querySelector(".sov-here-line")!;
    expect(said(line)).toBe("Fights Italy 1:15");
  });
});
