import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { frontSegment } from "@sovnation/engine-lib/game/Front";
import { Game, Player } from "@sovnation/engine/game/Game";
import { EventBus } from "@sovnation/shared/EventBus";
import {
  FrontHoverController,
  frontGlowDepth,
  frontHoverRadius,
  frontMask,
  frontTargetNear,
  FRONT_HOVER_RADIUS,
  FRONT_MASK_VALUE,
} from "../../src/client/controllers/FrontHoverController";
import { MouseMoveEvent } from "../../src/client/InputHandler";
import type { UIState } from "../../src/client/UIState";
import type { GameView, PlayerView } from "../../src/client/view";
import { setup } from "../util/Setup";

/**
 * The front under the cursor, from either side of the line. On plains
 * (100×100, all land): a holds x∈[0,20), b x∈[20,40), for y∈[0,40); the
 * rest is wilderness. The engine Game answers the same questions as the
 * client's GameView here.
 */
let game: Game;
let a: Player;
let b: Player;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

const view = () => game as unknown as GameView;
const me = () => a as unknown as PlayerView;

beforeEach(async () => {
  game = await setup("plains", {}, [
    new PlayerInfo("a", PlayerType.Human, null, "a_id"),
    new PlayerInfo("b", PlayerType.Human, null, "b_id"),
  ]);
  a = game.player("a_id");
  b = game.player("b_id");
  rect(a, 0, 0, 20, 40);
  rect(b, 20, 0, 40, 40);
  // The one name the client's view adds to the engine's player.
  Object.assign(a, {
    peaceUntil: (other: Player) => game.wars().peaceUntil(a, other),
  });
});

test("a border at peace is not a button, the other ones still are", () => {
  game.wars().sign(a, b, game.ticks(), game.ticks() + 100);
  expect(frontTargetNear(view(), me(), game.ref(25, 10), 10)).toBeNull();
  expect(frontTargetNear(view(), me(), game.ref(15, 10), 10)).toBeNull();
  expect(frontTargetNear(view(), me(), game.ref(18, 33), 10)).toBe(0);
});

test("on the enemy's land, the press attacks its owner", () => {
  expect(frontTargetNear(view(), me(), game.ref(25, 10), 10)).toBe(b.smallID());
});

test("on our own land near the line, it attacks the neighbour across", () => {
  expect(frontTargetNear(view(), me(), game.ref(15, 10), 10)).toBe(b.smallID());
  // Nearer the wilderness to the south: the wilderness.
  expect(frontTargetNear(view(), me(), game.ref(10, 37), 10)).toBe(0);
  // Deep inside, out of reach: nothing.
  expect(frontTargetNear(view(), me(), game.ref(5, 15), 10)).toBeNull();
});

test("during the truce a country's border is not a front, free land is", () => {
  vi.spyOn(game, "isSpawnImmunityActive").mockReturnValue(true);
  expect(frontTargetNear(view(), me(), game.ref(25, 10), 10)).toBeNull();
  expect(frontTargetNear(view(), me(), game.ref(15, 10), 10)).toBeNull();
  expect(frontTargetNear(view(), me(), game.ref(18, 33), 10)).toBe(0);
});

test("with a build menu open, a press on our own land attacks nobody", () => {
  expect(frontTargetNear(view(), me(), game.ref(15, 10), 10, true)).toBeNull();
  expect(frontTargetNear(view(), me(), game.ref(25, 10), 10, true)).toBe(
    b.smallID(),
  );
});

test("an ally's border is never a front", () => {
  vi.spyOn(a, "isFriendly").mockImplementation((p) => p === b);
  expect(frontTargetNear(view(), me(), game.ref(25, 10), 10)).toBeNull();
  // From our side, the wilderness further away is the front instead.
  expect(frontTargetNear(view(), me(), game.ref(18, 33), 10)).toBe(0);
});

test("zoomed out, the reach and the glow grow so they stay visible", () => {
  expect(frontHoverRadius(4)).toBe(FRONT_HOVER_RADIUS);
  expect(frontHoverRadius(0.5)).toBeGreaterThan(FRONT_HOVER_RADIUS);
  expect(frontHoverRadius(0.01)).toBe(48);
  expect(frontGlowDepth(4)).toBe(4);
  expect(frontGlowDepth(0.5)).toBeGreaterThan(4);
});

test("the lit band covers both sides of the line", () => {
  const seg = frontSegment(
    game.map(),
    a.smallID(),
    b.smallID(),
    game.ref(15, 10),
    false,
    10,
  );
  expect(seg.length).toBe(40);
  const mask = frontMask(game.map(), seg, b.smallID(), a.smallID(), 4);
  const at = (t: TileRef) =>
    mask.data[(game.y(t) - mask.y0) * mask.w + (game.x(t) - mask.x0)];
  expect(at(game.ref(19, 10))).toBe(FRONT_MASK_VALUE);
  // The enemy side, 4 deep; our side, 2 deep.
  expect(at(game.ref(23, 10))).toBe(FRONT_MASK_VALUE + 2);
  expect(at(game.ref(17, 10))).toBeGreaterThan(FRONT_MASK_VALUE);
  expect(mask.x0).toBe(17);
  expect(mask.x0 + mask.w - 1).toBe(23);
});

test("a tool of the test panel in hand: a click attacks nobody, nothing lights up", () => {
  const eventBus = new EventBus();
  const ui = { ghostStructure: null, mapTool: null } as unknown as UIState;
  const setFrontHover = vi.fn();
  new FrontHoverController(
    Object.assign(Object.create(game), {
      myPlayer: () => a,
      worldEvents: { all: () => [] },
      worker: { armyFront: async () => ({ mine: 1, theirs: 1 }) },
    }) as GameView,
    eventBus,
    {
      scale: 1,
      screenToWorldCoordinates: (x: number, y: number) => ({ x, y }),
    } as never,
    { setFrontHover } as never,
    ui,
  ).init();
  const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
  eventBus.emit(new MouseMoveEvent(25, 10));
  expect(setFrontHover.mock.lastCall![0]).not.toBeNull();
  ui.mapTool = { click: () => {}, drop: () => {} };
  clock.mockReturnValue(2000);
  eventBus.emit(new MouseMoveEvent(26, 10));
  expect(setFrontHover.mock.lastCall![0]).toBeNull();
  clock.mockRestore();
});
