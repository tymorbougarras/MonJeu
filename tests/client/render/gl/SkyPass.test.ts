import { beforeEach, describe, expect, it, vi } from "vitest";
import { SkyPass } from "../../../../src/client/render/gl/passes/SkyPass";
import {
  type Strike,
  Weather,
} from "../../../../src/client/render/gl/sky/Weather";

const W = 4120;
const H = 2060;
const DAY = { sun: { mode: "off" }, ambient: 1, night: 0.42 } as const;
const CALENDAR = { seasons: true, shift: 0 };
const camera = new Float32Array(9);

/** A context that draws nothing and counts what it is asked. */
function fakeGl() {
  const calls: Record<string, number> = {};
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_, name: string) {
      if (name === name.toUpperCase()) return name;
      return () => {
        calls[name] = (calls[name] ?? 0) + 1;
        return /^get.*Parameter$/.test(name) ? true : {};
      };
    },
  });
  return { gl: gl as unknown as WebGL2RenderingContext, calls };
}

/** A second at which it storms somewhere, and what is on the screen there. */
function overAStorm() {
  const weather = new Weather(W, H);
  for (let second = 600; ; second++) {
    const storm = weather
      .at(second, CALENDAR)
      .find((s) => s.kind === "storm" && s.strength === 1);
    if (storm === undefined) continue;
    const view = {
      minX: storm.x - 200,
      maxX: storm.x + 200,
      minY: storm.y - 120,
      maxY: storm.y + 120,
    };
    return { second, view };
  }
}

describe("SkyPass", () => {
  let gl: ReturnType<typeof fakeGl>;
  let pass: SkyPass;
  const { second, view } = overAStorm();
  const draw = () => {
    pass.drawShade(camera, 2);
    pass.drawFall(camera, 2);
  };
  const drawn = () => gl.calls.drawArraysInstanced ?? 0;

  beforeEach(() => {
    gl = fakeGl();
    pass = new SkyPass(gl.gl, W, H);
  });

  it("draws the storm in view and tells the ear of it", () => {
    pass.prepare(view, second, CALENDAR, DAY);
    draw();
    expect(drawn()).toBeGreaterThanOrEqual(2);
    expect(pass.inView()?.storm).toBeGreaterThan(0.05);
  });

  it("holds back the storm where a drought lasts", () => {
    const [x, y] = [(view.minX + view.maxX) / 2, (view.minY + view.maxY) / 2];
    const drought = { x, y, radius: 80, from: second - 50, until: second + 50 };
    pass.spells = [drought];
    pass.prepare(view, second, CALENDAR, DAY);
    expect(pass.inView()?.storm).toBeLessThan(0.05);
    expect(pass.at(x, y)?.falls).toBe("none");
  });

  it("draws nothing under a clear sky", () => {
    vi.spyOn(Weather.prototype, "at").mockReturnValueOnce([]);
    vi.spyOn(Weather.prototype, "clouds").mockReturnValueOnce([]);
    pass.prepare(view, second, CALENDAR, DAY);
    draw();
    expect(drawn()).toBe(0);
    expect(pass.inView()).toEqual({ rain: 0, snow: 0, storm: 0, lean: 0 });
  });

  it("shows what the test panel calls up, on any PC and in a paused game", () => {
    pass.setLevel("least");
    const clock = vi.spyOn(performance, "now").mockReturnValue(50_000);
    pass.prepare(view, second, CALENDAR, DAY);
    pass.call("rain", (view.minX + view.maxX) / 2, view.minY + 100);
    clock.mockReturnValue(60_000);
    pass.prepare(view, second, CALENDAR, DAY);
    draw();
    expect(pass.inView()?.rain).toBeGreaterThan(0.05);
    expect(pass.inView()?.storm).toBe(0);
    clock.mockReturnValue(100_000);
    pass.prepare(view, second, CALENDAR, DAY);
    expect(pass.inView()).toBeNull();
    pass.setLevel("full");
    pass.prepare(view, second, CALENDAR, DAY);
    expect(pass.inView()?.storm).toBeGreaterThan(0.05);
    clock.mockRestore();
  });

  it("has no sky at all with reduced motion, on a small PC or hidden", () => {
    pass.setLevel("least");
    pass.prepare(view, second, CALENDAR, DAY);
    draw();
    expect(pass.inView()).toBeNull();
    pass.setLevel("full");
    pass.prepare(view, second, CALENDAR, DAY);
    pass.hide();
    draw();
    expect(pass.inView()).toBeNull();
    expect(drawn()).toBe(0);
  });

  it("tells of each flash as it draws it, and of none it missed", () => {
    const told: Strike[] = [];
    pass.onStrike = (strike) => told.push(strike);
    for (let t = second; t < second + 30; t += 0.1)
      pass.prepare(view, t, CALENDAR, DAY);
    expect(told.length).toBeGreaterThan(0);
    const heard = told.length;
    // Paused, then half a minute later: the flashes in between are lost.
    for (let i = 0; i < 20; i++) pass.prepare(view, second + 30, CALENDAR, DAY);
    expect(told.length).toBe(heard);
  });

  it("gives everything back", () => {
    pass.dispose();
    const made = (what: string) => gl.calls[`create${what}`];
    for (const what of ["Program", "Texture", "Buffer", "VertexArray"]) {
      expect(gl.calls[`delete${what}`]).toBe(made(what));
    }
  });

  it("tells what falls on a tile, and until when", () => {
    const look = (at: number) => pass.prepare(view, at, CALENDAR, DAY as never);
    look(second);
    const x = (view.minX + view.maxX) / 2;
    const y = (view.minY + view.maxY) / 2;
    const wet = pass.at(x, y);
    expect(wet).toMatchObject({ falls: "storm", cloud: true });
    expect(wet!.how).toBeGreaterThan(0.06);
    expect(wet!.left).toBeGreaterThan(0);
    // It has gone by then.
    look(second + wet!.left!);
    expect(pass.at(x, y)?.falls).toBe("none");
    // Nothing is told of a sky that isn't drawn.
    pass.hide();
    expect(pass.at(x, y)).toBeNull();
  });
});
