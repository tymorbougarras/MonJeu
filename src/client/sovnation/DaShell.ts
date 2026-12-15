import { assetUrl } from "@sovnation/shared/AssetUrls";
import { applyDa, hasChosenDa } from "./Da";
import { openDaChooser } from "./DaChooser";

/**
 * Starts the menus' art direction: the map backdrop's image, and on first
 * launch the chooser of the three personalities (Tymor, 15 Dec 2026: "quand
 * quelqu'un rentre au début, ça lui propose la DA qu'il veut").
 */
export function startDaShell(): void {
  applyDa();
  document.documentElement.style.setProperty(
    "--da-home-map",
    `url("${assetUrl("images/da/home-map.webp")}")`,
  );
  if (!hasChosenDa() && !document.body.classList.contains("in-game")) {
    // After the homepage's own entrance, so the choice lands on a page.
    window.setTimeout(() => {
      if (!document.body.classList.contains("in-game")) {
        openDaChooser({ firstRun: true });
      }
    }, 700);
  }
}
