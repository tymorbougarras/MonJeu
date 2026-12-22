import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type IceBrokenUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import { beforeEach, describe, expect, it } from "vitest";
import { WebGLFrameBuilder } from "../src/client/WebGLFrameBuilder";

/** Which calls the map gets for what the engine says of the ice. */
class Sea {
  readonly calls: string[] = [];
  private readonly builder: { syncBrokenIce(gameView: unknown): void };
  private readonly cells = new Set<number>();
  private version = 0;
  private updates: IceBrokenUpdate[] = [];

  constructor() {
    const view = {
      breakIce: (cells: Uint32Array, tile: number, by: UnitType) =>
        this.calls.push(`${by} at ${tile}: ${[...cells]}`),
      setBrokenIce: (cells: ReadonlySet<number>) =>
        this.calls.push(`all: ${[...cells]}`),
    };
    this.builder = new WebGLFrameBuilder(view as never) as never;
  }

  breaks(by: UnitType | null, tile: number, ...cells: number[]): void {
    for (const c of cells) this.cells.add(c);
    this.version++;
    this.updates.push({
      type: GameUpdateType.IceBroken,
      cells: Uint32Array.from(cells),
      tile,
      by,
    });
  }

  thaws(...cells: number[]): void {
    for (const c of cells) this.cells.delete(c);
    this.version += cells.length;
  }

  tick(): string[] {
    this.calls.length = 0;
    this.builder.syncBrokenIce({
      seaIce: { version: () => this.version, brokenCells: () => this.cells },
      updatesSinceLastTick: () => ({
        [GameUpdateType.IceBroken]: this.updates,
      }),
    });
    this.updates = [];
    return [...this.calls];
  }
}

describe("the broken ice on its way to the map", () => {
  let sea: Sea;
  beforeEach(() => {
    sea = new Sea();
  });

  it("sends nothing as long as nothing changes", () => {
    expect(sea.tick()).toEqual([]);
    sea.breaks(UnitType.Warship, 7, 3);
    expect(sea.tick()).toHaveLength(1);
    expect(sea.tick()).toEqual([]);
  });

  it("sends only what each bomb or ship broke", () => {
    sea.breaks(UnitType.AtomBomb, 40, 1, 2);
    sea.breaks(UnitType.AircraftCarrier, 50, 5);
    expect(sea.tick()).toEqual([
      "Atom Bomb at 40: 1,2",
      "Aircraft Carrier at 50: 5",
    ]);
  });

  it("starts over when some of it has thawed", () => {
    sea.breaks(UnitType.AtomBomb, 40, 1, 2);
    sea.tick();
    sea.thaws(1);
    expect(sea.tick()).toEqual(["all: 2"]);
  });

  it("shows a game that resumes as it is, without its explosions", () => {
    sea.breaks(null, 0, 8, 9);
    expect(sea.tick()).toEqual(["all: 8,9"]);
  });
});
