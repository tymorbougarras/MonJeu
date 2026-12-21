import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { desktopQuit, isSteamShell, requestDesktopQuit } from "../DesktopShell";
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

  // Render into light DOM so global styles (Tailwind utilities, bg-surface) apply.
  createRenderRoot() {
    return this;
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

    return html`
      <div
        class="fixed inset-0 z-[10000] flex items-center justify-center bg-black/85 p-5"
      >
        <div
          class="w-full max-w-lg max-h-[85vh] overflow-y-auto p-6 sm:p-8 rounded-xl bg-surface text-white shadow-2xl"
        >
          <h2 class="text-xl font-bold mb-3">
            ${translateText(`webgl_gate.${this.status}.title`)}
          </h2>
          <p class="text-sm leading-relaxed text-white/85 mb-5">
            ${translateText(`webgl_gate.${this.status}.intro`)}
          </p>
          ${sections.map(
            (section) => html`
              <section class="mb-5">
                <h3 class="text-sm font-bold text-white mb-1.5">
                  ${section.name ?? translateText(section.titleKey ?? "")}
                </h3>
                <ol
                  class="pl-5 list-decimal text-sm leading-relaxed text-white/85 space-y-1.5"
                >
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
          <section class="mb-0">
            <h3 class="text-sm font-bold text-white mb-1.5">
              ${notesKey === "safari" ? "Safari" : translateText("webgl_gate.notes")}
            </h3>
            <ul
              class="pl-5 list-disc text-sm leading-relaxed text-white/85 space-y-1.5"
            >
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
                  <button
                    class="mt-5 w-full py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-bold text-white transition-colors"
                    @click=${() => this.remove()}
                  >
                    ${translateText("webgl_gate.continue")}
                  </button>
                `
              : null
          }
        </div>
      </div>
    `;
  }

  private renderDesktop() {
    return html`
      <div
        class="fixed inset-0 z-[10000] flex items-center justify-center bg-black/85 p-5"
      >
        <div
          class="w-full max-w-lg max-h-[85vh] overflow-y-auto p-6 sm:p-8 rounded-xl bg-surface text-white shadow-2xl"
        >
          <h2 class="text-xl font-bold mb-3">
            ${translateText("desktop_webgl_gate.title")}
          </h2>
          <p class="text-sm leading-relaxed text-white/85 mb-5">
            ${translateText("desktop_webgl_gate.intro")}
          </p>
          <ol
            class="pl-5 list-decimal text-sm leading-relaxed text-white/85 space-y-1.5"
          >
            ${DESKTOP_STEP_KEYS.map(
              (key) => html`<li>${translateText(key)}</li>`,
            )}
          </ol>
          ${
            desktopQuit() !== null
              ? html`
                  <button
                    class="mt-5 w-full py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-bold text-white transition-colors"
                    @click=${() => requestDesktopQuit()}
                  >
                    ${translateText("desktop_webgl_gate.quit")}
                  </button>
                `
              : null
          }
        </div>
      </div>
    `;
  }
}
