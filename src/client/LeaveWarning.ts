// Whether closing or reloading the page now would lose something the player
// can't get back, so the browser asks first. A module of its own: the game
// sets it (sovnation/SoloGuard.ts) and the homepage chunk reads it (Main.ts).
let armed = false;

export function setLeaveWarning(on: boolean): void {
  armed = on;
}

export function leaveWarningArmed(): boolean {
  return armed;
}
