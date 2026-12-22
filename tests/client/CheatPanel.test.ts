import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import type { GameConfig } from "@sovnation/engine-api/Schemas";
import { HARVESTS } from "@sovnation/engine-lib/game/Harvest";
import { yearTickAt } from "@sovnation/engine-lib/game/Seasons";
import {
  WorldEventKind,
  WorldEventPhase,
} from "@sovnation/engine-lib/game/WorldEvents";
import en from "../../resources/lang/en.json";
import fr from "../../resources/lang/fr.json";
import { monthAt, monthName } from "../../src/client/cheats/Calendar";
import type { CheatArrival } from "../../src/client/cheats/CheatRestart";
import { cheatStore } from "../../src/client/cheats/CheatStore";
import type { CheatConsole } from "../../src/client/cheats/ui/CheatConsole";
import { TABS } from "../../src/client/cheats/ui/Picks";
import { CHEAT_CODE, CheatPanel } from "../../src/client/hud/layers/CheatPanel";
import {
  AttackRatioEvent,
  ReplaySpeedChangeEvent,
} from "../../src/client/InputHandler";
import { GoToPositionEvent } from "../../src/client/TransformHandler";
import { PauseGameIntentEvent } from "../../src/client/Transport";
import { makePlace, type Place } from "./cheats/cheatPlace";

/** SovNation's solo test panel: its door, then the panel behind it. */
let place: Place;
let panel: CheatPanel;
let cleanup: () => void;

function makePanel(some: Partial<GameConfig> = {}, arrival?: CheatArrival) {
  place = makePlace(some);
  panel = document.createElement("cheat-panel") as CheatPanel;
  panel.eventBus = place.eventBus;
  panel.game = place.game;
  panel.transformHandler = place.camera;
  panel.uiState = place.ui;
  panel.view = place.view;
  const { start, clientID, autosaveID } = place;
  panel.cheatGame = { start, clientID, autosaveID, arrival };
  document.body.appendChild(panel);
  cleanup = panel.init() as () => void;
}

/** { a: { b: "c" } } as { "a.b": "c" }, the way the game keeps its texts. */
function flat(texts: object, under = ""): Record<string, string> {
  return Object.fromEntries(
    Object.entries(texts).flatMap(([key, value]) =>
      typeof value === "string"
        ? [[under + key, value]]
        : Object.entries(flat(value as object, `${under}${key}.`)),
    ),
  );
}

function speak(texts: object, lang: string): void {
  const translations = flat(texts);
  const selector = document.createElement("lang-selector");
  Object.assign(selector, {
    translations,
    defaultTranslations: translations,
    currentLang: lang,
  });
  document.body.appendChild(selector);
}

function press(key: string, more: KeyboardEventInit = {}): KeyboardEvent {
  const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
  const init = { key, code, cancelable: true, bubbles: true, ...more };
  const down = new KeyboardEvent("keydown", init);
  window.dispatchEvent(down);
  window.dispatchEvent(new KeyboardEvent("keyup", init));
  return down;
}
const type = (text: string) => [...text].map((ch) => press(ch));

