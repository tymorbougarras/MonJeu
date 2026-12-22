import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import * as Rivers from "@sovnation/engine-lib/game/Rivers";
import {
  WorldEventKind,
  WorldEventPhase,
} from "@sovnation/engine-lib/game/WorldEvents";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheatDesk } from "../../../src/client/cheats/CheatDesk";
import {
  type CheatTool,
  CheatTools,
} from "../../../src/client/cheats/CheatTools";
import { BuildBarChangedEvent } from "../../../src/client/hud/BuildCategories";
import { MouseMoveEvent } from "../../../src/client/InputHandler";
import { makeUnitUpdate } from "../../util/viewStubs";
import { COAST, makePlace, type Place } from "./cheatPlace";

let place: Place;
let desk: CheatDesk;
let tools: CheatTools;
let map: HTMLElement;

beforeEach(() => {
  place = makePlace();
  desk = new CheatDesk(place);
  tools = new CheatTools(desk);
  map = document.createElement("div");
  map.id = "game-input-overlay";
  document.body.append(map);
  document.elementFromPoint = () => map;
});
afterEach(() => {
  tools.dispose();
  desk.dispose();
});

const click = (x: number, y: number) => place.ui.mapTool!.click(x, y);
const at = (x: number, y: number) => desk.game.ref(x, y);
const last = () => place.sent.slice(-1)[0];
const tag = () => document.querySelector<HTMLElement>(".sov-cheat-tag");

