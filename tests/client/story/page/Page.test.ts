import { vi } from "vitest";
import { speak, translated } from "../film/words";

vi.mock("../../../../src/client/Utils", async (orig) => ({
  ...(await orig<typeof import("../../../../src/client/Utils")>()),
  translateText: translated,
}));

import type { Chronicle, Moment } from "../../../../src/client/story/Chronicle";
import { OVER } from "../../../../src/client/story/film/FilmPainter";
import { writeScript } from "../../../../src/client/story/film/FilmScript";
import { filmWords } from "../../../../src/client/story/film/FilmWords";
import type {
  PageArt,
  Shot,
} from "../../../../src/client/story/page/PageBlocks";
import { engrave } from "../../../../src/client/story/page/PageEngraving";
import {
  type PageStyle,
  printPage,
} from "../../../../src/client/story/page/PagePress";
import {
  bareness,
  type Block,
  columns,
  PageSheet,
} from "../../../../src/client/story/page/PageSheet";
import {
  type FrontPage,
  frontPage,
  type PageSubject,
} from "../../../../src/client/story/page/PageText";
import { Gazetteer, type StoryLang } from "../../../../src/client/story/Places";
import {
  battle,
  bomb,
  chronicle,
  fall,
  H,
  LAND,
  NAMES,
  W,
} from "../film/world";

const places = new Gazetteer(W, H);
const FRENCH = ["", "Tymor", "France", "États-Unis", "Pologne"];
const nameOf = (id: number) =>
  (speak.lang === "fr" ? FRENCH : NAMES)[id] ?? `Pays ${id}`;
const secondsAt = (tick: number) => (tick - 100) / 10;

function pageOf(
  c: Chronicle,
  of: Partial<PageSubject> = {},
  lang: StoryLang = "fr",
): FrontPage {
  speak.lang = lang;
  document.documentElement.lang = lang;
  const me = of.me ?? 1;
  const winner = of.winner ?? 0;
  const script = writeScript(c, { me, mapW: W, mapH: H, land: LAND });
  const placeOf: PageSubject["placeOf"] = (m) =>
    m.place === null ? undefined : places.find(m.place, m.sea);
  const words = filmWords({
    chronicle: c,
    script,
    lang,
    nameOf,
    placeOf,
    secondsAt,
    me,
    winner,
    result: { rank: "3e", land: "12 %" },
    fellAt: null,
  });
  return frontPage({
    chronicle: c,
    script,
    words,
    lang,
    nameOf,
    placeOf,
    secondsAt,
    me,
    winner,
    ticks: c.until,
    result: { rank: 1, share: 0.251 },
    world: [
      { id: 1, share: 0.251 },
      { id: 3, share: 0.08 },
      { id: 2, share: 0.05 },
    ],
    peaks: new Map([[4, 0.06]]),
    ...of,
  });
}

/** An hour with a bit of everything. */
const war = (more: Moment[] = []) =>
  chronicle(60, [
    battle(4000, { attacker: 1, defender: 2, place: "Lyon", weight: 6 }),
    battle(9000, { attacker: 2, defender: 1, gained: -30, weight: 3 }),
    battle(12_000, { weight: 1 }),
    bomb(20_000, { by: 3, on: [1] }),
    bomb(21_000, { by: 3, on: [2] }),
    fall(30_000, 4, 1),
    ...more,
  ]);

