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

  it("leaves the word to an order that closes the window", () => {
    const button = put("<button>x</button>");
    button.addEventListener("click", () => {
      cueAsked();
      drawerCue("close");
    });
    press(button);
    expect(heard.cues).toEqual([]);
    // The next touch is another matter.
    const other = put("<button>x</button>");
    other.addEventListener("click", () => drawerCue("close"));
    press(other);
    expect(heard.cues).toEqual(["ui/close"]);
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
    expect(heard.cues).toEqual(["ui/refuse", "ui/note"]);
  });

  describe("without a click", () => {
    const over = (el: Element, pointerType = "mouse") => {
      const e = new MouseEvent("pointerover", { bubbles: true });
      Object.defineProperty(e, "pointerType", { value: pointerType });
      el.dispatchEvent(e);
    };
    beforeEach(() => vi.advanceTimersByTime(5_000));

    it("breathes when the mouse stops on a button, once", () => {
      const button = put("<button><i>x</i></button>");
      over(button);
      vi.advanceTimersByTime(200);
      over(button.querySelector("i")!);
      vi.advanceTimersByTime(200);
      expect(heard.cues).toEqual(["ui/hover"]);
    });

    it("isn't heard crossing a whole bar, nor under a finger", () => {
      const bar = put(`<div>${"<button>x</button>".repeat(12)}</div>`);
      for (const b of bar.children) {
        over(b);
        vi.advanceTimersByTime(15);
      }
      vi.advanceTimersByTime(200);
      expect(heard.cues).toEqual(["ui/hover"]);
      over(bar);
      over(bar.children[0], "touch");
      vi.advanceTimersByTime(200);
      expect(heard.cues).toHaveLength(1);
    });

    it("leaves alone what is off, what asks for silence, what a click brings", () => {
      for (const html of [
        "<button disabled>x</button>",
        '<button data-sound="none">x</button>',
      ]) {
        over(put(html));
        vi.advanceTimersByTime(200);
      }
      const button = put("<button>x</button>");
      window.dispatchEvent(new Event("pointerdown"));
      over(button);
      vi.advanceTimersByTime(200);
      expect(heard.cues).toEqual([]);
    });

    it("types what is written, not what slides or is ticked", () => {
      for (const html of [
        "<input>",
        '<input type="text">',
        "<textarea></textarea>",
        '<input type="checkbox">',
      ]) {
        put(html).dispatchEvent(new Event("input", { bubbles: true }));
        vi.advanceTimersByTime(100);
      }
      expect(heard.cues).toEqual(["ui/key", "ui/key", "ui/key"]);
    });

    it("counts the notches of a list that goes by, not of the map's zoom", () => {
      const list = put('<div style="overflow-y: auto"><p>x</p></div>');
      const roll = (el: Element, deltaY: number) => {
        el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY }));
        vi.advanceTimersByTime(100);
      };
      roll(list, 120);
      expect(heard.cues).toEqual([]);
      Object.defineProperty(list, "scrollHeight", { value: 900 });
      Object.defineProperty(list, "clientHeight", { value: 300 });
      for (let i = 0; i < 6; i++) roll(list.firstElementChild!, 40);
      expect(heard.cues).toEqual(["ui/scroll", "ui/scroll"]);
      // Already at the top.
      roll(list, -120);
      expect(heard.cues).toHaveLength(2);
    });
  });

  it("goes quiet when it is taken off", () => {
    off();
    press(put("<button>x</button>"));
    expect(heard.cues).toEqual([]);
  });
});
