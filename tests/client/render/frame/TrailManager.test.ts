/**
 * TrailManager stamps a unit's path into the per-tile "last owner" texture.
 *
 * Missiles are drawn about a tick and a half behind the tile the game has them
 * on (TickClock), so their trail stops where they were two ticks ago: it would
 * show ahead of their nose otherwise. Every other unit stamps up to `pos`.
 */

import { describe, expect, it } from "vitest";
import {
  NUKE_TRAIL_BIT,
  TrailManager,
} from "../../../../src/client/render/frame/TrailManager";
import type { UnitState } from "../../../../src/client/render/types";
import {
  UT_ATOM_BOMB,
  UT_TRADE_SHIP,
} from "../../../../src/client/render/types";

const MAP_W = 50;
const MAP_H = 50;

function unit(overrides: Partial<UnitState> = {}): UnitState {
  return {
    id: 1,
    unitType: UT_ATOM_BOMB,
    ownerID: 7,
    lastOwnerID: null,
    pos: 0,
    lastPos: 0,
    isActive: true,
    reachedTarget: false,
    retreating: false,
    targetable: true,
    waitTicks: 0,
    markedForDeletion: false,
    health: null,
    underConstruction: false,
    targetUnitId: null,
    targetTile: null,
    troops: 0,
    missileTimerQueue: [],
    level: 1,
    veterancy: 0,
    hasTrainStation: false,
    trainType: null,
    loaded: null,
    constructionStartTick: null,
    samUpgradeStartTick: null,
    samUpgradeStartRange: null,
    samUpgradeTargetLevel: null,
    samUpgradeDuration: null,
    ...overrides,
  };
}

function units(...us: UnitState[]): Map<number, UnitState> {
  return new Map(us.map((u) => [u.id, u]));
}

const ref = (x: number, y: number) => y * MAP_W + x;

describe("TrailManager", () => {
  it("keeps a missile's trail behind its tail", () => {
    const tm = new TrailManager(MAP_W, MAP_H);
    const trail = tm.getTrailState();

    // A nuke's texel carries the owner smallID plus the nuke bit (bit 12).
    const nukeTexel = 7 | NUKE_TRAIL_BIT;

    // First sighting: lastPos === pos at spawn.
    tm.update(units(unit({ pos: ref(2, 2), lastPos: ref(2, 2) })), [1]);
    expect(trail[ref(2, 2)]).toBe(nukeTexel);

    const at = (x: number) =>
      units(unit({ pos: ref(x, 2), lastPos: ref(x - 5, 2) }));
    tm.update(at(7), [1]);
    tm.update(at(12), [1]);
    expect(trail[ref(2, 2)]).toBe(nukeTexel);
    expect(trail[ref(3, 2)]).toBe(0);
    tm.update(at(17), [1]);
    expect(trail[ref(7, 2)]).toBe(nukeTexel);
    expect(trail[ref(8, 2)]).toBe(0);
  });

  it("stamps a non-smoothed unit's trail up to pos", () => {
    const tm = new TrailManager(MAP_W, MAP_H);
    const trail = tm.getTrailState();

    tm.update(
      units(
        unit({ unitType: UT_TRADE_SHIP, pos: ref(2, 2), lastPos: ref(2, 2) }),
      ),
      [1],
    );
    tm.update(
      units(
        unit({ unitType: UT_TRADE_SHIP, pos: ref(4, 2), lastPos: ref(3, 2) }),
      ),
      [1],
    );

    // Trade ships are not interpolated, so the trail reaches the current pos.
    expect(trail[ref(4, 2)]).toBe(7);
  });

  it("clears a unit's trail when it disappears", () => {
    const tm = new TrailManager(MAP_W, MAP_H);
    const trail = tm.getTrailState();

    const nukeTexel = 7 | NUKE_TRAIL_BIT;
    tm.update(units(unit({ pos: ref(5, 5), lastPos: ref(5, 5) })), [1]);
    tm.update(units(unit({ pos: ref(6, 5), lastPos: ref(5, 5) })), [1]);
    tm.update(units(unit({ pos: ref(7, 5), lastPos: ref(6, 5) })), [1]);
    tm.update(units(unit({ pos: ref(8, 5), lastPos: ref(7, 5) })), [1]);
    expect(trail[ref(5, 5)]).toBe(nukeTexel);
    expect(trail[ref(6, 5)]).toBe(nukeTexel);

    // Unit gone from the map → its tiles are cleared.
    tm.update(new Map(), []);
    expect(trail[ref(5, 5)]).toBe(0);
    expect(trail[ref(6, 5)]).toBe(0);
  });
});
