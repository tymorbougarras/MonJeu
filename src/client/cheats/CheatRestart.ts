/**
 * The solo test panel's way from one state of a game to another: back to a
 * return point, on to another minute, into another country, back to life. The
 * page loads again and resumes the game given to it, as it would a save: a
 * running game has no in-place teardown (MenuChrome.ts), and nothing of the
 * game left behind can linger in the new one.
 *
 * The homepage imports this: it must not import the game client.
 */

import { setLeaveWarning } from "../LeaveWarning";
import { cheatStore } from "./CheatStore";

/** What the page needs to put the player back exactly where they were. */
export interface CheatArrival {
  /** Shown over the page until the game is there (already translated). */
  curtain: string;
  /** Said once it is, or null. */
  welcome: string | null;
  /** The middle of the screen, in tiles, and its scale. */
  camera: { x: number; y: number; scale: number } | null;
  /** ReplaySpeedMultiplier. */
  speed: number;
  paused: boolean;
  /** The panel's tab to open it on, null to leave it closed. */
  tab: string | null;
  /** The automatic save the game goes on writing. */
  autosaveID: string | null;
  /** What of "see everything" was on (CheatEyes). */
  eyes?: string[];
}

/** Both also read by the inline script of index.html: the curtain. */
export const CHEAT_ARRIVAL_KEY = "sov-cheat-arrival";
/** The picture on it. */
const SCENE_KEY = "sov-cheat-scene";
/** On <html>, holds the curtain's words while it is there. */
const CURTAIN_ATTRIBUTE = "data-cheat-curtain";
/** On <html>, the curtain on its way in or out. */
const CURTAIN_UP = "sov-curtain-up";
/** How long it takes (ms), as in index.html. */
const CURTAIN_MS = 520;
/** A game that never shows doesn't keep the page hidden. */
const CURTAIN_AT_MOST_MS = 60_000;

/**
 * Leaves this game for `snapshot`, uncompressed. The page loads again behind
 * a curtain, with `scene` on it: a picture of the map (a data URL).
 */
export async function restartFrom(
  snapshot: Uint8Array,
  arrival: CheatArrival,
  scene: string | null,
): Promise<void> {
  lowerCurtain(arrival.curtain, scene);
  const down = new Promise((done) => setTimeout(done, CURTAIN_MS));
  try {
    await cheatStore.keepNext(snapshot);
    sessionStorage.setItem(CHEAT_ARRIVAL_KEY, JSON.stringify(arrival));
    keepScene(scene);
    await down;
  } catch (err) {
    liftCurtain();
    throw err;
  }
  // Leaving on purpose: nothing for the browser to ask. The same page rather
  // than the homepage's address, which may be another site's.
  setLeaveWarning(false);
  history.replaceState(null, "", window.location.pathname);
  window.location.reload();
}

/** Whether the page that just loaded has a game to go on with. */
export function hasCheatArrival(): boolean {
  try {
    return sessionStorage.getItem(CHEAT_ARRIVAL_KEY) !== null;
  } catch {
    return false;
  }
}

/** The game to go on with, once: a reload after that is an ordinary one. */
export async function takeCheatArrival(): Promise<{
  snapshot: Uint8Array;
  arrival: CheatArrival;
}> {
  const text = sessionStorage.getItem(CHEAT_ARRIVAL_KEY);
  sessionStorage.removeItem(CHEAT_ARRIVAL_KEY);
  const snapshot = await cheatStore.takeNext();
  if (text === null || snapshot === undefined) {
    throw new Error("no game to go on with");
  }
  return { snapshot, arrival: JSON.parse(text) as CheatArrival };
}

/** The page does without it: a full storage only costs the picture. */
function keepScene(scene: string | null): void {
  try {
    sessionStorage.removeItem(SCENE_KEY);
    if (scene !== null) sessionStorage.setItem(SCENE_KEY, scene);
  } catch (err) {
    console.warn("The curtain's picture could not be kept", err);
  }
}

function lowerCurtain(words: string, scene: string | null): void {
  const root = document.documentElement;
  if (scene !== null) {
    root.style.setProperty("--curtain-scene", `url(${scene})`);
  }
  root.classList.add(CURTAIN_UP);
  root.setAttribute(CURTAIN_ATTRIBUTE, words);
  // Seen up once, so that it comes down rather than appears.
  void getComputedStyle(root, "::before").opacity;
  root.classList.remove(CURTAIN_UP);
}

/** For the page that loads behind it: whatever happens, it lifts. */
export function liftCurtainInTheEnd(): void {
  setTimeout(liftCurtain, CURTAIN_AT_MOST_MS);
}

export function liftCurtain(): void {
  const root = document.documentElement;
  if (!root.hasAttribute(CURTAIN_ATTRIBUTE)) return;
  root.classList.add(CURTAIN_UP);
  setTimeout(() => {
    root.removeAttribute(CURTAIN_ATTRIBUTE);
    root.classList.remove(CURTAIN_UP);
    root.style.removeProperty("--curtain-scene");
    sessionStorage.removeItem(SCENE_KEY);
  }, CURTAIN_MS);
}