describe("what the front page says", () => {
  it("tells a victory, in French and in English", () => {
    const fr = pageOf(war(), { winner: 1 });
    expect(fr.headline).toBe("Tymor gagne la guerre");
    expect(fr.deck).toMatch(
      /^Tymor tient 25\s% des terres du monde après 60 minutes de combats\. Derrière, les États-Unis gardent 8\s%\.$/,
    );
    expect(fr.special).toBe("Édition spéciale");
    expect(fr.number).toBe("N° 60");
    expect(fr.length).toBe("60 minutes de guerre");
    const en = pageOf(war(), { winner: 1 }, "en");
    expect(en.headline).toBe("Tymor wins the war");
    expect(en.deck).toBe(
      "Tymor holds 25% of the world's land after 60 minutes of fighting. Next comes the United States with 8%.",
    );
  });

  it("gives the headline to another winner, and its verb", () => {
    const won = { winner: 3, result: { rank: 2, share: 0.1 } };
    expect(pageOf(war(), won).headline).toBe(
      "Les États-Unis gagnent la guerre",
    );
    expect(pageOf(war(), { ...won, winner: 2 }).headline).toBe(
      "La France gagne la guerre",
    );
    const en = pageOf(war(), won, "en");
    expect(en.headline).toBe("The United States wins the war");
    expect(en.deck).toBe("Tymor finishes 2nd, with 10% of the world's land.");
    // They won after the player fell.
    const late = pageOf(war([fall(8000, 1, 2)]), { ...won, result: null });
    expect(late.headline).toBe("Les États-Unis gagnent la guerre");
    expect(late.deck).toBe("Tymor avait tenu 13 minutes.");
  });

  it("agrees with a player who plays a country", () => {
    const usa = { me: 3, result: { rank: 1, share: 0.251 } };
    const world = [{ id: 3, share: 0.251 }];
    const won = pageOf(war(), { ...usa, world, winner: 3 });
    expect(won.headline).toBe("Les États-Unis gagnent la guerre");
    expect(won.deck).toMatch(/^Les États-Unis tiennent 25/);
    const second = pageOf(war(), {
      me: 2,
      result: { rank: 2, share: 0.1 },
      world,
    });
    expect(second.deck).toMatch(/La France est 2e, avec 10/);
    expect(pageOf(war(), { ...usa, world }).headline).toBe(
      "Les États-Unis mènent la guerre",
    );
    const lost = pageOf(chronicle(7, [fall(4000, 3, 2)]), {
      me: 3,
      result: null,
    });
    expect(lost.deck).toMatch(/^Les États-Unis avaient tenu/);
    expect(lost.caption.line).toBe(
      "Dans le cercle : là où étaient les États-Unis.",
    );
  });

  it("tells the player's own fall, with the map where they were", () => {
    const c = chronicle(7, [fall(4000, 1, 2)]);
    const page = pageOf(c, { result: null });
    expect(page.headline).toBe("La chute de Tymor");
    expect(page.deck).toBe(
      "Tymor avait tenu 6 minutes. La France a pris ses dernières terres.",
    );
    // It is the headline: not a story as well, nor a picture of nothing.
    expect(page.stories).toEqual([]);
    expect(page.star).toBeNull();
    expect(page.caption.line).toBe("Dans le cercle : là où était Tymor.");
    expect(pageOf(c, { result: null }, "en").headline).toBe(
      "The fall of Tymor",
    );
  });

  it("says how things stand while the game goes on", () => {
    const first = pageOf(war());
    expect(first.special).toBe("Dernières nouvelles");
    expect(first.headline).toBe("Tymor mène la guerre");
    const third = pageOf(war(), {
      result: { rank: 3, share: 0.02 },
      world: [
        { id: 3, share: 0.12 },
        { id: 2, share: 0.05 },
        { id: 1, share: 0.02 },
      ],
    });
    expect(third.headline).toBe("Le monde en guerre");
    expect(third.deck).toMatch(
      /^Les États-Unis tiennent 12\s% des terres du monde\. Tymor est 3e, avec 2\s%\.$/,
    );
  });

  it("shows the greatest battle and never tells it twice", () => {
    const page = pageOf(war(), { winner: 1 });
    expect(page.caption.title).toBe("Bataille de Lyon");
    expect(page.star?.moment).toMatchObject({ place: "Lyon" });
    const titles = page.stories.map((s) => s.title);
    expect(titles).not.toContain("Bataille de Lyon");
    expect(titles).toHaveLength(4);
    expect(titles).toContain("La Pologne n'est plus");
    // The player's own come first.
    const mine = page.stories.map((s) => s.mine);
    expect(mine).toEqual([...mine].sort((a, b) => Number(b) - Number(a)));
    const lost = page.stories.find((s) => s.title === "Bataille de Varsovie")!;
    expect(lost.text).toBe(
      "La France attaque Tymor à la 15e minute. 2,1 millions de soldats y laissent la vie. Tymor reprend du terrain.",
    );
    const atom = page.stories.find((s) => s.kind === "bomb")!;
    expect(atom.text).toBe(
      "Les États-Unis la lancent sur Tymor à la 34e minute. Une autre bombe a suivi.",
    );
  });

  it("tells the landings, the disasters and the plots", () => {
    const more: Moment[] = [
      {
        k: "landing",
        t: 5000,
        x: 2050,
        y: 480,
        place: "Lyon",
        far: 20,
        by: 1,
        on: 2,
      },
      { k: "disaster", t: 8000, what: "drought", on: 1, lost: 1 },
      { k: "disaster", t: 9000, what: "quake", on: 1, lost: 8 },
      { k: "secret", t: 9500, what: "embargo", on: 1 },
      { k: "secret", t: 9900, what: "cyberattack", on: 1, n: 12 },
    ];
    const page = pageOf(chronicle(60, more));
    // The world as it stands: nothing of it makes a photograph.
    expect(page.star).toBeNull();
    // The worst of each kind.
    expect(page.stories.map(({ title, text }) => [title, text])).toEqual([
      [
        "Débarquement près de Lyon",
        "Tymor débarque en France à la 9e minute, sous les avions d'un porte-avions.",
      ],
      [
        "La terre tremble",
        "Un séisme met en panne 8 bâtiments de Tymor à la 15e minute.",
      ],
      [
        "Le grand noir",
        "Une cyberattaque met en panne 12 bâtiments de Tymor à la 17e minute. Personne ne sait qui l'a commandée.",
      ],
    ]);
    const en = pageOf(chronicle(60, more), {}, "en");
    expect(en.stories.map((s) => s.title)).toEqual([
      "Landing near Lyon",
      "The earth shakes",
      "Lights out",
    ]);
  });

  it("says who rose against whom, in both languages", () => {
    const rising: Moment = {
      k: "secret",
      t: 9000,
      what: "guerrilla",
      on: 3,
      by: 1,
    };
    const c = chronicle(60, [rising]);
    expect(pageOf(c).stories[0].text).toBe(
      "Des combattants de Tymor reprennent à la 15e minute des terres tombées aux mains des États-Unis.",
    );
    expect(pageOf(c, {}, "en").stories[0].text).toBe(
      "Fighters of Tymor take back land from the United States in the 15th minute.",
    );
  });

  it("says when a battle was fought on the ice or around a bridge", () => {
    const c = chronicle(60, [
      battle(4000, { attacker: 1, defender: 2, weight: 6, way: "bridge" }),
      battle(9000, { attacker: 2, defender: 1, weight: 3, way: "ice" }),
    ]);
    const page = pageOf(c);
    expect(page.caption.line).toMatch(
      /On s'y bat autour d'un pont militaire\.$/,
    );
    expect(page.stories[0].text).toMatch(
      /^La France attaque Tymor à la 15e minute\. On s'y bat sur la glace\. /,
    );
  });

  it("calls the grey armies by what they are", () => {
    const called = (id: number) =>
      id === 9
        ? speak.lang === "fr"
          ? "une armée de mercenaires"
          : "a mercenary army"
        : nameOf(id);
    const c = chronicle(60, [
      battle(4000, { attacker: 1, defender: 2, weight: 6 }),
      battle(9000, { attacker: 9, defender: 1, weight: 3 }),
      fall(30_000, 4, 9),
    ]);
    const fr = pageOf(c, { nameOf: called }).stories.map((s) => s.text);
    expect(fr[0]).toMatch(/^Une armée de mercenaires attaque Tymor/);
    expect(fr[1]).toMatch(/Une armée de mercenaires a pris ses dernières/);
    const en = pageOf(c, { nameOf: called }, "en").stories.map((s) => s.text);
    expect(en[0]).toMatch(/^A mercenary army attacks Tymor/);
  });

  it("shows a MIRV over everything, with the country it fell on", () => {
    const mirv = bomb(34_000, { kind: "mirv", by: 2, on: [3], warheads: 60 });
    const page = pageOf(chronicle(60, [mirv, battle(9000)]), { winner: 3 });
    expect(page.star?.moment).toMatchObject({ kind: "mirv" });
    expect(page.caption.title).toBe("MIRV sur les États-Unis");
    expect(page.caption.line).toBe("57e minute. Lancé par la France.");
    // Two of them: one is shown, the other is told.
    const two = chronicle(60, [
      bomb(20_000, { kind: "mirv", by: 3, on: [2], warheads: 1 }),
      { ...mirv, on: [1, 3] },
    ]);
    const told = pageOf(two);
    expect(told.star?.moment).toMatchObject({ t: 34_000 });
    expect(told.stories.map((s) => s.text)).toEqual([
      "Les États-Unis lancent un MIRV sur la France à la 34e minute : 1 ogive touche le sol.",
    ]);
  });

  it("counts all that happened, not only what was kept", () => {
    const c = war();
    c.dead = [[2, 24_000_000, 3]];
    c.tally = [
      ["named", 6],
      ["bomb", 812],
      ["city", 1400],
      ["ship", 0],
      ["fall", 1],
    ];
    const { figures } = pageOf(c);
    expect(
      figures.map((f) => `${f.value} ${f.label}`.replace(/\s/g, " ")),
    ).toEqual([
      "2,4 millions soldats perdus",
      "6 grandes batailles",
      "812 bombes nucléaires",
      "1,4 millier villes prises",
      "1 pays tombé",
    ]);
  });

  it("keeps the player in the ranking, however far down", () => {
    const world = [2, 3, 5, 6, 7, 8, 9, 10, 11].map((id, i) => ({
      id,
      share: 0.1 - i / 100,
    }));
    const page = pageOf(war(), { world: [...world, { id: 1, share: 0.001 }] });
    expect(page.world).toHaveLength(7);
    expect(page.world[6]).toMatchObject({
      rank: 10,
      name: "Tymor",
      mine: true,
    });
    expect(page.world[6].said).toMatch(/^0,1\s%$/);
  });
});

