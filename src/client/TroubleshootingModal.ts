import { html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import "./components/baseComponents/Button";
import { BaseModal, renderLoadingSpinner } from "./components/BaseModal";
import "./components/OfIcon";
import { modalHeader } from "./components/ui/ModalHeader";
import {
  collectGraphicsDiagnostics,
  GraphicsDiagnostics,
} from "./utilities/Diagnostic";
import { copyToClipboard, showToast, translateText } from "./Utils";

@customElement("troubleshooting-modal")
export class TroubleshootingModal extends BaseModal {
  protected routerName = "troubleshooting";

  @property({ type: String }) markdown = "Loading...";

  @property({ type: Object })
  diagnostics?: GraphicsDiagnostics;

  @property({ type: Boolean }) loading = true;

  @state() private copied = false;

  private initialized: boolean = false;

  private async loadDiagnostics() {
    const canvas = document.createElement("canvas");
    this.diagnostics = await collectGraphicsDiagnostics(canvas);
    this.loading = false;
    this.initialized = true;
  }

  protected renderHeaderSlot() {
    return modalHeader({
      titleContent: html` <div
        class="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2"
      >
        <span class="sn-modal-title break-words hyphens-auto">
          <button type="button" class="sn-crumb" @click=${() => this.close()}>
            ${translateText("main.help")}</button
          ><span class="sn-crumb-cut" aria-hidden="true">/</span
          >${translateText("troubleshooting.title")}
        </span>
        <button
          type="button"
          class="da-btn is-sm is-pri self-start ${this.copied ? "is-done" : ""}"
          ?disabled=${this.loading}
          @click=${this.copyDiagnostics}
        >
          <of-icon name=${this.copied ? "check" : "share"} size="14"></of-icon>
          ${translateText(this.copied ? "common.copied" : "common.copy")}
        </button>
      </div>`,
      onBack: () => this.close(),
      ariaLabel: translateText("common.back"),
    });
  }

  protected renderBody() {
    if (this.loading) return renderLoadingSpinner();
    return html`
      <div class="px-1">
        ${this.section(
          "",
          html`${this.infoTip(
            translateText("troubleshooting.hardware_acceleration_tip"),
            true,
          )}`,
        )}
        ${this.section(
          translateText("troubleshooting.environment"),
          html`
            ${this.row(
              translateText("troubleshooting.browser"),
              this.diagnostics!.browser.engine,
            )}
            ${this.row(
              translateText("troubleshooting.platform"),
              this.diagnostics!.browser.platform,
            )}
            ${this.row(
              translateText("troubleshooting.os"),
              this.diagnostics!.browser.os,
            )}
            ${this.row(
              translateText("troubleshooting.device_pixel_ratio"),
              this.diagnostics!.browser.dpr,
            )}
            ${this.infoTip(translateText("troubleshooting.chromium_tip"))}
          `,
        )}
        ${this.section(
          translateText("troubleshooting.rendering"),
          html`
            ${this.row(
              translateText("troubleshooting.renderer"),
              this.describeRenderer(this.diagnostics!.rendering),
            )}
            ${this.row(
              translateText("troubleshooting.max_texture_size"),
              this.diagnostics!.rendering.maxTextureSize ??
                translateText("troubleshooting.unknown"),
            )}
            ${this.row(
              translateText("troubleshooting.high_precision_shaders"),
              this.diagnostics!.rendering.shaderHighp === true
                ? translateText("troubleshooting.yes")
                : translateText("troubleshooting.no"),
            )}${this.row(
              translateText("troubleshooting.gpu"),
              !this.diagnostics!.rendering.gpu ||
                this.diagnostics!.rendering.gpu.unavailable
                ? translateText("troubleshooting.unavailable")
                : `${this.diagnostics!.rendering.gpu.vendor} — ${this.diagnostics!.rendering.gpu.renderer}`,
            )}
            ${this.infoTip(translateText("troubleshooting.gpu_tip"))}
          `,
        )}
        ${this.section(
          translateText("troubleshooting.power"),
          html`
            ${
              this.diagnostics!.power.unavailable
                ? this.row(
                    translateText("troubleshooting.battery"),
                    translateText("troubleshooting.unavailable"),
                  )
                : html`
                    ${this.row(
                      translateText("troubleshooting.charging"),
                      this.diagnostics!.power.charging
                        ? translateText("troubleshooting.yes")
                        : translateText("troubleshooting.no"),
                    )}
                    ${this.row(
                      translateText("troubleshooting.battery_level"),
                      this.diagnostics!.power.level,
                    )}
                  `
            }
            ${this.infoTip(translateText("troubleshooting.power_saving_tip"))}
          `,
        )}
      </div>
    `;
  }

  private infoTip(text: string, warning?: boolean): unknown {
    return html`
      <p class="sn-why mt-2 ${warning ? "is-warn" : ""}">
        <of-icon name=${warning ? "warning" : "info"} size="14"></of-icon>
        ${text}
      </p>
    `;
  }

  protected onOpen(): void {
    if (!this.initialized) {
      this.initialized = true;
      void this.loadDiagnostics();
    }
  }

  private section(title: string, content: unknown) {
    return html`
      <div class="px-4 py-3">
        ${title === "" ? nothing : html`<h4 class="da-lab mb-2">${title}</h4>`}
        <div class="space-y-1">${content}</div>
      </div>
    `;
  }

  private row(label: string, value: unknown) {
    return html`
      <div class="sn-fact">
        <span>${label}</span>
        <b>${value}</b>
      </div>
    `;
  }

  private async copyDiagnostics() {
    if (!this.diagnostics) return;
    const formatted =
      "```json\n" + JSON.stringify(this.diagnostics, null, 2) + "\n```";
    try {
      await copyToClipboard(
        formatted,
        () => (this.copied = true),
        () => (this.copied = false),
      );
      showToast(translateText("troubleshooting.copied_to_clipboard"), "green");
    } catch {
      showToast(translateText("common.failed_copy"), "red");
    }
  }

  private describeRenderer(rendering: any): string {
    if (rendering.gpu?.software) {
      return translateText("troubleshooting.software_rendering");
    }
    if (rendering.type === "Canvas2D") {
      return translateText("troubleshooting.canvas_2d_no_gpu");
    }
    return `${rendering.type}`;
  }

  public close(): void {
    // Override BaseModal.close() to navigate back to Help (this modal is
    // opened from inside HelpModal), not to page-play like other inline modals.
    // Main's game-start sweep closes it unopened; that must not reopen Help.
    const wasOpen = this.isOpen();
    this.unregisterEscapeHandler();
    this.onClose();
    if (this.inline) {
      this.style.pointerEvents = "none";
      if (wasOpen) window.showPage?.("page-help");
    } else {
      this.modalEl?.close();
    }
  }
}