/** The panel loads the first time: waits for it. */
async function opened(): Promise<CheatConsole> {
  const at = () => panel.querySelector<CheatConsole>("cheat-console");
  // The very first time, it is also compiled: slow on a busy machine.
  await vi.waitFor(() => expect(at()?.isOpen).toBe(true), { timeout: 4500 });
  await at()!.updateComplete;
  return at()!;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(cheatStore, "markers").mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("the door", () => {
  test("typing the code in a solo game opens the panel", async () => {
    makePanel();
    type(CHEAT_CODE);
    const el = await opened();
    expect(el.querySelectorAll("[role=tab]")).toHaveLength(TABS.length);
  });

  test("a T then a Y still lower and raise the troops sent", () => {
    makePanel();
    expect(CHEAT_CODE.startsWith("tym")).toBe(true);
    const events = type("tytyy");
    expect(events.some((e) => e.defaultPrevented)).toBe(false);
  });

  test("the code does nothing in a game with friends", async () => {
    makePanel({ gameType: GameType.Private });
    const events = type(CHEAT_CODE);
    expect(events.some((e) => e.defaultPrevented)).toBe(false);
    localStorage.setItem("sov-cheat-code-known", "1");
    expect(press("Tab").defaultPrevented).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(panel.childElementCount).toBe(0);
  });

  test("nothing of it is in a game until it is asked for", async () => {
    makePanel();
    place.next();
    panel.tick();
    await new Promise((r) => setTimeout(r, 50));
    expect(panel.childElementCount).toBe(0);
    // Tab stays the browser's for who never typed the code.
    expect(press("Tab").defaultPrevented).toBe(false);
    expect(place.sent).toEqual([]);
  });

  test("from its third letter on, the code stops reaching the hotkeys", () => {
    makePanel();
    const events = type(CHEAT_CODE);
    expect(events.slice(0, 2).some((e) => e.defaultPrevented)).toBe(false);
    expect(events.slice(2).every((e) => e.defaultPrevented)).toBe(true);
    // A typo starts over: nothing swallowed.
    expect(type("tx").some((e) => e.defaultPrevented)).toBe(false);
  });

  test("what the first letter's hotkey changed is undone", () => {
    makePanel();
    const ratios: number[] = [];
    place.eventBus.on(AttackRatioEvent, (e) => ratios.push(e.attackRatio));
    type("t");
    place.eventBus.emit(new AttackRatioEvent(-10)); // T lowers the ratio
    type(CHEAT_CODE.slice(1));
    expect(ratios).toEqual([-10, 10]);
  });

  test("Tab closes and opens it once the code is known", async () => {
    makePanel();
    type(CHEAT_CODE);
    const el = await opened();
    expect(press("Tab").defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(el.isOpen).toBe(false));
    press("Tab");
    await vi.waitFor(() => expect(el.isOpen).toBe(true));
    // Not while writing, nor inside a sheet of the game.
    const field = document.createElement("input");
    document.body.append(field);
    const e = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    field.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  test("a game resumed with switches on says so", async () => {
    makePanel({ cheats: { gold: "me", ready: "me" } });
    await vi.waitFor(() =>
      expect(panel.querySelector(".ct-handle b")?.textContent).toBe("2"),
    );
  });

  test("the end of the game takes it all away", async () => {
    makePanel();
    type(CHEAT_CODE);
    await opened();
    cleanup();
    expect(panel.childElementCount).toBe(0);
    expect(document.body.className).toBe("");
    type(CHEAT_CODE);
    await new Promise((r) => setTimeout(r, 50));
    expect(panel.childElementCount).toBe(0);
  });
});

describe("a game that goes on from another one", () => {
  const ARRIVAL: CheatArrival = {
    curtain: "…",
    welcome: "Te revoilà.",
    speed: 5,
    paused: false,
    camera: { x: 12, y: 30, scale: 2 },
    tab: "time",
    autosaveID: "auto",
    eyes: ["submarines"],
  };

  test("puts the player back where they were", async () => {
    makePanel({}, ARRIVAL);
    const heard: unknown[] = [];
    place.eventBus.on(ReplaySpeedChangeEvent, (e) =>
      heard.push(e.replaySpeedMultiplier),
    );
    place.eventBus.on(PauseGameIntentEvent, (e) => heard.push(e.paused));
    panel.tick();
    expect(place.camera.lookAt).toHaveBeenCalledWith(12, 30, 2);
    expect(heard).toEqual([5, false]);
    const el = await opened();
    expect(el.querySelector("cheat-tab-time")).not.toBeNull();
    expect(el.querySelector(".ct-note-line")!.textContent).toContain(
      "Te revoilà.",
    );
    expect(place.view.setSeeAll).toHaveBeenCalledWith(true);
    // Once only.
    panel.tick();
    expect(place.camera.lookAt).toHaveBeenCalledOnce();
  });

  test("looks at the player's country when the place is new", () => {
    makePanel({}, { ...ARRIVAL, camera: null });
    panel.tick();
    expect(place.camera.lookAt).toHaveBeenCalledWith(
      ...[10, 10, expect.any(Number)],
    );
  });
});

describe("the panel", () => {
  const tab = async (el: CheatConsole, name: string) => {
    el.querySelector<HTMLElement>(`[role=tab][data-tab=${name}]`)!.click();
    await el.updateComplete;
    const body = el.querySelector(`cheat-tab-${name}`) as CheatConsole;
    if (body !== null) await body.updateComplete;
    return body;
  };

  test.each([
    ["en", en],
    ["fr", fr],
  ])("every tab speaks %s, without a word missing", async (lang, texts) => {
    makePanel();
    speak(texts, lang);
    type(CHEAT_CODE);
    const el = await opened();
    for (const name of TABS) {
      if (name !== "me") await tab(el, name);
      // What a nation thinks comes from the engine, a moment later.
      if (name === "nations") {
        await vi.waitFor(() =>
          expect(el.querySelector(".ct-mind")).not.toBeNull(),
        );
      }
      const { innerHTML } = el;
      expect(innerHTML.length).toBeGreaterThan(1500);
      expect(innerHTML).not.toMatch(/cheat_panel\.|undefined|NaN|\{\w+\}/);
    }
  });

  test("a switch reaches the engine, shows, and goes with one click", async () => {
    makePanel();
    type(CHEAT_CODE);
    const el = await opened();
    el.querySelector<HTMLElement>('[data-cheat="unlock"]')!.click();
    await el.updateComplete;
    expect(place.sent.slice(-1)[0]).toEqual({
      do: "rules",
      rules: { unlock: "me" },
    });
    expect(place.game.config().cheats()).toEqual({ unlock: "me" });
    el.querySelector<HTMLElement>('.ct-chip[data-on="unlock"]')!.click();
    await el.updateComplete;
    expect(place.sent.slice(-1)[0]).toEqual({ do: "rules", rules: {} });
    expect(el.querySelector(".ct-chip")).toBeNull();
  });

  test("a second click on a tab folds the window", async () => {
    makePanel();
    type(CHEAT_CODE);
    const el = await opened();
    await tab(el, "me");
    expect(el.querySelector(".ct-window")).toBeNull();
    await tab(el, "map");
    expect(el.querySelector(".ct-window cheat-tab-map")).not.toBeNull();
  });

  test('"edit" starts by looking, whatever was done there before', async () => {
    makePanel();
    speak(en, "en");
    type(CHEAT_CODE);
    const el = await opened();
    const map = await tab(el, "map");
    const press = async (selector: string) => {
      map.querySelector<HTMLElement>(selector)!.click();
      await map.updateComplete;
    };
    const edit = "[role=radio]:nth-child(3)";
    const armed = () =>
      map.querySelector<HTMLElement>("[data-tile][aria-pressed=true]")?.dataset
        .tile;
    const card = () => map.querySelector(".ct-empty")!.textContent;
    await press(edit);
    expect(armed()).toBe("inspect");
    expect(card()).toContain(en.cheat_panel.nothing_picked);
    await press("[data-tile=destroy]");
    await press("[data-tile=destroy]");
    expect(armed()).toBeUndefined();
    // Nothing in hand: a click on the map would be the game's own.
    expect(card()).toContain(en.cheat_panel.pick_a_tool);
    await press("[role=radio]:nth-child(1)");
    await press(edit);
    expect(armed()).toBe("inspect");
  });

  test("goes up to the globe and back, on the maps that have one", async () => {
    makePanel();
    speak(en, "en");
    type(CHEAT_CODE);
    const el = await opened();
    const show = await tab(el, "show");
    const button = (text: string) =>
      [...show.querySelectorAll<HTMLElement>(".ct-btn")].find((b) =>
        b.textContent!.includes(text),
      );
    const { camera } = place;
    button(en.cheat_panel.globe_up)!.click();
    expect(camera.riseToGlobe).toHaveBeenCalledOnce();
    vi.mocked(camera.onGlobe).mockReturnValue(true);
    show.requestUpdate();
    await show.updateComplete;
    button(en.cheat_panel.globe_down)!.click();
    expect(camera.leaveGlobe).toHaveBeenCalledOnce();
    vi.mocked(camera.hasGlobe).mockReturnValue(false);
    show.requestUpdate();
    await show.updateComplete;
    expect(button(en.cheat_panel.globe_up)).toBeUndefined();
    expect(button(en.cheat_panel.globe_down)).toBeUndefined();
  });

  test("makes a country act in the shadows, and ends what goes on", async () => {
    makePanel();
    speak(fr, "fr");
    type(CHEAT_CODE);
    const nations = await tab(await opened(), "nations");
    await vi.waitFor(() =>
      expect(nations.querySelector(".ct-mind")).not.toBeNull(),
    );
    const sent = () => place.sent[place.sent.length - 1];
    const press = async (tile: string) => {
      nations
        .querySelector<HTMLElement>(`[data-tile=influence_${tile}]`)!
        .click();
      await nations.updateComplete;
    };
    // Aimed at nobody: done at once, by the biggest of the nations.
    await press("mobilization");
    expect(sent()).toEqual({
      ...{ do: "influence", player: "france", kind: "mobilization" },
    });
    await press("bounty");
    expect(place.ui.mapTool).not.toBeNull();
    expect(nations.textContent).toContain(fr.cheat_panel.influence.bounty);
    await press("bounty");
    expect(place.ui.mapTool).toBeNull();
    // Who ordered it is told here, and nowhere else.
    expect(nations.textContent).toContain("Ordre de France");
    nations
      .querySelector<HTMLElement>(`[title="${fr.cheat_panel.influence.end}"]`)!
      .click();
    expect(sent()).toEqual({ do: "influence_end", influence: 7 });
  });

  test("moves the calendar, once the slider rests", async () => {
    makePanel({ gameMap: GameMapType.World4000 });
    speak(fr, "fr");
    type(CHEAT_CODE);
    const time = await tab(await opened(), "time");
    const config = place.game.config();
    const month = () => monthAt(place.game.ticks(), config.seasonShift());
    const chosen = () =>
      time.querySelector<HTMLElement>("[data-season] [aria-checked=true]")!;
    expect(chosen().textContent).toContain("Printemps");
    [...time.querySelectorAll<HTMLElement>("[data-season] [role=radio]")]
      .find((b) => b.textContent!.includes("Hiver"))!
      .click();
    expect(month()).toBe(0);
    expect(place.sent[place.sent.length - 1]).toMatchObject({ do: "rules" });
    await time.updateComplete;
    expect(chosen().textContent).toContain("Hiver");

    vi.useFakeTimers();
    const slider = time.querySelector<HTMLInputElement>("[data-season] input")!;
    const before = place.sent.length;
    for (const m of ["3", "6", "8"]) {
      slider.value = m;
      slider.dispatchEvent(new Event("input"));
    }
    expect(place.sent).toHaveLength(before);
    vi.advanceTimersByTime(400);
    vi.useRealTimers();
    expect(place.sent).toHaveLength(before + 1);
    expect(month()).toBe(8);
    await time.updateComplete;
    expect(time.textContent).toContain(monthName(8));
    expect(chosen().textContent).toContain("Automne");
  });

  test("goes to the monsoon and to the harvest", async () => {
    makePanel({ gameMap: GameMapType.World4000 });
    speak(fr, "fr");
    type(CHEAT_CODE);
    const time = await tab(await opened(), "time");
    const config = place.game.config();
    const day = () => yearTickAt(place.game.ticks(), config.seasonShift());
    const seen: GoToPositionEvent[] = [];
    place.eventBus.on(GoToPositionEvent, (e) => seen.push(e));
    const go = (moment: string) =>
      time.querySelector<HTMLElement>(`[data-tile=moment_${moment}]`)!.click();
    go("monsoon");
    expect(day()).toBe(6_500);
    go("amazon");
    expect(day()).toBe(4_250);
    expect(seen).toHaveLength(2);
    // A little before the harvest of the player's own land; the map stays.
    go("harvest");
    expect(HARVESTS.map((h) => h - day())).toContain(20);
    expect(seen).toHaveLength(2);
    place.next((gu) => {
      gu.updates[GameUpdateType.Cheat] = [1, 2, 3].map(() => ({
        ...{ type: GameUpdateType.Cheat as const, order: "rules" as const },
        refusal: null,
      }));
    });
    panel.tick();
    await vi.waitFor(() =>
      expect(document.querySelector(".ct-note-line")!.textContent).toContain(
        fr.cheat_panel.season.said_no_farm,
      ),
    );
  });

  test("tells the events under way, and ends them", async () => {
    makePanel({ gameMap: GameMapType.World4000 });
    speak(fr, "fr");
    type(CHEAT_CODE);
    const show = await tab(await opened(), "show");
    const stop = () =>
      show.querySelector<HTMLElement>(
        `[title="${fr.cheat_panel.influence.end}"]`,
      );
    expect(stop()).toBeNull();
    place.next((gu) => {
      gu.updates[GameUpdateType.WorldEvent] = [
        {
          type: GameUpdateType.WorldEvent,
          id: 4,
          kind: WorldEventKind.Drought,
          phase: WorldEventPhase.Warning,
          region: -1,
          tile: 100,
          to: 100,
          radius: 10,
          startAt: 50,
          endAt: 1_500,
        },
      ];
    });
    await show.updateComplete;
    show.requestUpdate();
    await show.updateComplete;
    stop()!.click();
    expect(place.sent[place.sent.length - 1]).toEqual({
      ...{ do: "event_end", event: 4 },
    });
  });

  test("says so when the game has no seasons", async () => {
    makePanel({ gameMap: GameMapType.World4000, seasons: false });
    speak(en, "en");
    type(CHEAT_CODE);
    const time = await tab(await opened(), "time");
    expect(time.querySelector("[data-season]")).toBeNull();
    expect(time.textContent).toContain(en.cheat_panel.season.none);
  });

  test("hides the whole interface until a key is pressed", async () => {
    makePanel();
    type(CHEAT_CODE);
    const el = await opened();
    el.setBare(true);
    expect(document.body.classList.contains("sov-bare")).toBe(true);
    expect(press("x").defaultPrevented).toBe(false);
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(document.body.classList.contains("sov-bare")).toBe(false);
    expect(el.isOpen).toBe(true);
  });

  test("says what the engine answered", async () => {
    makePanel();
    type(CHEAT_CODE);
    const el = await opened();
    el.querySelector<HTMLElement>('[data-cheat="instant"]')!.click();
    place.next((gu) => {
      gu.updates[GameUpdateType.Cheat] = [
        { type: GameUpdateType.Cheat, order: "rules", refusal: null },
      ];
    });
    panel.tick();
    await el.updateComplete;
    expect(el.querySelector(".ct-note-line")!.getAttribute("data-tone")).toBe(
      "good",
    );
  });
});
