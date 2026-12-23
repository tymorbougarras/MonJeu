import {
  GameType,
  PlayerBuildableUnitType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderNumber } from "@sovnation/engine-lib/Format";
import { EventBus } from "@sovnation/shared/EventBus";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { Controller } from "../../Controller";
import { KeyboardLayoutController } from "../../KeyboardLayout";
import { playCue } from "../../sound/CuePlayer";
import { GoToPlayerEvent } from "../../TransformHandler";
import { PauseGameIntentEvent } from "../../Transport";
import { UIState } from "../../UIState";
import { UserSettings } from "../../UserSettings";
import { prefersReducedMotion } from "../../utilities/ReducedMotion";
import {
  renderDuration,
  resolveKeybindLabel,
  textDirection,
  translateText,
} from "../../Utils";
import { GameView } from "../../view";
import { PlayerView } from "../../view/PlayerView";
import { BUILD_CATEGORIES, categoryOf } from "../BuildCategories";
import { roundNumber } from "../BuildFacts";
import { armyKeys } from "../HudKeys";
import { HUD_ICON_BUTTON } from "../HudModal";
import { truceSecondsLeft } from "../Refusal";
import { choosingStart } from "../StartPlaces";
import {
  TutorialContext,
  TutorialHighlight,
  TutorialHighlightEvent,
  TutorialProgress,
  TutorialStep,
} from "../Tutorial";

/** How often (in ticks) to ask the worker for current build costs. */
const COST_POLL_TICKS = 10;

/** Units whose costs the panel tracks (the build steps). */
const COST_POLL_TYPES = [
  UnitType.City,
  UnitType.Factory,
  UnitType.DefensePost,
] as const;

/** `unit_type.*` name key per build-step unit, for the earn-gold text. */
const UNIT_NAME_KEYS: Partial<Record<UnitType, string>> = {
  [UnitType.City]: "city",
  [UnitType.Factory]: "factory",
  [UnitType.DefensePost]: "defense_post",
};
/** How long the card takes to slide away after the X (ms). */
const LEAVE_MS = 220;
/** Ticks the "you're ready" message stays up before the panel closes. */
const COMPLETE_LINGER_TICKS = 50;

/** How often (in ticks) to recompute what we share a border with. */
const BORDER_REFRESH_TICKS = 10;

/** Steps that mark the nearest nation we border. */
const NATION_STEPS = new Set(["read_nations", "attack_nation"]);

/** Defaults shown when the player hasn't rebound the action (see UnitDisplay). */
const HOTKEY_FALLBACKS = {
  buildCity: "Digit1",
  buildFactory: "Digit2",
  buildDefensePost: "Digit4",
} as const;

