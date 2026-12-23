import { LitElement, TemplateResult, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { translateText } from "../../Utils";

type ButtonVariant =
  | "primary"
  | "secondary"
  | "danger"
  | "warning"
  | "ghost"
  // A destructive action shown as red text, not a full button.
  | "dangerLink";
type ButtonSize = "xs" | "sm" | "md" | "lg";
type ButtonWidth = "auto" | "block" | "blockDesktop" | "fill";
type IconPosition = "left" | "right" | "only";

@customElement("o-button")
export class OButton extends LitElement {
  @property() title = "";
  @property() translationKey = "";
  @property() variant: ButtonVariant = "primary";
  @property() size: ButtonSize = "md";
  @property() width: ButtonWidth = "auto";
  @property() iconPosition: IconPosition = "left";
  @property({ attribute: false }) icon?: TemplateResult;
  @property({ type: Boolean }) disable = false;
  /** Pressed, and its work is not over: it says so until it is. */
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) submit = false;
  @property({ type: Boolean }) uppercase = true;

  createRenderRoot() {
    return this;
  }

  // Colours, corners and movement are the art direction's (.sn-obtn,
  // styles/da/menus.css and menus-details.css).
  private readonly BASE =
    "font-bold tracking-wider text-center whitespace-normal break-words " +
    "leading-tight overflow-hidden relative disabled:cursor-not-allowed";

  private sizeClasses(): string {
    if (this.iconPosition === "only") {
      switch (this.size) {
        case "xs":
          return "w-6 h-6 text-xs";
        case "sm":
          return "w-8 h-8 text-sm";
        case "md":
          return "w-10 h-10 text-base";
        case "lg":
          return "w-12 h-12 text-lg";
      }
    }
    switch (this.size) {
      case "xs":
        return "py-1 px-2 text-xs";
      case "sm":
        return "py-1.5 px-3 text-sm";
      case "md":
        return "py-3 px-4 text-base lg:text-lg";
      case "lg":
        // Short frames (portals, small laptops) can't spare a 60px footer button.
        return "py-4 px-6 text-lg lg:text-xl compact:py-2.5 compact:text-base";
    }
  }

  private widthClasses(): string {
    switch (this.width) {
      case "auto":
        return "inline-flex items-center justify-center gap-2";
      case "block":
        return "flex w-full items-center justify-center gap-2";
      case "blockDesktop":
        return "flex w-full items-center justify-center gap-2 lg:w-1/2 lg:mx-auto";
      case "fill":
        return "flex w-full h-full items-center justify-center gap-2";
    }
  }

  render() {
    const label =
      this.translationKey === ""
        ? this.title
        : translateText(this.translationKey);
    const iconOnly = this.iconPosition === "only";
    const casing = this.uppercase ? "uppercase" : "normal-case";
    const sov = `sn-obtn sn-obtn-${this.variant} sn-obtn-${this.size}`;
    const classes = `${this.BASE} ${casing} ${this.sizeClasses()} ${this.widthClasses()} ${sov}`;

    return html`
      <button
        class=${classes}
        ?disabled=${this.disable || this.busy}
        aria-busy=${this.busy ? "true" : nothing}
        type=${this.submit ? "submit" : "button"}
        aria-label=${iconOnly ? label : nothing}
      >
        ${this.icon && this.iconPosition !== "right" ? this.icon : nothing}
        ${iconOnly ? nothing : html`<span class="min-w-0">${label}</span>`}
        ${this.icon && this.iconPosition === "right" ? this.icon : nothing}
      </button>
    `;
  }
}
