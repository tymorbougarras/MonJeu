import { GameType } from "@sovnation/engine-api/game/GameTypes";
import type { SoloCheat } from "@sovnation/engine-lib/configuration/Config";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { Controller } from "../../Controller";
import { AttackRatioEvent } from "../../InputHandler";
import { SendCheatIntentEvent } from "../../Transport";
import { translateText } from "../../Utils";
import { GameView } from "../../view";

/** Typed on the keyboard during a solo game, it opens the cheat panel. */
export const CHEAT_CODE = "tymortatamort";

const CHEATS: readonly SoloCheat[] = ["gold", "troops", "unlock", "instant"];

/**
 * SovNation cheat panel, for testing features without starting a new game:
 * type the cheat code during a solo game and it opens. Each button sends a
 * cheat intent (CheatExecution), which the engine refuses outside a solo
 * game. From the second letter of the code on, the letters stop reaching
 * the game's hotkeys, so typing it does not fire half of them.
 */
@customElement("cheat-panel")
export class CheatPanel extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;

  @state() private open = false;
  @state() private lastCheat: SoloCheat | null = null;
  private progress = 0;
  private swallowed = new Set<string>();
  // The code's first letter still reaches the game (T lowers the attack
  // ratio by default): what it changed is undone once the code is complete.
  private ratioDrift = 0;

  createRenderRoot() {
    return this;
  }

  init() {
    this.open = false;
    this.lastCheat = null;
    this.progress = 0;
    this.ratioDrift = 0;
    window.addEventListener("keydown", this.onKeyDown, { capture: true });
    window.addEventListener("keyup", this.onKeyUp, { capture: true });
    this.eventBus.on(AttackRatioEvent, this.onAttackRatio);
    return () => {
      window.removeEventListener("keydown", this.onKeyDown, { capture: true });
      window.removeEventListener("keyup", this.onKeyUp, { capture: true });
      this.eventBus.off(AttackRatioEvent, this.onAttackRatio);
      this.open = false;
    };
  }

  private onAttackRatio = (e: AttackRatioEvent) => {
    if (this.progress > 0) this.ratioDrift += e.attackRatio;
  };

  private isSolo(): boolean {
    return this.game?.config().gameConfig().gameType === GameType.Singleplayer;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.isSolo()) return;
    if (this.open && e.key === "Escape") {
      this.open = false;
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (
      target !== null &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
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
    if (this.progress >= 2) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.swallowed.add(e.code);
    }
    if (this.progress === CHEAT_CODE.length) {
      this.progress = 0;
      this.open = true;
      const drift = this.ratioDrift;
      this.ratioDrift = 0;
      if (drift !== 0) this.eventBus.emit(new AttackRatioEvent(-drift));
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (this.swallowed.delete(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  private use(cheat: SoloCheat) {
    // The client keeps its own copy of the rules (troop cap, build times,
    // locks): it applies the cheat too, so the HUD agrees with the engine.
    this.game.config().applySoloCheat(cheat);
    this.eventBus.emit(new SendCheatIntentEvent(cheat));
    this.lastCheat = cheat;
  }

  render() {
    if (!this.open || !this.isSolo()) return nothing;
    return html`
      <div
        class="hud-modal fixed left-1/2 top-1/2 z-[300] w-72 -translate-x-1/2 -translate-y-1/2 rounded-xl p-3 text-white"
        role="dialog"
        aria-label=${translateText("cheats.title")}
      >
        <div class="mb-0.5 text-sm font-bold">
          ${translateText("cheats.title")}
        </div>
        <div class="mb-2 text-xs text-white/60">
          ${translateText("cheats.subtitle")}
        </div>
        <div class="flex flex-col gap-1.5">
          ${CHEATS.map(
            (cheat) => html`
              <button
                type="button"
                class="ops-btn"
                data-cheat=${cheat}
                @click=${() => this.use(cheat)}
              >
                ${translateText(`cheats.${cheat}`)}
              </button>
            `,
          )}
        </div>
        ${
          this.lastCheat !== null
            ? html`<div class="mt-2 text-xs text-emerald-300">
                ${translateText("cheats.done", {
                  name: translateText(`cheats.${this.lastCheat}`),
                })}
              </div>`
            : nothing
        }
        <button
          type="button"
          class="mt-2 w-full rounded-lg px-3 py-1.5 text-xs text-white/70 hover:text-white"
          @click=${() => (this.open = false)}
        >
          ${translateText("cheats.close")}
        </button>
      </div>
    `;
  }
}
