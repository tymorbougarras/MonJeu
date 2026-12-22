import {
  PlayerInfo,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

const TYPES = [
  UnitType.City,
  UnitType.Port,
  UnitType.DefensePost,
  UnitType.MissileSilo,
];

describe("units by type", () => {
  let game: Game;
  let players: Player[];

  beforeEach(async () => {
    const infos = ["a", "b", "c"].map(
      (id) => new PlayerInfo(id, PlayerType.Human, null, id),
    );
    game = await setup("plains", { infiniteGold: true }, infos);
    players = infos.map((i) => game.player(i.id));
    players.forEach((p, i) => p.conquer(game.ref(10 + 20 * i, 10)));
  });

  const ofType = (units: Unit[], types: readonly UnitType[]) =>
    units.filter((u) => types.includes(u.type()));

  /** Every answer against a plain walk over the whole list, order included. */
  function check() {
    const all = players.flatMap((p) => p.units().slice());
    expect(game.units()).toEqual(all);
    for (const type of [...TYPES, UnitType.Warship]) {
      expect(game.units(type)).toEqual(ofType(all, [type]));
      for (const p of players) {
        const own = ofType(p.units(), [type]);
        expect(p.units(type)).toEqual(own);
        expect(p.unitCount(type)).toBe(own.reduce((n, u) => n + u.level(), 0));
      }
    }
    for (const list of [
      [UnitType.City],
      [UnitType.City, UnitType.City],
      [UnitType.Port, UnitType.City],
      [UnitType.Warship, UnitType.Port],
      [...Structures.types],
    ]) {
      expect(game.units(list)).toEqual(ofType(all, list));
      for (const p of players) {
        expect(p.units(list)).toEqual(ofType(p.units(), list));
      }
    }
    expect(game.units(UnitType.Port, UnitType.City)).toEqual(
      ofType(all, [UnitType.City, UnitType.Port]),
    );
    expect(
      players[0].units(UnitType.Port, UnitType.City, UnitType.DefensePost),
    ).toEqual(
      ofType(players[0].units(), [
        UnitType.City,
        UnitType.Port,
        UnitType.DefensePost,
      ]),
    );
  }

  test("stay right as units are built, captured, upgraded and lost", () => {
    const random = new PseudoRandom(7);
    for (let i = 0; i < 120; i++) {
      const owner = random.randElement(players);
      const roll = random.nextInt(0, 10);
      const units = owner.units();
      if (units.length === 0 || roll < 5) {
        const type = random.randElement(TYPES);
        owner.buildUnit(
          type,
          game.ref(10 + 20 * players.indexOf(owner), 10),
          {},
        );
      } else if (roll < 7) {
        random.randElement(units.slice()).setOwner(random.randElement(players));
      } else if (roll < 8) {
        random.randElement(units.slice()).increaseLevel();
      } else {
        random.randElement(units.slice()).delete(false);
      }
      check();
    }
    expect(game.units().length).toBeGreaterThan(10);
  });

  test("give each caller a list of its own", () => {
    const [a] = players;
    a.buildUnit(UnitType.City, game.ref(10, 10), {});
    a.units(UnitType.City).length = 0;
    game.units(UnitType.City).length = 0;
    expect(a.units(UnitType.City)).toHaveLength(1);
    expect(game.units(UnitType.City)).toHaveLength(1);
  });
});
