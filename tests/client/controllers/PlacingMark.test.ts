import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlacingMark } from "../../../src/client/controllers/PlacingMark";

let now = 0;
let frames: FrameRequestCallback[] = [];
/** Lets the page live for `ms`, one frame each 20 ms. */
function live(ms: number) {
  for (const end = now + ms; now < end;) {
    now += 20;
    const due = frames;
    frames = [];
    for (const f of due) f(now);
  }
}
const camera = { dx: 0 };
const mark = () => document.querySelector(".sov-spot:not(.is-leaving)");
const tag = () => document.querySelector(".sov-spot-tag");
const shown = () => tag()?.classList.contains("is-on") === true;

let it_: PlacingMark;
beforeEach(() => {
  now = 0;
  frames = [];
  camera.dx = 0;
  document.body.innerHTML = "";
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) =>
    frames.push(f),
  );
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  it_ = new PlacingMark({
    worldToScreenCoordinates: ({ x, y }) => ({
      x: x * 10 + camera.dx,
      y: y * 10,
    }),
  });
});
afterEach(() => {
  it_.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const aim = (x: number, ok = true, more = {}) =>
  it_.aim({ x, y: 5, ok, bare: false, held: false, ...more });

describe("PlacingMark", () => {
  it("stands round the thing in hand and follows the camera", () => {
    aim(10);
    live(20);
    expect((mark() as HTMLElement).style.transform).toContain("100.0px, 50.0");
    camera.dx = 30;
    live(20);
    expect((mark() as HTMLElement).style.transform).toContain("130.0px, 50.0");
  });

  it("glides from one held spot to the next, and gets there", () => {
    aim(10, true, { held: true });
    live(20);
    aim(20, true, { held: true });
    live(20);
    const x = Number(
      /translate\(([\d.]+)px/.exec(
        (mark() as HTMLElement).style.transform,
      )?.[1],
    );
    expect(x).toBeGreaterThan(100);
    expect(x).toBeLessThan(200);
    live(600);
    expect((mark() as HTMLElement).style.transform).toContain("200.0px");
  });

  it("turns red at once but says why only when the pointer rests", () => {
    aim(10, false);
    it_.say({ text: "Too close", kind: "bad" });
    live(40);
    expect(mark()?.classList.contains("is-bad")).toBe(true);
    expect(shown()).toBe(false);
    live(200);
    expect(shown()).toBe(true);
    expect(tag()?.textContent).toBe("Too close");
    // Back on good ground, the words go with the red.
    aim(11);
    it_.say(null);
    expect(mark()?.classList.contains("is-bad")).toBe(false);
    expect(shown()).toBe(false);
  });

  it("draws no mark round a bomb, which has its own, but signs its click", () => {
    aim(10, true, { bare: true });
    live(20);
    expect(mark()).toBeNull();
    it_.sign("placed", 10, 5);
    expect(document.querySelectorAll(".sov-sign.is-placed")).toHaveLength(1);
  });

  it("takes everything away, and stops, once the thing is put down", () => {
    aim(10, false);
    it_.say({ text: "Too close", kind: "bad" });
    live(300);
    it_.sign("refused", 10, 5);
    it_.aim(null);
    expect(mark()).toBeNull();
    expect(shown()).toBe(false);
    vi.advanceTimersByTime(400);
    live(1000);
    expect(document.querySelectorAll(".sov-spot, .sov-sign")).toHaveLength(0);
    expect(frames).toHaveLength(0);
  });
});
