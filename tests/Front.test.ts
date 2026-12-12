import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { frontSegment, isSharedBorder } from "@sovnation/engine-lib/game/Front";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/**
 * The stretch of border a press attacks, shared by the engine and the
 * client's hover highlight. On plains (100×100, all land):
 *
 *   y  0..40  a x∈[0,20) | b x∈[20,40)
 *   y 40..50  c x∈[0,40)               ← a third country cuts the border
 *   y 50..90  a x∈[0,20) | b x∈[20,40)
 */
let game: Game;
let a: Player;
let b: Player;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

beforeEach(async () => {
  game = await setup("plains", {}, [
    new PlayerInfo("a", PlayerType.Human, null, "a_id"),
    new PlayerInfo("b", PlayerType.Human, null, "b_id"),
    new PlayerInfo("c", PlayerType.Human, null, "c_id"),
  ]);
  a = game.player("a_id");
  b = game.player("b_id");
  rect(a, 0, 0, 20, 40);
  rect(a, 0, 50, 20, 90);
  rect(b, 20, 0, 40, 40);
  rect(b, 20, 50, 40, 90);
  rect(game.player("c_id"), 0, 40, 40, 50);
});

test("a shared border tile is the owner's, next to the target", () => {
  expect(
    isSharedBorder(game.map(), a.smallID(), b.smallID(), game.ref(19, 10)),
  ).toBe(true);
  expect(
    isSharedBorder(game.map(), a.smallID(), b.smallID(), game.ref(18, 10)),
  ).toBe(false);
  expect(
    isSharedBorder(game.map(), b.smallID(), a.smallID(), game.ref(20, 10)),
  ).toBe(true);
});

test("a press on the north front lights the north segment only", () => {
  const seg = frontSegment(
    game.map(),
    a.smallID(),
    b.smallID(),
    game.ref(25, 10),
    false,
  );
  expect(seg.length).toBe(40);
  for (const t of seg) {
    expect(game.x(t)).toBe(19);
    expect(game.y(t)).toBeLessThan(40);
  }
});

test("a press out of reach finds no front", () => {
  const seg = frontSegment(
    game.map(),
    a.smallID(),
    b.smallID(),
    game.ref(39, 10),
    false,
    10,
  );
  expect(seg).toEqual([]);
});

test("against the wilderness the front is a short stretch", () => {
  // b's east edge faces the wilderness.
  const seg = frontSegment(game.map(), b.smallID(), 0, game.ref(45, 20), true);
  expect(seg.length).toBeGreaterThan(0);
  for (const t of seg) expect(game.x(t)).toBe(39);
  // At most FRONT_WILD_HALF_WIDTH either side of where it starts.
  const ys = seg.map((t) => game.y(t));
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(20);
  expect(seg.length).toBeLessThan(60);
});
