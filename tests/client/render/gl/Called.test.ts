import { CalledWeather } from "../../../../src/client/render/gl/sky/Called";

/** SovNation: the weather the test panel's gallery calls up. */
describe("weather called up by hand", () => {
  it("comes, stays a while and goes", () => {
    const sky = new CalledWeather();
    expect(sky.any(100)).toBe(false);
    sky.call("storm", 500, 300, 100);
    sky.call("aurora", 520, 80, 100);
    expect(sky.any(100)).toBe(true);
    const at = (now: number) => sky.showers(now)[0];
    expect(at(100).strength).toBe(0);
    expect(at(110)).toMatchObject({ kind: "storm", y: 300, strength: 1 });
    expect(Math.abs(at(110).x - 500)).toBeLessThan(30);
    expect(sky.showers(110)).toHaveLength(1);
    expect(sky.auroras(110)).toHaveLength(1);
    expect(at(136).strength).toBeLessThan(1);
    expect(sky.any(141)).toBe(false);
    expect(sky.showers(141)).toEqual([]);
  });

  it("keeps the last few only", () => {
    const sky = new CalledWeather();
    for (let i = 0; i < 9; i++) sky.call("rain", i, 0, 10);
    const shown = sky.showers(10).map((s) => s.x);
    expect(shown).toHaveLength(5);
    expect(shown[4]).toBe(8);
    expect(new Set(sky.showers(10).map((s) => s.key)).size).toBe(5);
  });
});
