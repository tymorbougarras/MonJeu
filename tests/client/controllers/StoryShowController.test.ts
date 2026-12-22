import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { StoryShowController } from "../../../src/client/controllers/StoryShowController";
import { DA_CHANGE_EVENT } from "../../../src/client/sovnation/Da";
import type { Chronicler } from "../../../src/client/story/Chronicler";
import { FilmShow } from "../../../src/client/story/film/FilmShow";
import { FILM } from "../../../src/client/story/film/FilmTimes";
import * as video from "../../../src/client/story/film/FilmVideo";
import * as pages from "../../../src/client/story/page/PageShow";
import { keepChronicler } from "../../../src/client/story/Recorder";
import {
  FilmPlaysEvent,
  FrontPageOutEvent,
  ShowStoryEvent,
} from "../../../src/client/story/StoryEvents";
import type { StoryStage } from "../../../src/client/story/StoryStage";
import { PauseGameIntentEvent } from "../../../src/client/Transport";
import type { GameView } from "../../../src/client/view/GameView";

vi.mock("../../../src/client/Utils", async (orig) => ({
  ...(await orig<typeof import("../../../src/client/Utils")>()),
  translateText: (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(" ")}` : key,
}));
const clock = vi.hoisted(() => ({ at: 0 }));
vi.mock("../../../src/client/story/film/FilmMusic", () => ({
  FilmMusic: class {
    on = true;
    play = (s: number) => void (clock.at = s);
    now = () => clock.at;
    stop() {}
    dispose() {}
  },
}));
const downloads = vi.hoisted(() => vi.fn());
vi.mock("../../../src/client/replay/ReplayExport", () => ({
  downloadBlob: downloads,
}));

const drawn: number[] = [];
const wait = () => new Promise((next) => setTimeout(next, 40));

async function scene(
  of: { solo?: boolean; paused?: boolean; worth?: boolean } = {},
) {
  let isPaused = of.paused ?? false;
  const game = {
    config: () => ({
      gameConfig: () => ({
        gameType: of.solo === false ? GameType.Private : GameType.Singleplayer,
      }),
    }),
    isPaused: () => isPaused,
  } as unknown as GameView;
  const bus = new EventBus();
  const heard: string[] = [];
  bus.on(PauseGameIntentEvent, (e) => {
    isPaused = e.paused;
    heard.push(e.paused ? "pause" : "go on");
  });
  bus.on(FrontPageOutEvent, () => heard.push("page"));
  bus.on(FilmPlaysEvent, (e) => heard.push(e.plays ? "film" : "film stops"));
  const setResting = vi.fn();
  keepChronicler(game, {
    isWorthTelling: of.worth ?? true,
  } as unknown as Chronicler);
  const controller = new StoryShowController(game, bus, {
    wholeMap: () => null,
    setResting,
  });
  controller.init();
  const open = async (show: "film" | "page" = "film") => {
    bus.emit(new ShowStoryEvent(show));
    await vi.waitFor(() =>
      expect(document.querySelector(`story-${show}`)).not.toBeNull(),
    );
    await wait();
    return document.querySelector(`story-${show}`) as StoryStage;
  };
  return { controller, open, heard, setResting, bus };
}

const key = (k: string) =>
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }),
  );
const button = (stage: Element, label: string) =>
  [...stage.querySelectorAll("button")].find((b) =>
    `${b.getAttribute("aria-label")} ${b.textContent}`.includes(label),
  )!;

describe("the film's screen", () => {
  beforeEach(() => {
    drawn.length = 0;
    clock.at = 0;
    downloads.mockClear();
    vi.spyOn(FilmShow, "of").mockImplementation(async () => {
      const canvas = document.createElement("canvas");
      const draw = (s: number) => void drawn.push(s);
      return { canvas, draw, minutes: 42 } as unknown as FilmShow;
    });
    vi.spyOn(video, "filmWay").mockResolvedValue("encode");
  });
  afterEach(() => {
    document.querySelector("story-film")?.remove();
    vi.restoreAllMocks();
  });

  it("stops the game and the map while it is there, and only then", async () => {
    const { open, heard, setResting } = await scene();
    await open();
    expect(heard).toEqual(["pause", "film"]);
    expect(setResting.mock.calls).toEqual([[true]]);
    // Twice asked for, once there.
    const again = vi.spyOn(document.body, "append");
    await open();
    expect(again).not.toHaveBeenCalled();
    key("Escape");
    expect(document.querySelector("story-film")).toBeNull();
    expect(heard).toEqual(["pause", "film", "film stops", "go on"]);
    expect(setResting.mock.calls).toEqual([[true], [false]]);
  });

  it("leaves a paused game paused, and a game with friends going", async () => {
    for (const of of [{ paused: true }, { solo: false }]) {
      const { open, heard } = await scene(of);
      await open();
      key("Escape");
      expect(heard).toEqual(["film", "film stops"]);
    }
  });

  it("goes where the keys say, and no order reaches the game", async () => {
    const { open } = await scene();
    const orders = vi.fn();
    window.addEventListener("keydown", orders);
    const stage = await open();
    key(" ");
    key("Home");
    key("ArrowRight");
    key("ArrowRight");
    expect(drawn[drawn.length - 1]).toBe(5);
    key("ArrowLeft");
    expect(drawn[drawn.length - 1]).toBe(2.5);
    key("g");
    expect(orders).not.toHaveBeenCalled();
    window.removeEventListener("keydown", orders);
    // To its end: it stops there, and offers to be seen again.
    key(" ");
    clock.at = FILM.length;
    await wait();
    await stage.updateComplete;
    expect(button(stage, "film.again")).toBeDefined();
  });

  it("saves the film once, and gives the same file again", async () => {
    const take = vi.spyOn(video, "takeFilm").mockImplementation(async (t) => {
      t.onProgress(0.5);
      await wait();
      return { blob: new Blob(["film"], { type: "video/mp4" }), ext: "mp4" };
    });
    const { open } = await scene();
    const stage = await open();
    button(stage, "film.save").click();
    await stage.updateComplete;
    expect(stage.textContent).toContain("film.saving 50");
    expect(button(stage, "film.cancel")).toBeDefined();
    await wait();
    await wait();
    expect(stage.textContent).toContain("film.saved 1");
    button(stage, "film.save").click();
    expect(take).toHaveBeenCalledTimes(1);
    expect(downloads).toHaveBeenCalledTimes(2);
    expect(downloads.mock.calls[1][1]).toBe("sovnation-film-42min.mp4");
  });

  it("says so when it can't be saved, and lets one try again", async () => {
    vi.spyOn(console, "warn").mockReturnValue();
    vi.spyOn(video, "takeFilm").mockRejectedValue(new Error("no memory"));
    const { open } = await scene();
    const stage = await open();
    button(stage, "film.save").click();
    await wait();
    expect(stage.textContent).toContain("film.failed");
    expect(button(stage, "film.save")).toBeDefined();
    expect(downloads).not.toHaveBeenCalled();
  });

  it("does not offer what the browser can't do", async () => {
    vi.spyOn(video, "filmWay").mockResolvedValue(null);
    const { open } = await scene();
    const stage = await open();
    expect(button(stage, "film.save")).toBeUndefined();
    expect(stage.textContent).toContain("film.unable");
  });

  it("stops saving when it is closed", async () => {
    let signal: AbortSignal | null = null;
    vi.spyOn(video, "takeFilm").mockImplementation((t) => {
      signal = t.signal;
      return new Promise((_, no) =>
        t.signal.addEventListener("abort", () => no(t.signal.reason)),
      );
    });
    const { open } = await scene();
    const stage = await open();
    button(stage, "film.save").click();
    key("Escape");
    expect(signal!.aborted).toBe(true);
    await wait();
    expect(downloads).not.toHaveBeenCalled();
  });

  it("says there is none for a game that has hardly begun", async () => {
    const { open } = await scene({ worth: false });
    const stage = await open();
    expect(FilmShow.of).not.toHaveBeenCalled();
    expect(stage.textContent).toContain("film.none");
    expect(button(stage, "film.save")).toBeUndefined();
  });
});

describe("the front page's screen", () => {
  const printing = () =>
    vi.spyOn(pages, "pageOf").mockImplementation(async () => {
      const canvas = document.createElement("canvas");
      canvas.toBlob = (done) => done(new Blob(["png"], { type: "image/png" }));
      return {
        canvas,
        page: { headline: "Tymor gagne la guerre", deck: "Il tient 25 %." },
        minutes: 46,
      } as unknown as pages.PageShow;
    });
  beforeEach(() => downloads.mockClear());
  afterEach(() => {
    document.querySelector("story-page")?.remove();
    vi.restoreAllMocks();
  });

  it("prints it once, reads it aloud, and gives the game back", async () => {
    const print = printing();
    const { open, heard, setResting } = await scene();
    const stage = await open("page");
    expect(print).toHaveBeenCalledTimes(1);
    expect(heard).toEqual(["pause", "page"]);
    expect(stage.querySelector("canvas")!.getAttribute("aria-label")).toBe(
      "Tymor gagne la guerre. Il tient 25 %.",
    );
    key("Escape");
    expect(document.querySelector("story-page")).toBeNull();
    expect(heard).toEqual(["pause", "page", "go on"]);
    expect(setResting.mock.calls).toEqual([[true], [false]]);
  });

  it("is brought closer, and back", async () => {
    printing();
    const { open } = await scene();
    const stage = await open("page");
    const desk = () => stage.querySelector(".story-page-desk")!.classList;
    stage.querySelector<HTMLElement>(".story-page-sheet")!.click();
    await stage.updateComplete;
    expect(desk().contains("is-close")).toBe(true);
    button(stage, "front_page.smaller").click();
    await stage.updateComplete;
    expect(desk().contains("is-close")).toBe(false);
  });

  it("is saved as a picture", async () => {
    printing();
    const { open } = await scene();
    const stage = await open("page");
    button(stage, "front_page.save").click();
    await wait();
    expect(downloads).toHaveBeenCalledTimes(1);
    expect(downloads.mock.calls[0][1]).toBe(
      "sovnation-front_page.file-46min.png",
    );
    expect(stage.textContent).toContain("front_page.saved");
  });

  it("is printed again in another art direction, without its noise", async () => {
    const print = printing();
    const { open, heard } = await scene();
    await open("page");
    document.dispatchEvent(
      new CustomEvent(DA_CHANGE_EVENT, { detail: "crise" }),
    );
    await wait();
    expect(print).toHaveBeenCalledTimes(2);
    expect(heard).toEqual(["pause", "page"]);
  });

  it("says so when there is nothing to tell, or when the press breaks", async () => {
    const print = printing();
    const none = await scene({ worth: false });
    const empty = await none.open("page");
    expect(print).not.toHaveBeenCalled();
    expect(empty.textContent).toContain("front_page.none");
    key("Escape");
    vi.spyOn(console, "warn").mockReturnValue();
    print.mockRejectedValue(new Error("no paper"));
    const { open, heard } = await scene();
    expect((await open("page")).textContent).toContain("front_page.none");
    expect(heard).toEqual(["pause"]);
  });
});
