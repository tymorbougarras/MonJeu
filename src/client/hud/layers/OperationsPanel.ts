import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import "../../components/OfIcon";
import type { OfIconName } from "../../components/OfIcon";
import { Controller } from "../../Controller";
import { SpreadArmyEvent, ToggleOperationsEvent } from "../../InputHandler";
import { KeyboardLayoutController } from "../../KeyboardLayout";
import { Platform } from "../../Platform";
import { playCue } from "../../sound/CuePlayer";
import { GoToPlayerEvent } from "../../TransformHandler";
import { armOrder, UIState } from "../../UIState";
import {
  getDefaultKeybinds,
  KEYBINDS_KEY,
  USER_SETTINGS_CHANGED_EVENT,
  UserSettings,
} from "../../UserSettings";
import {
  compactKeyLabel,
  resolveKeybindLabel,
  translateText,
} from "../../Utils";
import { GameView } from "../../view";
import { BuildBarChangedEvent } from "../BuildCategories";
import { armyKeys } from "../HudKeys";
import { compactHud, onCompactHud } from "./lib/compactHud";
import { smoothFold } from "./lib/ghostLeave";

const KEYBINDS_CHANGED = `${USER_SETTINGS_CHANGED_EVENT}:${KEYBINDS_KEY}`;

/**
 * SovNation: the army's orders in the command bar, beside the attack share:
 *  - move the whole army (hold G, or click here then press on the map);
 *  - spread the whole army evenly on the borders (H);
 *  - Operations: every coordinated attack, the airlift, the fleet and the
 *    defence of a coast (OperationsBoard, over the bar);
 *  - find me: back to my country, like a maps app.
 * Below lg it is a column on the edge of the map, with the troops at rest and
 * on the march.
 */
