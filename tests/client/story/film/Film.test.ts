import { vi } from "vitest";
import { speak, translated } from "./words";

vi.mock("../../../../src/client/Utils", async (orig) => ({
  ...(await orig<typeof import("../../../../src/client/Utils")>()),
  translateText: translated,
}));

import type { Chronicle } from "../../../../src/client/story/Chronicle";
import { FilmLand, MINE_PX } from "../../../../src/client/story/film/FilmLand";
import { FilmPainter } from "../../../../src/client/story/film/FilmPainter";
import {
  type FilmFacts,
  writeScript,
} from "../../../../src/client/story/film/FilmScript";
import { FILM, PICTURE } from "../../../../src/client/story/film/FilmTimes";
import {
  filmWords,
  type FilmSubject,
} from "../../../../src/client/story/film/FilmWords";
import { LAND_COLS, LAND_ROWS } from "../../../../src/client/story/LandLog";
import { Gazetteer } from "../../../../src/client/story/Places";
import {
  battle,
  bomb,
  bricks,
  chronicle,
  fall,
  ground,
  H,
  LAND,
  nameOf,
  rgbOf,
  sheet,
  W,
} from "./world";

const facts = (of: Partial<FilmFacts> = {}): FilmFacts => ({
  me: 1,
  mapW: W,
  mapH: H,
  land: LAND,
  ...of,
});
const places = new Gazetteer(W, H);

function words(c: Chronicle, of: Partial<FilmSubject> = {}) {
  speak.lang = of.lang ?? "fr";
  return filmWords({
    chronicle: c,
    script: writeScript(c, facts()),
    lang: "fr",
    nameOf,
    placeOf: (m) =>
      m.place === null ? undefined : places.find(m.place, m.sea),
    secondsAt: (tick) => (tick - 100) / 10,
    me: 1,
    winner: 0,
    result: { rank: "3e", land: "12 %" },
    fellAt: null,
    ...of,
  });
}

/** Each length of game that has a film: a minute, ten, an hour, three. */
const LENGTHS = [1, 10, 60, 180];

describe("the script of the film", () => {
  it.each(LENGTHS)("holds a game of %i minutes in its 35 seconds", (min) => {
    const end = 100 + min * 600;
    const at = (part: number) => Math.round(100 + part * min * 600);
    const c = chronicle(min, [
      battle(at(0.3)),
      bomb(at(0.5)),
      battle(at(0.7), { attacker: 1, defender: 2, place: "Lyon" }),
      bomb(at(0.8), { kind: "hydrogen", on: [1] }),
      fall(at(0.9), 4, 2),
    ]);
    const { clock, stars, camera, bombs } = writeScript(c, facts());
    expect(stars.length).toBeGreaterThanOrEqual(3);
    // On the bars, in the order they came, at the very tick they happened.
    for (const s of stars) {
      expect((s.at - FILM.first) % FILM.bar).toBeCloseTo(0);
      expect(
        Math.abs(
          clock.tickAt(s.at) -
            ("named" in s.moment ? s.moment.named! : s.moment.t),
        ),
      ).toBeLessThan(1);
    }
    const ats = stars.map((s) => s.at);
    expect(ats).toEqual([...new Set(ats)].sort((a, b) => a - b));
    let last = 0;
    for (let t = 0; t <= FILM.length; t += 1 / FILM.fps) {
      const tick = clock.tickAt(t);
      expect(tick).toBeGreaterThanOrEqual(last);
      last = tick;
    }
    expect(last).toBe(end);
    expect(clock.tickAt(FILM.chord)).toBe(end);
    // The camera is back before it leaves again.
    for (let i = 1; i < camera.length; i++) {
      expect(camera[i].from).toBeGreaterThan(camera[i - 1].to - 1);
    }
    expect(bombs).toHaveLength(2);
  });

  it("tells a game where nothing great happened", () => {
    const { stars, camera, clock } = writeScript(chronicle(10), facts());
    expect([stars, camera]).toEqual([[], []]);
    expect(clock.tickAt(FILM.chord)).toBe(6100);
  });

  it("goes near the first atom bomb, and tells a salvo once", () => {
    const c = chronicle(40, [
      ...[0, 1, 2, 3].map((n) => bomb(9000 + n * 20)),
      bomb(15_000),
    ]);
    const { stars, bombs } = writeScript(c, facts());
    expect(stars[0].moment).toBe(c.moments[0]);
    expect(stars[0].close).toBe(true);
    expect(stars).toHaveLength(2);
    expect(bombs).toHaveLength(5);
  });

  it("keeps its camera still for whoever asked for less motion", () => {
    const c = chronicle(40, [battle(9000), bomb(15_000, { kind: "mirv" })]);
    const { camera, home, stars } = writeScript(c, facts({ still: true }));
    expect([camera, home]).toEqual([[], null]);
    expect(stars).toHaveLength(2);
  });

  it("has a film without a player", () => {
    const c = chronicle(40, [battle(9000)]);
    const { home, stars } = writeScript(c, facts({ me: 0 }));
    expect(home).toBeNull();
    expect(stars[0].mine).toBe(false);
  });
});