@customElement("tutorial-panel")
export class TutorialPanel extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;
  public userSettings: UserSettings;
  public uiState: UIState;

  @state() private active = false;
  private closing = false;
  @state() private ctx: TutorialContext | null = null;

  private progress = new TutorialProgress();
  private started = false;
  private costs = new Map<UnitType, bigint>();
  private keybinds: Record<
    string,
    { key?: string; value?: string | string[] }
  > | null = null;
  private keyboardLayout = new KeyboardLayoutController(this);
  private mapMarksActive = false;
  /** Attack ratio as of the previous tick, to spot the slider moving. */
  private lastAttackRatio: number | null = null;
  /** smallIDs we share a border with; null until the first fetch lands. */
  private borderingIds: Set<number> | null = null;
  private borderFetch: Promise<void> | null = null;
  /** Latched: an attack of ours on a country was seen at least once. */
  private nationAttackSeen = false;
  /** Latched: G was held, then let go, at least once. */
  private armyMoveSeen = false;
  private armyHeldSeen = false;
  private completeTicks: number | null = null;
  private highlight: TutorialHighlight | null = null;
  /**
   * Solo: the game waits while a step that only explains is on screen (the
   * free land around was gone before a new player had read the first two),
   * and goes on at "Got it", Skip or the X.
   */
  @state() private readingPause = false;
  /** The explaining step the player resumed from: it pauses only once. */
  private readStep: string | null = null;

  createRenderRoot() {
    return this;
  }

  init() {
    const bus = this.eventBus;
    bus.on(PauseGameIntentEvent, this.onPause);
    return () => bus.off(PauseGameIntentEvent, this.onPause);
  }

  // Whoever resumes the game (P, the pause button), the step's pause is over.
  private readonly onPause = (e: PauseGameIntentEvent) => {
    if (e.paused) return;
    const step = this.progress.current();
    if (step?.manual) this.readStep = step.id;
    this.readingPause = false;
  };

  tick() {
    // Deferred to the first tick so every controller's init() has already
    // subscribed to TutorialStateEvent.
    if (!this.started) {
      this.started = true;
      // The steps walk a new game from its spawn; a resumed save is well
      // past that, and would hold the spawn ring up until the next attack.
      // The onboarding tutorial has its own guide (OnboardingOverlay).
      this.setActive(
        !this.userSettings.tutorialDismissed() &&
          !this.game.resumedFromSave() &&
          this.game.config().gameConfig().tutorial !== true,
      );
    }
    if (!this.active) return;
    // The start card holds this place until the player has chosen theirs.
    this.classList.toggle("sov-waiting", choosingStart(this.game));

    const player = this.game.myPlayer();
    if (
      this.game.config().isReplay() ||
      player === null ||
      (player.hasSpawned() && !player.isAlive())
    ) {
      this.setActive(false);
      return;
    }

    if (this.completeTicks !== null) {
      if (++this.completeTicks >= COMPLETE_LINGER_TICKS) this.dismissForever();
      return;
    }

    if (this.game.ticks() % COST_POLL_TICKS === 0) {
      player
        .buildables(undefined, COST_POLL_TYPES)
        .then((buildables) => {
          this.costs = new Map(buildables.map((b) => [b.type, b.cost]));
        })
        .catch((error) =>
          console.warn("Failed to refresh tutorial costs", error),
        );
    }

    const ctx = this.buildContext(player);
    const wasDone = this.progress.stepDone();
    this.progress.update(ctx);
    if (!wasDone && this.progress.stepDone()) playCue("ui/done");
    this.ctx = ctx;

    const step = this.progress.current();
    if (step && NATION_STEPS.has(step.id)) {
      this.refreshBordering(player);
    }
    if (
      step?.manual === true &&
      !this.progress.stepDone() &&
      !this.readingPause &&
      this.readStep !== step.id &&
      this.game.config().gameConfig().gameType === GameType.Singleplayer
    ) {
      this.readingPause = true;
      this.eventBus.emit(new PauseGameIntentEvent(true));
    }
    this.pointAtStep();
  }

  /** Lights up what the current step speaks of, on the HUD and the map. */
  private pointAtStep() {
    if (this.progress.finished()) {
      this.completeTicks = 0;
      this.setHighlight(null);
      return;
    }
    const step = this.progress.current();
    const target =
      step && !this.progress.stepDone() ? (step.highlight ?? null) : null;
    this.setHighlight(target);
    this.syncMapMarkers(target);
    // A scenario nation's spawn tile is just the first tile of its land, so
    // a ring there would mark a random spot.
    this.game.setOwnSpawnRing(
      target === "territory" && !this.game.startedFromScenario(),
    );
  }

  /**
   * Marks the nation to read with the target crosshair; as it dies or is
   * captured, the next nearest takes its place.
   */
  private syncMapMarkers(target: TutorialHighlight | null) {
    if (target !== "nation") {
      if (this.mapMarksActive) {
        this.mapMarksActive = false;
        this.game.setMarkedPlayers(null);
      }
      return;
    }
    const player = this.game.myPlayer();
    if (player === null) return;
    // Name locations are the position anchor; they're recomputed every ~3s.
    // Keep the last set while ours is missing rather than flashing empty.
    const me = player.nameLocation();
    if (!me || (me.x === 0 && me.y === 0)) return;
    const ids = this.nationTarget(me);
    this.game.setMarkedPlayers(new Set(ids));
    this.mapMarksActive = true;
  }

  /** Living players of `type` sorted nearest to `me` first. */
  private nearest(type: PlayerType, me: { x: number; y: number }): number[] {
    const candidates: { id: number; distSquared: number }[] = [];
    for (const p of this.game.playerViews()) {
      if (p.type() !== type || !p.isAlive()) continue;
      const loc = p.nameLocation();
      if (!loc || (loc.x === 0 && loc.y === 0)) continue;
      const dx = loc.x - me.x;
      const dy = loc.y - me.y;
      candidates.push({ id: p.smallID(), distSquared: dx * dx + dy * dy });
    }
    candidates.sort((a, b) => a.distSquared - b.distSquared);
    return candidates.map((c) => c.id);
  }

  /** Nations step: the nearest nation we border, else the nearest one. */
  private nationTarget(me: { x: number; y: number }): number[] {
    const nations = this.nearest(PlayerType.Nation, me);
    const bordering = this.borderingIds;
    const near =
      bordering === null ? [] : nations.filter((id) => bordering.has(id));
    return (near.length > 0 ? near : nations).slice(0, 1);
  }

  /**
   * Recompute (once a second, one fetch in flight) who we share a border
   * with.
   */
  private refreshBordering(player: PlayerView) {
    if (
      this.game.ticks() % BORDER_REFRESH_TICKS !== 0 ||
      this.borderFetch !== null
    )
      return;
    this.borderFetch = player.borderTiles().then((bt) => {
      this.borderFetch = null;
      const myID = player.smallID();
      const ids = new Set<number>();
      for (const tile of bt.borderTiles) {
        for (const n of this.game.neighbors(tile)) {
          const owner = this.game.ownerID(n);
          if (owner !== 0 && owner !== myID) ids.add(owner);
        }
      }
      this.borderingIds = ids;
    });
  }

  /**
   * Where the Go-to button flies the camera: our own territory during the
   * spawn-ring step, otherwise the nearest marked player (the marked set is
   * built nearest-first). Null when the step points at nothing on the map.
   */
  private goToTarget(): PlayerView | null {
    if (this.highlight === "territory") return this.game.myPlayer();
    const id = this.game.markedPlayers()?.values().next().value;
    if (id === undefined) return null;
    const p = this.game.playerBySmallID(id);
    return p.isPlayer() ? (p as PlayerView) : null;
  }

  /** The step ends when G is let go: its text says what to do till then. */
  private armyWasMoved(): boolean {
    const held = this.uiState.armyHold === true;
    if (this.armyHeldSeen && !held) this.armyMoveSeen = true;
    this.armyHeldSeen ||= held;
    return this.armyMoveSeen;
  }

  private buildContext(player: PlayerView): TutorialContext {
    const attacks = player.outgoingAttacks();
    const attackRatio = this.uiState.attackRatio;
    const attackRatioMoved =
      this.lastAttackRatio !== null && attackRatio !== this.lastAttackRatio;
    this.lastAttackRatio = attackRatio;
    const choosing = this.game.inSpawnPhase();
    return {
      hasSpawned: player.hasSpawned(),
      inSpawnPhase: this.game.inSpawnPhase(),
      attacking: attacks.length > 0,
      attackedNation: (this.nationAttackSeen ||= attacks.some(
        (a) => a.targetID !== 0,
      )),
      truceLeft: truceSecondsLeft(this.game),
      armyMoved: this.armyWasMoved(),
      attackRatioMoved,
      // While starting places are being chosen nobody holds land yet: a
      // nation that has not spawned still counts, or the step total would
      // jump the moment they appear.
      nationsExist: this.game
        .playerViews()
        .some(
          (p) => p.type() === PlayerType.Nation && (choosing || p.isAlive()),
        ),
      cityDisabled: this.game.config().isUnitDisabled(UnitType.City),
      cities: player.units(UnitType.City).length,
      defensePostDisabled: this.game
        .config()
        .isUnitDisabled(UnitType.DefensePost),
      defensePosts: player.units(UnitType.DefensePost).length,
      factoryDisabled: this.game.config().isUnitDisabled(UnitType.Factory),
      factories: player.units(UnitType.Factory).length,
    };
  }

  private hotkeyFor(step: TutorialStep): string {
    if (!step.hotkey) return "";
    // SovNation build bar: the digits open a category, then pick its item.
    if (step.unit !== undefined) {
      const cat = categoryOf(step.unit as PlayerBuildableUnitType);
      if (cat >= 0) {
        const item = BUILD_CATEGORIES[cat].items.findIndex(
          (i) => i.type === step.unit,
        );
        if (item >= 0) return `${cat + 1} → ${item + 1}`;
      }
    }
    this.keybinds ??= this.userSettings.parsedUserKeybinds();
    const entry = this.keybinds[step.hotkey];
    const defaultCode = HOTKEY_FALLBACKS[step.hotkey] || "";
    return resolveKeybindLabel(entry, defaultCode, this.keyboardLayout.map);
  }

  private setHighlight(target: TutorialHighlight | null) {
    if (this.highlight === target) return;
    this.highlight = target;
    this.eventBus.emit(new TutorialHighlightEvent(target));
  }

  private setActive(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    // The host sits in the bottom HUD column above the control panel; leave
    // the flow when hidden so it doesn't add a gap there.
    this.classList.toggle("hidden", !active);
    if (!active) {
      this.resumeAfterReading();
      this.setHighlight(null);
      this.syncMapMarkers(null);
      this.game.setOwnSpawnRing(false);
    }
  }

  /** Lets the game go on if a reading step had paused it. */
  private resumeAfterReading() {
    if (!this.readingPause) return;
    this.readingPause = false;
    this.eventBus.emit(new PauseGameIntentEvent(false));
  }

  /** Drawn at once: a paused game sends no tick to do it. */
  private skipStep() {
    this.resumeAfterReading();
    this.progress.skip(this.ctx);
    this.pointAtStep();
    this.requestUpdate();
  }

  private acknowledgeStep() {
    this.progress.acknowledge();
    this.resumeAfterReading();
    this.requestUpdate();
  }

  private dismissForever() {
    this.userSettings.setTutorialDismissed(true);
    this.setActive(false);
  }

  /**
   * The X: one click and the tutorial is gone, for good (it comes back
   * only from the tutorial button of the solo menu). The card slides away
   * first.
   */
  private closeNow() {
    if (this.closing) return;
    this.closing = true;
    this.resumeAfterReading();
    this.userSettings.setTutorialDismissed(true);
    if (prefersReducedMotion()) {
      this.setActive(false);
      return;
    }
    this.classList.add("sov-leaving");
    setTimeout(() => {
      this.classList.remove("sov-leaving");
      this.setActive(false);
    }, LEAVE_MS);
  }

  render() {
    if (!this.active) return nothing;
    return html`
      <div
        dir=${textDirection()}
        class="hud-panel sov-guide pointer-events-auto"
        @contextmenu=${(e: MouseEvent) => e.preventDefault()}
      >
        ${this.ctx ? this.renderProgress(this.ctx) : nothing}
        <div class="sov-guide-head">
          <span class="sov-guide-title"
            >${translateText("tutorial.title")}</span
          >
          <span class="sov-guide-count" data-step-counter>
            ${
              this.ctx && !this.progress.finished()
                ? this.counterText(this.ctx)
                : nothing
            }
          </span>
          <button
            class="${HUD_ICON_BUTTON} sov-guide-close"
            title=${translateText("tutorial.close")}
            aria-label=${translateText("tutorial.close")}
            @click=${() => this.closeNow()}
          >
            <of-icon name="close" size="14"></of-icon>
          </button>
        </div>
        ${this.renderStep()} ${this.renderActions()}
      </div>
    `;
  }

  /** Its height, so your attacks under way sit above it (styles/da/hud.css). */
  updated() {
    document.documentElement.style.setProperty(
      "--sov-guide-h",
      `${this.active ? Math.round(this.offsetHeight * (this.currentCSSZoom ?? 1)) + 8 : 0}px`,
    );
  }

  /** "Step 2 of 22"; once finished, the last step rather than one past it. */
  private counterText(ctx: TutorialContext): string {
    const total = this.progress.total(ctx);
    return translateText("tutorial.step_counter", {
      current: Math.min(this.progress.position(ctx), total),
      total,
    });
  }

  private renderProgress(ctx: TutorialContext) {
    const total = this.progress.total(ctx);
    // Once finished, position() is one past the last step, so the line fills.
    const completed =
      this.progress.position(ctx) - 1 + (this.progress.stepDone() ? 1 : 0);
    return html`
      <div
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax=${total}
        aria-valuenow=${completed}
        aria-valuetext=${this.counterText(ctx)}
        aria-label=${translateText("tutorial.title")}
        class="sov-guide-bar"
      >
        <div style="width: ${(completed / total) * 100}%"></div>
      </div>
    `;
  }

  /**
   * Skip / Got it / Go to, while the step is live.
   */
  private renderActions() {
    const step = this.progress.current();
    if (
      step === null ||
      this.completeTicks !== null ||
      this.progress.stepDone()
    )
      return nothing;
    const goTo = this.goToTarget();
    return html`
      <div class="sov-guide-actions">
        <button class="sov-guide-btn" @click=${() => this.skipStep()}>
          ${translateText("tutorial.skip")}
        </button>
        ${
          step.manual
            ? html`<button
                class="sov-guide-btn is-main"
                @click=${() => this.acknowledgeStep()}
              >
                ${translateText("tutorial.got_it")}
              </button>`
            : nothing
        }
        ${
          goTo
            ? html`<button
                class="sov-guide-btn is-main"
                @click=${() => this.eventBus.emit(new GoToPlayerEvent(goTo))}
              >
                ${translateText("tutorial.go_to")}
              </button>`
            : nothing
        }
      </div>
    `;
  }

  private renderStep() {
    if (this.completeTicks !== null) {
      return html`<p class="sov-guide-text">
        ${translateText("tutorial.complete")}
      </p>`;
    }
    const step = this.progress.current();
    if (step === null) return nothing;
    const done = this.progress.stepDone();
    return html`
      <p
        class="sov-guide-text ${done ? "is-done" : ""}"
        ?data-step-done=${done}
      >
        ${
          done
            ? html`<of-icon name="check" size="16" class="mt-0.5"></of-icon>`
            : nothing
        }
        <span dir="auto">${this.stepText(step, done)}</span>
      </p>
      ${
        this.readingPause && !done
          ? html`<p data-reading-pause class="sov-guide-note">
              ${translateText("tutorial.reading_pause")}
            </p>`
          : nothing
      }
    `;
  }

  private stepText(step: TutorialStep, done: boolean): string {
    // Multiplayer: the spot is picked but the spawn timer is still running,
    // so don't keep asking the player to pick one.
    if (!done && step.id === "spawn" && this.ctx?.hasSpawned) {
      return translateText("tutorial.step.spawn_wait");
    }
    // Build steps: until the unit is affordable, ask for gold instead of
    // telling the player to build something they can't.
    const cost =
      step.unit !== undefined ? this.costs.get(step.unit) : undefined;
    if (
      !done &&
      cost !== undefined &&
      (this.game.myPlayer()?.gold() ?? 0n) < cost
    ) {
      return translateText("tutorial.step.earn_gold", {
        unit: translateText(`unit_type.${UNIT_NAME_KEYS[step.unit!]}`),
        cost: renderNumber(cost),
      });
    }
    // No country can be attacked while the truce holds: count it down.
    const truceLeft = this.ctx?.truceLeft ?? 0;
    if (!done && step.id === "attack_nation" && truceLeft > 0) {
      return translateText("tutorial.step.truce_wait", {
        time: renderDuration(truceLeft),
      });
    }
    return translateText(`tutorial.step.${step.id}`, {
      key: this.hotkeyFor(step),
      ...armyKeys(),
      troops: roundNumber(this.game.config().cityTroopIncrease() / 10),
    });
  }
}
