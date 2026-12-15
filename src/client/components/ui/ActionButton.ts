import { html, TemplateResult } from "lit";
import "../OfIcon";
import type { OfIconName } from "../OfIcon";

export type ButtonVariant =
  | "normal"
  | "red"
  | "green"
  | "indigo"
  | "yellow"
  | "sky";
export interface ActionButtonProps {
  onClick: (e: MouseEvent) => void;
  type?: ButtonVariant;
  icon: OfIconName;
  title: string;
  label: string;
  disabled?: boolean;
}

const TEXT_SIZE =
  "text-xs sm:text-[13px] leading-4 font-semibold tracking-tight text-balance";

// Colours come from the art direction's tokens (styles/da/hud-sheet.css,
// `.sov-act[data-tone]`): a soft tinted fill with readable ink in each DA.
const BTN_BASE =
  "sov-act group w-full min-w-[50px] min-h-14 select-none flex flex-col items-center justify-center " +
  "gap-1 px-2 py-1.5 text-center " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 " +
  // A disabled button (on cooldown, already reported) is dimmed and does
  // not react to the pointer.
  "enabled:active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-50";

export const actionButton = (props: ActionButtonProps): TemplateResult => {
  const {
    onClick,
    type = "normal",
    icon,
    title,
    label,
    disabled = false,
  } = props;
  return html`
    <button
      @click=${onClick}
      class=${BTN_BASE}
      data-tone=${type}
      title="${title}"
      type="button"
      aria-label="${title}"
      ?disabled=${disabled}
    >
      <of-icon
        name=${icon}
        size="20"
        class="transition-transform group-enabled:group-hover:scale-110"
      ></of-icon>
      <span class="${TEXT_SIZE}">${label}</span>
    </button>
  `;
};
