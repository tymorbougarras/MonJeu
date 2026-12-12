/**
 * SovNation: phones and short windows have no room for the side columns
 * (Operations, Fronts) open at once, so those start folded there. Matches the
 * small-screen block of styles/sovnation/hud.css.
 */
export function compactHud(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(max-width: 640px), (max-height: 560px)").matches
  );
}
