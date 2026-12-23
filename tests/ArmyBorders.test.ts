import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ArmyBorders } from "@sovnation/engine/game/ArmyBorders";
import { ArmyField } from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { drawnGame } from "./util/RiverMap";

/**
 * ArmyBorders only reads again the cells where something changed: whatever
 * happens, it must find what a first look at the whole border finds.
 */
const WIDTH = 96;
const HEIGHT = 80;
const SEA = 80;

/** Two rivers, a narrow one and one just too wide to be a border, and a sea. */
const isWater = (x: number, y: number) =>
  (y >= 30 && y < 33) || (x >= 50 && x < 56) || x >= SEA;

let game: Game;
let players: Player[];
let field: ArmyField;

beforeEach(async () => {
  const infos = [0, 1, 2, 3].map(
    (i) => new PlayerInfo(`p${i}`, PlayerType.Human, null, `id${i}`),
  );
  game = await drawnGame(WIDTH, HEIGHT, isWater, infos);
  players = infos.map((info) => game.player(info.id));
  field = new ArmyField(game);
});

function expectAsRead(p: Player): void {
  const fresh = new ArmyBorders(game, field.cw, field.ch);
  expect(field.borderCells(p)).toEqual(fresh.of(p, field.field(p).land));
}

/** A square of land changes hands. */
function seize(p: Player | null, x: number, y: number, size: number): void {
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      if (x + dx >= WIDTH || y + dy >= HEIGHT) continue;
      const t = game.ref(x + dx, y + dy);
      if (!game.isLand(t)) continue;
      if (p !== null) p.conquer(t);
      else if (game.owner(t).isPlayer())
        (game.owner(t) as Player).relinquish(t);
    }
  }
}

test("a border read bit by bit is the border read at once", () => {
  const random = new PseudoRandom(7);
  for (const p of players) {
    seize(p, random.nextInt(0, 70), random.nextInt(0, 60), 20);
  }
  let faced = 0;
  for (let turn = 0; turn < 150; turn++) {
    for (let n = random.nextInt(0, 4); n > 0; n--) {
      const who = random.nextInt(0, 5);
      seize(
        players[who] ?? null,
        random.nextInt(0, SEA),
        random.nextInt(0, HEIGHT),
        random.nextInt(1, who === 4 ? 6 : 12),
      );
    }
    // Not everyone looks every time.
    const p = players[random.nextInt(0, 4)];
    expectAsRead(p);
    const b = field.borderCells(p);
    if (b.bank.length > 0 && b.enemy.length > 0) faced++;
  }
  expect(faced).toBeGreaterThan(20);
});

test("a border nobody touched is not even sorted out again", () => {
  seize(players[0], 10, 10, 12);
  seize(players[1], 22, 10, 12);
  const before = field.borderCells(players[0]);
  seize(players[2], 60, 60, 10);
  expect(field.borderCells(players[0])).toBe(before);
  seize(players[2], 22, 10, 2);
  // Still an enemy: the same border.
  expect(field.borderCells(players[0])).toBe(before);
  seize(null, 22, 10, 12);
  const after = field.borderCells(players[0]);
  expect(after.enemy).toEqual([]);
  expect(after.wild.length).toBeGreaterThan(0);
});

test("a friend, a crossing and new water change it too", () => {
  const [me, other] = players;
  // Face to face over the wide river.
  seize(me, 40, 40, 10);
  seize(other, 56, 40, 10);
  expect(field.borderCells(me).enemy).toEqual([]);

  const link = new Map<TileRef, TileRef[]>([
    [game.ref(49, 44), [game.ref(56, 44)]],
    [game.ref(56, 44), [game.ref(49, 44)]],
  ]);
  game.map().setCrossings(link);
  expect(field.borderCells(me).enemy.length).toBe(1);
  expectAsRead(me);
  expectAsRead(other);

  // Its far end changes hands, away from any of my own cells.
  seize(null, 56, 44, 1);
  expect(field.borderCells(me).enemy).toEqual([]);
  expect(field.borderCells(me).wild.length).toBeGreaterThan(0);
  expectAsRead(me);
  seize(other, 56, 44, 1);

  const request = me.createAllianceRequest(other);
  request!.accept();
  expect(field.borderCells(me).enemy).toEqual([]);
  expect(field.borderCells(me).ally.length).toBe(1);
  expectAsRead(me);

  game.map().setCrossings(new Map());
  expect(field.borderCells(me).ally).toEqual([]);
  expectAsRead(me);
});
