import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { calculateBoundingBox } from "@sovnation/engine-lib/Util";
import { borderWith, contactsOf } from "@sovnation/engine/game/Contacts";
import { Game, Player } from "@sovnation/engine/game/Game";
import { drawnGame } from "./util/RiverMap";

/** Where a country touches other land: read in one go, kept while it holds. */
const WIDTH = 64;
const HEIGHT = 48;

let game: Game;
let players: Player[];

beforeEach(async () => {
  const infos = [0, 1, 2].map(
    (i) => new PlayerInfo(`p${i}`, PlayerType.Human, null, `id${i}`),
  );
  game = await drawnGame(
    WIDTH,
    HEIGHT,
    (x, y) => (x >= 30 && x < 33) || y >= 44,
    infos,
  );
  players = infos.map((info) => game.player(info.id));
});

function seize(p: Player, x: number, y: number, size: number): void {
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      if (x + dx >= WIDTH || y + dy >= HEIGHT) continue;
      const t = game.ref(x + dx, y + dy);
      if (game.isLand(t)) p.conquer(t);
    }
  }
}

/** The same, asked of the map tile by tile. */
function askedOneByOne(p: Player): [TileRef, TileRef][] {
  const out: [TileRef, TileRef][] = [];
  for (const t of p.borderTiles()) {
    for (const n of [...game.neighbors(t), ...game.map().frontsAcross(t)]) {
      if (!game.isLand(n) || game.isImpassable(n)) continue;
      if (game.ownerID(n) !== p.smallID()) out.push([t, n]);
    }
  }
  return out;
}

function read(p: Player): [TileRef, TileRef][] {
  const { count, ours, theirs } = contactsOf(game, p);
  return Array.from({ length: count }, (_, i) => [ours[i], theirs[i]]);
}

test("the contacts are those of each border tile, in order", () => {
  const random = new PseudoRandom(3);
  let some = 0;
  for (let turn = 0; turn < 60; turn++) {
    seize(
      players[random.nextInt(0, 3)],
      random.nextInt(0, WIDTH),
      random.nextInt(0, HEIGHT),
      random.nextInt(1, 14),
    );
    for (const p of players) {
      const expected = askedOneByOne(p);
      expect(read(p)).toEqual(expected);
      if (expected.length > 50) some++;
      if (p.borderTiles().size === 0) continue;
      expect(calculateBoundingBox(game, p.borderTiles())).toEqual(
        calculateBoundingBox(game, new Set(p.borderTiles())),
      );
    }
  }
  expect(some).toBeGreaterThan(50);
});

test("a bridge and an answer already given", () => {
  const [me, other] = players;
  seize(me, 10, 10, 20);
  seize(other, 33, 10, 20);
  const before = read(me);
  expect(before.some(([, far]) => game.ownerID(far) !== 0)).toBe(false);
  const here = game.ref(29, 20);
  const there = game.ref(33, 20);
  game.map().setCrossings(
    new Map([
      [here, [there]],
      [there, [here]],
    ]),
  );
  expect(read(me)).toContainEqual([here, there]);
  expect(read(me)).toEqual(askedOneByOne(me));
  expect(read(other)).toEqual(askedOneByOne(other));
  // Across the river, sampled every ten shore tiles, or over the bridge.
  expect(me.nearby()).toContain(other);

  // The other country leaves: free land, as at every other side.
  for (const t of [...other.tiles()]) other.relinquish(t);
  expect(read(me)).toEqual(askedOneByOne(me));
  expect(me.nearby()).toEqual([game.terraNullius()]);
});

test("an attack leaves from the border tile nearest to where it is pointed", () => {
  const [me, other, far] = players;
  seize(me, 0, 0, 10);
  seize(other, 10, 0, 10);
  seize(far, 40, 0, 8);
  const from = (target: Player, x: number, y: number) =>
    borderWith(game.map(), me, target.smallID(), game.ref(x, y));
  expect(from(other, 18, 6)).toBe(game.ref(9, 6));
  expect(from(other, 0, 2)).toBe(game.ref(9, 2));
  expect(from(far, 40, 2)).toBeNull();
  // Nowhere in particular: some tile that touches it.
  const some = borderWith(game.map(), me, other.smallID(), null)!;
  expect(game.x(some)).toBe(9);
});