// ------------------------------------------------------------- the printing

interface Written {
  text: string;
  x: number;
  y: number;
  w: number;
  px: number;
}

const HALF = 0.52;
const sizeOf = (font: string) => parseFloat(font.split(" ")[1]);

/** A canvas that remembers what is written on it. */
function paper(written: Written[]) {
  const pen: Record<string, unknown> = {
    font: "",
    letterSpacing: "0px",
    measureText: (text: string) => {
      const spacing = parseFloat(pen.letterSpacing as string);
      const px = sizeOf(pen.font as string);
      return { width: text.length * (px * HALF + spacing) };
    },
    fillText: (text: string, x: number, y: number) => {
      const { width } = (pen.measureText as (s: string) => { width: number })(
        text,
      );
      written.push({ text, x, y, w: width, px: sizeOf(pen.font as string) });
    },
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
    }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4).fill(140),
    }),
  };
  for (const name of ["fillRect", "strokeRect", "drawImage", "putImageData"]) {
    pen[name] = () => {};
  }
  return pen as unknown as CanvasRenderingContext2D;
}

function shot(w: number, h: number): Shot {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return {
    canvas,
    sea: new Uint8Array(w * h),
    owner: new Uint16Array(w * h),
    over: new Uint8Array(w * h),
    mark: { x: w / 2, y: h / 3 },
    isWhole: false,
  };
}

