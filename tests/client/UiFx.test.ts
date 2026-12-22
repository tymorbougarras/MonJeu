import {
  installUiFx,
  onUiFx,
  playUiFx,
} from "../../src/client/sovnation/fx/UiFx";
import { UI_FX_MS } from "../../src/client/sovnation/fx/UiFxTimes";
import type { UserSettings } from "../../src/client/UserSettings";
import { applyReducedMotion } from "../../src/client/utilities/ReducedMotion";

describe("the interface's small effects", () => {
  const seen: string[] = [];
  let off: (() => void)[] = [];

  const reduce = (on: boolean) =>
    applyReducedMotion({ reduceMotion: () => on } as UserSettings);
  /** jsdom lays nothing out: everything measures 200 by 50. */
  const put = (html: string): HTMLElement => {
    document.body.innerHTML = html;
    for (const el of document.body.querySelectorAll("*")) {
      el.getBoundingClientRect = () => new DOMRect(10, 20, 200, 50);
    }
    return document.body.firstElementChild as HTMLElement;
  };
  const drawn = () => document.querySelectorAll("#sov-fx > .sov-fx").length;
  const moves = (el: Element, animationName: string) =>
    el.dispatchEvent(
      Object.assign(new Event("animationstart", { bubbles: true }), {
        animationName,
      }),
    );
  const press = (el: Element) =>
    el.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, clientX: 60 }),
    );

  beforeEach(() => {
    vi.useFakeTimers();
    reduce(false);
    document.documentElement.dataset.da = "atlas";
    seen.length = 0;
    off = [installUiFx(), onUiFx((kind) => seen.push(kind))];
  });

  afterEach(() => {
    for (const stop of off) stop();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("answers a press, on the button and from the finger, then goes", () => {
    press(put("<button><i>x</i></button>").querySelector("i")!);
    expect(seen).toEqual(["press"]);
    const fx = document.querySelector<HTMLElement>("#sov-fx > .sov-fx")!;
    expect(fx.style.transform).toBe("translate(10px, 20px)");
    expect(fx.style.getPropertyValue("--x")).toBe("50px");
    vi.advanceTimersByTime(UI_FX_MS.press.atlas + 50);
    expect(drawn()).toBe(0);
  });

  it("leaves alone the page and a button that is off", () => {
    press(put("<p>text</p>"));
    press(put("<button disabled>x</button>"));
    expect(seen).toEqual([]);
  });

  it("sees a panel open, but no bubble of help", () => {
    moves(put('<div class="sov-fly"></div>'), "da-atlas-pop");
    moves(
      put('<div class="hud-modal unit-display-tooltip"></div>'),
      "da-atlas-pop",
    );
    moves(put('<div class="sov-fly"></div>'), "sov-afford");
    expect(seen).toEqual(["open"]);
  });

  it("knows the end screen from another window", () => {
    const end = put('<win-modal><div role="dialog"></div></win-modal>');
    moves(end.firstElementChild!, "da-crise-page");
    expect(seen).toEqual(["end"]);
  });

  it("marks a threat in the news, and no other news", () => {
    moves(put("<li data-event-row></li>"), "da-dossier-toast");
    moves(put("<li data-event-row data-threat></li>"), "da-dossier-toast");
    expect(seen).toEqual(["alert"]);
  });

  it("goes with what it is drawn over", () => {
    const button = put("<button>x</button>");
    playUiFx("press", button);
    button.remove();
    vi.advanceTimersByTime(40);
    expect(drawn()).toBe(0);
  });

  it("draws one of a kind on an element, and never a crowd", () => {
    const button = put("<button>x</button>");
    playUiFx("press", button);
    playUiFx("press", button);
    expect(drawn()).toBe(1);
    const many = put("<div>" + "<button>x</button>".repeat(30) + "</div>");
    for (const el of many.children) playUiFx("press", el);
    expect(drawn()).toBeLessThanOrEqual(10);
  });

  it("draws none when motion is reduced", () => {
    reduce(true);
    press(put("<button>x</button>"));
    expect(seen).toEqual([]);
    expect(document.getElementById("sov-fx")).toBeNull();
  });
});
