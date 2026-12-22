import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameEvent } from "@sovnation/shared/EventBus";

/** HUD elements (or, for "territory" and "nation", marks on the map) the tutorial can draw attention to. */
export type TutorialHighlight =
  | "territory"
  | "troops"
  | "troop_rate"
  | "attack_ratio"
  | "gold"
  | "city"
  | "port"
  | "defense_post"
  | "factory"
  | "warship"
  | "silo"
  | "atom"
  | "hydrogen"
  | "mirv"
  | "sam"
  | "nation"
  | "goal";

/** Emitted whenever the highlighted HUD element changes (null clears it). */
export class TutorialHighlightEvent implements GameEvent {
  constructor(public readonly target: TutorialHighlight | null) {}
}

/** Snapshot of the player's state that the steps are evaluated against. */
export interface TutorialContext {
  hasSpawned: boolean;
  /** Multiplayer: the spawn timer is still running, so attacking is blocked. */
  inSpawnPhase: boolean;
  /** Any outgoing attack, wilderness or player. */
  attacking: boolean;
  /** An attack of ours on a country is (or was seen) under way. */
  attackedNation: boolean;
  /** Seconds left of the opening truce, 0 once countries can be attacked. */
  truceLeft: number;
  /** The army was moved with G at least once. */
  armyMoved: boolean;
  /** The attack ratio changed this tick (slider drag or hotkey). */
  attackRatioMoved: boolean;
  nationsExist: boolean;
  cityDisabled: boolean;
  cities: number;
  defensePostDisabled: boolean;
  defensePosts: number;
  factoryDisabled: boolean;
  factories: number;
}

export interface TutorialStep {
  id: string;
  highlight?: TutorialHighlight;
  /**
   * Build steps: the unit this step asks for. While the player can't afford
   * it, the panel shows the generic earn-gold text instead of the step's own.
   */
  unit?: UnitType;
  /** Keybind action whose key is interpolated into the step text as {key}. */
  hotkey?: "buildCity" | "buildDefensePost" | "buildFactory";
  /** Steps that don't fit this game's config are skipped. Defaults to always. */
  applies?: (ctx: TutorialContext) => boolean;
  /** Informational steps complete when the player clicks "Got it". */
  manual?: true;
  isDone?: (ctx: TutorialContext) => boolean;
}

// SovNation (21 Dec 2026): the tutorial and the guide are one, ten sentences
// read while playing a real game. Nothing asks for what the game refuses at
// that moment: the attack waits for the end of the truce, a building for its
// price. What only explains pauses a solo game ("Got it" resumes it).
export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  // Waits out the multiplayer spawn timer too: the next step asks the
  // player to expand, which is impossible until the game actually starts.
  { id: "spawn", isDone: (c) => c.hasSpawned && !c.inSpawnPhase },
  // Keeps the spawn ring on the player's territory so they can find it.
  // Any attack counts so a player who hits a bot first doesn't get stuck.
  {
    id: "attack_wilderness",
    highlight: "territory",
    isDone: (c) => c.attacking,
  },
  {
    id: "attack_ratio",
    highlight: "attack_ratio",
    isDone: (c) => c.attackRatioMoved,
  },
  {
    id: "buy_city",
    highlight: "city",
    unit: UnitType.City,
    hotkey: "buildCity",
    applies: (c) => !c.cityDisabled,
    isDone: (c) => c.cities > 0,
  },
  { id: "army_g", isDone: (c) => c.armyMoved },
  // Marks the nearest nation and says where to read its mood.
  {
    id: "read_nations",
    highlight: "nation",
    applies: (c) => c.nationsExist,
    manual: true,
  },
  {
    id: "attack_nation",
    applies: (c) => c.nationsExist,
    isDone: (c) => c.attackedNation,
  },
  {
    id: "buy_factory",
    highlight: "factory",
    unit: UnitType.Factory,
    hotkey: "buildFactory",
    applies: (c) => !c.factoryDisabled,
    isDone: (c) => c.factories > 0,
  },
  {
    id: "buy_defense_post",
    highlight: "defense_post",
    unit: UnitType.DefensePost,
    hotkey: "buildDefensePost",
    applies: (c) => !c.defensePostDisabled,
    isDone: (c) => c.defensePosts > 0,
  },
  { id: "goal", highlight: "goal", manual: true },
];

/** Ticks a completed step stays on screen (with its checkmark) before advancing. */
export const STEP_DONE_LINGER_TICKS = 15;

/**
 * Cursor over the step list. Pure: feed it a context once per tick and read
 * back the current step. Steps whose `applies` is false for the current
 * context are skipped, so the visible count adapts to the game's config.
 */
export class TutorialProgress {
  private index = 0;
  /** Ticks since the current step completed, or null while it's pending. */
  private doneTicks: number | null = null;
  /**
   * Context snapshot used only for the step counter, taken on the first
   * update after the player has spawned (bots and nations all exist by
   * then). Bots/nations dying mid-game would otherwise shrink "Step n of N"
   * while the player is parked on an unrelated step; progression (skipping,
   * isDone) always uses the live context.
   */
  private countCtx: TutorialContext | null = null;

  constructor(
    private readonly steps: readonly TutorialStep[] = TUTORIAL_STEPS,
  ) {}

  current(): TutorialStep | null {
    return this.steps[this.index] ?? null;
  }

  finished(): boolean {
    return this.index >= this.steps.length;
  }

  stepDone(): boolean {
    return this.doneTicks !== null;
  }

  /** 1-based position of the current step among the steps that apply. */
  position(ctx: TutorialContext): number {
    return this.applicable(this.countCtx ?? ctx, this.index) + 1;
  }

  total(ctx: TutorialContext): number {
    return this.applicable(this.countCtx ?? ctx, this.steps.length);
  }

  /** Completes the current step if it's an informational ("Got it") one. */
  acknowledge(): void {
    const step = this.current();
    if (step?.manual && this.doneTicks === null) {
      this.doneTicks = 0;
    }
  }

  /**
   * Moves past the current step without completing it. With `ctx`, straight
   * to the next step that applies: a paused game sends no update() to do it.
   */
  skip(ctx: TutorialContext | null = null): void {
    if (this.finished()) return;
    this.index++;
    this.doneTicks = null;
    while (
      ctx !== null &&
      !this.finished() &&
      !this.stepApplies(this.index, ctx)
    ) {
      this.index++;
    }
  }

  update(ctx: TutorialContext): void {
    if (this.countCtx === null && ctx.hasSpawned) this.countCtx = ctx;
    if (this.doneTicks !== null) {
      this.doneTicks++;
      if (this.doneTicks < STEP_DONE_LINGER_TICKS) return;
      this.index++;
      this.doneTicks = null;
    }
    while (!this.finished() && !this.stepApplies(this.index, ctx)) {
      this.index++;
    }
    const step = this.current();
    if (step?.isDone?.(ctx)) {
      this.doneTicks = 0;
    }
  }

  private stepApplies(i: number, ctx: TutorialContext): boolean {
    return this.steps[i].applies?.(ctx) ?? true;
  }

  private applicable(ctx: TutorialContext, before: number): number {
    let n = 0;
    for (let i = 0; i < before; i++) {
      if (this.stepApplies(i, ctx)) n++;
    }
    return n;
  }
}
