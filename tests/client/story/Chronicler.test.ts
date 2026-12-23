import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  type GameUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { EventBus, type EventConstructor } from "@sovnation/shared/EventBus";
import { countOf, type Moment } from "../../../src/client/story/Chronicle";
import { Chronicler } from "../../../src/client/story/Chronicler";
import {
  BattleNamedEvent,
  BattleRememberedEvent,
  FamousShipLostEvent,
  ShipMarkEvent,
  ShipNamedEvent,
  WonderPaysEvent,
  WonderTakenEvent,
} from "../../../src/client/story/StoryEvents";
import type { GameView } from "../../../src/client/view/GameView";
import {
  makeEmptyGu,
  makeGameView,
  makePlayerUpdate,
  makeUnitUpdate,
} from "../../util/viewStubs";

const W = 4120;
const H = 2060;
const EVENTS: EventConstructor<object>[] = [
  BattleNamedEvent,
  BattleRememberedEvent,
  ShipNamedEvent,
  ShipMarkEvent,
  FamousShipLostEvent,
  WonderTakenEvent,
  WonderPaysEvent,
];

/** A game of the Earth with three countries, told tick by tick. */
class Told {
  readonly game: GameView = makeGameView({
    width: W,
    height: H,
    myClientID: "client-1",
  });
  readonly heard: object[] = [];
  private readonly bus = new EventBus();
  chronicler: Chronicler;
  tick = 0;

  constructor(saved: Uint8Array | null = null) {
    Object.assign(this.game.config(), { numSpawnPhaseTurns: () => 100 });
    // The map of the tests is all sea.
    vi.spyOn(this.game, "isWater").mockReturnValue(false);
    for (const e of EVENTS) this.bus.on(e, (said) => this.heard.push(said));
    this.chronicler = new Chronicler(this.game, this.bus, saved);
    this.next([
      { type: GameUpdateType.SpawnPhaseEnd } as GameUpdate,
      ...[1, 2, 3].map((id) =>
        makePlayerUpdate({
          id: `p${id}`,
          clientID: `client-${id}`,
          smallID: id,
          name: ["", "France", "Germany", "Poland"][id],
          troops: 100_000,
        }),
      ),
    ]);
  }

  next(
    updates: GameUpdate[] = [],
    land: [x: number, y: number, id: number][] = [],
  ) {
    const gu = makeEmptyGu(++this.tick, {
      packedTileUpdates: Uint32Array.from(
        land.flatMap(([x, y, id]) => [y * W + x, id]),
      ),
    });
    for (const u of updates) (gu.updates[u.type] as GameUpdate[]).push(u);
    this.game.update(gu);
    this.chronicler.tell();
  }

  /** The chronicle of now, taken up by another one. */
  resume(): void {
    this.chronicler = new Chronicler(
      this.game,
      this.bus,
      this.chronicler.write(),
    );
  }

  /** Two countries take land from each other near a city, for so long. */
  fight(ticks: number, x: number, y: number, dead: number) {
    for (let i = 0; i < ticks; i++) {
      // A tile of the film's grid every time, now for one, now for the other.
      const owner = 1 + (i % 2);
      const spots: [number, number, number][] = [];
      for (let d = 0; d < 6; d++) {
        for (let e = 0; e < 6; e++) spots.push([x + d, y + e, owner]);
      }
      const { Losses } = GameUpdateType;
      this.next(
        [{ type: Losses, attacker: 1, defender: 2, lost: dead, killed: dead }],
        spots,
      );
    }
  }

  moments<K extends Moment["k"]>(k: K) {
    return this.chronicler
      .finished()
      .moments.filter((m): m is Extract<Moment, { k: K }> => m.k === k);
  }
}

const city = (id: number, ownerID: number, isActive = true) =>
  makeUnitUpdate({
    id,
    ownerID,
    isActive,
    unitType: UnitType.City,
    pos: 500 * W + 2000,
    level: 3,
  });

const ship = (id: number, ownerID: number, type = UnitType.Warship) =>
  makeUnitUpdate({ id, ownerID, unitType: type, pos: 600 * W + 1500 });

const sunk = (id: number, by: number, hunter: number | null): GameUpdate => ({
  type: GameUpdateType.Kill,
  unit: id,
  by,
  with: hunter,
});

