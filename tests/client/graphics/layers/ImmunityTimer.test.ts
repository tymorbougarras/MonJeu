import { GameMode } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ImmunityBarVisibleEvent } from "../../../../src/client/hud/layers/ImmunityTimer";
import type { ImmunityTimer } from "../../../../src/client/hud/layers/ImmunityTimer";
import type { GameView } from "../../../../src/client/view";

function makeGame({
  gameMode = GameMode.FFA,
  inSpawnPhase = false,
  hasExtendedSpawnImmunity = true,
  /** The tick the start phase really ended at. */
  startTick = 10,
  spawnImmunityDuration = 20,
  ticks = 20,
} = {}): GameView {
  return {
    config: () => ({
      gameConfig: () => ({ gameMode }),
      hasExtendedSpawnImmunity: () => hasExtendedSpawnImmunity,
      // Planned, whatever the player did.
      numSpawnPhaseTurns: () => 10,
      spawnImmunityDuration: () => spawnImmunityDuration,
    }),
    inSpawnPhase: () => inSpawnPhase,
    ticks: () => ticks,
    ticksSinceStart: () => (inSpawnPhase ? 0 : Math.max(0, ticks - startTick)),
  } as unknown as GameView;
}

describe("ImmunityTimer", () => {
  let timer: ImmunityTimer;
  let eventBus: EventBus;
  let visibility: ImmunityBarVisibleEvent[];

  beforeEach(() => {
    timer = document.createElement("immunity-timer") as ImmunityTimer;
    eventBus = new EventBus();
    visibility = [];
    eventBus.on(ImmunityBarVisibleEvent, (e) => visibility.push(e));
    timer.eventBus = eventBus;
    document.body.appendChild(timer);
  });

  afterEach(() => {
    timer.dispose();
    timer.remove();
  });

  it("emits ImmunityBarVisibleEvent(true) and renders progress bar during extended immunity", async () => {
    timer.game = makeGame({
      gameMode: GameMode.Team,
      inSpawnPhase: false,
      hasExtendedSpawnImmunity: true,
      startTick: 10,
      spawnImmunityDuration: 20,
      ticks: 20,
    });

    timer.init();
    timer.tick();
    timer.tick();
    await timer.updateComplete;

    const bar = timer.querySelector<HTMLElement>('div[style*="width:"]');
    expect(bar).not.toBeNull();
    expect(bar?.style.width).toBe("50%");
    expect(timer.style.top).toBe("7px");
    expect(visibility.map((v) => v.visible)).toEqual([true]);
  });

  it("follows the real truce when a solo player chose their start late", async () => {
    timer.game = makeGame({ startTick: 100, ticks: 105 });
    timer.init();
    timer.tick();
    await timer.updateComplete;
    expect(
      timer.querySelector<HTMLElement>('div[style*="width:"]')?.style.width,
    ).toBe("25%");

    timer.game = makeGame({ startTick: 100, ticks: 120 });
    timer.tick();
    await timer.updateComplete;
    expect(timer.querySelector('div[style*="width:"]')).toBeNull();
  });

  it("emits ImmunityBarVisibleEvent(false) on first tick when extended immunity is inactive", async () => {
    timer.game = makeGame({ hasExtendedSpawnImmunity: false });

    timer.init();
    timer.tick();
    timer.tick();
    await timer.updateComplete;

    expect(timer.querySelector('div[style*="width:"]')).toBeNull();
    expect(timer.style.top).toBe("0px");
    expect(visibility.map((v) => v.visible)).toEqual([false]);
  });

  it("emits ImmunityBarVisibleEvent(false) during spawn phase and after immunity expires", async () => {
    timer.game = makeGame({ inSpawnPhase: true, ticks: 5 });

    timer.init();
    timer.tick();
    await timer.updateComplete;
    expect(visibility.map((v) => v.visible)).toEqual([false]);
    expect(timer.querySelector('div[style*="width:"]')).toBeNull();

    timer.dispose();
    timer.game = makeGame({
      inSpawnPhase: false,
      startTick: 10,
      spawnImmunityDuration: 20,
      ticks: 30,
    });

    timer.init();
    timer.tick();
    await timer.updateComplete;
    expect(visibility.map((v) => v.visible)).toEqual([false, false]);
    expect(timer.querySelector('div[style*="width:"]')).toBeNull();
  });

  it("re-emits initial ImmunityBarVisibleEvent across dispose and re-init cycles", async () => {
    timer.game = makeGame({ gameMode: GameMode.Team, ticks: 15 });

    timer.init();
    timer.tick();
    await timer.updateComplete;
    expect(visibility.map((v) => v.visible)).toEqual([true]);
    expect(timer.style.top).toBe("7px");
    expect(timer.querySelector('div[style*="width:"]')).not.toBeNull();

    timer.dispose();
    await timer.updateComplete;
    expect(timer.style.top).toBe("0px");
    expect(timer.querySelector('div[style*="width:"]')).toBeNull();
    expect(visibility.map((v) => v.visible)).toEqual([true]);

    timer.init();
    timer.tick();
    await timer.updateComplete;
    expect(visibility.map((v) => v.visible)).toEqual([true, true]);
    expect(timer.querySelector('div[style*="width:"]')).not.toBeNull();

    timer.dispose();
    timer.game = makeGame({ inSpawnPhase: true, ticks: 5 });
    timer.init();
    timer.tick();
    await timer.updateComplete;
    expect(visibility.map((v) => v.visible)).toEqual([true, true, false]);
    expect(timer.style.top).toBe("0px");
    expect(timer.querySelector('div[style*="width:"]')).toBeNull();
  });

  it("ignores ticks when inactive and respects generation-scoped disposer", async () => {
    timer.game = makeGame({ ticks: 20 });

    timer.tick();
    expect(visibility).toHaveLength(0);

    const disposeFirst = timer.init();
    timer.tick();
    expect(visibility.map((v) => v.visible)).toEqual([true]);

    timer.dispose();
    const disposeSecond = timer.init();
    disposeFirst();

    timer.tick();
    await timer.updateComplete;
    expect(visibility.map((v) => v.visible)).toEqual([true, true]);
    expect(timer.querySelector('div[style*="width:"]')).not.toBeNull();

    disposeSecond();
    timer.tick();
    await timer.updateComplete;
    expect(visibility.map((v) => v.visible)).toEqual([true, true]);
    expect(timer.querySelector('div[style*="width:"]')).toBeNull();
  });
});
