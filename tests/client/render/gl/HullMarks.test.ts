import {
  marksOn,
  MOST_MARKS,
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
});
