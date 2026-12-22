import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  BOUNTY_DELAY_SPREAD,
  BOUNTY_DELAY_TICKS,
  INFLUENCE_TICKS,
  MERCENARY_NOTICE_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { Player } from "@sovnation/engine/game/Game";
import { InfluenceBookSnapshot } from "@sovnation/engine/game/influence/InfluenceBook";
import { expectSameAfterSave, shownOf, world, World } from "./InfluenceSetup";

/**
 * SovNation: nobody can tell who paid by looking at the purses. What the
 * others' screens show of a person's gold never jumps with an influence.
 */
const { Human, Nation } = PlayerType;

let w: World;
let author: Player;
let prey: Player;
let nation: Player;

const veil = (p: Player) => shownOf(w, p)?.veil ?? 0;
/** What PlayerView.shownGold() gives on another screen. */
const seen = (p: Player) => Number(p.gold()) + veil(p);

/** The largest change from one tick to the next in what is seen of `p`. */
function jumps(p: Player, ticks: number): number {
  let most = 0;
  let last = seen(p);
  for (let i = 0; i < ticks; i++) {
    w.run(1);
    most = Math.max(most, Math.abs(seen(p) - last));
    last = seen(p);
  }
  return most;
}

beforeEach(async () => {
  w = await world(
    [
      ["author", Human, 40],
      ["prey", Human, 100],
      ["nation", Nation, 40],
    ],
    { troops: 600_000 },
  );
  [author, prey, nation] = w.players;
  prey.buildUnit(UnitType.City, w.game.ref(100, 100), {}, true);
});

test.each(["embargo", "cyberattack"] as const)(
  "the price of the %s leaves the purse little by little",
  (kind) => {
    const before = Number(author.gold());
    w.order(author, kind, { on: prey });
    const paid = before - Number(author.gold());
    expect(paid).toBeGreaterThan(50_000);
    expect(before - seen(author)).toBeLessThan(paid / 40);
    expect(jumps(author, 1500)).toBeLessThan(paid / 40);
    // In the end the others see what there is.
    expect(veil(author)).toBe(0);
  },
);

test("neither the sum of a bounty nor its return shows", () => {
  w.order(author, "bounty", { on: prey, gold: 2_500_000 });
  expect(seen(author)).toBeGreaterThan(19_900_000);
  const long =
    INFLUENCE_TICKS.bounty + BOUNTY_DELAY_TICKS + BOUNTY_DELAY_SPREAD + 5;
  expect(jumps(author, long)).toBeLessThan(2_500_000 / 40);
  expect(w.news[w.news.length - 1].event).toBe("ended");
  expect(Number(author.gold())).toBe(19_750_000);
  // It came back: the others still see less than there is.
  expect(veil(author)).toBeLessThan(-1_000_000);
});

test("nor do the wages of mercenaries", () => {
  w.order(author, "mercenaries", { on: prey, tile: w.game.ref(41, 100) });
  const { paid } = shownOf(w, author)!.own[0];
  expect(jumps(author, MERCENARY_NOTICE_TICKS + 100)).toBeLessThan(paid / 40);
});

test("a computer country has nothing to hide", () => {
  w.order(nation, "embargo", { on: prey });
  expect(veil(nation)).toBe(0);
});

test("a save keeps it, and one from before has none", async () => {
  w.order(author, "embargo", { on: prey });
  w.run(5);
  await expectSameAfterSave(w, 100);
  const old = InfluenceBookSnapshot.migrations![1]({ next: 1 });
  expect(old).toEqual({ next: 1, veils: [] });
});
