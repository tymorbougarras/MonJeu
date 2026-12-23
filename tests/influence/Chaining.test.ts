import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  INFLUENCE_REPEAT_TICKS,
  INFLUENCE_REST_TICKS,
  INFLUENCE_TICKS,
  influencePrice,
  MERCENARY_NOTICE_TICKS,
  mercenaryPay,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { Player } from "@sovnation/engine/game/Game";
import { InfluenceBookSnapshot } from "@sovnation/engine/game/influence/InfluenceBook";
import { expectSameAfterSave, shownOf, world, World } from "./InfluenceSetup";

/** SovNation: influences can't be thrown at a country one after another. */

const { Human, Nation } = PlayerType;

let w: World;
let author: Player;
let prey: Player;
let other: Player;

const border = () => w.game.ref(136, 100);

beforeEach(async () => {
  w = await world(
    [
      ["author", Human, 40],
      ["prey", Nation, 100],
      ["other", Human, 60],
    ],
    { alive: true, troops: 600_000 },
  );
  [author, prey, other] = w.players;
  w.run(5);
});

test("whatever is done to a country makes the next thing dearer, whoever does it", () => {
  const plain = influencePrice("embargo", prey, 1);
  expect(w.aim(author, "embargo", { on: prey }).price).toBe(plain);
  w.order(author, "mercenaries", { on: prey, tile: border() });
  // Half as much again, for who did it and for who didn't.
  const raised = influencePrice("embargo", prey, 1.5);
  expect(w.aim(author, "embargo", { on: prey }).price).toBe(raised);
  expect(w.aim(other, "embargo", { on: prey }).price).toBe(raised);
  // Elsewhere it costs what it did.
  expect(w.aim(author, "embargo", { on: other }).price).toBe(
    influencePrice("embargo", other, 1),
  );
});

test("the same order counts once, not as mine and as one on that country", () => {
  w.order(author, "mercenaries", { on: prey, tile: border() });
  const again = w.aim(author, "mercenaries", { on: prey, tile: border() });
  expect(again.price).toBe(influencePrice("mercenaries", prey, 1.5));
  // Against someone else, only my own habit is.
  const else_ = w.aim(author, "mercenaries", {
    on: other,
    tile: w.game.ref(143, 100),
  });
  expect(else_.price).toBe(influencePrice("mercenaries", other, 1.5));
});

test("mercenaries hired again are paid more every second too", () => {
  const first = w.aim(author, "mercenaries", { on: prey, tile: border() });
  expect(first.perSecond).toBe(mercenaryPay(prey, 1));
  w.order(author, "mercenaries", { on: prey, tile: border() });
  const { size, perSecond } = w.aim(author, "mercenaries", {
    on: prey,
    tile: border(),
  });
  expect(perSecond / size).toBeCloseTo((1.5 * first.perSecond) / first.size, 4);
  w.order(author, "mercenaries", { on: prey, tile: border() });
  const own = shownOf(w, author)!.own;
  expect(own[1].perSecond / own[0].perSecond).toBeCloseTo(1.5, 2);
});

test("two at once on a country, and a place stays taken for a while", () => {
  w.order(author, "embargo", { on: prey });
  w.order(other, "mercenaries", { on: prey, tile: w.game.ref(42, 100) });
  const third = w.aim(author, "mercenaries", { on: prey, tile: border() });
  expect(third.block).toBe("crowded");
  expect(third.until).toBeGreaterThan(w.game.ticks() + INFLUENCE_TICKS.embargo);
  w.order(author, "mercenaries", { on: prey, tile: border() });
  expect(w.game.influences().on(prey.smallID())).toHaveLength(2);
  // The embargo ends first: its place is free a minute later.
  w.run(INFLUENCE_TICKS.embargo + 5);
  const aim = () => w.aim(author, "mercenaries", { on: prey, tile: border() });
  expect(w.game.influences().find(prey.smallID(), "embargo")).toBe(null);
  expect(aim().block).toBe("crowded");
  w.run(aim().until - w.game.ticks());
  expect(aim().block).not.toBe("crowded");
});

test("beaten early, a company keeps its place: no other comes at once", () => {
  w.order(author, "embargo", { on: prey });
  w.order(author, "mercenaries", { on: prey, tile: border() });
  const company = w.game.influences().find(prey.smallID(), "mercenaries")!;
  const free = company.until + INFLUENCE_REST_TICKS;
  w.run(MERCENARY_NOTICE_TICKS + 20);
  author.setGold(0n);
  w.run(11);
  expect(w.game.influences().byID(company.id)).toBe(null);
  author.setGold(20_000_000n);
  // The embargo's place is the first to be free again.
  w.run(INFLUENCE_TICKS.embargo + INFLUENCE_REST_TICKS - 131);
  const aim = () => w.aim(author, "mercenaries", { on: prey, tile: border() });
  expect(aim().block).not.toBe("crowded");
  w.order(author, "mercenaries", { on: prey, tile: border() });
  expect(aim()).toMatchObject({ block: "crowded", until: free });
});

test("a bounty, and what one does at home, take no place and raise nothing", () => {
  w.order(author, "bounty", { on: prey, gold: 500_000 });
  w.order(other, "embargo", { on: prey });
  const { block, price } = w.aim(author, "mercenaries", {
    on: prey,
    tile: border(),
  });
  expect(block).toBe(null);
  expect(price).toBe(influencePrice("mercenaries", prey, 1.5));
  w.order(author, "mercenaries", { on: prey, tile: border() });
  expect(w.aim(author, "bounty", { on: prey, gold: 500_000 }).block).toBe(null);
  // What was done to them doesn't make their own defence dearer.
  const before = w.aim(prey, "mobilization");
  expect(before.block).toBe("no_city");
  expect(before.price).toBe(influencePrice("mobilization", prey, 1));
});

test("five minutes later the price is back to what it was", () => {
  w.order(author, "embargo", { on: prey });
  w.run(INFLUENCE_REPEAT_TICKS + 1);
  expect(w.aim(other, "embargo", { on: prey }).price).toBe(
    influencePrice("embargo", prey, 1),
  );
});

test("a save remembers it, and an older one opens without it", async () => {
  w.order(author, "embargo", { on: prey });
  w.order(author, "mercenaries", { on: prey, tile: border() });
  w.run(50);
  await expectSameAfterSave(w, 100);
  const { blows, ...older } = w.game.influences().snapshot();
  expect(blows).toHaveLength(2);
  const read = InfluenceBookSnapshot.migrations![2](older);
  expect(read).toMatchObject({ blows: [] });
});
