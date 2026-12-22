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

/** What leaving waits for the save, at most. */
export const LEAVE_SAVE_AT_MOST_MS = 2_000;

let leaveSave: (() => Promise<void>) | null = null;

/** Set while leaving the game can save it first, so it can be resumed. */
export function setLeaveSave(save: (() => Promise<void>) | null): void {
  leaveSave = save;
}

/** Saves the game the player leaves, if it can be; never holds them long. */
export async function saveBeforeLeaving(): Promise<void> {
  if (leaveSave === null) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, LEAVE_SAVE_AT_MOST_MS);
  });
  await Promise.race([leaveSave(), deadline]);
  clearTimeout(timer);
}

/** The question asked before leaving a game in progress. */
export function leaveQuestionKey(): string {
  return leaveSave === null
    ? "help_modal.exit_confirmation"
    : "sovnation.leave_saved";
}
