import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { frontCells } from "@sovnation/engine-lib/game/Contact";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ArmyField } from "@sovnation/engine/game/ArmyField";
import { contactsOf } from "@sovnation/engine/game/Contacts";
import { Game, Player } from "@sovnation/engine/game/Game";
import { drawnGame } from "./util/RiverMap";

/** The front of an attack is found cell by cell, near it: the same as when
 *  the whole border of the country is read. */
const WIDTH = 160;
const HEIGHT = 96;

let game: Game;
let field: ArmyField;
let players: Player[];

beforeEach(async () => {
  const infos = [0, 1, 2].map(
    (i) => new PlayerInfo(`p${i}`, PlayerType.Human, null, `id${i}`),
  );
  game = await drawnGame(
    WIDTH,
    HEIGHT,
    (x, y) => (x >= 70 && x < 73) || y >= 92,
    infos,
  );
  field = new ArmyField(game);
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

function someGame(random: PseudoRandom): void {
  seize(
    players[random.nextInt(0, 3)],
    random.nextInt(0, WIDTH),
    random.nextInt(0, HEIGHT),
    random.nextInt(4, 50),
  );
  const [me, other] = players;
  const banks = [
    game.ref(69, random.nextInt(0, 90)),
    game.ref(73, random.nextInt(0, 90)),
  ];
  if (random.chance(2)) {
    me.conquer(banks[0]);
    other.conquer(banks[1]);
  }
  game.map().setCrossings(
    new Map([
      [banks[0], [banks[1]]],
      [banks[1], [banks[0]]],
    ]),
  );
}

function contacts(p: Player, target: number): [TileRef, TileRef][] {
  const { count, ours, theirs } = contactsOf(game, p);
  const all: [TileRef, TileRef][] = [];
  for (let i = 0; i < count; i++) {
    if (game.ownerID(theirs[i]) === target) all.push([ours[i], theirs[i]]);
  }
  return all;
}

test("a cell read alone has the contacts of the whole border there", () => {
  const random = new PseudoRandom(11);
  const { touch } = field.columns;
  let some = 0;
  for (let turn = 0; turn < 60; turn++) {
    someGame(random);
    for (const p of players) {
      for (const target of [0, 1, 2, 3]) {
        if (target === p.smallID()) continue;
        const read = new Set<string>();
        for (let c = 0; c < field.cw * field.ch; c++) {
          const n = touch.read(c, p.smallID(), target);
          for (let i = 0; i < n; i++) {
            expect(field.cellOf(touch.ours[i])).toBe(c);
            read.add(`${touch.ours[i]} ${touch.theirs[i]}`);
          }
        }
        const expected = new Set(
          contacts(p, target).map(([a, b]) => `${a} ${b}`),
        );
        expect(read).toEqual(expected);
        some += expected.size;
      }
    }
  }
  expect(some).toBeGreaterThan(5000);
});

test("a click takes the nearest cells of the front, all of one land", () => {
  const random = new PseudoRandom(12);
  let asked = 0;
  for (let turn = 0; turn < 150; turn++) {
    someGame(random);
    const p = players[turn % 3];
    const target = players[(turn + 1) % 3].smallID();
    const all = contacts(p, target);
    if (all.length === 0) continue;
    const at = all[random.nextInt(0, all.length)][0];
    const plan = field.columns.plan(p, target, at, 1000, true)!;
    const lands = field.components(field.field(p));
    const land = lands.get(field.cellOf(at));
    const far = (c: number) =>
      game.euclideanDistSquared(field.cellCentre(c), at);
    const cells = [...new Set(all.map(([a]) => field.cellOf(a)))]
      .filter((c) => lands.get(c) === land)
      .sort((a, b) => far(a) - far(b) || a - b)
      .slice(0, frontCells(p.numTilesOwned()))
      .sort((a, b) => a - b);
    expect(plan.front).toBe(at);
    expect(plan.stretch).toEqual(cells);
    asked++;
  }
  expect(asked).toBeGreaterThan(60);
});
