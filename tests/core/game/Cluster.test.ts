import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { Cluster, TrainStation } from "@sovnation/engine/game/TrainStation";

const createStation = (id: number = 1): TrainStation => {
  const station = new TrainStation(
    { ticks: () => 0 } as any,
    {
      type: () => UnitType.City,
      owner: () => ({ canTrade: () => true }),
    } as any,
  );
  station.id = id;
  return station;
};

describe("Cluster tests", () => {
  let cluster: Cluster;
  let stationA: TrainStation;
  let stationB: TrainStation;
  let stationC: TrainStation;

  beforeEach(() => {
    cluster = new Cluster();
    stationA = createStation(1);
    stationB = createStation(2);
    stationC = createStation(3);
  });

  test("addStation adds station and sets cluster bidirectionally", () => {
    cluster.addStation(stationA);
    expect(cluster.has(stationA)).toBe(true);
    expect(stationA.getCluster()).toBe(cluster);
  });

  test("duplicate addStation is idempotent and preserves trade destination", () => {
    cluster.addStation(stationA);
    cluster.addStation(stationA);
    expect(cluster.has(stationA)).toBe(true);
    expect(stationA.getCluster()).toBe(cluster);
    expect(
      cluster.hasAnyTradeDestination({ canTrade: () => true } as any),
    ).toBe(true);
  });

  test("removeStation removes station from cluster", () => {
    cluster.addStation(stationA);
    cluster.removeStation(stationA);
    expect(cluster.has(stationA)).toBe(false);
  });

  test("addStations adds multiple stations and sets cluster", () => {
    cluster.addStations(new Set([stationA, stationB]));
    expect(cluster.has(stationA)).toBe(true);
    expect(cluster.has(stationB)).toBe(true);
    expect(stationA.getCluster()).toBe(cluster);
    expect(stationB.getCluster()).toBe(cluster);
  });

  test("merge combines stations from another cluster and migrates clusters", () => {
    const otherCluster = new Cluster();
    otherCluster.addStation(stationB);
    otherCluster.addStation(stationC);
    cluster.addStation(stationA);
    cluster.merge(otherCluster);
    expect(cluster.has(stationA)).toBe(true);
    expect(cluster.has(stationB)).toBe(true);
    expect(cluster.has(stationC)).toBe(true);
    expect(stationB.getCluster()).toBe(cluster);
  });

  test("has returns false for non-member stations", () => {
    expect(cluster.has(stationA)).toBe(false);
  });

  test("knows of a trade destination as soon as there is one, and no longer", () => {
    // Who trades with whom, and which stations are there, change all the time.
    let seed = 7;
    const dice = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const closed = new Set<number>();
    const stations = Array.from({ length: 6 }, (_, id) => {
      const station = createStation(id);
      const owner = { canTrade: () => !closed.has(id) };
      station.unit = { ...station.unit, owner: () => owner } as any;
      return station;
    });
    const player = {} as any;
    const there = new Set<TrainStation>();
    const answers = [0, 0];
    for (let i = 0; i < 500; i++) {
      const id = dice(6);
      if (dice(2) === 0) {
        if (!closed.delete(id)) closed.add(id);
      } else if (there.delete(stations[id])) {
        cluster.removeStation(stations[id]);
      } else {
        there.add(stations[id]);
        cluster.addStation(stations[id]);
      }
      const any = [...there].some((s) => s.tradeAvailable(player));
      answers[any ? 1 : 0]++;
      expect(cluster.hasAnyTradeDestination(player)).toBe(any);
    }
    expect(Math.min(...answers)).toBeGreaterThan(50);
  });
});
