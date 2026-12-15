import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import {
  ArmyField,
  armyField,
  BANK_BORDER_WEIGHT,
  BANK_REACH,
} from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/**
 * The living army and narrow water, on the world test map at the strait of
 * Gibraltar (two tiles of water): "me" holds Spain's tip. The land across
 * a river or a strait is a neighbour like any other, so that bank is part
 * of the border the army lines, unless the other bank is ours too.
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;
/** My tile on the strait, and the land tile straight across it. */
let north: TileRef;
let south: TileRef;

function run(ticks: number) {
  for (let i = 0; i < ticks; i++) game.executeNextTick();
}

/** Land tiles within `radius` steps over land of `start`. */
function landAround(start: TileRef, radius: number): TileRef[] {
  const seen = new Map<TileRef, number>([[start, 0]]);
  const out: TileRef[] = [start];
  for (let i = 0; i < out.length; i++) {
    const t = out[i];
    const d = seen.get(t)!;
    if (d >= radius) continue;
    for (const n of game.neighbors(t)) {
      if (!game.isLand(n) || seen.has(n)) continue;
      seen.set(n, d + 1);
      out.push(n);
    }
  }
  return out;
}

function massAt(p: Player, cell: number): number {
  const f = field.field(p);
  let s = f.rest.get(cell) ?? 0;
  for (const o of f.orders) s += o.carried.get(cell) ?? 0;
  return s;
}

beforeAll(async () => {
  game = await setup("world", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
  ]);
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  // The strait: land, at most BANK_REACH tiles of water going south, land.
  let found = false;
  outer: for (let x = 895; x < 910; x++) {
    for (let y = 280; y < 292; y++) {
      const t = game.ref(x, y);
      if (!game.isLand(t) || game.isLand(game.ref(x, y + 1))) continue;
      let w = 1;
      while (w <= BANK_REACH && !game.isLand(game.ref(x, y + 1 + w))) w++;
      if (w > BANK_REACH) continue;
      north = t;
      south = game.ref(x, y + 1 + w);
      found = true;
      break outer;
    }
  }
  expect(found).toBe(true);
  // No land way round the strait between the two tips.
  expect(landAround(north, 400).includes(south)).toBe(false);
  for (const t of landAround(north, 40)) me.conquer(t);
  me.setSpawnTile(north);
  me.addTroops(100_000);
  game.addExecution(new ArmyFieldExecution());
  run(20);
  field = armyField(game)!;
});

describe("living army: rivers and straits", () => {
  test("a bank facing land that is not ours is a border, and the army lines it", () => {
    const cell = field.cellOf(north);
    // My land goes on inland behind the tip: its true land border is the
    // wilderness around, cells away from the strait.
    const b = field.borderCells(me);
    expect(b.coast).toContain(cell);
    expect(b.wild).not.toContain(cell);
    expect(b.enemy).not.toContain(cell);
    // Morocco, no one's or a country's, is a neighbour across the water.
    expect(b.bank).toContain(cell);
    for (const t of landAround(south, 12)) enemy.conquer(t);
    enemy.setSpawnTile(south);
    expect(field.borderCells(me).bank).toContain(cell);
    run(1500);
    const total = field.field(me).total();
    expect(total).toBeCloseTo(me.troops(), 0);
    expect(massAt(me, cell)).toBeGreaterThan(total * 0.005);
    // A thin line: nobody walks over the water, so a bank holds fewer
    // troops per tile than the open border (BANK_BORDER_WEIGHT of it).
    const f = field.field(me);
    const after = field.borderCells(me);
    const open = new Set([...after.wild, ...after.enemy]);
    const perTile = (cells: number[]) => {
      let m = 0;
      let land = 0;
      for (const c of cells) {
        m += massAt(me, c);
        land += f.land.get(c) ?? 0;
      }
      return m / Math.max(1, land);
    };
    const banks = after.bank.filter((c) => !open.has(c));
    expect(banks).toContain(cell);
    const ratio = perTile(banks) / perTile([...open]);
    expect(ratio).toBeGreaterThan(BANK_BORDER_WEIGHT * 0.6);
    expect(ratio).toBeLessThan(BANK_BORDER_WEIGHT * 1.4);
  });

  test("open sea is no border: only the banks close to other land count", () => {
    const b = field.borderCells(me);
    expect(b.bank.length).toBeGreaterThan(0);
    expect(b.bank.length).toBeLessThan(b.coast.length);
    for (const c of b.bank) expect(b.coast).toContain(c);
  });

  test("both banks ours: the water inside our land is no border", () => {
    const cell = field.cellOf(north);
    for (const t of landAround(south, 60)) {
      if (game.owner(t) === enemy) enemy.relinquish(t);
      me.conquer(t);
    }
    run(5);
    expect(field.borderCells(me).bank).not.toContain(cell);
  });
});
