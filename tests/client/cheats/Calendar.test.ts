import { YEAR_TICKS } from "@sovnation/engine-lib/game/Seasons";
import {
  HEART,
  monthAt,
  seasonOf,
  shiftTo,
  YEAR_SEASONS,
} from "../../../src/client/cheats/Calendar";

/** SovNation: the test panel's calendar. */
describe("the calendar", () => {
  it("brings any month, whenever it is asked", () => {
    for (const ticks of [0, 1, 2_279, 8_280, 11_999, 12_000, 45_678]) {
      for (let month = 0; month < 12; month++) {
        const shift = shiftTo(month, ticks);
        expect(Number.isInteger(shift)).toBe(true);
        expect(shift).toBeGreaterThanOrEqual(0);
        expect(shift).toBeLessThan(YEAR_TICKS);
        expect(monthAt(ticks, shift)).toBe(month);
      }
    }
  });

  it("knows the season of each month, and the heart of each season", () => {
    expect(Array.from({ length: 12 }, (_, m) => seasonOf(m))).toEqual([
      "winter",
      "winter",
      "spring",
      "spring",
      "spring",
      "summer",
      "summer",
      "summer",
      "autumn",
      "autumn",
      "autumn",
      "winter",
    ]);
    for (const s of YEAR_SEASONS) expect(seasonOf(HEART[s])).toBe(s);
  });
});
