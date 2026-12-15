import { currentDa } from "../../sovnation/Da";

/**
 * SovNation (the three art directions, 15 Dec 2026): the radial menu's
 * slices keep what their colour means (green for an alliance, red for an
 * attack…) in the art direction's own palette. The menu's items are
 * written with the old club colours; this turns each into the current
 * direction's, at the moment the menu draws.
 */
type Role =
  | "gold"
  | "dark"
  | "blue"
  | "grey"
  | "green"
  | "red"
  | "orange"
  | "info"
  | "teal"
  | "purple"
  | "centre";

const ROLE_OF: Record<string, Role> = {
  "#a9822f": "gold",
  "#2b1f3a": "dark",
  "#2f5d8a": "blue",
  "#5b5266": "grey",
  "#4a4256": "grey",
  "#999999": "grey",
  "#3c8a66": "green",
  "#8e1a3c": "red",
  "#a3243f": "red",
  "#a8652a": "orange",
  "#4a3a5c": "info",
  "#5a4a6a": "info",
  "#2f7a80": "teal",
  "#6b3fa8": "purple",
  "#2a1838": "centre",
  "#1e3a5f": "dark",
  "#333333": "dark",
  // Quick chat categories.
  "#6366f1": "blue",
  "#22c55e": "green",
  "#ef4444": "red",
  "#3b82f6": "blue",
  "#f97316": "orange",
  "#a855f7": "purple",
  "#fbbf24": "gold",
};

const PALETTES: Record<string, Record<Role, string>> = {
  // iOS system colours on frosted glass.
  atlas: {
    gold: "#ff9f0a",
    dark: "#3a4a63",
    blue: "#0a84ff",
    grey: "#8e8e93",
    green: "#30b85a",
    red: "#ff3b30",
    orange: "#ff8a00",
    info: "#5856d6",
    teal: "#1aa7c0",
    purple: "#af52de",
    centre: "#1c2a40",
  },
  // Inks and stamps on old paper.
  dossier: {
    gold: "#a87b22",
    dark: "#3d2e1f",
    blue: "#2c4a6e",
    grey: "#7d715e",
    green: "#4f6b3a",
    red: "#7a1c2c",
    orange: "#9a5a22",
    info: "#5a4636",
    teal: "#2f5d5a",
    purple: "#5c3a5a",
    centre: "#2a1f15",
  },
  // Dimmed console colours, amber for what matters.
  crise: {
    gold: "#c98a1f",
    dark: "#1a2130",
    blue: "#2a6db5",
    grey: "#4a5363",
    green: "#23845e",
    red: "#b8352d",
    orange: "#b8631e",
    info: "#2d3a50",
    teal: "#2a7f86",
    purple: "#6a4fa8",
    centre: "#0d1119",
  },
};

/** The current art direction's colour for a slice drawn in `color`. */
export function daRadial(color: string): string;
export function daRadial(color: string | undefined): string | undefined;
export function daRadial(color: string | undefined): string | undefined {
  if (color === undefined) return undefined;
  const role = ROLE_OF[color.toLowerCase()];
  if (role === undefined) return color;
  return (PALETTES[currentDa()] ?? PALETTES.atlas)[role];
}
