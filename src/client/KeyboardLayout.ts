import { ReactiveController, ReactiveControllerHost } from "lit";

export type KeyboardLayoutMap = Map<string, string>;

type KeyboardApi = {
  getLayoutMap(): Promise<KeyboardLayoutMap>;
  // Some browsers expose getLayoutMap() on a Keyboard that isn't an EventTarget.
  addEventListener?(event: string, callback: () => void): void;
  removeEventListener?(event: string, callback: () => void): void;
};

function getKeyboardApi(): KeyboardApi | undefined {
  // Keep the compatibility type local rather than augmenting Navigator, whose
  // keyboard property is already declared by current TypeScript DOM libraries.
  return (navigator as unknown as { keyboard?: KeyboardApi }).keyboard;
}

const LEARNED_KEY = "sov.keyboard";

/**
 * SovNation: Firefox and Safari don't tell the keyboard's layout, so it is
 * learned from the keys the player types: a few of them are enough to know an
 * AZERTY or a QWERTZ keyboard. Before the first one, the browser's language
 * gives it away most of the time.
 */
const AZERTY: KeyboardLayoutMap = new Map([
  ["KeyQ", "a"],
  ["KeyW", "z"],
  ["KeyA", "q"],
  ["KeyZ", "w"],
  ["KeyM", ","],
  ["Semicolon", "m"],
  ["Comma", ";"],
  ["Period", ":"],
]);
const QWERTZ: KeyboardLayoutMap = new Map([
  ["KeyY", "z"],
  ["KeyZ", "y"],
]);
const FAMILIES = [AZERTY, QWERTZ];

function guessedLayout(language: string): KeyboardLayoutMap | null {
  if (/^fr(-(FR|BE|TN|MA|DZ))?$/i.test(language)) return AZERTY;
  if (/^(de|cs|sk|hu|sl|hr)\b/i.test(language)) return QWERTZ;
  return null;
}

/** The keys typed so far, completed by the layout they give away. */
export function layoutFromTyped(
  typed: KeyboardLayoutMap,
  language = "",
): KeyboardLayoutMap | null {
  const letters = [...typed].filter(([code]) => /^Key[AQWYZ]$/.test(code));
  const family =
    letters.length === 0
      ? guessedLayout(language)
      : FAMILIES.find((f) => letters.some(([c, key]) => f.get(c) === key));
  if (!family && typed.size === 0) return null;
  return new Map([...(family ?? []), ...typed]);
}

let typedKeys: KeyboardLayoutMap = new Map();

function readTypedKeys(): KeyboardLayoutMap {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LEARNED_KEY) ?? "");
    if (!Array.isArray(saved)) return new Map();
    return new Map(
      saved.filter(
        (e): e is [string, string] =>
          Array.isArray(e) &&
          typeof e[0] === "string" &&
          typeof e[1] === "string",
      ),
    );
  } catch {
    return new Map();
  }
}

function learnFromKey(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return;
  if ([...e.key].length !== 1 || !/^(Key[A-Z]|[A-Z][a-z]+)$/.test(e.code)) {
    return;
  }
  const key = e.key.toLowerCase();
  if (e.code === "Space" || typedKeys.get(e.code) === key) return;
  // The player changed keyboards: what the old one taught is void.
  if (typedKeys.has(e.code)) typedKeys = new Map();
  typedKeys.set(e.code, key);
  try {
    localStorage.setItem(LEARNED_KEY, JSON.stringify([...typedKeys]));
  } catch {
    // Private windows: learned again next time.
  }
  useTypedKeys();
}

function useTypedKeys() {
  globalLayoutMap = layoutFromTyped(typedKeys, navigator.language);
  for (const listener of listeners) listener();
}

/** The player's keyboard: physical key to the character it types. */
export function keyboardLayoutMap(): KeyboardLayoutMap | null {
  return globalLayoutMap;
}

let globalLayoutMap: KeyboardLayoutMap | null = null;
let listeningKeyboard: KeyboardApi | null = null;
const listeners = new Set<() => void>();
let initialized = false;
let refreshId = 0;

async function refreshGlobalLayoutMap() {
  const keyboard = getKeyboardApi();
  if (!keyboard) return;
  const currentRefreshId = ++refreshId;
  try {
    const newMap = await keyboard.getLayoutMap();
    if (currentRefreshId === refreshId) {
      globalLayoutMap = newMap;
      for (const listener of listeners) {
        listener();
      }
    }
  } catch {
    // The API is not available in every browser; static key labels remain usable.
  }
}

export class KeyboardLayoutController implements ReactiveController {
  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  get map(): KeyboardLayoutMap | null {
    return globalLayoutMap;
  }

  hostConnected() {
    if (!initialized) {
      initialized = true;
      const keyboard = getKeyboardApi();
      if (keyboard) {
        listeningKeyboard = keyboard;
        keyboard.addEventListener?.("layoutchange", refreshGlobalLayoutMap);
      } else {
        typedKeys = readTypedKeys();
        globalLayoutMap = layoutFromTyped(typedKeys, navigator.language);
        window.addEventListener("keydown", learnFromKey, true);
      }
    }
    listeners.add(this.onUpdate);
    void refreshGlobalLayoutMap();
  }

  hostDisconnected() {
    listeners.delete(this.onUpdate);
  }

  private onUpdate = () => {
    this.host.requestUpdate();
  };
}

export function resetKeyboardLayoutForTests() {
  listeningKeyboard?.removeEventListener?.(
    "layoutchange",
    refreshGlobalLayoutMap,
  );
  listeningKeyboard = null;
  window.removeEventListener("keydown", learnFromKey, true);
  typedKeys = new Map();
  initialized = false;
  globalLayoutMap = null;
  listeners.clear();
  refreshId = 0;
}
