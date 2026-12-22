import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  BOUNTY_DELAY_SPREAD,
  BOUNTY_DELAY_TICKS,
  BOUNTY_MIN,
  bountyClaimTiles,
  bountyPot,
  INFLUENCE_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { Player } from "@sovnation/engine/game/Game";
import { expectSnapshotRoundTrip } from "../util/Snapshot";
import { linesOf, world, World } from "./InfluenceSetup";

/** SovNation: "Mise à prix", gold on a country's head. */

const { Human, Nation, Bot } = PlayerType;
const POSTED = BOUNTY_DELAY_TICKS + BOUNTY_DELAY_SPREAD;

let w: World;
let author: Player;
let prey: Player;
let hunter: Player;

/** `taker` takes `count` tiles of `loser`, from its left side. */
function take(taker: Player, loser: Player, count: number, from = 0) {
  const tiles = [...loser.tiles()].sort((a, b) => a - b);
  for (const tile of tiles.slice(from, from + count)) taker.conquer(tile);
}

const pot = () =>
  prey.toFullUpdate().influence?.on.find((i) => i.kind === "bounty")?.pot ?? 0;
const gold = (p: Player) => Number(p.gold());

beforeEach(async () => {
  w = await world([
    ["author", Human, 30],
    ["prey", Human, 60],
    ["hunter", Human, 30],
    ["nation", Nation, 30],
    ["tribe", Bot, 20],
  ]);
  [author, prey, hunter] = w.players;
});

test("the sum leaves at once, and is posted a few seconds later, fees off", () => {
  const before = gold(author);
  w.order(author, "bounty", { on: prey, gold: 1_000_000 });
  expect(before - gold(author)).toBe(1_000_000);
  w.run(BOUNTY_DELAY_TICKS - 5);
  expect(pot()).toBe(0);
  expect(w.news).toEqual([]);
  w.run(POSTED);
  expect(pot()).toBe(900_000);
  expect(w.news.map((n) => n.event)).toEqual(["began"]);
  expect(linesOf(w, prey)).toContain("bounty_on_you");
  expect(linesOf(w, hunter)).toContain("bounty_posted");
});

test("nothing anyone else is sent says who put it there", () => {
  w.order(author, "bounty", { on: prey, gold: 1_000_000 });
  w.run(POSTED);
  const seen = JSON.stringify([
    w.news,
    w.lines.filter((l) => l.playerID !== author.smallID()),
    prey.toFullUpdate().influence,
    hunter.toFullUpdate().influence ?? null,
  ]);
  expect(seen).not.toContain("author");
  expect(JSON.stringify(w.news)).not.toContain(`:${author.smallID()},`);
  // They see it themselves, on their own screen.
  expect(author.toFullUpdate().influence?.own).toMatchObject([
    { kind: "bounty", target: prey.smallID(), paid: 900_000 },
  ]);
  expect(w.game.wars().atWar(author, prey)).toBe(false);
  expect(prey.relation(author)).toBe(author.relation(prey));
});

test("each tile taken pays its share at once, and only once", () => {
  w.order(author, "bounty", { on: prey, gold: 1_000_000 });
  w.run(POSTED);
  const claim = bountyClaimTiles(prey.numTilesOwned());
  const perTile = Math.ceil(900_000 / claim);
  const before = gold(hunter);
  const lost = [...prey.tiles()].sort((a, b) => a - b).slice(0, 50);
  for (const tile of lost) hunter.conquer(tile);
  w.run(10);
  expect(gold(hunter) - before).toBe(50 * perTile);
  expect(pot()).toBe(900_000 - 50 * perTile);
  // Handed back and taken again: the same land pays nobody a second time.
  for (const tile of lost) prey.conquer(tile);
  for (const tile of lost) hunter.conquer(tile);
  w.run(10);
  expect(gold(hunter) - before).toBe(50 * perTile);
});

