import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type ClickForecast,
  PlayerInfo,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { FRONTS_MOST } from "@sovnation/engine-lib/game/Balance";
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
import type { AttackTroopLabel } from "../../src/client/render/gl/passes/WorldTextPass";
import type { UIState } from "../../src/client/UIState";
import type { GameView, PlayerView } from "../../src/client/view";
import { setup } from "../util/Setup";

vi.mock("../../src/client/Utils", async (original) => ({
  ...(await original<typeof import("../../src/client/Utils")>()),
  translateText: (key: string, params: Record<string, unknown> = {}) =>
    [key, ...Object.values(params)].join(" "),
}));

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

describe("under the pointer", () => {
  let bus: EventBus;
  let ui: UIState;
  let setFrontHover: ReturnType<typeof vi.fn>;
  /** What the engine was asked, and the answers it still owes. */
  let asked: { target: number; tile: TileRef; troops: number }[];
  let answers: ((forecast: ClickForecast | null) => void)[];
  /** What is written beside the fronts of the map. */
  let figures: AttackTroopLabel[];

  beforeEach(() => {
    figures = [];
    vi.useFakeTimers();
    vi.advanceTimersByTime(1000);
    asked = [];
    answers = [];
    bus = new EventBus();
    ui = {
      ghostStructure: null,
      mapTool: null,
      attackRatio: 0.2,
    } as unknown as UIState;
    setFrontHover = vi.fn();
    a.setTroops(100_000);
    new FrontHoverController(
      Object.assign(Object.create(game), {
        myPlayer: () => a,
        worldEvents: { all: () => [] },
        worker: {
          clickForecast: (
            _me: string,
            target: number,
            tile: TileRef,
            troops: number,
          ) => {
            asked.push({ target, tile, troops });
            return new Promise((resolve) => answers.push(resolve));
          },
        },
      }) as GameView,
      bus,
      {
        scale: 4,
        screenToWorldCoordinates: (x: number, y: number) => ({ x, y }),
        worldToScreenCoordinates: ({ x, y }: { x: number; y: number }) => ({
          x,
          y,
        }),
      } as never,
      { setFrontHover } as never,
      ui,
      { shown: figures },
    ).init();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.querySelector(".sov-front-odds")?.remove();
  });

  const point = (x: number, y: number) => bus.emit(new MouseMoveEvent(x, y));
  const shown = () => document.querySelector(".sov-front-odds.sfo-on");
  const lines = () =>
    [...(shown()?.children ?? [])].map((line) =>
      line.textContent!.replace(/\s+/g, " ").trim(),
    );
  const way = () => shown()?.querySelector("b")?.dataset.way;
  const click = (
    more: Partial<ClickForecast> = {},
    battle: Partial<ClickForecast["battle"]> = {},
  ): ClickForecast => ({
    ...{ sent: 44_000_000, joined: 0, seconds: 8.4, full: false },
    battle: { theirs: 5_100_000, post: false, ratio: 2, ...battle },
    ...more,
  });
  const answer = async (forecast: ClickForecast | null) => {
    answers.shift()!(forecast);
    await vi.advanceTimersByTimeAsync(0);
  };
  /** The two lines for one answer of the engine. */
  const said = async (forecast: ClickForecast | null) => {
    if (answers.length === 0) {
      vi.advanceTimersByTime(1000);
      point(25, 10 + 4 * (asked.length % 6));
    }
    await answer(forecast);
    return lines();
  };

  test("a tool of the test panel in hand: a click attacks nobody, nothing lights up", () => {
    point(25, 10);
    expect(setFrontHover.mock.lastCall![0]).not.toBeNull();
    ui.mapTool = { click: () => {}, drop: () => {} };
    vi.advanceTimersByTime(1000);
    point(26, 10);
    expect(setFrontHover.mock.lastCall![0]).toBeNull();
  });

  test("asks for the very click: the land pointed at, the share of the slider", () => {
    point(25, 10);
    expect(asked).toEqual([
      { target: b.smallID(), tile: game.ref(25, 10), troops: 20_000 },
    ]);
  });

  test("who goes and when, against whom, and how it ends", async () => {
    expect(await said(click())).toEqual([
      "click_forecast.sent_in 4.4M 8",
      "click_forecast.against 510K click_forecast.advances",
    ]);
    expect(way()).toBe("advances");
    await said(click({}, { ratio: 1 }));
    expect(way()).toBe("holds");
    await said(click({}, { ratio: 0.5 }));
    expect(way()).toBe("falls_back");
  });

  test("a fort is told, nothing is when they are there at once", async () => {
    expect(await said(click({ seconds: 0 }, { post: true }))).toEqual([
      "click_forecast.sent 4.4M 0",
      "click_forecast.against_post 510K click_forecast.advances",
    ]);
  });

  test("those already on their way there count with the click", async () => {
    const joined = 6_000_000;
    const [first] = await said(click({ joined }));
    expect(first).toBe("click_forecast.joined_in 5.0M 8");
  });

  test("on free land, only who goes and when", async () => {
    expect(await said(click({ battle: null }))).toEqual([
      "click_forecast.sent_in 4.4M 8",
    ]);
    expect(way()).toBeUndefined();
  });

  test("a click that would be refused says so, in the same words", async () => {
    expect(await said(click({ sent: 0, battle: null }))).toEqual([
      "events_display.attack_no_troops_here",
    ]);
    expect(await said(click({ full: true }))).toEqual([
      `events_display.attack_too_many_fronts ${FRONTS_MOST}`,
    ]);
    expect(await said(null)).toEqual([]);
  });

  test("the engine is asked four times a second at the most", async () => {
    for (let i = 0; i < 100; i++) {
      point(25, 10 + (i % 20));
      if (answers.length > 0) await answer(click());
      await vi.advanceTimersByTimeAsync(20);
    }
    // Two seconds.
    expect(asked.length).toBeGreaterThan(5);
    expect(asked.length).toBeLessThanOrEqual(9);
  });

  test("the last place pointed at has the last word", async () => {
    point(25, 10);
    vi.advanceTimersByTime(100);
    point(25, 30);
    expect(asked).toHaveLength(1);
    await answer(click());
    await vi.advanceTimersByTimeAsync(300);
    expect(asked).toHaveLength(2);
    expect(asked[1].tile).toBe(game.ref(25, 30));
    await answer(click({ sent: 10_000 }));
    expect(lines()[0]).toBe("click_forecast.sent_in 1.0K 8");
  });

  test("it goes round the figures of the map, and comes back after them", async () => {
    vi.stubGlobal("innerHeight", 768);
    // (Nothing has a size here: it is a point, ASIDE_PX from the cursor.)
    const spot = () =>
      (shown() as HTMLElement).style.transform.match(/-?\d+/g)!.map(Number);
    const move = async (x: number, y: number) => {
      vi.advanceTimersByTime(1000);
      point(x, y);
      await answer(click());
      return spot();
    };
    expect(await move(25, 33)).toEqual([43, 29]);
    const line = { text: "1.2M au front", small: "", sideX: 0, sideY: 0 };
    const color = { colorR: 1, colorG: 1, colorB: 1 };
    figures.push({ x: 60, y: 8, ...line, ...color });
    // The left side is off the screen: under the cursor.
    expect(await move(25, 28)).toEqual([43, 46]);
    figures.length = 0;
    expect(await move(25, 33)).toEqual([43, 51]);
    // One right under the cursor: past it.
    figures.push({ x: 60, y: 33, ...line, ...color });
    expect(await move(25, 28)).toEqual([43, 86]);
  });

  test("an answer that comes too late is not shown", async () => {
    point(25, 10);
    // Nothing for so long that the engine is asked again.
    vi.advanceTimersByTime(4000);
    point(25, 30);
    expect(asked).toHaveLength(2);
    const [late, last] = answers;
    last(click({ sent: 10_000 }));
    await vi.advanceTimersByTimeAsync(0);
    late(click());
    await vi.advanceTimersByTimeAsync(0);
    expect(lines()[0]).toBe("click_forecast.sent_in 1.0K 8");
  });

  test("away from the front, nothing is said, not even afterwards", async () => {
    await said(click());
    expect(shown()).not.toBeNull();
    vi.advanceTimersByTime(1000);
    point(25, 20);
    expect(asked).toHaveLength(2);
    vi.advanceTimersByTime(100);
    point(5, 15);
    expect(shown()).toBeNull();
    await answer(click());
    expect(shown()).toBeNull();
  });
});
