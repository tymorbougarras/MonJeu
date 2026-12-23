import { LitElement, html, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ClientEnv } from "src/client/ClientEnv";
import { gamePortal } from "../GamePortal";
import { DoneMark } from "../sovnation/DoneMark";
import { UserSettings } from "../UserSettings";
import { copyToClipboard, showToast, translateText } from "../Utils";
import "./OfIcon";

const COPY_ICON = html`<svg
  viewBox="0 0 24 24"
  height="16px"
  width="16px"
  fill="currentColor"
  aria-hidden="true"
>
  <path
    d="M16 1H4c-1.1 0-2 .9-2 2v12h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"
  />
</svg>`;

@customElement("copy-button")
export class CopyButton extends LitElement {
  @property({ type: String, attribute: "lobby-id" }) lobbyId = "";
  @property({ type: String, attribute: "lobby-suffix" }) lobbySuffix = "";
  @property({ type: Boolean, attribute: "include-lobby-query" })
  includeLobbyQuery = false;
  @property({ type: String, attribute: "copy-text" }) copyText = "";
  @property({ type: String, attribute: "display-text" }) displayText = "";
  // Rich label override (e.g. a username split into colored base and
  // discriminator). Takes precedence over displayText when set; displayText
  // should still be passed as the plain-text equivalent for the masked and
  // "copied" states.
  @property({ attribute: false }) displayContent: TemplateResult | null = null;
  @property({ type: Boolean, attribute: "show-visibility-toggle" })
  showVisibilityToggle = true;
  @property({ type: Boolean, attribute: "show-copy-icon" })
  showCopyIcon = true;
  @property({ type: Boolean }) compact = false;

  @state() private lobbyIdVisible = true;
  private readonly done = new DoneMark(this);

  private userSettings: UserSettings = new UserSettings();
  private maskLabel = html`&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;`;

  createRenderRoot() {
    return this;
  }

  protected willUpdate(
    changedProperties: Map<string | number | symbol, unknown>,
  ) {
    if (changedProperties.has("lobbyId")) {
      this.lobbyIdVisible = this.userSettings.lobbyIdVisibility();
    }
    if (
      changedProperties.has("showVisibilityToggle") ||
      changedProperties.has("compact")
    ) {
      if (!this.showVisibilityToggle || this.compact) {
        this.lobbyIdVisible = true;
      }
    }
  }

  private toggleVisibility() {
    if (!this.showVisibilityToggle || this.compact) return;
    this.lobbyIdVisible = !this.lobbyIdVisible;
  }

  private enableSelectAll(e: Event) {
    (e.currentTarget as HTMLElement).classList.add("select-all");
  }

  private clearSelectAll(e: Event) {
    (e.currentTarget as HTMLElement).classList.remove("select-all");
  }

  private async buildCopyUrl(): Promise<string> {
    // ClientEnv.shareOrigin(), not window.location: this string goes to the
    // clipboard and then to another player, and under the desktop shell the
    // document's own origin is `app://openfront` — a link only that one
    // Electron process can open. See deriveShareOrigin.
    let url = `${ClientEnv.shareOrigin()}${ClientEnv.gamePath(this.lobbyId)}`;
    if (this.includeLobbyQuery) {
      url += `?lobby&s=${encodeURIComponent(this.lobbySuffix)}`;
    }
    return url;
  }

  private async resolveCopyText(): Promise<string | null> {
    if (this.copyText) return this.copyText;
    // VIVERSE has no invite links of its own, so it shares a plain link.
    if (gamePortal.isOnGamePortal() && gamePortal.name() !== "viverse") {
      return gamePortal.createInviteLink(this.lobbyId);
    }
    if (!this.lobbyId) return "";
    return await this.buildCopyUrl();
  }

  async handleCopy() {
    const text = await this.resolveCopyText();
    if (!text) {
      showToast(translateText("common.failed_copy"), "red");
      return;
    }

    try {
      await copyToClipboard(text);
      this.done.show();
      showToast(translateText("common.copied"), "green");
    } catch {
      showToast(translateText("common.failed_copy"), "red");
    }
  }

