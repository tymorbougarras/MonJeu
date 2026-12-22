import { GameType } from "@sovnation/engine-api/game/GameTypes";
import type { ClientID, GameStartInfo } from "@sovnation/engine-api/Schemas";
import { EventBus } from "@sovnation/shared/EventBus";
import { LitElement } from "lit";
import { customElement } from "lit/decorators.js";
import type { CheatPlace } from "../../cheats/CheatDesk";
import { type CheatArrival, liftCurtain } from "../../cheats/CheatRestart";
import type { CheatConsole } from "../../cheats/ui/CheatConsole";
import type { Tab } from "../../cheats/ui/Picks";
import { Controller } from "../../Controller";
import { AttackRatioEvent, ReplaySpeedChangeEvent } from "../../InputHandler";
import type { MapRenderer } from "../../render/gl";
import type { TransformHandler } from "../../TransformHandler";
import { PauseGameIntentEvent } from "../../Transport";
import type { UIState } from "../../UIState";
import { GameView } from "../../view";

/** Typed on the keyboard during a solo game, it opens the test panel. */
export const CHEAT_CODE = "tymortatamort";
/** From this many letters on, the keys are the code's and not the game's: a T
 *  then a Y is somebody who sends fewer soldiers, then more. */
const OWN_FROM = 3;
/** Opens and closes it once the code has been typed in this browser. */
const CHEAT_KEY = "Tab";
const KNOWN_KEY = "sov-cheat-code-known";
/** How close, in pixels a tile, a country is looked at on arriving in it. */
const HOME_SCALE = { min: 0.5, max: 2.6 };

/** What the panel needs of the game, beyond the game itself. */
export interface CheatGame {
  start: GameStartInfo;
  clientID: ClientID;
  autosaveID: string;
  /** This game goes on from another one (CheatRestart.ts). */
  arrival?: CheatArrival;
}

/**
 * SovNation's solo test panel, or rather its door: type the code during a
 * solo game and the panel itself is loaded (cheats/ui/CheatConsole.ts). From
 * then on Tab opens and closes it, in every solo game of this browser. Until
 * then a game carries nothing of it but this listener.
 *
 * From the second letter of the code on, the letters stop reaching the
 * game's hotkeys, so typing it does not fire half of them.
 */
