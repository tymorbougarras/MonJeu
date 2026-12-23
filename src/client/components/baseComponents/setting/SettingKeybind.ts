import { LitElement, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { formatKeyForDisplay, translateText } from "../../../../client/Utils";
import { playCue } from "../../../sound/CuePlayer";

@customElement("setting-keybind")
export class SettingKeybind extends LitElement {
  @property() label = "Setting";
  @property() description = "";
  @property({ type: String, reflect: true }) action = "";
  @property({ type: String }) defaultKey = "";
  @property({ type: String }) value = "";
  @property({ type: String }) display = "";
  @property({ type: Boolean }) easter = false;
  @property({ type: Boolean }) allowModifiers = false;

  createRenderRoot() {
    return this;
  }

  private listening = false;
  /** Shift is down while a key is awaited: it goes with the one that comes. */
  private shiftHeld = false;
  /** How the last key was received, until its animation is over. */
  private answer: "" | "is-taken" | "is-refused" = "";

  render() {
    const currentValue = this.value === "" ? "" : this.value || this.defaultKey;
    const canReset = this.value !== undefined && this.value !== this.defaultKey;
    const displayValue = this.display || currentValue;
    const unbound = !displayValue || displayValue === "Null";
    const rainbowClass = this.easter
      ? "bg-[linear-gradient(270deg,#990033,#996600,#336600,#008080,#1c3f99,#5e0099,#990033)] bg-[length:1400%_1400%] text-white hover:bg-[linear-gradient(270deg,#990033,#996600,#336600,#008080,#1c3f99,#5e0099,#990033)]"
      : "";

    return html`
      <div
        class="flex flex-row items-center justify-between w-full p-4 bg-white/5 border border-white/10 rounded-xl hover:bg-white/10 transition-all gap-4 ${rainbowClass}"
      >
        <div class="flex flex-col flex-1 min-w-0 mr-4">
          <label class="text-white font-bold text-base block mb-1"
            >${this.label}</label
          >
          <div class="text-white/50 text-sm leading-snug">
            ${this.description}
          </div>
        </div>

        <div class="flex items-center gap-3 shrink-0">
          <div
            class="sn-keycap ${this.listening ? "is-listening" : this.answer}"
            role="button"
            aria-label="${translateText("user_setting.press_a_key")}"
            tabindex="0"
            @keydown=${this.handleKeydown}
            @keyup=${this.handleKeyup}
            @click=${this.startListening}
            @blur=${this.handleBlur}
            @animationend=${this.endAnswer}
          >
            ${this.renderKeycap(displayValue)}
          </div>

          <div class="flex flex-col gap-1">
            <button
              type="button"
              class="da-btn sn-key-act"
              @click=${this.resetToDefault}
              ?disabled=${!canReset}
            >
              ${translateText("user_setting.reset")}
            </button>
            <button
              type="button"
              class="da-btn sn-key-act is-off"
              @click=${this.unbindKey}
              ?disabled=${unbound}
            >
              ${translateText("user_setting.unbind")}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderKeycap(displayValue: string) {
    if (!this.listening) return this.displayKey(displayValue);
    if (this.shiftHeld) return html`${formatKeyForDisplay("Shift+")}…`;
    return html`<span class="sn-keycap-wait"
      >${translateText("user_setting.press_a_key")}</span
    >`;
  }

  private displayKey(key: string): string {
    if (!key || key === "Null") return translateText("common.none");
    return formatKeyForDisplay(key);
  }

  private startListening() {
    this.listening = true;
    this.shiftHeld = false;
    this.answer = "";
    this.requestUpdate();
  }

  private stopListening(answer: "" | "is-taken" | "is-refused" = "") {
    this.listening = false;
    this.shiftHeld = false;
    this.answer = answer;
    // Refused, the message that says why is heard.
    if (answer === "is-taken") playCue("ui/confirm");
    this.requestUpdate();
  }

  private endAnswer() {
    if (this.listening || this.answer === "") return;
    this.answer = "";
    this.requestUpdate();
  }

  private handleKeyup(e: KeyboardEvent) {
    if (!this.shiftHeld || e.shiftKey) return;
    this.shiftHeld = false;
    this.requestUpdate();
  }

  private handleKeydown(e: KeyboardEvent) {
    if (!this.listening) {
      // Reached with Tab: the same keys as any button.
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this.startListening();
      }
      return;
    }

    if (e.key === "Escape") {
      // Cancel listening on Escape without bubbling to close parent modals
      e.preventDefault();
      e.stopPropagation();
      this.stopListening();
      return;
    }

    // Allow Tab to work normally (don't trap focus)
    if (e.key === "Tab") {
      return;
    }

    const isModifier =
      e.code === "ShiftLeft" ||
      e.code === "ShiftRight" ||
      e.code === "ControlLeft" ||
      e.code === "ControlRight" ||
      e.code === "AltLeft" ||
      e.code === "AltRight" ||
      e.code === "MetaLeft" ||
      e.code === "MetaRight";

    if (isModifier && !this.allowModifiers) {
      this.shiftHeld = e.shiftKey;
      this.requestUpdate();
      return;
    }

    // Prevent default only for keys we're actually capturing
    e.preventDefault();
    // Still the press that asked for a new key (Enter held a little long).
    if (e.repeat) return;

    const code = isModifier ? e.code : e.shiftKey ? `Shift+${e.code}` : e.code;
    const displayKey = isModifier
      ? e.code
      : e.shiftKey
        ? `Shift+${e.key.toUpperCase()}`
        : e.key;
    const prevValue = this.value;

    // Temporarily set the value to the new code for validation in parent
    this.value = code;

    const event = new CustomEvent("change", {
      detail: { action: this.action, value: code, key: displayKey, prevValue },
      bubbles: true,
      composed: true,
    });
    this.dispatchEvent(event);

    // If the parent rejects the key, it has already put the old value back.
    this.stopListening(this.value === code ? "is-taken" : "is-refused");
  }

  private handleBlur() {
    if (this.listening) this.stopListening();
  }

  private resetToDefault() {
    const prevValue = this.value;
    this.value = this.defaultKey;
    this.dispatchEvent(
      new CustomEvent("change", {
        detail: {
          action: this.action,
          value: this.defaultKey,
          // The default may be taken by now: refused, the key stays as it was.
          prevValue,
        },
        bubbles: true,
        composed: true,
      }),
    );
    this.stopListening(
      this.value === this.defaultKey ? "is-taken" : "is-refused",
    );
  }

  private unbindKey() {
    this.value = "Null";
    this.dispatchEvent(
      new CustomEvent("change", {
        detail: {
          action: this.action,
          value: "Null",
          key: "",
        },
        bubbles: true,
        composed: true,
      }),
    );
    this.stopListening("is-taken");
  }
}
