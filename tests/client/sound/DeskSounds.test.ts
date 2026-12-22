import { cueAsked } from "../../../src/client/sound/CuePlayer";
import {
  deskCueFor,
  drawerCue,
  installDeskSounds,
} from "../../../src/client/sound/DeskSounds";
import { listenIn } from "../../util/soundStubs";

describe("the desk under the hand", () => {
  let heard: ReturnType<typeof listenIn>;
  let off: () => void;

  const put = (html: string): HTMLElement => {
    document.body.innerHTML = html;
    return document.body.firstElementChild as HTMLElement;
  };
  const press = (el: Element) => {
    el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    vi.advanceTimersByTime(1);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    heard = listenIn();
    off = installDeskSounds();
  });

  afterEach(() => {
    off();
    heard.stop();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("answers any button, through what is drawn on it", () => {
    const button = put("<button><i>x</i></button>");
    press(button.querySelector("i")!);
    expect(heard.cues).toEqual(["ui/tap"]);
  });

  it("says nothing on the page, or on a button that is off", () => {
    press(put("<p>text</p>"));
    press(put("<button disabled>x</button>"));
    press(put('<button aria-disabled="true">x</button>'));
    expect(heard.cues).toEqual([]);
  });

  it("knows a switch from a choice", () => {
    expect(deskCueFor(put('<input type="checkbox" checked>'))).toBe("ui/on");
    expect(deskCueFor(put('<input type="checkbox">'))).toBe("ui/off");
    expect(
      deskCueFor(put('<div role="switch" aria-checked="true"></div>')),
    ).toBe("ui/on");
    expect(deskCueFor(put('<div role="tab"></div>'))).toBe("ui/select");
  });

  it("plays what an element asks for, or nothing", () => {
    press(put('<button data-sound="confirm">x</button>'));
    press(put('<div data-sound="none"><button>x</button></div>'));
    press(document.querySelector("button")!);
    expect(heard.cues).toEqual(["ui/confirm"]);
  });

  it("adds nothing to a click that made its own sound", () => {
    const button = put("<button>x</button>");
    button.addEventListener("click", () => cueAsked());
    press(button);
    expect(heard.cues).toEqual([]);
  });

  it("ticks along a slider like a ratchet, not a buzz", () => {
    const slider = put('<input type="range">');
    vi.advanceTimersByTime(1_000);
    for (let i = 0; i < 20; i++) {
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      vi.advanceTimersByTime(20);
    }
    // 400 ms of it, one tick in 60 ms at most.
    expect(heard.cues.length).toBeGreaterThan(4);
    expect(heard.cues.length).toBeLessThan(8);
    expect(new Set(heard.cues)).toEqual(new Set(["ui/tick"]));
  });

  it("opens a window with its own sound instead of the button's", () => {
    const button = put("<button>x</button>");
    button.addEventListener("click", () => {
      drawerCue("close");
      drawerCue("open");
    });
    press(button);
    expect(heard.cues).toEqual(["ui/open"]);
  });

  it("leaves in silence a window nobody opened", () => {
    vi.advanceTimersByTime(5_000);
    drawerCue("open");
    vi.advanceTimersByTime(1);
    expect(heard.cues).toEqual([]);
  });

  it("hears a refusal", () => {
    window.dispatchEvent(
      new CustomEvent("show-message", { detail: { color: "red" } }),
    );
    window.dispatchEvent(
      new CustomEvent("show-message", { detail: { color: "green" } }),
    );
    expect(heard.cues).toEqual(["ui/refuse"]);
  });

  it("goes quiet when it is taken off", () => {
    off();
    press(put("<button>x</button>"));
    expect(heard.cues).toEqual([]);
  });
});
