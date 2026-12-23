import {
  type ArmyBoat,
  type ArmyColumn,
  ColumnState,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import {
  AttackingTroopsController,
  roughly,
} from "../../../src/client/controllers/AttackingTroopsController";
import type { MapRenderer } from "../../../src/client/render/gl";
import type { AttackTroopLabel } from "../../../src/client/render/gl/passes/WorldTextPass";
import type { UserSettings } from "../../../src/client/UserSettings";
import type { GameView } from "../../../src/client/view";

vi.mock("../../../src/client/Utils", async (whole) => ({
  ...(await whole<typeof import("../../../src/client/Utils")>()),
  translateText: (key: string, p?: { troops: string }) =>
    `${p?.troops} ${key.split(".")[1]}`,
}));

describe("the figure beside a front", () => {
  const ME = 1;
  const BOT = 9;
  /** The last tile of mine, on the left. */
  let border = 5;
  let tick = 0;
  let columns: ArmyColumn[] | null = null;
  let boats: ArmyBoat[] = [];
  let labels: readonly AttackTroopLabel[] = [];
  let frame: (() => void) | null = null;
  let figures: AttackingTroopsController;

  const column = (more: Partial<ArmyColumn> = {}): ArmyColumn => ({
    id: 4,
    attack: "a",
    owner: ME,
    target: 2,
    front: 12_000_000,
    coming: 32_000_000,
    state: ColumnState.Holds,
    at: 5,
    ...more,
  });
  /** A step of the armies, then a frame. */
  const step = (...now: ArmyColumn[]) => {
    tick += 5;
    columns = now;
    figures.tick();
    columns = null;
    figures.tick();
    frame!();
    return labels.map((l) => [l.text, l.small]);
  };

  beforeEach(() => {
    border = 5;
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => {
      frame = f;
      return 1;
    });
    const game = {
      ticks: () => tick,
      myPlayer: () => ({ smallID: () => ME }),
      playerBySmallID: (id: number) => ({
        isPlayer: () => true,
        type: () => (id === BOT ? "BOT" : "NATION"),
      }),
      // My land is to the left of the front, theirs to its right.
      isValidCoord: () => true,
      ref: (x: number) => x,
      ownerID: (t: number) => (t <= border ? ME : 2),
      x: (t: number) => t,
      y: () => 0,
      updatesSinceLastTick: () =>
        columns === null
          ? {}
          : { [GameUpdateType.ArmyField]: [{ columns, boats }] },
    } as unknown as GameView;
    figures = new AttackingTroopsController(
      game,
      new EventBus(),
      { attackingTroopsOverlay: () => true } as UserSettings,
      {
        setAttackTroopLabels: (l: AttackTroopLabel[]) => (labels = l),
      } as unknown as MapRenderer,
    );
    figures.init();
  });
  afterEach(() => vi.unstubAllGlobals());

  test("those at the front, those on the way, until all are there", () => {
    expect(step(column())).toEqual([["1.2M front", "3.2M coming"]]);
    expect(step(column({ front: 43_800_000, coming: 90_000 }))).toEqual([
      ["4.4M front", ""],
    ]);
    // Nobody there yet.
    expect(step(column({ front: 0 }))).toEqual([["3.2M coming", ""]]);
    expect(step()).toEqual([]);
  });

  test("who waits for a boat on my coast, and who still walks there", () => {
    const boat = { owner: ME, at: 5, to: 40, there: 0, coming: 900, left: 150 };
    boats = [boat, { ...boat, owner: 2 }];
    expect(step()).toEqual([["90 coming", ""]]);
    boats = [{ ...boat, there: 600, coming: 300 }];
    expect(step()).toEqual([["60 coast", "30 coming"]]);
    // On my land, not over the sea.
    expect(labels[0].sideX).toBe(-1);
    boats = [];
    expect(step()).toEqual([]);
  });

  test("mine, and those of a country that attacks me", () => {
    const theirs = { owner: 2, target: ME };
    expect(step(column(theirs))).toHaveLength(1);
    expect(step(column({ owner: 2, target: 3 }))).toHaveLength(0);
    expect(step(column({ owner: BOT, target: ME }))).toHaveLength(0);
    // Free land has nobody to compare with.
    expect(step(column({ target: 0 }))).toHaveLength(0);
  });

  test("the colour changes once they have done it for two seconds", () => {
    step(column());
    const grey = labels[0].colorR;
    step(column({ state: ColumnState.Advances }));
    step(column({ state: ColumnState.Advances }));
    expect(labels[0].colorR).toBe(grey);
    step(column());
    for (let i = 0; i < 5; i++) step(column({ state: ColumnState.Advances }));
    expect(labels[0].colorR).toBe(1);
  });

  test("it stands on the column's own side of the front", () => {
    step(column());
    expect([labels[0].sideX, labels[0].sideY]).toEqual([-1, 0]);
    step(column({ id: 5, owner: 2, target: ME }));
    expect([labels[0].sideX, labels[0].sideY]).toEqual([1, 0]);
  });

  test("it follows the front where it stands, without leaping about", () => {
    vi.useFakeTimers();
    const x = () => {
      vi.advanceTimersByTime(1000);
      frame!();
      return labels[0].x;
    };
    step(column());
    // The front's middle is told elsewhere, but it still runs here.
    step(column({ at: 30 }));
    expect(x()).toBe(5);
    border = 9;
    step(column({ at: 30 }));
    expect(x()).toBe(9);
    border = 6;
    step(column({ at: 30 }));
    expect(x()).toBe(6);
    // Too far away, or no front there any more: it goes there.
    step(column({ at: 90 }));
    expect(x()).toBe(90);
    vi.useRealTimers();
  });

  test("two figures are enough", () => {
    expect(roughly(3)).toBe("1");
    expect([270, 9_900, 283_000, 5_140_000, 99_600_000].map(roughly)).toEqual([
      "27",
      "990",
      "28K",
      "510K",
      "10M",
    ]);
  });
});
