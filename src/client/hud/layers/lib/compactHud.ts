/**
 * SovNation: phones and short windows have no room for the side columns
 * (Operations, Fronts) open at once, so those start folded there. Matches the
 * small-screen block of styles/sovnation/hud.css.
 */
const QUERY = "(max-width: 640px), (max-height: 560px)";

export function compactHud(): boolean {
  return typeof matchMedia === "function" && matchMedia(QUERY).matches;
}

/** Calls `fold` whenever the window becomes small (rotation, resize). */
export function onCompactHud(fold: () => void): void {
  if (typeof matchMedia !== "function") return;
  matchMedia(QUERY).addEventListener("change", (e) => {
    if (e.matches) fold();
  });
}
