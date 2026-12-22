import {
  marksOn,
  MOST_MARKS,
  placeOf,
} from "../../../../src/client/render/gl/passes/HullMarksPass";

describe("the marks on a hull", () => {
  it("are as many as it sank, as far as the deck goes", () => {
    expect(marksOn({ sunk: 3, boats: 2 })).toEqual({ tall: 3, short: 2 });
    expect(marksOn({ sunk: 10, boats: 9 })).toEqual({
      tall: 10,
      short: MOST_MARKS - 10,
    });
    expect(marksOn({ sunk: 40, boats: 9 })).toEqual({
      tall: MOST_MARKS,
      short: 0,
    });
  });

  it("go with the ship between two ticks, and turn the short way", () => {
    const course = {
      lastX: 10,
      lastY: 4,
      x: 12,
      y: 4,
      lastHeading: 3,
      heading: -3,
    };
    const { x, y, way } = placeOf(course, 0.5);
    expect([x, y]).toEqual([11.5, 4.5]);
    expect(Math.abs(way)).toBeCloseTo(Math.PI, 5);
  });
});