test("the whole sum goes with a fifth of its land", () => {
  w.order(author, "bounty", { on: prey, gold: 1_000_000 });
  w.run(POSTED);
  const claim = bountyClaimTiles(prey.numTilesOwned());
  expect(claim).toBe(Math.floor(prey.numTilesOwned() / 5));
  const before = gold(hunter);
  take(hunter, prey, claim + 100);
  w.run(12);
  expect(gold(hunter) - before).toBe(900_000);
  expect(pot()).toBe(0);
  expect(w.news.at(-1)?.event).toBe("ended");
  expect(linesOf(w, hunter)).toContain("bounty_won");
  expect(linesOf(w, author)).not.toContain("bounty_unclaimed");
});

test("whoever brings the country down takes the rest", () => {
  w.order(author, "bounty", { on: prey, gold: 1_000_000 });
  w.run(POSTED);
  prey.setGold(0n);
  const before = gold(hunter);
  take(hunter, prey, 10);
  w.game.conquerPlayer(hunter, prey);
  w.run(1);
  expect(gold(hunter) - before).toBe(900_000);
});

test("tribes and mercenaries are paid nothing", () => {
  const tribe = w.players[4];
  w.order(author, "bounty", { on: prey, gold: 1_000_000 });
  w.run(POSTED);
  const before = gold(tribe);
  take(tribe, prey, 50);
  w.run(10);
  expect(gold(tribe)).toBe(before);
  expect(pot()).toBe(900_000);
});

test("what nobody claimed goes back to its authors, each their share", () => {
  const nation = w.players[3];
  w.order(author, "bounty", { on: prey, gold: 1_000_000 });
  w.order(nation, "bounty", { on: prey, gold: 3_000_000 });
  w.run(POSTED);
  expect(pot()).toBe(3_600_000);
  expect(w.news.map((n) => n.event)).toEqual(["began", "raised"]);
  const mine = gold(author);
  const theirs = gold(nation);
  const earned = author.goldEarned();
  w.run(INFLUENCE_TICKS.bounty);
  expect(pot()).toBe(0);
  expect(gold(author) - mine).toBe(900_000);
  expect(gold(nation) - theirs).toBe(2_700_000);
  // Their own gold is no income: the table of who earns what says nothing.
  expect(author.goldEarned()).toBe(earned);
  expect(linesOf(w, author)).toContain("bounty_unclaimed");
});

test("the least sum, who can't be chosen, and an empty purse", () => {
  const on = (target: Player, sum: number) =>
    w.aim(author, "bounty", { on: target, gold: sum }).block;
  expect(on(prey, BOUNTY_MIN - 1)).toBe("too_little");
  expect(on(prey, BOUNTY_MIN)).toBeNull();
  expect(on(author, BOUNTY_MIN)).toBe("no_target");
  expect(on(w.players[4], BOUNTY_MIN)).toBe("no_target");
  author.setGold(500_000n);
  expect(on(prey, 600_000)).toBe("gold");
  w.order(author, "bounty", { on: prey, gold: 600_000 });
  expect(gold(author)).toBe(500_000);
  expect(linesOf(w, author)).toEqual(["influence_refused_gold"]);
});

test("an ally or a country at peace can be chosen: it says nothing of whom", () => {
  const request = author.createAllianceRequest(prey);
  request?.accept();
  expect(author.isAlliedWith(prey)).toBe(true);
  const { block } = w.aim(author, "bounty", { on: prey, gold: BOUNTY_MIN });
  expect(block).toBeNull();
});

test("a giant pays over 10,000 tiles, a tiny country over 60", () => {
  expect(bountyClaimTiles(400_000)).toBe(10_000);
  expect(bountyClaimTiles(40)).toBe(60);
  expect(bountyPot(100_001)).toBe(90_001);
});

test("saved and resumed: waiting to be posted, half paid, over", async () => {
  w.order(author, "bounty", { on: prey, gold: 1_000_000 });
  await expectSnapshotRoundTrip(w.game, "big_plains", POSTED + 20);
  w.run(POSTED);
  take(hunter, prey, 40);
  w.run(3);
  await expectSnapshotRoundTrip(w.game, "big_plains", 40);
  w.run(INFLUENCE_TICKS.bounty - 30);
  await expectSnapshotRoundTrip(w.game, "big_plains", 60);
});