function printed(style: PageStyle, page: FrontPage) {
  const written: Written[] = [];
  const pen = paper(written);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    pen as never,
  );
  const frames: [number, number][] = [];
  const art: PageArt = {
    shoot: (w, h) => {
      frames.push([w, h]);
      return shot(w, h);
    },
    flags: new Map(),
    colors: new Map(),
    me: 1,
  };
  printPage(document.createElement("canvas"), style, page, art);
  return { written, frames };
}

const STYLES = ["dossier", "atlas", "crise"] as const;

describe("the front page printed", () => {
  afterEach(() => vi.restoreAllMocks());

  const games: [string, () => FrontPage][] = [
    ["a victory with everything", () => pageOf(war(), { winner: 1 })],
    [
      "a first minute where nothing happened",
      () => pageOf(chronicle(2), { world: [], peaks: new Map() }),
    ],
    [
      "a fall with one story",
      () =>
        pageOf(chronicle(9, [fall(3000, 4, 2), fall(4000, 1, 2)]), {
          result: null,
        }),
    ],
    [
      "a very long name",
      () =>
        pageOf(war(), {
          winner: 1,
          nameOf: (id) =>
            id === 1 ? "Royaume uni du Grand Atlas" : `Pays numéro ${id}`,
        }),
    ],
    [
      "a battle on the ice, a landing, a quake and a blackout",
      () =>
        pageOf(
          chronicle(60, [
            battle(4000, {
              attacker: 1,
              defender: 2,
              weight: 6,
              way: "river",
            }),
            {
              k: "landing",
              t: 5000,
              x: 2050,
              y: 480,
              place: "Lyon",
              far: 20,
              by: 1,
              on: 2,
            },
            { k: "disaster", t: 9000, what: "quake", on: 1, lost: 18 },
            { k: "secret", t: 9900, what: "cyberattack", on: 1, n: 112 },
          ]),
        ),
    ],
    [
      "two stories",
      () =>
        pageOf(chronicle(60, [battle(9000), bomb(20_000), fall(30_000, 4, 1)])),
    ],
  ];
  const all = STYLES.flatMap((s) =>
    games.map(([name, page]) => [s, name, page] as const),
  );

  it.each(all)("holds in its page: %s, %s", (style, _name, page) => {
    const { written, frames } = printed(style, page());
    expect(written.length).toBeGreaterThan(5);
    for (const { text, x, y, w, px } of written) {
      expect(text).not.toBe("");
      expect(x, text).toBeGreaterThanOrEqual(50);
      expect(x + w, text).toBeLessThanOrEqual(1440 - 50);
      expect(y - px * 0.8, text).toBeGreaterThanOrEqual(20);
      expect(y, text).toBeLessThanOrEqual(1880 - 24);
      // Readable once the page is as high as a screen.
      expect(px, text).toBeGreaterThanOrEqual(13);
    }
    // No line is written over another.
    for (const [i, a] of written.entries()) {
      for (const b of written.slice(i + 1)) {
        const isBeside = a.x + a.w <= b.x + 2 || b.x + b.w <= a.x + 2;
        const isApart =
          a.y <= b.y - b.px * 0.7 + 1 || b.y <= a.y - a.px * 0.7 + 1;
        expect(isBeside || isApart, `${a.text} / ${b.text}`).toBe(true);
      }
    }
    // A photograph of whole pixels, once.
    expect(frames).toHaveLength(1);
    expect(frames[0].every((n) => Number.isInteger(n) && n > 200)).toBe(true);
  });
});

