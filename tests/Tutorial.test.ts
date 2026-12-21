import {
  STEP_DONE_LINGER_TICKS,
  TUTORIAL_STEPS,
  TutorialContext,
  TutorialProgress,
} from "../src/client/hud/Tutorial";

function ctx(overrides: Partial<TutorialContext> = {}): TutorialContext {
  return {
    hasSpawned: false,
    inSpawnPhase: false,
    attacking: false,
    attackedNation: false,
    truceLeft: 0,
    armyMoved: false,
    attackRatioMoved: false,
    nationsExist: true,
    cityDisabled: false,
    cities: 0,
    defensePostDisabled: false,
    defensePosts: 0,
    factoryDisabled: false,
    factories: 0,
    ...overrides,
  };
}

// Feed the same context until the completed step has lingered and advanced.
function settle(progress: TutorialProgress, c: TutorialContext) {
  for (let i = 0; i <= STEP_DONE_LINGER_TICKS; i++) progress.update(c);
}

describe("TutorialProgress", () => {
  it("walks the ten steps in order as the player acts", () => {
    const p = new TutorialProgress();
    const seen: (string | undefined)[] = [];
    // What the player has done when each step completes, in order.
    const doing: Partial<TutorialContext>[] = [
      { hasSpawned: true },
      { attacking: true },
      { attackRatioMoved: true },
      { cities: 1 },
      { armyMoved: true },
      {},
      { attackedNation: true },
      { factories: 1 },
      { defensePosts: 1 },
      {},
    ];
    let state: Partial<TutorialContext> = {};
    p.update(ctx());
    for (const step of doing) {
      seen.push(p.current()?.id);
      expect(p.stepDone()).toBe(false);
      state = { ...state, ...step };
      if (p.current()?.manual) p.acknowledge();
      settle(p, ctx(state));
    }
    expect(seen).toEqual([
      "spawn",
      "attack_wilderness",
      "attack_ratio",
      "buy_city",
      "army_g",
      "read_nations",
      "attack_nation",
      "buy_factory",
      "buy_defense_post",
      "goal",
    ]);
    expect(p.finished()).toBe(true);
  });

  it("holds the spawn step until the multiplayer spawn timer ends", () => {
    const p = new TutorialProgress();
    // Spot picked, but the spawn phase is still running: stay put.
    for (let i = 0; i < 100; i++) {
      p.update(ctx({ hasSpawned: true, inSpawnPhase: true }));
    }
    expect(p.current()?.id).toBe("spawn");
    expect(p.stepDone()).toBe(false);

    settle(p, ctx({ hasSpawned: true }));
    expect(p.current()?.id).toBe("attack_wilderness");
  });

  it("lingers on a completed step before advancing", () => {
    const p = new TutorialProgress();
    p.update(ctx({ hasSpawned: true }));
    for (let i = 1; i < STEP_DONE_LINGER_TICKS; i++) {
      p.update(ctx({ hasSpawned: true }));
      expect(p.current()?.id).toBe("spawn");
    }
    p.update(ctx({ hasSpawned: true }));
    expect(p.current()?.id).toBe("attack_wilderness");
  });

  it("only advances informational steps on acknowledge", () => {
    const goal = TUTORIAL_STEPS.filter((s) => s.id === "read_nations");
    const p = new TutorialProgress(goal);
    for (let i = 0; i < 100; i++) p.update(ctx());
    expect(p.current()?.id).toBe("read_nations");
    expect(p.stepDone()).toBe(false);

    p.acknowledge();
    expect(p.stepDone()).toBe(true);
    settle(p, ctx());
    expect(p.finished()).toBe(true);
  });

  it("ignores acknowledge on action steps", () => {
    const p = new TutorialProgress();
    p.update(ctx());
    p.acknowledge();
    expect(p.stepDone()).toBe(false);
  });

  it("does not take an attack on free land for one on a nation", () => {
    const p = new TutorialProgress(
      TUTORIAL_STEPS.filter((s) => s.id === "attack_nation"),
    );
    for (let i = 0; i < 100; i++) p.update(ctx({ attacking: true }));
    expect(p.stepDone()).toBe(false);
    p.update(ctx({ attackedNation: true }));
    expect(p.stepDone()).toBe(true);
  });

  it("skips steps that don't apply to the game and counts only the rest", () => {
    const p = new TutorialProgress();
    const c = ctx({
      hasSpawned: true,
      attacking: true,
      nationsExist: false,
      cityDisabled: true,
      defensePostDisabled: true,
      factoryDisabled: true,
    });
    // spawn, attack_wilderness, attack_ratio, army_g, goal.
    expect(p.total(c)).toBe(5);
    settle(p, c);
    settle(p, c);
    expect(p.current()?.id).toBe("attack_ratio");
    expect(p.position(c)).toBe(3);
    settle(p, { ...c, attackRatioMoved: true });
    expect(p.current()?.id).toBe("army_g");
    settle(p, { ...c, armyMoved: true });
    expect(p.current()?.id).toBe("goal");
    expect(p.position(c)).toBe(5);
  });

  it("is ten sentences long", () => {
    expect(TUTORIAL_STEPS).toHaveLength(10);
  });
});

describe("TutorialProgress.skip", () => {
  it("moves past the current step without completing it", () => {
    const p = new TutorialProgress();
    p.update(ctx());
    p.skip();
    expect(p.stepDone()).toBe(false);
    p.update(ctx());
    expect(p.current()?.id).toBe("attack_wilderness");

    // Skipping lands on the next *applicable* step.
    p.skip();
    p.skip();
    p.update(ctx({ cityDisabled: true }));
    expect(p.current()?.id).toBe("army_g");
  });

  it("can skip through to the end", () => {
    const p = new TutorialProgress();
    for (let i = 0; i < TUTORIAL_STEPS.length; i++) p.skip();
    p.update(ctx());
    expect(p.finished()).toBe(true);
    p.skip();
    expect(p.finished()).toBe(true);
  });
});

describe("TutorialProgress step counter", () => {
  it("doesn't shrink when the nations die off mid-game", () => {
    const p = new TutorialProgress();
    // Pre-spawn ticks (nothing spawned yet) must not freeze the counter.
    p.update(ctx({ nationsExist: false }));
    const before = ctx({ hasSpawned: true });
    p.update(before);
    const total = p.total(before);
    expect(total).toBe(TUTORIAL_STEPS.length);

    const after = ctx({ hasSpawned: true, nationsExist: false });
    p.update(after);
    expect(p.total(after)).toBe(total);
    expect(p.position(after)).toBeGreaterThanOrEqual(1);
  });
});
