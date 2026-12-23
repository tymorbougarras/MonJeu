import { KeptPicture } from "../../../../src/client/render/gl/utils/KeptPicture";

const W = 1000;
const H = 500;

/** A camera over tiles, `zoom` pixels each, on a canvas of 400 by 200. */
function sight(x: number, y: number, zoom: number) {
  const [width, height] = [400, 200];
  const sx = (2 * zoom) / width;
  const sy = (-2 * zoom) / height;
  const camera = new Float32Array([sx, 0, 0, 0, sy, 0, -x * sx, -y * sy, 1]);
  return { camera, width, height };
}

function kept(atLeast = 0) {
  const windows: Float32Array[] = [];
  const viewports: number[][] = [];
  const laid: number[][] = [];
  const gl = new Proxy({} as Record<string, unknown>, {
    get: (_, name) => {
      if (name === "viewport") return (...a: number[]) => viewports.push(a);
      if (name === "uniform3f") {
        return (_u: unknown, ...a: number[]) => laid.push(a);
      }
      if (name === "getShaderParameter" || name === "getProgramParameter") {
        return () => true;
      }
      return () => ({});
    },
  }) as unknown as WebGL2RenderingContext;
  const picture = new KeptPicture(gl, W, H, "test", atLeast);
  const paint = (camera: Float32Array) => windows.push(camera);
  return { picture, windows, viewports, laid, paint };
}

describe("a layer painted aside", () => {
  it("is painted once as long as it looks the same, up close", () => {
    const { picture, windows, viewports, laid, paint } = kept();
    const at = sight(500, 250, 4);
    for (let i = 0; i < 5; i++) {
      picture.prepare(at, 1, "a", paint);
      expect(picture.draw(at.camera)).toBe(true);
    }
    expect(windows).toHaveLength(1);
    // 100 by 50 tiles in view, or one more when it is cut: a pixel each, not 16.
    const [, , w, h] = viewports[0];
    expect(w - 100).toBeLessThanOrEqual(1);
    expect(h - 50).toBeLessThanOrEqual(1);
    const [x0, y0, fine] = laid[0];
    expect(fine).toBe(1);
    expect(x0).toBeLessThanOrEqual(450);
    expect(y0).toBeLessThanOrEqual(225);
    // Its own camera: the first tile in the first corner, the last in the last.
    const [sx, , , , sy, , tx, ty] = windows[0];
    expect(x0 * sx + tx).toBeCloseTo(-1);
    expect((x0 + w) * sx + tx).toBeCloseTo(1);
    expect(y0 * sy + ty).toBeCloseTo(-1);
    expect((y0 + h) * sy + ty).toBeCloseTo(1);

    picture.prepare(at, 1, "b", paint);
    expect(windows).toHaveLength(2);
  });

  it("leaves room for a camera that moves, once it lasts", () => {
    const { picture, windows, paint } = kept();
    for (let i = 0; i < 4; i++) {
      picture.prepare(sight(500, 250, 4), 1, "a", paint);
    }
    picture.prepare(sight(500, 250, 4), 1, "b", paint);
    expect(windows).toHaveLength(2);
    // A little aside: in the room left. Further: painted for there.
    picture.prepare(sight(505, 252, 4), 1, "b", paint);
    expect(windows).toHaveLength(2);
    picture.prepare(sight(540, 252, 4), 1, "b", paint);
    expect(windows).toHaveLength(3);
  });

  it("stays on the map at its edge", () => {
    const { picture, viewports, laid, paint } = kept();
    const at = sight(0, 0, 4);
    picture.prepare(at, 2, "a", paint);
    picture.draw(at.camera);
    // 50 by 25 tiles of it are on the map, by halves.
    const [, , w, h] = viewports[0];
    expect(Math.abs(w - 101)).toBeLessThanOrEqual(1);
    expect(Math.abs(h - 51)).toBeLessThanOrEqual(1);
    expect(laid[0]).toEqual([0, 0, 2]);
  });

  it("draws itself from afar while the camera moves or it changes", () => {
    const { picture, windows, paint } = kept();
    for (let i = 0; i < 5; i++) {
      const at = sight(500 + i, 250, 0.5);
      picture.prepare(at, 1, "a", paint);
      expect(picture.draw(at.camera)).toBe(false);
    }
    for (let i = 0; i < 5; i++) {
      const at = sight(500, 250, 0.5);
      picture.prepare(at, 1, `${i}`, paint);
      expect(picture.draw(at.camera)).toBe(false);
    }
    expect(windows).toHaveLength(0);
  });

  it("is kept pixel for pixel from afar once nothing moves", () => {
    const { picture, windows, viewports, laid, paint } = kept();
    const at = sight(500, 250, 0.5);
    const shown: boolean[] = [];
    for (let i = 0; i < 12; i++) {
      // It changes every four frames.
      picture.prepare(at, 1, `${Math.floor(i / 4)}`, paint);
      shown.push(picture.draw(at.camera));
    }
    // The first frame can't know that it will last; the next ones do.
    expect(shown.indexOf(true)).toBe(1);
    expect(shown.slice(1).every(Boolean)).toBe(true);
    expect(windows).toHaveLength(3);
    expect(windows[0]).toBe(at.camera);
    expect(viewports[0]).toEqual([0, 0, 400, 200]);
    expect(laid[0][2]).toBe(0);
  });

  it("doesn't follow what changes for ever faster than asked", () => {
    const clock = vi.spyOn(performance, "now");
    const { picture, windows, paint } = kept(30);
    const at = sight(500, 250, 4);
    for (let ms = 0; ms <= 100; ms += 10) {
      clock.mockReturnValue(1000 + ms);
      picture.prepare(at, 1, `${ms}`, paint);
    }
    expect(windows).toHaveLength(4);
    clock.mockRestore();
  });
});
