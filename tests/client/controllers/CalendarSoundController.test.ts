import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { seasonAt, YEAR_TICKS } from "@sovnation/engine-lib/game/Seasons";
import { CalendarSoundController } from "../../../src/client/controllers/CalendarSoundController";
import type { GameView } from "../../../src/client/view";
import { listenIn } from "../../util/soundStubs";

const PHASE = 300;
const TRUCE = 600;

describe("CalendarSoundController", () => {
  let heard: ReturnType<typeof listenIn>;
  let tick: number;
  let type: GameType;
  let seasons: boolean;
  let catchingUp: boolean;
  let minutes: number | undefined;
  /** Where the player's country is on a map 100 tiles high. */
  let y: number;
  let controller: CalendarSoundController;

  const game = {
    ticks: () => tick,
    width: () => 200,
    height: () => 100,
    isCatchingUp: () => catchingUp,
    inSpawnPhase: () => tick < PHASE,
    elapsedGameSeconds: () => (tick - PHASE) / 10,
    gameOver: () => minutes !== undefined && tick >= PHASE + minutes * 600,
    isSpawnImmunityActive: () => tick < PHASE + TRUCE,
    myPlayer: () => ({ nameLocation: () => ({ x: 100, y, size: 1 }) }),
    config: () => ({
      gameConfig: () => ({ gameType: type, maxTimerValue: minutes }),
      numSpawnPhaseTurns: () => PHASE,
      hasExtendedSpawnImmunity: () => true,
      seasonAt: (t: number) => (seasons ? seasonAt(t, 0) : null),
    }),
  } as unknown as GameView;

  const until = (t: number, by = 1) => {
    heard.cues.length = 0;
    for (; tick < t; tick += by) controller.tick();
    return [...heard.cues];
  };

  beforeEach(() => {
    heard = listenIn();
    [tick, type, seasons, catchingUp] = [0, GameType.Private, false, false];
    y = 25;
    minutes = undefined;
    controller = new CalendarSoundController(game);
  });

  afterEach(() => heard.stop());

  it("counts the last three seconds, and the start", () => {
    expect(until(PHASE - 31)).toEqual([]);
    expect(until(PHASE + 5)).toEqual(new Array(4).fill("state/count"));
    expect(until(PHASE + 50)).toEqual([]);
  });

  it("has nothing to count alone, nor for who comes in the middle", () => {
    type = GameType.Singleplayer;
    expect(until(PHASE + 5)).toEqual([]);
    type = GameType.Private;
    controller = new CalendarSoundController(game);
    expect(until(PHASE + 50)).toEqual([]);
  });

  it("says that the truce is over, once", () => {
    until(PHASE + 5);
    expect(until(PHASE + TRUCE + 50)).toEqual(["state/truce-over"]);
    expect(until(PHASE + TRUCE + 500)).toEqual([]);
  });

  it("counts the last ten seconds of a game with a clock", () => {
    minutes = 5;
    tick = PHASE + TRUCE;
    expect(until(PHASE + 2889)).toEqual([]);
    expect(until(PHASE + 3100)).toEqual(new Array(10).fill("state/count"));
  });

  it("turns with the year, the other way round in the south", () => {
    seasons = true;
    tick = PHASE + TRUCE;
    const year = () => until(tick + YEAR_TICKS, 10);
    expect(year()).toEqual(
      ["summer", "autumn", "winter", "spring"].map((s) => `world/${s}`),
    );
    y = 75;
    controller = new CalendarSoundController(game);
    expect(year()).toEqual(
      ["winter", "spring", "summer", "autumn"].map((s) => `world/${s}`),
    );
    // On the equator it is always summer.
    y = 51;
    expect(year()).toEqual([]);
  });

  it("is silent while the past goes by", () => {
    seasons = catchingUp = true;
    expect(until(YEAR_TICKS, 10).filter((c) => c !== "state/count")).toEqual(
      [],
    );
  });
});