@customElement("cheat-panel")
export class CheatPanel extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;
  public transformHandler: TransformHandler;
  public uiState: UIState;
  public view: MapRenderer;
  public cheatGame: CheatGame | null = null;

  private console: CheatConsole | null = null;
  private loading: Promise<CheatConsole | null> | null = null;
  /** The game this door belongs to is over: what loads late is dropped. */
  private gone = false;
  private arrival: CheatArrival | null = null;
  private progress = 0;
  private swallowed = new Set<string>();
  // The code's first letters still reach the game (T and Y lower and raise the
  // attack ratio by default): what they changed is undone once it is complete.
  private ratioDrift = 0;

  createRenderRoot() {
    return this;
  }

  init() {
    this.gone = false;
    this.progress = 0;
    this.ratioDrift = 0;
    this.arrival = this.cheatGame?.arrival ?? null;
    window.addEventListener("keydown", this.onKeyDown, { capture: true });
    window.addEventListener("keyup", this.onKeyUp, { capture: true });
    this.eventBus.on(AttackRatioEvent, this.onAttackRatio);
    // A game resumed with switches on says so.
    if (this.isSolo() && this.game.config().cheats?.() !== undefined) {
      void this.load();
    }
    return () => {
      window.removeEventListener("keydown", this.onKeyDown, { capture: true });
      window.removeEventListener("keyup", this.onKeyUp, { capture: true });
      this.eventBus.off(AttackRatioEvent, this.onAttackRatio);
      this.gone = true;
      this.console?.dispose();
      this.console = null;
      this.loading = null;
    };
  }

  tick() {
    if (this.arrival !== null) this.arrive(this.arrival);
    this.console?.tick();
  }

  // ------------------------------------------------------------- the panel

  private isSolo(): boolean {
    return this.game?.config().gameConfig().gameType === GameType.Singleplayer;
  }

  /** The panel, loaded once; null when it can't be. */
  private load(): Promise<CheatConsole | null> {
    this.loading ??= this.build().catch((err: unknown) => {
      console.error("The test panel could not be loaded", err);
      this.loading = null;
      return null;
    });
    return this.loading;
  }

  private async build(): Promise<CheatConsole | null> {
    const { cheatGame, game, eventBus, uiState: ui, view } = this;
    if (cheatGame === null) return null;
    await import("../../cheats/ui/CheatConsole");
    if (this.gone) return null;
    const { start, clientID, autosaveID } = cheatGame;
    const camera = this.transformHandler;
    const place: CheatPlace = {
      ...{ game, eventBus, camera, ui, view },
      ...{ start, clientID, autosaveID },
    };
    const panel = document.createElement("cheat-console");
    panel.begin(place);
    this.append(panel);
    this.console = panel;
    return panel;
  }

  private async open(tab?: Tab): Promise<void> {
    (await this.load())?.show(tab);
  }

  private async toggle(): Promise<void> {
    (await this.load())?.toggle();
  }

  /** The first tick of a game that goes on from another one: the player is
   *  put back where they were, then the curtain goes up. */
  private arrive(arrival: CheatArrival): void {
    this.arrival = null;
    const { camera, speed, paused } = arrival;
    if (camera !== null) {
      this.transformHandler.lookAt(camera.x, camera.y, camera.scale);
    } else this.lookAtHome();
    this.eventBus.emit(new ReplaySpeedChangeEvent(speed));
    // A resumed game opens paused (LocalServer).
    if (!paused) this.eventBus.emit(new PauseGameIntentEvent(false));
    void this.load().then((panel) => {
      panel?.arrive(arrival);
      // Two frames: the map under the curtain is drawn.
      requestAnimationFrame(() => requestAnimationFrame(liftCurtain));
    });
  }

  /** A country the player has never seen: all of it, and what is around. */
  private lookAtHome(): void {
    const me = this.game.myPlayer();
    const at = me?.nameLocation();
    if (!me || at === undefined) return;
    const across = 2 * Math.sqrt(me.numTilesOwned());
    const room = Math.min(window.innerWidth, window.innerHeight);
    const scale = Math.max(HOME_SCALE.min, room / Math.max(1, across));
    this.transformHandler.lookAt(at.x, at.y, Math.min(HOME_SCALE.max, scale));
  }

  // -------------------------------------------------------------- keyboard

  private onAttackRatio = (e: AttackRatioEvent) => {
    if (this.progress > 0) this.ratioDrift += e.attackRatio;
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.isSolo()) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.console?.isBare === true) {
      if (e.key !== "Escape" && e.key !== CHEAT_KEY) return;
      this.swallow(e);
      this.console.setBare(false);
      return;
    }
    if (writes(e.target)) return;
    if (e.key === CHEAT_KEY && !e.shiftKey && isKnown() && !dialogOpen()) {
      this.swallow(e);
      if (!e.repeat) void this.toggle();
      return;
    }
    const key = e.key.toLowerCase();
    if (key.length !== 1) return;
    if (key === CHEAT_CODE[this.progress]) {
      this.progress++;
    } else {
      this.progress = key === CHEAT_CODE[0] ? 1 : 0;
      this.ratioDrift = 0;
    }
    if (this.progress >= OWN_FROM) this.swallow(e);
    if (this.progress === CHEAT_CODE.length) {
      this.progress = 0;
      const drift = this.ratioDrift;
      this.ratioDrift = 0;
      if (drift !== 0) this.eventBus.emit(new AttackRatioEvent(-drift));
      remember();
      void this.open("me");
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (this.swallowed.delete(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  /** Keeps a key from the game, its release included. */
  private swallow(e: KeyboardEvent): void {
    e.preventDefault();
    e.stopImmediatePropagation();
    this.swallowed.add(e.code);
  }
}

/** The player is writing there. */
function writes(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.isContentEditable
  );
}

/** A sheet or a dialog of the game is open: Tab moves inside it. */
function dialogOpen(): boolean {
  return document.querySelector(DIALOGS) !== null;
}
const DIALOGS =
  ":is(player-panel, emoji-table, chat-modal, settings-modal) .hud-modal";

function isKnown(): boolean {
  try {
    return localStorage.getItem(KNOWN_KEY) !== null;
  } catch {
    return false;
  }
}

function remember(): void {
  try {
    localStorage.setItem(KNOWN_KEY, "1");
  } catch {
    // Not kept: the code is typed again next time.
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "cheat-panel": CheatPanel;
  }
}
