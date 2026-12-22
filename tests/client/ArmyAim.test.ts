import { AIM_STORE, AimPace } from "../../src/client/ArmyAim";

/** Aims let through while the cursor never stops, looked at every 100 ms. */
function sent(pace: AimPace, from: number, seconds: number): number {
  let n = 0;
  for (let t = 0; t < seconds * 1000; t += 100) if (pace.take(from + t)) n++;
  return n;
}

describe("AimPace: how often key G's aim is sent", () => {
  test("at home, ten times a second for as long as it lasts", () => {
    expect(sent(new AimPace(true), 0, 60)).toBe(600);
  });

  test("online, five a second at first", () => {
    expect(sent(new AimPace(false), 0, 4)).toBe(20);
  });

  test("online, aiming without end stays well under the server's 150 a minute", () => {
    const pace = new AimPace(false);
    // The rest is left for every other order.
    expect(sent(pace, 0, 60)).toBeLessThan(110);
    expect(sent(pace, 60_000, 60)).toBeLessThan(80);
    expect(sent(pace, 120_000, 60)).toBeGreaterThan(50);
    // Rested, the store is full again.
    const later = 180_000 + AIM_STORE * 1000;
    expect(sent(pace, later, 3)).toBe(15);
  });
});
