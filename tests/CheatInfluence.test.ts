import {
  CheatOrder,
  CheatOrderSchema,
  CheatRefusal,
} from "@sovnation/engine-api/Cheats";
import {
  GameType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  CheatUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  INFLUENCE_KINDS,
  type InfluenceKind,
} from "@sovnation/engine-api/game/Influences";
import { nationMind } from "@sovnation/engine/execution/cheat/CheatMind";
import { CheatOrderExecution } from "@sovnation/engine/execution/cheat/CheatOrderExecution";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { aimInfluence } from "@sovnation/engine/game/influence/Influence";
import { playerInfo, setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";
import type { TestConfig } from "./util/TestConfig";

/** SovNation: the influences ordered from the solo test panel. */

let game: Game;
let me: Player;
let ann: Player;
let bob: Player;
let tribe: Player;

/** The person, two nations and a tribe, side by side, in the opening truce. */
beforeEach(async () => {
  game = await setup(
    "big_plains",
    { gameType: GameType.Singleplayer, startingGold: 0 },
    [
      playerInfo("me", PlayerType.Human),
      playerInfo("ann", PlayerType.Nation),
      playerInfo("bob", PlayerType.Nation),
      playerInfo("tribe", PlayerType.Bot),
    ],
  );
  setTruce(10_000);
  [me, ann, bob, tribe] = ["me", "ann", "bob", "tribe"].map((id) =>
    game.player(id),
  );
  [me, ann, bob, tribe].forEach((p, i) => {
    for (let x = i * 30; x < (i + 1) * 30; x++) {
      for (let y = 0; y < 60; y++) p.conquer(game.ref(x, y));
    }
    p.setSpawnTile(game.ref(i * 30 + 15, 30));
    p.addTroops(200_000);
    game.addExecution(new PlayerExecution(p));
  });
  game.executeNextTick();
});

function setTruce(ticks: number): void {
  const config = game.config() as TestConfig;
  config.setSpawnImmunityDuration(ticks);
  config.setNationSpawnImmunityDuration(ticks);
}

function order(o: CheatOrder): CheatRefusal | null {
  game.addExecution(
    new CheatOrderExecution(me, CheatOrderSchema.parse(o), "cheatgame"),
  );
  game.executeNextTick();
  const updates = game.executeNextTick()[GameUpdateType.Cheat] as CheatUpdate[];
  expect(updates).toHaveLength(1);
  return updates[0].refusal;
}

function cast(
  by: Player,
  kind: InfluenceKind,
  at?: [number, number],
  gold?: number,
): CheatRefusal | null {
  const tile = at === undefined ? undefined : game.ref(...at);
  return order({ do: "influence", player: by.id(), kind, tile, gold });
}

function run(ticks: number): void {
  for (let i = 0; i < ticks; i++) game.executeNextTick();
}

const on = (p: Player) =>
  game
    .influences()
    .on(p.smallID())
    .map((i) => i.kind);

describe("an influence from the test panel", () => {
  it("is free, and doesn't wait for the end of the truce", () => {
    me.setGold(0n);
    const paid = { target: "ann", tile: null, gold: 0 };
    expect(aimInfluence(game, me, { kind: "embargo", ...paid }).block).toBe(
      "truce",
    );
    const before = me.gold();
    expect(cast(me, "embargo", [45, 30])).toBeNull();
    expect(on(ann)).toEqual(["embargo"]);
    expect(me.gold()).toBeGreaterThanOrEqual(before);
    // The next one a person pays for costs what the first would have.
    expect(game.influences().usesOf(me.smallID())).toEqual([]);
  });

  it("is a nation's as well, on the person or on another", () => {
    ann.buildUnit(UnitType.City, game.ref(45, 30), {}, true);
    me.buildUnit(UnitType.City, game.ref(15, 30), {}, true);
    expect(cast(ann, "cyberattack", [15, 30])).toBeNull();
    expect(cast(ann, "embargo", [75, 30])).toBeNull();
    expect(on(me)).toEqual(["cyberattack"]);
    expect(on(bob)).toEqual(["embargo"]);
  });

  it("can be done again as soon as the last one is over", () => {
    expect(cast(me, "embargo", [45, 30])).toBeNull();
    expect(cast(me, "embargo", [45, 30])).toBe("under_way");
    const [{ id }] = game.influences().running();
    expect(order({ do: "influence_end", influence: id })).toBeNull();
    expect(on(ann)).toEqual([]);
    expect(cast(me, "embargo", [45, 30])).toBeNull();
    expect(order({ do: "influence_end", influence: 999 })).toBe("no_target");
  });

  it("puts gold on a head at once", () => {
    expect(cast(bob, "bounty", [45, 30], 1_000_000)).toBeNull();
    const bounty = game.influences().find(ann.smallID(), "bounty");
    expect(bounty?.pot).toBe(900_000);
  });

  it("sends mercenaries to the border nearest the click", () => {
    expect(cast(me, "mercenaries", [45, 30])).toBeNull();
    const company = game.influences().find(ann.smallID(), "mercenaries")!;
    expect(game.isBorder(company.tile)).toBe(true);
    expect(game.owner(company.tile)).toBe(ann);
    run(110);
    expect(company.army).not.toBe(0);
    expect(cast(ann, "mercenaries", [15, 30])).toBeNull();
    expect(cast(bob, "mercenaries", [15, 30])).toBeNull();
    expect(cast(me, "mercenaries", [75, 30])).toBeNull();
    expect(cast(bob, "mercenaries", [15, 30])).toBe("companies");
  });

  it("raises a guerrilla on any land, as if it had just been taken", () => {
    // They get on well: an order is an order.
    game.createAlliance(me, bob);
    expect(cast(me, "guerrilla", [75, 30])).toBeNull();
    expect(on(bob)).toEqual(["guerrilla"]);
    const land = me.numTilesOwned();
    bob.setTroops(0);
    run(620);
    expect(on(bob)).toEqual([]);
    expect(me.numTilesOwned()).toBeGreaterThan(land);
  });

  it("gives a first town to a country that calls its people to arms", () => {
    expect(ann.unitCount(UnitType.City)).toBe(0);
    expect(cast(ann, "mobilization")).toBeNull();
    expect(ann.unitCount(UnitType.City)).toBe(1);
    expect(on(ann)).toEqual(["mobilization"]);
  });

  it("says why it can't be", () => {
    expect(cast(me, "embargo", [15, 30])).toBe("own_land");
    expect(cast(me, "embargo", [105, 30])).toBe("tribe");
    expect(cast(me, "embargo")).toBe("bad_tile");
    expect(cast(me, "embargo", [190, 190])).toBe("no_target");
    expect(cast(me, "cyberattack", [45, 30])).toBe("no_power");
    for (const t of [...bob.tiles()]) ann.conquer(t);
    expect(cast(bob, "embargo", [15, 30])).toBe("dead");
    order({ do: "rules", rules: { invincible: "me" } });
    expect(cast(ann, "embargo", [15, 30])).toBe("shielded");
  });

  it("is read in the mind of who ordered it, and of who is under it", () => {
    cast(ann, "embargo", [75, 30]);
    const { id, until } = game.influences().find(bob.smallID(), "embargo")!;
    const shadow = {
      id,
      kind: "embargo",
      by: ann.smallID(),
      on: bob.smallID(),
      until,
    };
    expect(nationMind(game, ann).shadows).toEqual([shadow]);
    expect(nationMind(game, bob).shadows).toEqual([shadow]);
    expect(nationMind(game, me).shadows).toEqual([]);
  });

  it("can be ordered everywhere at once, and saved", async () => {
    for (const p of [ann, bob]) {
      p.buildUnit(UnitType.City, [...p.tiles()][500], {}, true);
    }
    expect(order({ do: "crowd", crowd: "influences", amount: 20 })).toBeNull();
    order({ do: "crowd", crowd: "influences", amount: 20 });
    const kinds = new Set(
      game
        .influences()
        .running()
        .map((i) => i.kind),
    );
    expect(kinds.size).toBeGreaterThan(2);
    for (const kind of kinds) expect(INFLUENCE_KINDS).toContain(kind);
    setTruce(0); // The tests' own way to have one: not in a save.
    await expectSnapshotRoundTrip(game, "big_plains");
  });
});
