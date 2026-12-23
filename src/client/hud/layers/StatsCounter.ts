import type { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { fasterUnlocked } from "../../FramePacer";
import { gameStats, type StatsReading } from "../../GameStats";
import {
  SHOW_STATS_KEY,
  USER_SETTINGS_CHANGED_EVENT,
  UserSettings,
} from "../../UserSettings";
import { renderDecimal, translateText } from "../../Utils";
import { foldForOthers, PanelOpenedEvent } from "../OnePanel";

const EVERY_MS = 500;
/** Under this many frames a second the game isn't fluid: said in colour. */
const LOW_FPS = 30;

/**
 * SovNation: the FPS counter beside the clock, when the player asked for it
 * in the settings (Tymor, 23 Dec 2026). A click opens the rest under it: the
 * slowest moments, what this PC could do, what the screen allows.
 */
@customElement("sov-stats")
export class StatsCounter extends LitElement {
  @property({ attribute: false }) eventBus: EventBus | undefined;
  @state() private shown = false;
  @state() private open = false;
  @state() private reading: StatsReading | null = null;
  private readonly settings = new UserSettings();
  private timer: ReturnType<typeof setInterval> | null = null;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    globalThis.addEventListener(
      `${USER_SETTINGS_CHANGED_EVENT}:${SHOW_STATS_KEY}`,
      this.follow,
    );
    document.addEventListener("keydown", this.onKey);
    this.follow();
  }

  disconnectedCallback(): void {
    globalThis.removeEventListener(
      `${USER_SETTINGS_CHANGED_EVENT}:${SHOW_STATS_KEY}`,
      this.follow,
    );
    document.removeEventListener("keydown", this.onKey);
    this.count(false);
    super.disconnectedCallback();
  }

  protected willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("eventBus") && this.eventBus !== undefined) {
      foldForOthers(this.eventBus, "stats", () => (this.open = false));
    }
  }

  private readonly follow = (): void => {
    this.shown = this.settings.showStats();
    this.count(this.shown);
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") this.open = false;
  };

  /** Nothing is counted while nobody looks. */
  private count(on: boolean): void {
    gameStats.watch(on);
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = on ? setInterval(this.read, EVERY_MS) : null;
    if (!on) {
      this.reading = null;
      this.open = false;
    }
  }

  private readonly read = (): void => {
    this.reading = gameStats.read(performance.now());
  };

  private toggle(): void {
    this.open = !this.open;
    if (this.open) this.eventBus?.emit(new PanelOpenedEvent("stats"));
  }

  render() {
    if (!this.shown) return nothing;
    const fps = this.reading?.fps;
    return html`
      <button
        type="button"
        class="sov-stats-btn"
        aria-expanded=${this.open}
        title=${translateText("sovnation.stats.open")}
        ?data-low=${fps !== undefined && fps < LOW_FPS}
        @click=${(e: MouseEvent) => {
          // A mouse click leaves no focus behind: Space must stay the game's.
          if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
          this.toggle();
        }}
        @keydown=${keepFromGame}
        @keyup=${keepFromGame}
      >
        <b>${fps ?? "–"}</b>
        <span>${translateText("sovnation.stats.fps")}</span>
      </button>
      ${this.open ? this.renderCard(this.reading) : nothing}
    `;
  }

  private renderCard(now: StatsReading | null) {
    const text = (key: string, values?: Record<string, string | number>) =>
      translateText(`sovnation.stats.${key}`, values);
    const rows: [string, string][] =
      now === null
        ? []
        : [
            [text("lowest"), text("lowest_value", { n: now.lowFps })],
            [
              text("possible"),
              text(now.possible.atLeast ? "at_least" : "about", {
                n: now.possible.fps,
              }),
            ],
            ...(now.screenFps === null
              ? []
              : [
                  [
                    text("screen"),
                    text("screen_value", { n: now.screenFps }),
                  ] satisfies [string, string],
                ]),
            [text("speed"), `×${speedText(now.speed)}`],
            [
              translateText("user_setting.map_quality_label"),
              translateText(`user_setting.map_quality_${now.quality}`),
            ],
          ];
    const unlocked = this.settings.unlockedFps();
    const canUnlock = fasterUnlocked(now?.screenFps ?? 0);
    return html`
      <div class="sov-stats-card da-panel" role="region">
        ${
          now === null
            ? html`<p>${text("wait")}</p>`
            : html`<dl>
                ${rows.map(
                  ([name, value]) =>
                    html`<dt>${name}</dt>
                      <dd>${value}</dd>`,
                )}
              </dl>`
        }
        ${
          canUnlock
            ? html`<button
                type="button"
                class="da-btn is-sm ${unlocked ? "" : "is-pri"}"
                @click=${() => {
                  this.settings.setUnlockedFps(!unlocked);
                  this.requestUpdate();
                }}
                @keydown=${keepFromGame}
                @keyup=${keepFromGame}
              >
                ${text(unlocked ? "lock" : "unlock")}
              </button>`
            : nothing
        }
      </div>
    `;
  }
}

/** "1", "1.7": no decimals when there are none to tell. */
function speedText(speed: number): string {
  const tenths = Math.round(speed * 10);
  return renderDecimal(tenths / 10, tenths % 10 === 0 || tenths > 100 ? 0 : 1);
}

/** Space and Enter press the button; the game must not hear them too. */
function keepFromGame(e: KeyboardEvent): void {
  if (e.key === " " || e.key === "Enter") e.stopPropagation();
}