describe("Chronicler", () => {
  it("names a great battle after its city, and leaves a stone", () => {
    const t = new Told();
    // Warsaw.
    t.fight(200, 2165, 447, 600);
    const [named] = t.heard as BattleNamedEvent[];
    expect(named).toBeInstanceOf(BattleNamedEvent);
    expect([named.place.key, named.nth, named.mine]).toEqual([
      "Warsaw",
      1,
      true,
    ]);
    expect(t.chronicler.stones()).toEqual([]);
    for (let i = 0; i < 200; i++) t.next();
    expect(t.heard[t.heard.length - 1]).toBeInstanceOf(BattleRememberedEvent);
    const [stone] = t.chronicler.stones();
    expect(stone.place).toBe("Warsaw");
    expect(stone.lostByAttacker).toBeGreaterThan(100_000);
    expect(t.moments("battle")).toHaveLength(1);
  });

  it("tells the past of a place", () => {
    const t = new Told();
    const [x, y] = [2165, 447];
    expect(t.chronicler.past(x, y)).toMatchObject({
      near: { place: { key: "Warsaw" } },
      battles: [],
      first: null,
      since: null,
      taken: 0,
    });
    t.fight(200, x, y, 600);
    const during = t.chronicler.past(x, y);
    expect(during.battles).toHaveLength(1);
    expect(during.battles[0].isOver).toBe(false);
    // The dead of now, not of when it was named.
    const { lostByAttacker } = during.battles[0].battle;
    expect(lostByAttacker).toBeGreaterThan(100_000);
    for (let i = 0; i < 200; i++) t.next();
    const after = t.chronicler.past(x, y);
    expect(after.battles[0].isOver).toBe(true);
    expect(after.first).toBeGreaterThan(0);
    expect(after.taken).toBeGreaterThan(0);
    expect(after.since).toBeGreaterThan(0);
    expect(t.chronicler.past(x + 60, y).battles).toEqual([]);
    t.resume();
    t.next();
    expect(t.chronicler.past(x, y)).toEqual(after);
  });

  it("does not invent the past of a game it did not see", () => {
    const t = new Told();
    // An older save: its chronicle begins at the 5000th tick.
    t.chronicler = new Chronicler(t.game, null);
    t.tick = 5000;
    const [x, y] = [2165, 447];
    const around = (id: number) => {
      const spots: [number, number, number][] = [];
      for (let d = 0; d < 6; d++) {
        for (let e = 0; e < 6; e++) spots.push([x + d, y + e, id]);
      }
      return spots;
    };
    t.next([], around(2));
    t.next();
    const blank = { first: null, taken: null, since: null };
    expect(t.chronicler.past(x + 2, y + 2)).toMatchObject(blank);
    while (t.tick < 5100) t.next([], around(1));
    expect(t.chronicler.past(x + 2, y + 2)).toMatchObject({
      ...blank,
      since: 5050,
    });
  });

  it("goes on after a save as if nothing had happened", () => {
    const run = (stops: number[]) => {
      const t = new Told();
      for (let part = 0; part < 6; part++) {
        t.fight(50, 2165, 447, 600);
        if (stops.includes(part)) t.resume();
      }
      for (let i = 0; i < 200; i++) t.next();
      const { land, ...told } = t.chronicler.finished();
      return { told, now: [...land.now], heard: t.heard.length };
    };
    const whole = run([]);
    expect(whole.told.moments).toHaveLength(1);
    expect(run([0, 2, 5])).toEqual(whole);
  });

  it("counts every city taken, those it forgets as well, through a save", () => {
    const t = new Told();
    t.next([city(7, 2)]);
    for (let i = 0; i < 520; i++) t.next([city(7, 1 + (i % 2))]);
    expect(t.moments("city")).toHaveLength(500);
    expect(countOf(t.chronicler.finished(), "city")).toBe(520);
    t.resume();
    t.next([city(7, 2)]);
    t.next([city(7, 3)]);
    expect(countOf(t.chronicler.finished(), "city")).toBe(521);
  });

  it("tells whom a MIRV fell on and with how many warheads, though the land is burnt", () => {
    const t = new Told();
    const at = (i: number) => (400 + (i % 20) * 12) * W + 2000 + i * 3;
    const around: [number, number, number][] = [];
    for (let y = 380; y < 660; y += 1) {
      for (let x = 1990; x < 2260; x += 1) around.push([x, y, 2]);
    }
    t.next([], around);
    const { MIRVWarhead } = UnitType;
    const warhead = (i: number, of: object = {}) =>
      makeUnitUpdate({
        id: 100 + i,
        ownerID: 1,
        unitType: MIRVWarhead,
        pos: at(i),
        ...of,
      });
    t.next(Array.from({ length: 80 }, (_, i) => warhead(i)));
    for (let i = 0; i < 80; i++) {
      const [x, y] = [at(i) % W, Math.floor(at(i) / W)];
      const burnt: [number, number, number][] = [];
      for (let d = -5; d <= 5; d++) {
        for (let e = -5; e <= 5; e++) burnt.push([x + d, y + e, 0]);
      }
      t.next([warhead(i, { isActive: false, reachedTarget: true })], burnt);
    }
    const [mirv, ...others] = t.moments("bomb");
    expect(others).toEqual([]);
    expect(mirv).toMatchObject({ kind: "mirv", by: 1, on: [2], warheads: 80 });
    expect(mirv.more).toHaveLength(120);
  });

  it("says where time was jumped over", () => {
    const t = new Told();
    t.next();
    const saved = t.chronicler.write();
    const later = new Told();
    later.chronicler = new Chronicler(later.game, null, saved);
    later.tick = 500;
    later.next([], [[2165, 447, 2]]);
    expect(later.moments("gap")).toEqual([{ k: "gap", t: 2, end: 501 }]);
    expect(later.chronicler.chronicle.since).toBe(1);
  });

  it("writes down the cities taken, once each, and none at the start", () => {
    const t = new Told();
    t.next([city(7, 2), city(8, 1)]);
    t.next([city(7, 1)]);
    t.next([city(7, 1)]);
    t.resume();
    t.next([city(7, 1)]);
    t.next([city(7, 3)]);
    t.next([city(7, 3, false)]);
    expect(t.moments("city").map((m) => [m.from, m.to, m.size])).toEqual([
      [2, 1, 3],
      [1, 3, 3],
    ]);
  });

  it("gives a name to the ship that sinks three for the player", () => {
    const t = new Told();
    t.next([ship(10, 1), ...[20, 21, 22, 23].map((id) => ship(id, 2))]);
    t.next([sunk(20, 1, 10)]);
    t.next([sunk(21, 1, 10)]);
    expect(t.heard).toEqual([]);
    expect(t.chronicler.hero(10)?.sunk).toBe(2);
    t.next([sunk(22, 1, 10)]);
    const [named] = t.heard as ShipNamedEvent[];
    expect(named).toBeInstanceOf(ShipNamedEvent);
    expect(named.mine).toBe(true);
    expect(named.ship.name).toBeTruthy();
    t.next([sunk(23, 1, 10)]);
    expect(t.heard[1]).toBeInstanceOf(ShipMarkEvent);
    t.next([sunk(10, 2, null)]);
    const lost = t.heard[2] as FamousShipLostEvent;
    expect(lost).toBeInstanceOf(FamousShipLostEvent);
    expect([lost.mine, lost.byMe]).toEqual([true, false]);
    expect(t.moments("ship")).toHaveLength(5);
    expect(t.chronicler.finished().dead).toEqual([
      [2, 0, 4],
      [1, 0, 1],
    ]);
  });

  it("counts three troop ships for one ship of war", () => {
    const t = new Told();
    const boats = [20, 21, 22, 23, 24, 25, 26, 27, 28];
    t.next([
      ship(10, 1),
      ...boats.map((id) => ship(id, 2, UnitType.TransportShip)),
    ]);
    for (const id of boats.slice(0, 8)) t.next([sunk(id, 1, 10)]);
    expect(t.heard).toEqual([]);
    t.next([sunk(28, 1, 10)]);
    expect(t.heard).toHaveLength(1);
    // Troop ships make no battle at sea.
    expect(t.chronicler.finished().open).toEqual([]);
  });

  it("tells wonders that change hands, not those that stand still", () => {
    const t = new Told();
    const wonder = (before: number, owner: number): GameUpdate => ({
      type: GameUpdateType.Wonder,
      wonder: 4,
      tile: 0,
      owner,
      before,
      since: 0,
      held: false,
    });
    for (let i = 0; i < 20; i++) t.next();
    t.next([wonder(2, 2)]);
    t.next([wonder(2, 1)]);
    t.resume();
    t.next([wonder(1, 1)]);
    t.next([wonder(1, 3)]);
    expect(t.moments("wonder").map((m) => [m.from, m.to])).toEqual([
      [2, 1],
      [1, 3],
    ]);
  });

  it("says a wonder is taken, then that it pays, once each", () => {
    const t = new Told();
    const wonder = (before: number, owner: number, held = false) => ({
      type: GameUpdateType.Wonder as const,
      wonder: 4,
      tile: 7,
      owner,
      before,
      since: 0,
      held,
    });
    t.next([wonder(0, 0)]);
    for (let i = 0; i < 20; i++) t.next();
    t.next([wonder(0, 1)]);
    t.next([wonder(1, 1, true)]);
    expect(t.heard).toEqual([
      new WonderTakenEvent(4, 7, 0, 1),
      new WonderPaysEvent(4, 7, 1),
    ]);
    expect(t.chronicler.wondersOf(1)).toBe(1);
    // A game taken up again says how things stand: no news in that.
    t.resume();
    t.next([wonder(1, 1, true)]);
    expect(t.heard).toHaveLength(2);
    expect(t.chronicler.wonder(4)?.held).toBe(true);
  });

  it("never stops the game", () => {
    const t = new Told();
    const error = vi.spyOn(console, "error").mockReturnValue();
    vi.spyOn(t.game, "recentlyUpdatedTiles").mockImplementation(() => {
      throw new Error("no tiles");
    });
    expect(() => {
      t.next();
      t.next();
    }).not.toThrow();
    expect(error).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("opens a save whose chronicle makes no sense", () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    const good = new Told().chronicler.write();
    for (const bytes of [
      new Uint8Array(0),
      good.slice(0, good.length - 3),
      Uint8Array.of(99, ...good.slice(1)),
    ]) {
      const t = new Told(bytes);
      t.next();
      expect(t.moments("gap")).toEqual([]);
    }
    warn.mockRestore();
  });
});
