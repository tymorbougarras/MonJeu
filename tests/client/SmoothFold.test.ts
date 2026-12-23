import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ghostLeave,
  smoothFold,
} from "../../src/client/hud/layers/lib/ghostLeave";

/** jsdom plays no animation: these end at once and remember who they moved. */
interface Played {
  target: Element;
  effect: { target: Element };
  frames: Keyframe[];
  finished: Promise<void>;
  cancelled: boolean;
  cancel(): void;
}
let played: Played[];

beforeEach(() => {
  document.body.innerHTML = `<section>
    <button>title</button><div class="pages"></div><div class="list"></div>
  </section>`;
  played = [];
  Element.prototype.animate = vi.fn(function (
    this: Element,
    frames: Keyframe[],
  ) {
    const a: Played = {
      target: this,
      effect: { target: this },
      frames,
      finished: Promise.resolve(),
      cancelled: false,
      cancel() {
        this.cancelled = true;
      },
    };
    played.push(a);
    return a;
  }) as unknown as typeof Element.prototype.animate;
  Element.prototype.getAnimations = () => [];
});

describe("smoothFold", () => {
  it("gives back what stays in the folded panel", async () => {
    const panel = document.querySelector("section")!;
    const list = panel.querySelector(".list")!;
    await smoothFold({ updateComplete: Promise.resolve() }, panel, false, () =>
      panel.querySelector(".pages")!.remove(),
    );
    const left = played.filter(
      (a) => a.frames[a.frames.length - 1].opacity === 0,
    );
    // The pages and the list faded out; nothing keeps them invisible after.
    expect(left.map((a) => a.target.className)).toEqual(["pages", "list"]);
    expect(left.every((a) => a.cancelled)).toBe(true);
    // The list is still there, so it comes back in.
    const back = played.filter(
      (a) => a.frames[a.frames.length - 1].opacity === 1,
    );
    expect(back.map((a) => a.target)).toEqual([list]);
  });
});

describe("ghostLeave", () => {
  const at = (top: number, height: number) =>
    ({
      top,
      height,
      bottom: top + height,
      left: 0,
      right: 200,
      width: 200,
    }) as DOMRect;
  const ghosts = () => [...document.querySelectorAll(".sov-ghost")];

  function list(rowTop: number): HTMLElement {
    document.body.innerHTML = `<div class="scroll" style="overflow-y:auto">
      <p class="row">row<iframe src="about:blank"></iframe></p></div>`;
    const scroll = document.querySelector<HTMLElement>(".scroll")!;
    const row = document.querySelector<HTMLElement>(".row")!;
    scroll.getBoundingClientRect = () => at(100, 90);
    row.getBoundingClientRect = () => at(rowTop, 30);
    return row;
  }

  it("draws a copy where the card stood, and loads no film twice", () => {
    ghostLeave(list(120), "toast");
    expect(ghosts()).toHaveLength(1);
    expect(ghosts()[0].querySelector("iframe")).toBeNull();
  });

  it("draws nothing for a row its list has scrolled out of sight", () => {
    ghostLeave(list(220), "toast");
    expect(ghosts()).toHaveLength(0);
  });

  it("draws nothing in a page nobody looks at", () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    ghostLeave(list(120), "toast");
    expect(ghosts()).toHaveLength(0);
    hidden.mockRestore();
  });
});