describe("the words of the film", () => {
  const c = chronicle(40, [battle(9000), bomb(15_000), fall(20_000, 4, 2)]);

  it("names the battle, who fought, what it cost", () => {
    expect(words(c).stars[0]).toEqual({
      title: "La France contre Poland",
      line: "Soldats perdus : 2,1 millions",
      map: ["BATAILLE DE", "VARSOVIE"],
    });
    expect(words(c, { lang: "en" }).stars[0]).toEqual({
      title: "France against Poland",
      line: "Soldiers lost: 2.1 million",
      map: ["BATTLE OF", "WARSAW"],
    });
  });

  it("says how it ended: won, lost to another, fallen, not over", () => {
    const facts = "1 bataille · 1 bombe · 1 pays tombé";
    expect(words(c, { winner: 1 }).end).toEqual({
      title: "TYMOR GAGNE LA PARTIE",
      lines: ["12 % des terres en 40 minutes", facts],
    });
    expect(words(c, { winner: 2 }).end).toEqual({
      title: "LA FRANCE GAGNE LA PARTIE",
      lines: ["Tymor : 3e, 12 % des terres", facts],
    });
    const fallen = { result: null, fellAt: 12_100 };
    expect(words(c, { ...fallen, winner: 2 }).end.lines).toEqual([
      "Tymor a tenu 20 minutes",
      facts,
    ]);
    expect(words(c, fallen).end).toEqual({
      title: "LA FIN DE TYMOR",
      lines: ["Tymor a tenu 20 minutes", facts],
    });
    expect(words(c).end.title).toBe("LA GUERRE CONTINUE");
    expect(words(c, { me: 0, winner: 2, result: null }).end.lines).toEqual([
      facts,
    ]);
    expect(words(c, { winner: 3, lang: "en" }).end.title).toBe(
      "THE UNITED STATES WINS THE GAME",
    );
  });

  it("does not count what there was none of", () => {
    expect(words(chronicle(40, [bomb(9000), bomb(12_000)])).end.lines).toEqual([
      "2 bombes",
    ]);
    expect(words(chronicle(40)).end.lines).toEqual([]);
  });

  it("says who landed where, without going there", () => {
    const landing = {
      k: "landing",
      t: 9000,
      x: 2050,
      y: 480,
      place: "Lyon",
      far: 20,
      by: 1,
      on: 2,
    } as const;
    const war = chronicle(40, [landing]);
    expect(words(war).stars[0]).toEqual({
      title: "Tymor débarque en France",
      line: "Près de Lyon",
      map: null,
    });
    expect(words(war, { lang: "en" }).stars[0]).toEqual({
      title: "Tymor lands in France",
      line: "Near Lyon",
      map: null,
    });
    const { stars, camera } = writeScript(war, facts());
    expect(stars[0].mine).toBe(true);
    expect(camera).toEqual([]);
  });

  it("says who was hit, and by whom", () => {
    const said = words(
      chronicle(40, [
        bomb(6000),
        bomb(12_000, { kind: "hydrogen", by: 2, on: [3, 1] }),
        bomb(18_000, { kind: "mirv", by: 1, on: [1] }),
      ]),
    ).stars;
    expect(said.map((s) => s.title)).toEqual([
      "La première bombe atomique",
      "Bombe hydrogène sur Tymor",
      "Un MIRV se divise dans le ciel",
    ]);
    expect(said[1].line).toBe("Lancée par la France");
  });
});

describe("the picture of the film", () => {
  const tones = (c: Chronicle) =>
    new Map(
      c.countries.map((o) => [
        o.id,
        { fill: rgbOf(o.fill), edge: rgbOf(o.edge), name: o.name, flag: null },
      ]),
    );

  it("ends with everyone's land as the game left it", () => {
    const c = chronicle(20);
    const land = new FilmLand(
      c.land.steps,
      ground(LAND_COLS),
      ground(LAND_COLS * 2),
      tones(c),
      1,
    );
    for (let t = 100; t <= c.until; t += 333) land.advance(t, t / 1000);
    land.advance(c.until, 30);
    expect(
      Buffer.compare(Buffer.from(land.owner), Buffer.from(c.land.now)),
    ).toBe(0);
    const has = [1, 2, 3, 4].map(
      (id) => c.land.now.filter((o) => o === id).length,
    );
    expect([1, 2, 3, 4].map((id) => land.has.get(id) ?? 0)).toEqual(has);
    // The gold line goes round the player's square, and round nobody else.
    const gold = [...land.far.keys()].filter((i) => land.far[i] === MINE_PX);
    expect(gold).toHaveLength(4 * 26);
    expect(gold.every((i) => land.owner[i] === 1)).toBe(true);
  });

  it.each([
    [1, "a very short game"],
    [180, "a very long one"],
  ])("paints any second of it, forwards and backwards (%i: %s)", (min) => {
    const at = (part: number) => Math.round(100 + part * min * 600);
    const c = chronicle(min, [
      battle(at(0.3), { attacker: 1 }),
      bomb(at(0.5)),
      bomb(at(0.6), { kind: "hydrogen", on: [1] }),
      bomb(at(0.8), { kind: "mirv", more: [900, 500, 950, 520] }),
      fall(at(0.9), 4, 2),
    ]);
    const paper = sheet();
    const painter = new FilmPainter(
      paper,
      {
        script: writeScript(c, facts()),
        words: words(c, { winner: 2 }),
        actors: tones(c),
        me: 1,
        winner: 2,
        land: LAND * (LAND_COLS / W) * (LAND_ROWS / H),
        steps: c.land.steps,
        ground: ground(LAND_COLS),
        groundNear: ground(LAND_COLS * 2),
      },
      bricks,
    );
    while (painter.prepare());
    const print = (t: number) => {
      painter.paint(t);
      return Buffer.from(paper.data).toString("base64");
    };
    const first = print(12);
    for (let t = 0; t <= FILM.length; t += 0.9) painter.paint(t);
    // The map itself shows under the last picture.
    painter.paint(FILM.length);
    const middle = (200 * PICTURE.w + 480) * 4 + 3;
    expect(paper.data[middle]).toBe(0);
    expect(print(12)).toBe(first);
    expect(paper.data[middle]).toBe(255);
  });
});