/** jsdom has no PointerEvent of its own everywhere. */
function pointer(type: string, x: number, y: number): MouseEvent {
  const e = new MouseEvent(type, {
    clientX: x,
    clientY: y,
    button: 0,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(e, "pointerId", { value: 1 });
  map.dispatchEvent(e);
  return e;
}

describe("a tool in hand", () => {
  it("takes the map's clicks until it is put down", () => {
    expect(place.ui.mapTool ?? null).toBeNull();
    tools.arm({ kind: "event", event: WorldEventKind.Earthquake });
    expect(place.ui.mapTool).not.toBeNull();
    place.ui.mapTool!.drop();
    expect(tools.current).toBeNull();
    expect(place.ui.mapTool).toBeNull();
    expect(document.body.classList.contains("sov-cheat-aim")).toBe(false);
  });

  it("puts the game's own down, and gives way to it", () => {
    place.ui.ghostStructure = UnitType.City;
    tools.arm({ kind: "revive" });
    expect(place.ui.ghostStructure).toBeNull();
    place.ui.ghostStructure = UnitType.Port;
    place.eventBus.emit(new BuildBarChangedEvent());
    expect(tools.current).toBeNull();
  });

  it("does nothing outside the map", () => {
    tools.arm({ kind: "paint", player: "me", radius: 3, whole: true });
    click(-5, 10);
    expect(place.sent).toEqual([]);
  });
});

describe("setting something down", () => {
  const warships: CheatTool = {
    kind: "place",
    player: "france",
    unit: UnitType.Warship,
    level: 1,
    count: 4,
  };

  it("orders it for the country chosen, where the click was", () => {
    tools.arm(warships);
    click(50, 20);
    expect(last()).toEqual({
      do: "place",
      player: "france",
      unit: UnitType.Warship,
      tile: at(50, 20),
      level: 1,
      count: 4,
    });
    // It stays in hand for the next one.
    expect(tools.current).toEqual(warships);
  });

  it("says beforehand where it can't be", () => {
    tools.arm(warships);
    place.eventBus.emit(new MouseMoveEvent(5, 5));
    desk.tick();
    expect(tag()!.dataset.kind).toBe("bad");
    // The coast is close enough: the engine takes the nearest water.
    place.eventBus.emit(new MouseMoveEvent(COAST - 4, 5));
    desk.tick();
    expect(tag()!.dataset.kind).toBe("good");
    expect(tag()!.textContent).toContain("France");
  });

  it("shows the bridge a click would set down, or that there is none", () => {
    const bridge = { ...warships, unit: UnitType.MilitaryBridge, count: 1 };
    tools.arm({ ...bridge, player: "me" });
    // A bay of six tiles between the two countries: free water on x 22..27.
    const terrain = desk.game;
    vi.spyOn(terrain, "isWater").mockImplementation((t) => {
      const x = terrain.x(t);
      return (x >= 22 && x < 28) || x >= COAST;
    });
    vi.spyOn(terrain, "isLand").mockImplementation((t) => !terrain.isWater(t));
    vi.spyOn(terrain, "isShore").mockImplementation((t) =>
      [21, 28, COAST - 1].includes(terrain.x(t)),
    );
    const zones = vi.mocked(place.view.setZones);
    place.eventBus.emit(new MouseMoveEvent(18, 30));
    desk.tick();
    expect(tag()!.dataset.kind).toBe("good");
    const circles = zones.mock.lastCall![1][0].circles;
    expect(circles[0].x).toBe(21);
    expect(circles[circles.length - 1].x).toBe(28);
    place.eventBus.emit(new MouseMoveEvent(COAST + 10, 30));
    desk.tick();
    expect(tag()!.dataset.kind).toBe("bad");
    vi.restoreAllMocks();
  });

  it("never writes under the panel", () => {
    const { classList, style } = document.body;
    const left = () => Number(/\((-?\d+)px/.exec(tag()!.style.transform)![1]);
    vi.stubGlobal("innerWidth", 400);
    style.setProperty("--sov-cheats-w", "250px");
    tools.arm(warships);
    place.eventBus.emit(new MouseMoveEvent(50, 20));
    desk.tick();
    vi.spyOn(tag()!, "offsetWidth", "get").mockReturnValue(100);
    place.eventBus.emit(new MouseMoveEvent(50, 20));
    expect(left()).toBe(72);
    classList.add("sov-cheats-docked");
    place.eventBus.emit(new MouseMoveEvent(50, 20));
    expect(left()).toBe(-68);
    classList.remove("sov-cheats-docked");
    style.removeProperty("--sov-cheats-w");
    vi.unstubAllGlobals();
  });
});

describe("the brush", () => {
  const brush: CheatTool = {
    kind: "paint",
    player: "france",
    radius: 3,
    whole: false,
  };

  it("paints all along the stroke, and the map does not move", () => {
    tools.arm(brush);
    vi.spyOn(performance, "now").mockReturnValue(1e6);
    const down = pointer("pointerdown", 5, 10);
    expect(down.defaultPrevented).toBe(true);
    vi.mocked(performance.now).mockReturnValue(1e6 + 200);
    pointer("pointermove", 20, 10);
    pointer("pointerup", 20, 10);
    const tiles = place.sent.map((o) => (o.do === "paint" ? o.tile : -1));
    expect(tiles[0]).toBe(at(5, 10));
    expect(tiles.slice(-1)[0]).toBe(at(20, 10));
    // No gap wider than the brush.
    tiles.slice(1).forEach((t, i) => {
      expect(desk.game.x(t) - desk.game.x(tiles[i])).toBeLessThanOrEqual(3);
    });
    vi.restoreAllMocks();
  });

  it("leaves a press alone once it is put down", () => {
    tools.arm(brush);
    tools.drop();
    expect(pointer("pointerdown", 5, 10).defaultPrevented).toBe(false);
    expect(place.sent).toEqual([]);
  });

  it("gives a whole country away in one click", () => {
    tools.arm({ ...brush, whole: true });
    click(5, 10);
    expect(last()).toEqual({
      do: "paint",
      player: "france",
      tile: at(5, 10),
      radius: 3,
      whole: true,
    });
  });
});

describe("changing what is there", () => {
  it("acts on what stands nearest the click", () => {
    tools.arm({ kind: "edit", edit: "destroy", player: null });
    click(12, 13);
    expect(last()).toEqual({ do: "edit", unit: 1, edit: "destroy" });
  });

  it("gives it to another country", () => {
    tools.arm({ kind: "edit", edit: "own", player: "japan" });
    click(50, 11);
    expect(last()).toEqual({
      do: "edit",
      unit: 2,
      edit: "own",
      player: "japan",
    });
  });

  it("goes down first from the globe, where one building can't be told", () => {
    vi.mocked(place.camera.onGlobe).mockReturnValue(true);
    tools.arm({ kind: "edit", edit: "destroy", player: null });
    click(10, 12);
    expect(place.camera.diveOnClick).toHaveBeenCalledWith(10, 12);
    expect(place.sent).toEqual([]);
    // Still in hand for when it gets there.
    vi.mocked(place.camera.onGlobe).mockReturnValue(false);
    click(10, 12);
    expect(last()).toEqual({ do: "edit", unit: 1, edit: "destroy" });
  });

  it("only picks it up when inspecting", () => {
    tools.arm({ kind: "edit", edit: "inspect", player: null });
    click(10, 12);
    expect(place.sent).toEqual([]);
    expect(tools.picked()!.id()).toBe(1);
    tools.letGo();
    expect(tools.picked()).toBeNull();
  });

  it("reaches what is switched off or still being built", () => {
    place.next((gu) => {
      gu.updates[GameUpdateType.Unit] = [
        makeUnitUpdate({
          id: 1,
          ownerID: 1,
          pos: at(10, 12),
          unitType: UnitType.MissileSilo,
          conversion: { start: 0, end: 500, emp: true },
        }),
        makeUnitUpdate({
          id: 7,
          ownerID: 1,
          pos: at(20, 40),
          unitType: UnitType.City,
          underConstruction: true,
        }),
      ];
    });
    tools.arm({ kind: "edit", edit: "switch_on", player: null });
    click(10, 12);
    expect(last()).toEqual({ do: "edit", unit: 1, edit: "switch_on" });
    click(20, 40);
    expect(last()).toEqual({ do: "edit", unit: 7, edit: "switch_on" });
  });

  it("says so where there is nothing", () => {
    tools.arm({ kind: "edit", edit: "destroy", player: null });
    click(30, 55);
    expect(place.sent).toEqual([]);
    expect(desk.note!.tone).toBe("bad");
  });
});

describe("telling a nation where to strike", () => {
  const order: CheatTool = {
    kind: "attack",
    player: "france",
    attack: "attack",
    share: 0.5,
    count: 1,
  };

  it("sends the order, the truce lifted first", () => {
    tools.arm(order);
    click(5, 10);
    expect(place.sent.map((o) => o.do)).toEqual(["rules", "attack"]);
    expect(last()).toEqual({
      do: "attack",
      player: "france",
      attack: "attack",
      tile: at(5, 10),
      share: 0.5,
      count: 1,
    });
  });

  it("shows that it can't be at home", () => {
    tools.arm(order);
    place.eventBus.emit(new MouseMoveEvent(30, 10));
    desk.tick();
    expect(tag()!.dataset.kind).toBe("bad");
  });
});

describe("ordering an influence", () => {
  const embargo: CheatTool = {
    ...{ kind: "influence", player: "me", influence: "embargo", gold: 5e6 },
  };

  it("is on whoever holds the land clicked, without a war", () => {
    tools.arm(embargo);
    place.eventBus.emit(new MouseMoveEvent(30, 10));
    desk.tick();
    expect(tag()!.dataset.kind).toBe("good");
    click(30, 10);
    expect(place.sent).toEqual([
      { do: "influence", player: "me", kind: "embargo", tile: at(30, 10) },
    ]);
  });

  it("is a nation's too, and a bounty says how much", () => {
    tools.arm({ ...embargo, player: "france", influence: "bounty" });
    place.eventBus.emit(new MouseMoveEvent(5, 10));
    desk.tick();
    expect(tag()!.textContent).toContain("5.00M");
    click(5, 10);
    expect(last()).toEqual({
      ...{ do: "influence", player: "france", kind: "bounty" },
      ...{ tile: at(5, 10), gold: 5e6 },
    });
  });

  it("says where it can't be: at home, or far out at sea", () => {
    tools.arm(embargo);
    for (const x of [5, 58]) {
      place.eventBus.emit(new MouseMoveEvent(x, 10));
      desk.tick();
      expect(tag()!.dataset.kind).toBe("bad");
    }
    // Just off a coast, it is about the country there.
    place.eventBus.emit(new MouseMoveEvent(44, 10));
    desk.tick();
    expect(tag()!.dataset.kind).toBe("good");
  });
});

describe("launching an event", () => {
  const said = (kind: WorldEventKind, x: number) => {
    tools.arm({ kind: "event", event: kind });
    place.eventBus.emit(new MouseMoveEvent(x, 10));
    desk.tick();
    return tag()!;
  };

  it("says beforehand what the water there will do", () => {
    const { Drought, Flood, SeaIce, ForestFire } = WorldEventKind;
    const seasons = vi.spyOn(desk.game.config(), "seasons");
    seasons.mockReturnValue(true);
    // No river on this map.
    expect(said(Drought, 20).textContent).toContain("no_river_dry");
    expect(said(Flood, 20).textContent).toContain("no_river_flood");
    for (const kind of [Drought, Flood]) {
      expect(said(kind, 20).dataset.kind).toBe("good");
    }
    expect(said(ForestFire, 20).textContent).not.toContain("river");
    expect(said(ForestFire, 50).dataset.kind).toBe("bad");
    expect(said(SeaIce, 50).textContent).not.toContain("no_seasons");
    seasons.mockReturnValue(false);
    expect(said(SeaIce, 50).textContent).toContain("no_seasons");
    expect(said(Drought, 20).textContent).toContain("no_seasons");
    expect(said(ForestFire, 20).textContent).not.toContain("no_seasons");
    vi.restoreAllMocks();
  });

  it("says when the same one is still on", () => {
    place.next((gu) => {
      gu.updates[GameUpdateType.WorldEvent] = [
        {
          ...{ type: GameUpdateType.WorldEvent, id: 1, region: 0, radius: 9 },
          ...{ kind: WorldEventKind.ForestFire, phase: WorldEventPhase.Strike },
          ...{ tile: 5, startAt: 1, endAt: 900 },
        },
      ];
    });
    expect(said(WorldEventKind.ForestFire, 20).textContent).toContain(
      "refusal.running",
    );
    expect(said(WorldEventKind.Earthquake, 20).dataset.kind).toBe("good");
  });

  it("tells a river when there is one", () => {
    vi.spyOn(desk.game.config(), "seasons").mockReturnValue(true);
    vi.spyOn(Rivers, "riversOf").mockReturnValue({
      ...{ width: 30, height: 20 },
      isRiver: (cell: number) => cell % 30 === 10,
      rank: (cell: number) => (cell % 30 === 10 ? 1 : 0),
    } as unknown as ReturnType<typeof Rivers.riversOf>);
    expect(said(WorldEventKind.Drought, 20).textContent).not.toContain("river");
    expect(said(WorldEventKind.Flood, 20).textContent).not.toContain("river");
    vi.restoreAllMocks();
  });
});

it("picks the country clicked, once", () => {
  const taken: string[] = [];
  tools.arm({ kind: "pick", take: (p) => taken.push(p.id()) });
  click(50, 10); // The sea is nobody's.
  expect(tools.current).not.toBeNull();
  click(30, 10);
  expect(taken).toEqual(["france"]);
  expect(tools.current).toBeNull();
});