describe("the page's columns", () => {
  const block = (lines: number, seen: number[] = []): Block => ({
    height: (px) => lines * px,
    draw: (px, _x, y) => void seen.push(px, y),
  });
  const box = { x: 0, y: 0, w: 900, h: 300 };
  const setting = { from: 30, to: 10, gutter: 0, gap: 1 };

  it("take the largest type that holds, the same in all", () => {
    const seen: number[] = [];
    columns([[block(20, seen)], [block(4, seen)]], box, setting);
    expect(seen).toEqual([15, 0, 15, 0]);
  });

  it("know how much of them is bare", () => {
    expect(bareness([[block(10)], [block(10)]], 900, setting)).toBe(0);
    expect(bareness([[block(10)], [block(5)]], 900, setting)).toBe(0.25);
    expect(bareness([], 900, setting)).toBe(0);
  });

  it("never part a figure from what it counts", () => {
    const canvas = { getContext: () => paper([]) };
    const sheet = new PageSheet(canvas as unknown as HTMLCanvasElement);
    const font = { family: "x", weight: 400 };
    for (let w = 60; w < 400; w += 10) {
      for (const line of sheet.wrap(
        "Tymor7 perd 355 mille soldats à la 19e minute et 27 navires",
        font,
        20,
        w,
      )) {
        expect(line).not.toMatch(/(^|\s)(355|27)$/);
      }
    }
  });
});

describe("the engraving", () => {
  afterEach(() => vi.restoreAllMocks());

  it("has two inks: the player's country in red, letters in black", () => {
    const [w, h] = [60, 30];
    const taken = shot(w, h);
    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      taken.sea[i] = x < 20 ? 1 : 0;
      taken.owner[i] = x < 20 ? 0 : x < 40 ? 1 : 2;
      if (x >= 28 && x < 31 && i / w > 10 && i / w < 16) {
        taken.over[i] = OVER.letter;
      }
    }
    const data = new Uint8ClampedArray(w * h * 4).fill(130);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      getImageData: () => ({ data }),
      putImageData() {},
    } as never);
    engrave(taken, 1, { paper: "#ffffff", ink: "#000000", red: "#ff0000" });
    const at = (x: number, y: number) =>
      [...data.slice((y * w + x) * 4, (y * w + x) * 4 + 3)].join();
    const inks = { white: "255,255,255", black: "0,0,0", red: "255,0,0" };
    const seen = (from: number, to: number) => {
      const found = new Set<string>();
      for (let y = 0; y < h; y++) {
        for (let x = from; x < to; x++) found.add(at(x, y));
      }
      return found;
    };
    // The sea and the others are black on white, the player's land is red.
    expect(seen(0, 20)).toEqual(new Set([inks.white, inks.black]));
    expect(seen(40, 60)).toEqual(new Set([inks.white, inks.black]));
    expect(seen(20, 26)).toEqual(new Set([inks.white, inks.red]));
    expect(at(29, 13)).toBe(inks.black);
    expect(at(27, 13)).toBe(inks.white);
  });
});
