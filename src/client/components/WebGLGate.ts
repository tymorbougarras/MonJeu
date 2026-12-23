import { html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { desktopQuit, isSteamShell, requestDesktopQuit } from "../DesktopShell";
import { playDaLeave } from "../sovnation/Da";
import { translateText } from "../Utils";

export type WebGLGateStatus =
  | "software"
  | "unsupported"
  | "blocked"
  | "limited";

/** A list of steps: `webgl_gate.<key>.step_1` and on, under a title. */
interface StepSection {
  /** A browser's name, the same in every language. */
  name?: string;
  /** A translated title instead. */
  titleKey?: string;
  key: string;
  steps: number;
}

const STEP_SECTIONS: readonly StepSection[] = [
  { name: "Google Chrome", key: "chrome", steps: 8 },
  { name: "Microsoft Edge", key: "edge", steps: 6 },
  { name: "Mozilla Firefox", key: "firefox", steps: 4 },
];

// Shown for the "limited" status: WebGL works but texture sizes are capped
// below what the game needs, so the map may render with black areas (#4357).
// The only known cause is fingerprinting protection
// (privacy.resistFingerprinting, on by default in LibreWolf and Mullvad
// Browser, opt-in in Firefox). Unlike the other statuses this is a warning:
// the player may dismiss it and play anyway.
const LIMITED_SECTIONS: readonly StepSection[] = [
  { name: "Firefox / LibreWolf / Mullvad Browser", key: "limited", steps: 4 },
];

// Shown for the "blocked" status: the browser stopped this site using the
// GPU after a graphics crash it blamed on the page. The device supports
// WebGL2; the block holds until the browser restarts.
const BLOCKED_SECTIONS: readonly StepSection[] = [
  { titleKey: "webgl_gate.blocked.restart", key: "blocked", steps: 2 },
];

// The desktop shell bundles its own Chromium, so browser settings, flags and
// the player's default browser have no bearing on it. Restarting is what
// players report clears it.
const DESKTOP_STEP_KEYS = [
  "desktop_webgl_gate.step_quit",
  "desktop_webgl_gate.step_restart_steam",
  "desktop_webgl_gate.step_restart_computer",
  "desktop_webgl_gate.step_drivers",
];

/**
 * Full-screen gate shown when the WebGL2 context is unusable ("software",
 * "unsupported", "blocked" — hard block) or degraded ("limited" — texture sizes capped
 * by fingerprinting protection; dismissible via "Continue anyway"). Shows how
 * to turn hardware acceleration / WebGL back on, or exempt the site from
 * fingerprinting protection, across the most popular browsers. Shown
 * imperatively from the game-start path.
 */
@customElement("webgl-gate")
export class WebGLGate extends LitElement {
  @property() status: WebGLGateStatus = "software";
  private leaving = false;

  // Render into light DOM so global styles (Tailwind utilities, bg-surface) apply.
  createRenderRoot() {
    return this;
  }

  /** "Continue anyway": the warning leaves, the game is already behind. A
   *  second click meanwhile stays on the veil: it would be an order on the
   *  map. */
  private goOn = async () => {
    if (this.leaving) return;
    this.leaving = true;
    const card = this.querySelector(".gate-card");
    this.querySelector(".gate-veil")?.classList.add("is-leaving");
    if (card !== null) await playDaLeave(card);
    this.remove();
  };

  /** The veil and the card, the same for a browser and for the desktop. */
  private renderCard(content: TemplateResult) {
    return html`
      <div class="gate-veil">
        <div
          class="gate-card da-panel"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="gate-title"
        >
          <div class="gate-scroll">${content}</div>
        </div>
      </div>
    `;
  }

  render() {
    if (this.status !== "limited" && isSteamShell()) {
      return this.renderDesktop();
    }
    const limited = this.status === "limited";
    const blocked = this.status === "blocked";
    const sections = limited
      ? LIMITED_SECTIONS
      : blocked
        ? BLOCKED_SECTIONS
        : STEP_SECTIONS;
    const notesKey = limited ? "limited" : blocked ? "blocked" : "safari";

    return this.renderCard(html`
      <h2 id="gate-title" class="da-title">
        ${translateText(`webgl_gate.${this.status}.title`)}
      </h2>
      <p>${translateText(`webgl_gate.${this.status}.intro`)}</p>
      ${sections.map(
        (section) => html`
          <section>
            <h3>${section.name ?? translateText(section.titleKey ?? "")}</h3>
            <ol>
              ${Array.from(
                { length: section.steps },
                (_, i) =>
                  html`<li>
                    ${translateText(`webgl_gate.${section.key}.step_${i + 1}`, { host: window.location.hostname })}
                  </li>`,
              )}
            </ol>
          </section>
        `,
      )}
      <section>
        <h3>
          ${notesKey === "safari" ? "Safari" : translateText("webgl_gate.notes")}
        </h3>
        <ul>
          ${[1, 2].map(
            (n) =>
              html`<li>
                ${translateText(`webgl_gate.${notesKey}.note_${n}`)}
              </li>`,
          )}
        </ul>
      </section>
      ${
        limited
          ? html`
              <button type="button" class="da-btn is-pri" @click=${this.goOn}>
                ${translateText("webgl_gate.continue")}
              </button>
            `
          : null
      }
    `);
  }

  private renderDesktop() {
    return this.renderCard(html`
      <h2 id="gate-title" class="da-title">
        ${translateText("desktop_webgl_gate.title")}
      </h2>
      <p>${translateText("desktop_webgl_gate.intro")}</p>
      <ol>
        ${DESKTOP_STEP_KEYS.map((key) => html`<li>${translateText(key)}</li>`)}
      </ol>
      ${
        desktopQuit() !== null
          ? html`
              <button
                type="button"
                class="da-btn is-pri"
                @click=${() => requestDesktopQuit()}
              >
                ${translateText("desktop_webgl_gate.quit")}
              </button>
            `
          : null
      }
    `);
  }
}
