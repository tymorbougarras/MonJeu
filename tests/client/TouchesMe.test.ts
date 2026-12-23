import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  myLandNear,
  myShipNear,
  touchesMe,
  worldEventTouchesMe,
} from "../../src/client/TouchesMe";
import type { GameView } from "../../src/client/view";

const WIDTH = 400;
const HEIGHT = 200;
const at = (x: number, y: number) => y * WIDTH + x;

describe("what touches me", () => {
  let mine: Set<number>;
  let units: { tile: () => number; owner: () => object }[];
  let playing: boolean;
  const me = { smallID: () => 1, units: () => units };
  const game = {
    myPlayer: () => (playing ? me : null),
    ownerID: (t: number) => (mine.has(t) ? 1 : 2),
    x: (t: number) => t % WIDTH,
    y: (t: number) => Math.floor(t / WIDTH),
    ref: at,
    width: () => WIDTH,
    height: () => HEIGHT,
    isValidCoord: (x: number, y: number) =>
      x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT,
    euclideanDistSquared: (a: number, b: number) =>
      ((a % WIDTH) - (b % WIDTH)) ** 2 +
      (Math.floor(a / WIDTH) - Math.floor(b / WIDTH)) ** 2,
    nearbyUnits: (t: number, reach: number, types: UnitType[]) =>
      types.includes(UnitType.Warship)
        ? units
            .filter((u) => game.euclideanDistSquared(u.tile(), t) <= reach ** 2)
            .map((unit) => ({ unit, distSquared: 0 }))
        : [],
  } as unknown as GameView;
  /** A country of mine, `size` tiles across. */
  const land = (x: number, y: number, size: number) => {
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) mine.add(at(x + i, y + j));
  };

  beforeEach(() => {
    mine = new Set();
    units = [];
    playing = true;
  });

  it("finds land of mine within reach, a small country too", () => {
    land(130, 100, 10);
    expect(myLandNear(game, at(100, 100), 36)).toBe(true);
    expect(myLandNear(game, at(100, 100), 20)).toBe(false);
    expect(myLandNear(game, at(135, 105), 0)).toBe(true);
    // Off the edge of the map there is nothing.
    expect(myLandNear(game, at(2, 2), 30)).toBe(false);
  });

  it("finds a ship of mine, not somebody else's", () => {
    units = [{ tile: () => at(120, 100), owner: () => ({}) }];
    expect(myShipNear(game, at(100, 100), 25)).toBe(false);
    units.push({ tile: () => at(120, 100), owner: () => me });
    expect(myShipNear(game, at(100, 100), 25)).toBe(true);
    expect(touchesMe(game, at(100, 100), 25)).toBe(true);
    expect(touchesMe(game, at(100, 100), 15)).toBe(false);
  });

  it("touches nobody who only watches", () => {
    land(100, 100, 5);
    playing = false;
    expect(touchesMe(game, at(100, 100), 10)).toBe(false);
  });

  it("follows a storm that travels to my coast", () => {
    land(200, 50, 8);
    const storm = {
      tile: at(100, 50),
      radius: 15,
      startAt: 0,
      endAt: 100,
      to: undefined as number | undefined,
    };
    expect(worldEventTouchesMe(game, storm)).toBe(false);
    storm.to = at(210, 50);
    expect(worldEventTouchesMe(game, storm)).toBe(true);
    // One that is everywhere.
    expect(worldEventTouchesMe(game, { ...storm, radius: 0 })).toBe(true);
  });
});
