import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { PageClass } from "../hud/PageClass";
import { playCue } from "../sound/CuePlayer";
import {
  copyToClipboard,
  exitGame,
  renderPercent,
  translateText,
} from "../Utils";
import { daIcon } from "./DaIcons";
import { type PcTestResult, pcVerdict } from "./PcTestResult";

/**
 * What "Test my PC" (PcTest.ts) shows over its game: a small countdown that
 * keeps the mouse off the game, then the verdict with its figures, to copy
 * and send.
 */
@customElement("sov-pc-test")
export class SovPcTest extends LitElement {
  /** What flashes at the top shows over it. */
  readonly pageClass = new PageClass(this, "with-pc-test", () => true);

  @state() secondsLeft: number | null = null;
  @state() result: PcTestResult | null = null;
  /** What the copy button last did, said on the button itself: this panel
   *  stands over the toasts. */
  @state() private copied: "yes" | "failed" | null = null;
  private forget: number | undefined;

  createRenderRoot() {
    return this;
  }

  private figures(result: PcTestResult): [string, string][] {
    const text = (key: string, values?: Record<string, string | number>) =>
      translateText(`sovnation.pc_test.${key}`, values);
    return [
      [text("fps"), text("fps_value", { fps: result.fps, low: result.lowFps })],
      [text("speed"), renderPercent(result.speed * 100)],
      [
        translateText("user_setting.map_quality_label"),
        translateText(`user_setting.map_quality_${result.quality}`),
      ],
      [text("graphics_card"), result.graphicsCard],
      [text("processor"), text("processor_value", { n: result.processors })],
      [text("screen"), result.screen],
    ];
  }

  private copy = async () => {
    if (this.result === null) return;
    const verdict = translateText(
      `sovnation.pc_test.${pcVerdict(this.result)}_title`,
    );
    const lines = this.figures(this.result).map(([name, value]) =>
      translateText("sovnation.pc_test.copied_line", { name, value }),
    );
    try {
      await copyToClipboard(
        [
          translateText("sovnation.pc_test.copied_head", { verdict }),
          ...lines,
        ].join("\n"),
        () => {
          this.copied = "yes";
          playCue("ui/confirm");
        },
        () => (this.copied = null),
      );
    } catch {
      // Refused by the browser: the figures can still be read on screen.
      this.copied = "failed";
      playCue("ui/refuse");
      window.clearTimeout(this.forget);
      this.forget = window.setTimeout(() => (this.copied = null), 2500);
    }
  };

  disconnectedCallback(): void {
    window.clearTimeout(this.forget);
    super.disconnectedCallback();
  }

  protected updated(changed: Map<string, unknown>): void {
    // It ends by itself: who went to do something else hears it.
    if (changed.has("result") && this.result !== null) playCue("ui/done");
  }

  private renderCopy() {
    const [icon, text] =
      this.copied === "yes"
        ? (["check", "sovnation.pc_test.copied"] as const)
        : this.copied === "failed"
          ? (["warning", "common.failed_copy"] as const)
          : (["share", "sovnation.pc_test.copy"] as const);
    return html`<button
      type="button"
      class="da-btn"
      data-sound="none"
      data-copied=${this.copied ?? nothing}
      @click=${this.copy}
    >
      ${daIcon(icon, 18)} ${translateText(text)}
    </button>`;
  }

  private renderRunning() {
    return html`<div class="da-panel da-pc-test-run" role="status">
      ${daIcon("gauge", 22)}
      <div>
        <b>${translateText("sovnation.pc_test.running")}</b>
        <p>${translateText("sovnation.pc_test.running_desc")}</p>
      </div>
      <span class="da-pc-test-left"
        >${
          this.secondsLeft === null
            ? "…"
            : translateText("sovnation.pc_test.seconds", {
                n: this.secondsLeft,
              })
        }</span
      >
      <button type="button" class="da-btn" @click=${exitGame}>
        ${translateText("sovnation.pc_test.stop")}
      </button>
    </div>`;
  }

  private renderResult(result: PcTestResult) {
    const verdict = pcVerdict(result);
    return html`<div
      class="da-panel da-pc-test-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="da-pc-test-title"
      data-verdict=${verdict}
    >
      <span class="da-lab">${translateText("sovnation.pc_test.button")}</span>
      <h2 id="da-pc-test-title" class="da-title">
        ${translateText(`sovnation.pc_test.${verdict}_title`)}
      </h2>
      <p>${translateText(`sovnation.pc_test.${verdict}_desc`)}</p>
      <dl>
        ${this.figures(result).map(
          ([name, value]) =>
            html`<dt>${name}</dt>
              <dd>${value}</dd>`,
        )}
      </dl>
      <div class="da-pc-test-actions">
        ${this.renderCopy()}
        <button type="button" class="da-btn is-pri" @click=${exitGame}>
          ${translateText("sovnation.pc_test.back")}
        </button>
      </div>
    </div>`;
  }

  render() {
    this.toggleAttribute("data-done", this.result !== null);
    return this.result === null
      ? this.renderRunning()
      : this.renderResult(this.result);
  }
}