@customElement("operations-panel")
export class OperationsPanel extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;
  public uiState: UIState;

  @state() private open = !compactHud();
  /** Bumped a few times a second: troops and units change every tick. */
  @state() private rev = 0;
  private ticks = 0;

  createRenderRoot() {
    return this;
  }

  init() {
    this.eventBus?.on(BuildBarChangedEvent, () => this.requestUpdate());
    this.readKeybinds();
    onCompactHud(() => (this.open = false));
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener(KEYBINDS_CHANGED, this.readKeybinds);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener(KEYBINDS_CHANGED, this.readKeybinds);
  }

  private readKeybinds = () => {
    this.keybinds = new UserSettings().parsedUserKeybinds();
    this.requestUpdate();
  };

  /** My troops on the march (the living army), from the last field step. */
  private marching = 0;

  tick() {
    this.ticks++;
    const steps =
      this.game?.updatesSinceLastTick()?.[GameUpdateType.ArmyField] ?? [];
    const myID = this.game?.myPlayer()?.smallID();
    for (const u of steps) {
      this.marching = 0;
      for (let i = 0; i + 1 < u.marching.length; i += 2) {
        if (u.marching[i] === myID) this.marching = u.marching[i + 1];
      }
    }
    // The bar comes with your country and leaves with it, on that very tick: a
    // resumed game opens paused, so the next one may be a long time coming.
    const present = this.me() !== null;
    if (this.ticks % 4 === 0 || present !== this.present) this.rev++;
    this.present = present;
  }

  /** Whether there was a country to order at the last tick. */
  private present = false;

  private me() {
    const me = this.game?.myPlayer();
    return me !== null && me !== undefined && me.isAlive() ? me : null;
  }

  private toggleMarch() {
    const ui = this.uiState;
    armOrder(ui, ui.marchArmed === true ? null : "march");
    if (ui.marchArmed === true) playCue("order/aim");
    ui.buildCategory = null;
    this.eventBus.emit(new BuildBarChangedEvent());
  }

  private holdBorders() {
    const me = this.me();
    if (me === null) return;
    // Exactly like the key H (the whole army, the banner, G let go).
    if (me.troops() < 1) return;
    this.eventBus.emit(new SpreadArmyEvent());
  }

  private findMe() {
    const me = this.game?.myPlayer();
    if (me === null || me === undefined) return;
    this.eventBus.emit(new GoToPlayerEvent(me));
  }

  private keybinds: ReturnType<UserSettings["parsedUserKeybinds"]> = {};
  private keyboardLayout = new KeyboardLayoutController(this);

  /** The key of `action` as it is printed on this keyboard, "" without one. */
  private key(action: "groundAttack" | "spreadArmy" | "operations"): string {
    if (!Platform.hasKeyboard) return "";
    return compactKeyLabel(
      resolveKeybindLabel(
        this.keybinds[action],
        getDefaultKeybinds(Platform.isMac)[action],
        this.keyboardLayout.map,
      ),
    );
  }

  private button(
    icon: OfIconName,
    label: string,
    hint: string,
    onClick: () => void,
    opts: { pressed?: boolean; disabled?: boolean; key?: string } = {},
  ) {
    return html`<button
      type="button"
      class="ops-btn ${opts.pressed ? "is-armed" : ""}"
      aria-pressed=${opts.pressed ? "true" : "false"}
      ?disabled=${opts.disabled === true}
      aria-label=${`${label}. ${hint}`}
      @click=${(e: MouseEvent) => {
        // Space and the letters must stay the game's after a mouse click.
        if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
        onClick();
      }}
    >
      <of-icon name=${icon} size="22" class="ops-icon"></of-icon>
      <span class="ops-label">${label}</span>
      ${opts.key ? html`<kbd class="ops-key">${opts.key}</kbd>` : nothing}
      <!-- What to do, at once and in the game's own look: the browser's
           tooltip came a second late, when it came. -->
      <span class="ops-tip" aria-hidden="true"><b>${label}</b>${hint}</span>
    </button>`;
  }

  render() {
    if (!this.game || !this.uiState) return html``;
    const me = this.me();
    // Before you spawn and once you are out, there is nothing to order (the
    // panel is a row of the bottom bar from lg, which would stay up empty).
    if (me === null) return html``;
    const pool = me.troops();
    const marching = Math.min(pool, this.marching);
    const resting = pool - marching;
    const marchArmed = this.uiState.marchArmed === true;
    const operationsOpen = this.uiState.operationsOpen === true;

    return html`
      <div class="ops-column">
        <button
          type="button"
          class="ops-locate"
          title=${translateText("operations.find_me_hint")}
          aria-label=${translateText("operations.find_me")}
          @click=${() => this.findMe()}
        >
          <of-icon name="focus" size="22"></of-icon>
        </button>
        <section class="ops-panel hud-panel ${this.open ? "" : "is-closed"}">
          <button
            type="button"
            class="ops-head"
            aria-expanded=${this.open ? "true" : "false"}
            @click=${(e: Event) => {
              const next = !this.open;
              void smoothFold(
                this,
                (e.currentTarget as Element).closest(".ops-panel"),
                next,
                () => (this.open = next),
              );
            }}
          >
            <span>${translateText("operations.title")}</span>
            <of-icon
              name="chevron-right"
              size="14"
              class="ops-chevron"
            ></of-icon>
          </button>
          ${
            this.open
              ? html`
                  <div class="ops-troops">
                    <span title=${translateText("operations.pool_hint2")}
                      ><of-icon name="troops" size="14"></of-icon>
                      ${renderTroops(resting)}</span
                    >
                    <span
                      title=${translateText("operations.armies_hint", armyKeys())}
                      ><of-icon name="army" size="14"></of-icon>
                      ${renderTroops(marching)}</span
                    >
                  </div>
                  ${this.button(
                    "army",
                    translateText("operations.march"),
                    translateText("operations.how_march", armyKeys()),
                    () => this.toggleMarch(),
                    { pressed: marchArmed, key: this.key("groundAttack") },
                  )}
                  ${this.button(
                    "shield",
                    translateText("operations.hold_borders"),
                    translateText("operations.how_borders"),
                    () => this.holdBorders(),
                    { disabled: pool < 1, key: this.key("spreadArmy") },
                  )}
                  ${this.button(
                    "operations",
                    translateText("operations.title"),
                    translateText("operations.how_operations"),
                    () => this.eventBus.emit(new ToggleOperationsEvent()),
                    { pressed: operationsOpen, key: this.key("operations") },
                  )}
                `
              : nothing
          }
        </section>
      </div>
    `;
  }
}
