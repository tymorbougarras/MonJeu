import { LitElement, css, html, nothing, svg, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { GameHealthState } from "../../GameHealth";
import { translateText } from "../../Utils";

type Warning = keyof GameHealthState;

const warnings = [
  ["highLatency", "high_latency"],
  ["connectionUnstable", "connection_unstable"],
  ["performance", "performance"],
] as const;

/** From this viewport width the top HUD is one row: corners and a centre. */
const WIDE_HUD_PX = 1024;
/** Height of a warning pill (see the button rule below). */
const PILL_HEIGHT_PX = 34;

/** Match-scoped warning icons; no HUD space or input is taken when healthy. */
@customElement("game-health-indicators")
export class GameHealthIndicators extends LitElement {
  @property({ attribute: false })
  public status: GameHealthState = {
    highLatency: false,
    connectionUnstable: false,
    performance: false,
  };

  @state()
  private tooltip: Warning | null = null;
  private pinned: Warning | null = null;
  private spaceDownOnControl = false;
  private topHudPanels: HTMLElement[] = [];

  connectedCallback(): void {
    super.connectedCallback();
    this.topHudPanels = Array.from(
      document.querySelectorAll<HTMLElement>(
        "player-info-overlay, game-left-sidebar, #game-right-hud, #game-bottom-hud",
      ),
    );
    window.addEventListener("resize", this.reserveTopHudSpace);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.spaceDownOnControl = false;
    window.removeEventListener("resize", this.reserveTopHudSpace);
    for (const panel of this.topHudPanels) {
      panel.style.removeProperty("--game-health-offset");
    }
    this.topHudPanels = [];
  }

  protected updated(): void {
    this.reserveTopHudSpace();
  }

  // Keep player cards, leaderboards and timer/mode readouts below warnings,
  // and the bottom HUD, which reaches up to them, under all of it.
  // Only measure when warning state, tooltip or viewport size changes.
  //
  // SovNation: on a wide screen nothing may jump when a warning comes or
  // goes (the whole right bar and the hover card moved 50 px each time the
  // "Low performance" pill blinked). The corners (leaderboard, timer bar)
  // stay where they are unless the warning really reaches over them, and
  // the card in the middle always keeps the warning's row free.
  private reserveTopHudSpace = (): void => {
    if (this.topHudPanels.length === 0) return;
    const active = Object.values(this.status).some(Boolean);
    const wide = window.innerWidth >= WIDE_HUD_PX;
    if (!active && !wide) {
      for (const panel of this.topHudPanels) {
        panel.style.removeProperty("--game-health-offset");
      }
      return;
    }
    const own = this.getBoundingClientRect();
    const tooltip = this.renderRoot
      .querySelector('[role="tooltip"]')
      ?.getBoundingClientRect();
    const bottom = active
      ? Math.max(own.bottom, tooltip?.bottom ?? 0)
      : own.top + PILL_HEIGHT_PX;
    const left = Math.min(own.left, tooltip?.left ?? own.left);
    const right = Math.max(own.right, tooltip?.right ?? own.right);
    // Measured on screen; the panels' `zoom` (--hud-zoom) scales their own
    // pixels, so divided by it, in CSS so it follows a change of HUD size.
    const offset = `calc(${Math.ceil(bottom) + 8}px / var(--hud-zoom, 1))`;
    for (const panel of this.topHudPanels) {
      let reserve = active;
      if (wide) {
        if (panel.matches("player-info-overlay")) {
          reserve = true;
        } else if (panel.matches("game-left-sidebar, #game-right-hud")) {
          const r = panel.getBoundingClientRect();
          reserve =
            active &&
            (r.width === 0 || (r.right > left - 8 && r.left < right + 8));
        }
      }
      if (reserve) panel.style.setProperty("--game-health-offset", offset);
      else panel.style.removeProperty("--game-health-offset");
    }
  };

  static styles = css`
    :host {
      position: fixed;
      top: calc(env(safe-area-inset-top, 0px) + 8px);
      left: 50%;
      transform: translateX(-50%);
      z-index: 800;
      pointer-events: none;
      font: 13px/1.4 var(--font-sans, system-ui, sans-serif);
    }
    .warnings {
      display: flex;
      gap: 2px;
    }
    /* SovNation: an ink-glass pill with the icon and its name, so it reads
       as a warning and not as a mystery button. */
    button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 34px;
      padding: 0 12px 0 9px;
      border: 1px solid rgb(215 180 106 / 0.45);
      border-radius: 999px;
      background: linear-gradient(
        180deg,
        rgb(38 26 48 / 0.92),
        rgb(16 10 24 / 0.94)
      );
      box-shadow:
        0 8px 22px -8px rgb(0 0 0 / 0.6),
        inset 0 1px 0 rgb(255 255 255 / 0.06);
      color: #f1d99a;
      font: 600 12px/1 inherit;
      cursor: help;
      pointer-events: auto;
      touch-action: manipulation;
      animation: rise 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    button span {
      color: #f3ece1;
      white-space: nowrap;
    }
    @keyframes rise {
      from {
        opacity: 0;
        transform: translateY(-6px);
      }
    }
    button:focus-visible {
      outline: 2px solid white;
      outline-offset: 2px;
    }
    svg {
      width: 18px;
      height: 18px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    [role="tooltip"] {
      position: absolute;
      top: 42px;
      left: 50%;
      transform: translateX(-50%);
      width: max-content;
      max-width: min(260px, calc(100vw - 24px));
      padding: 8px 12px;
      border-radius: 12px;
      border: 1px solid rgb(241 220 166 / 0.16);
      background: rgb(22 14 32 / 0.96);
      color: #f3ece1;
      text-align: center;
    }
  `;

  public clear(): void {
    this.spaceDownOnControl = false;
    this.status = {
      highLatency: false,
      connectionUnstable: false,
      performance: false,
    };
    this.tooltip = null;
    this.pinned = null;
  }

  protected willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("status") && this.tooltip && !this.status[this.tooltip]) {
      this.tooltip = null;
      this.pinned = null;
    }
  }

  private show(warning: Warning): void {
    this.tooltip = warning;
  }

  private hide(): void {
    this.tooltip = this.pinned;
  }

  private toggle(warning: Warning): void {
    this.pinned = this.pinned === warning ? null : warning;
    this.tooltip = this.pinned;
  }

  private icon(warning: Warning) {
    const paths =
      warning === "highLatency"
        ? svg`<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6m-3 0v3"/>`
        : warning === "connectionUnstable"
          ? svg`<path d="M3 8a15 15 0 0 1 18 0M6 12a10 10 0 0 1 12 0m-9 4a5 5 0 0 1 6 0M12 20h.01M3 3l18 18"/>`
          : svg`<rect x="3" y="3" width="18" height="14" rx="2"/><path d="M8 21h8m-4-4v4m0-14v4m0 3h.01"/>`;
    return html`<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  }

  render() {
    const active = warnings.filter(([warning]) => this.status[warning]);
    const tooltip = active.find(([warning]) => warning === this.tooltip);
    return html`
      <div class="warnings">
        ${active.map(
          ([warning, key]) => html`
            <button
              type="button"
              data-warning=${warning}
              aria-label=${translateText(`game_health.${key}`)}
              aria-describedby=${
                tooltip?.[0] === warning ? "game-health-tooltip" : nothing
              }
              @mouseenter=${() => this.show(warning)}
              @mouseleave=${() => this.hide()}
              @focus=${() => {
                this.spaceDownOnControl = false;
                this.show(warning);
              }}
              @blur=${() => {
                this.spaceDownOnControl = false;
                this.pinned = null;
                this.tooltip = null;
              }}
              @click=${() => this.toggle(warning)}
              @keydown=${(event: KeyboardEvent) => {
                // Keep native button activation local to this control.
                if (
                  event.key === "Enter" ||
                  event.key === " " ||
                  event.code === "Space"
                ) {
                  event.stopPropagation();
                }
                if (
                  (event.key === " " || event.code === "Space") &&
                  !event.repeat
                ) {
                  this.spaceDownOnControl = true;
                }
                if (event.key === "Escape") {
                  this.pinned = null;
                  this.tooltip = null;
                }
              }}
              @keyup=${(event: KeyboardEvent) => {
                if (event.key === " " || event.code === "Space") {
                  // A map-origin hold must reach the game when released here.
                  if (this.spaceDownOnControl) event.stopPropagation();
                  this.spaceDownOnControl = false;
                }
              }}
            >
              ${this.icon(warning)}
              <span aria-hidden="true"
                >${translateText(`game_health.${key}`)}</span
              >
            </button>
          `,
        )}
      </div>
      ${
        tooltip
          ? html`<div id="game-health-tooltip" role="tooltip">
              ${translateText(`game_health.${tooltip[1]}_description`)}
            </div>`
          : nothing
      }
    `;
  }
}
