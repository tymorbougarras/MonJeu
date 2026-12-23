import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  ArmyField,
  DEFENSE_RADIUS,
  MILITIA_SHARE,
} from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { drawnGame } from "./util/RiverMap";

/**
 * What every tile of every attack asks of the defender's army: how dense it is
 * there, and to take the losses out of the nearest cells. Both are worked out
 * the short way, and must be what a look at all the cells says.
 */
const SIZE = 160;
let game: Game;
let me: Player;
let field: ArmyField;

beforeEach(async () => {
  const info = new PlayerInfo("me", PlayerType.Human, null, "me_id");
  game = await drawnGame(SIZE, SIZE, (x, y) => (x + y) % 40 < 5, [info]);
  me = game.player("me_id");
  game.forEachTile((t) => {
    if (game.isLand(t) && game.x(t) > 20) me.conquer(t);
  });
  field = new ArmyField(game);
  me.setTroops(50_000);
});

const at = (cell: number) => [cell % field.cw, Math.floor(cell / field.cw)];

function around(c0: number, r: number): number[] {
  const [x0, y0] = at(c0);
  const out: number[] = [];
  for (let c = 0; c < field.cw * field.ch; c++) {
    const [x, y] = at(c);
    if (Math.abs(x - x0) <= r && Math.abs(y - y0) <= r) out.push(c);
  }
  return out;
}

/** Mass here and there, at rest and on the march. */
function scatter(random: PseudoRandom): void {
  const f = field.field(me);
  f.rest.clear();
  f.orders = [];
  const cells = [...f.land.keys()];
  if (cells.length === 0) throw new Error("no land");
  for (let i = 0; i < 80; i++) {
    field.setRest(f, random.randElement(cells), random.nextInt(1, 900));
  }
}

test("the density around a tile counts every cell near it", () => {
  const random = new PseudoRandom(11);
  // The field learns its land when first asked.
  field.borderCells(me);
  let marched = 0;
  for (let turn = 0; turn < 40; turn++) {
    // What it finds is kept until the next tick.
    vi.spyOn(game, "ticks").mockReturnValue(turn);
    scatter(random);
    const f = field.field(me);
    const to = game.ref(random.nextInt(24, SIZE), random.nextInt(0, SIZE));
    if (game.isLand(to)) field.orderMove(me, to, 20_000);
    const tile = game.ref(random.nextInt(0, SIZE), random.nextInt(0, SIZE));
    let mass = 0;
    let land = 0;
    for (const c of around(field.cellOf(tile), DEFENSE_RADIUS)) {
      const l = f.land.get(c);
      if (l === undefined) continue;
      land += l;
      mass += f.rest.get(c) ?? 0;
      for (const o of f.orders) mass += o.carried.get(c) ?? 0;
    }
    const militia = (me.troops() / me.numTilesOwned()) * MILITIA_SHARE;
    expect(field.localDensity(me, tile)).toBeCloseTo(
      Math.max(militia, land > 0 ? mass / land : 0),
      6,
    );
    if (f.orders.length > 0) marched++;
  }
  expect(marched).toBeGreaterThan(20);
});

test("losses come out of the nearest cells first", () => {
  const random = new PseudoRandom(5);
  field.borderCells(me);
  for (let turn = 0; turn < 60; turn++) {
    scatter(random);
    const f = field.field(me);
    const before = new Map(f.rest);
    const tile = game.ref(random.nextInt(0, SIZE), random.nextInt(0, SIZE));
    const r = random.nextInt(1, 5);
    const amount = random.nextInt(1, 1500);
    const [x0, y0] = at(field.cellOf(tile));
    const far = (c: number) => (at(c)[0] - x0) ** 2 + (at(c)[1] - y0) ** 2;
    let owed = amount;
    for (const c of around(field.cellOf(tile), r)
      .filter((c) => before.has(c))
      .sort((a, b) => far(a) - far(b) || a - b)) {
      const taken = Math.min(owed, before.get(c)!);
      owed -= taken;
      before.set(c, before.get(c)! - taken);
    }
    expect(field.take(me, tile, amount, r)).toBeCloseTo(amount - owed, 6);
    for (const [c, m] of before) {
      expect(f.rest.get(c) ?? 0).toBeCloseTo(m, 6);
    }
  }
});
