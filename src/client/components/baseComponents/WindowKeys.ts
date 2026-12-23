/**
 * A window with a veil keeps the keys pressed while it is open: the game goes
 * on behind it, and listens on `window` too. Z in the settings opened the
 * Operations board under them, and the next digit armed an order.
 *
 * They are stopped on the document, after everything in the window had them
 * and before the game. Escape goes through: the windows close on it.
 */
const open = new Set<object>();
/** Keys pressed in a window: the game gives its orders on the release, so that
 *  is the window's too, even once it is closed. A key held since before is not
 *  in here, and the game hears it come up. */
const taken = new Set<string>();
let watching = false;

function onKeyDown(e: KeyboardEvent): void {
  if (open.size === 0 || e.key === "Escape") {
    taken.delete(e.code);
    return;
  }
  // Held since before the window: still the game's, until it comes up.
  if (!e.repeat) taken.add(e.code);
  e.stopPropagation();
}

function onKeyUp(e: KeyboardEvent): void {
  if (taken.delete(e.code)) e.stopPropagation();
}

export function keepKeysIn(win: object): void {
  open.add(win);
  if (watching) return;
  watching = true;
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("keyup", onKeyUp);
}

export function giveKeysBack(win: object): void {
  open.delete(win);
}
