import { expect, test } from "vitest";
import { RoadLayer } from "../../../../src/client/render/gl/passes/RoadLayer";
import type { LaidPicture } from "../../../../src/client/render/gl/passes/SeasonsPass";
import { TracesPass } from "../../../../src/client/render/gl/passes/TracesPass";
import type { Span } from "../../../../src/client/render/gl/places/Plan";

/**
 * A pass binds a picture of its own to every unit it samples, even one it
 * won't read: WebGL refuses the whole drawing when another pass left a picture
 * of whole numbers there.
 */
const DAY = { sun: { mode: "off" }, ambient: 1, night: 0.42 } as const;
const LEFT_BEHIND = "of another pass";

/** A context that remembers what is bound to each unit, and to which each
 *  sampler was set. */
function fakeGl() {
  const bound = new Map<string, unknown>();
  const samplers = new Map<string, number>();
  const drawn: Record<string, unknown>[] = [];
  let unit = "TEXTURE0";
  const does: Record<string, (...args: never[]) => unknown> = {
    activeTexture: (to: string) => (unit = to),
    bindTexture: (_: string, picture: unknown) => bound.set(unit, picture),
    getUniformLocation: (_: unknown, name: string) => name,
    uniform1i: (name: string, value: number) => samplers.set(name, value),
    drawArraysInstanced: () =>
      drawn.push(
        Object.fromEntries(
          [...samplers].map(([name, at]) => [name, bound.get(`TEXTURE${at}`)]),
        ),
      ),
  };
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_, name: string) {
      if (name === name.toUpperCase()) return name;
      return does[name] ?? (() => (/^get.*Parameter$/.test(name) ? true : {}));
    },
  });
  const leave = () => {
    for (let i = 0; i < 8; i++) bound.set(`TEXTURE${i}`, LEFT_BEHIND);
  };
  return {
    gl: gl as unknown as WebGL2RenderingContext,
    /** The pictures of the last drawing, by sampler. */
    last: () => drawn[drawn.length - 1],
    leave,
  };
}

const camera = new Float32Array(9);
const picture = "what lies there" as unknown as WebGLTexture;
const flood: LaidPicture = { picture, second: 12 };

const span: Span = {
  kind: 0,
  ax: 10,
  ay: 10,
  bx: 20,
  by: 10,
  cutA: 0,
  cutB: 0,
  along: 0,
  grade: 0,
  wide: 2,
  material: 0,
  style: 0,
  left: false,
  busy: 4,
  seed: 1,
  least: 1,
  born: 0,
  gone: 0,
};

test("roads and cars leave no unit to another pass, flood or not", () => {
  const { gl, last, leave } = fakeGl();
  const tiles = "tiles" as unknown as WebGLTexture;
  const paints = "paints" as unknown as WebGLTexture;
  const layer = new RoadLayer(gl, {} as WebGLBuffer, tiles, paints, 99, 99, {});
  layer.send([span]);
  leave();
  layer.drawRoads(camera, 0, 4);
  expect(last()).toMatchObject({ uTiles: tiles, uPaints: paints });
  expect(last().uLaid).toBe(paints);
  leave();
  layer.drawCars(camera, 0, 4, 0, DAY, flood);
  expect(last().uLaid).toBe(picture);
  leave();
  layer.drawCars(camera, 0, 4, 0, DAY, null);
  expect(last().uLaid).toBe(paints);
});

test("nor do the marks of war", () => {
  const { gl, last, leave } = fakeGl();
  const border = "border" as unknown as WebGLTexture;
  const pass = new TracesPass(gl, 4120, 2060, border, (x) => (x < 800 ? 1 : 2));
  const front = {
    a: 1,
    b: 2,
    points: Array.from({ length: 30 }, (_, i) => ({ x: 800, y: 500 + i })),
  };
  for (let now = 1; now < 400; now += 10) pass.tick(now, [front as never]);
  leave();
  pass.draw(camera, 4, 401, DAY);
  expect(last().uLaid).toBe(border);
  leave();
  pass.draw(camera, 4, 402, DAY, flood);
  expect(last().uLaid).toBe(picture);
});