  private canCopy() {
    return Boolean(this.copyText || this.lobbyId);
  }

  render() {
    const canCopy = this.canCopy();
    const allowMask = this.showVisibilityToggle && !this.compact;
    const rawLabel =
      this.displayContent ??
      (this.displayText || this.lobbyId || this.copyText);
    const label = allowMask && !this.lobbyIdVisible ? this.maskLabel : rawLabel;
    const disabledClass = canCopy ? "" : "opacity-60 cursor-not-allowed";
    const toggleDisabled = !this.lobbyId;
    const toggleClass = toggleDisabled ? "opacity-60 cursor-not-allowed" : "";

    if (this.compact) {
      return html`
        <button
          @click=${this.handleCopy}
          class="sn-copy-id font-mono ${this.done.on ? "is-done" : ""} ${disabledClass}"
          title="${translateText("common.click_to_copy")}"
          aria-label="${translateText("common.click_to_copy")}"
          ?disabled=${!canCopy}
          type="button"
        >
          ${label}
        </button>
      `;
    }

    return html`
      <div
        class="sn-copy flex items-center gap-0.5 px-2 py-1 max-w-[220px] flex-nowrap ${this.done.on ? "is-done" : ""}"
      >
        ${
          this.showVisibilityToggle
            ? html`<button
                @click=${this.toggleVisibility}
                class="sn-copy-btn ${toggleClass}"
                title="${translateText("user_setting.toggle_visibility")}"
                ?disabled=${toggleDisabled}
                type="button"
              >
                ${
                  this.lobbyIdVisible
                    ? html`<svg
                        viewBox="0 0 512 512"
                        height="16px"
                        width="16px"
                        fill="currentColor"
                      >
                        <path
                          d="M256 105c-101.8 0-188.4 62.7-224 151 35.6 88.3 122.2 151 224 151s188.4-62.7 224-151c-35.6-88.3-122.2-151-224-151zm0 251.7c-56 0-101.7-45.7-101.7-101.7S200 153.3 256 153.3 357.7 199 357.7 255 312 356.7 256 356.7zm0-161.1c-33 0-59.4 26.4-59.4 59.4s26.4 59.4 59.4 59.4 59.4-26.4 59.4-59.4-26.4-59.4-59.4-59.4z"
                        ></path>
                      </svg>`
                    : html`<svg
                        viewBox="0 0 512 512"
                        height="16px"
                        width="16px"
                        fill="currentColor"
                      >
                        <path
                          d="M448 256s-64-128-192-128S64 256 64 256c32 64 96 128 192 128s160-64 192-128z"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="32"
                        ></path>
                        <path
                          d="M144 256l224 0"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="32"
                          stroke-linecap="round"
                        ></path>
                      </svg>`
                }
              </button>`
            : ""
        }
        <button
          @click=${this.handleCopy}
          @dblclick=${this.enableSelectAll}
          @mouseleave=${this.clearSelectAll}
          class="font-mono text-xs font-bold text-white px-2 cursor-pointer select-none min-w-[80px] text-center truncate tracking-wider bg-transparent border-0 ${disabledClass}"
          title="${translateText("common.click_to_copy")}"
          aria-label="${translateText("common.click_to_copy")}"
          ?disabled=${!canCopy}
          type="button"
        >
          ${label}
        </button>
        ${
          this.showCopyIcon
            ? html`<button
                @click=${this.handleCopy}
                class="sn-copy-btn ${disabledClass}"
                title="${translateText("common.click_to_copy")}"
                aria-label="${translateText("common.click_to_copy")}"
                ?disabled=${!canCopy}
                type="button"
              >
                ${this.done.on ? html`<of-icon name="check" size="16"></of-icon>` : COPY_ICON}
              </button>`
            : ""
        }
      </div>
    `;
  }
}
