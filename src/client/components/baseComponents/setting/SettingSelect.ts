import { LitElement, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import "../../OfIcon";

type SelectOption = {
  value: number | string;
  label: string;
};

let made = 0;

@customElement("setting-select")
export class SettingSelect extends LitElement {
  @property() label = "Setting";
  @property() description = "";
  @property({ type: Array }) options: SelectOption[] = [];
  @property({ type: String }) value = "";
  // Set while the value is owned by something the page has to wait for — the
  // Display tab uses it between sending a change to the desktop shell and the
  // shell reporting back, so a second change cannot be queued against a value
  // that is still settling.
  @property({ type: Boolean }) disabled = false;

  // One name per list: a page holds several, and a label points at one of them.
  private readonly listId = `setting-select-${++made}`;

  createRenderRoot() {
    return this;
  }

  private handleChange(e: Event) {
    // The list's own event bubbles too, without a detail: only ours goes on.
    e.stopPropagation();
    const input = e.target as HTMLSelectElement;
    const selected = this.options.find(
      (option) => String(option.value) === input.value,
    );
    const selectedValue = selected?.value ?? input.value;
    this.value = String(selectedValue);

    this.dispatchEvent(
      new CustomEvent("change", {
        detail: { value: selectedValue },
        bubbles: true,
        composed: true,
      }),
    );
  }

  render() {
    return html`
      <div
        class="flex flex-col w-full p-4 bg-white/5 border border-white/10 rounded-xl hover:bg-white/10 transition-all gap-3"
      >
        <div class="flex flex-col min-w-0">
          <label
            class="text-white font-bold text-base block mb-1"
            for=${this.listId}
            >${this.label}</label
          >
          <div class="text-white/50 text-sm leading-snug">
            ${this.description}
          </div>
        </div>
        <div class="relative w-full">
          <select
            id=${this.listId}
            class="w-full appearance-none py-2 pl-3 pr-9 border border-white/20 rounded-lg bg-black/40 text-white font-mono text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            .value=${String(this.value)}
            ?disabled=${this.disabled}
            @change=${this.handleChange}
          >
            ${this.options.map(
              (option) =>
                html`<option
                  value=${String(option.value)}
                  ?selected=${String(option.value) === String(this.value)}
                >
                  ${option.label}
                </option>`,
            )}
          </select>
          <span
            class="sn-chevron pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-white/60"
            aria-hidden="true"
          >
            <of-icon name="chevron-down" size="13"></of-icon>
          </span>
        </div>
      </div>
    `;
  }
}
