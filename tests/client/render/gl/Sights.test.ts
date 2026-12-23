import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WONDERS } from "../../../../packages/engine-lib/src/game/Wonders";
import info from "../../../../resources/atlases/nature-sights.json";
import en from "../../../../resources/lang/en.json";
import fr from "../../../../resources/lang/fr.json";
import { Harms, HEALED } from "../../../../src/client/render/gl/nature/Harms";
import {
  CHUNK_H,
  CHUNK_W,
} from "../../../../src/client/render/gl/nature/Lattice";
import {
  burntOf,
  Sights,
} from "../../../../src/client/render/gl/nature/Sights";
import { PX } from "../../../../src/client/render/gl/places/PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  Claims,
  Held,
} from "../../../../src/client/render/gl/places/Plan";

const W = 4120;
const H = 2060;
const WIDE = Math.ceil(W / CHUNK_W);

function earth(claims = new Claims(), cleared: Bundle[] = []) {
  const harms = new Harms(W, H, () => {});
  const clear = (b: Bundle) => {
    cleared.push(b);
    b.standing = false;
    for (const c of b.claims) claims.remove(c);
  };
  const sights = new Sights({ claims, clear }, W, H);
  const round = (clock: number) =>
    sights.all.map(() => sights.tend(clock, harms)).filter((s) => s !== null);
  const named = (name: string) => sights.all.find((s) => s.name === name)!;
  return { claims, harms, sights, round, named };
}

/** Something on `w` by `h` tiles. */
function built(claims: Claims, held: Held, x: number, y: number, w = 4, h = 3) {
  const bundle = bundleOf(7);
  bundle.standing = true;
  const claim = { x: x * PX, y: y * PX, w: w * PX, h: h * PX, held, bundle };
  bundle.claims.push(claim);
  claims.add(claim);
  return claim;
}

/** In the sea on purpose, and as near to the Chott as it is. */
const ISLE = "djerba";

describe("Known places", () => {
  it("stand on dry land, far from one another and from the wonders", () => {
    const map = readFileSync("resources/maps/world4000/map.bin");
    const { sights } = earth();
    const middles: [string, number, number][] = [];
    for (const s of sights.all) {
      let [dry, all] = [0, 0];
      for (let y = Math.ceil((s.y + s.rise) / PX); y < (s.y + s.h) / PX; y++) {
        for (let x = s.x / PX; x < (s.x + s.w) / PX; x++) {
          all++;
          if (map[y * W + x] & 0x80) dry++;
        }
      }
      if (s.name === ISLE) expect(dry / all).toBeLessThan(0.3);
      else expect(dry / all, s.name).toBeGreaterThan(0.55);
      middles.push([s.name, (s.x + s.w / 2) / PX, (s.y + s.h / 2) / PX]);
    }
    for (const [a, ax, ay] of middles) {
      for (const [b, bx, by] of middles) {
        if (a < b) {
          const apart = a === ISLE || b === ISLE ? 25 : 40;
          expect(Math.hypot(ax - bx, ay - by), `${a} ${b}`).toBeGreaterThan(
            apart,
          );
        }
      }
      for (const { key, x, y } of WONDERS) {
        expect(Math.hypot(ax - x, ay - y), `${a} ${key}`).toBeGreaterThan(30);
      }
    }
  });

  it("keep an island clear of what lives in the sea", () => {
    const { sights, named } = earth();
    expect(sights.isle(2050, 660)).toBe(true);
    expect(sights.at(2050, 660)).toBe(named(ISLE));
    // Not the open sea before it, nor a place on dry land.
    expect(sights.isle(2060, 660)).toBe(false);
    expect(sights.isle(3415, 1357)).toBe(false);
  });

  it("have a name in both languages and nothing more", () => {
    const names = Object.keys(info.sights).sort();
    expect(Object.keys(en.nature.sight).sort()).toEqual(names);
    expect(Object.keys(fr.nature.sight).sort()).toEqual(names);
  });

  it("are on no other map than the great one", () => {
    const claims = new Claims();
    const harms = new Harms(W / 2, H / 2, () => {});
    const sights = new Sights({ claims }, W / 2, H / 2);
    expect(sights.all).toHaveLength(0);
    expect(sights.tend(1, harms)).toBeNull();
    expect(claims.empty).toBe(true);
  });

  it("keep houses off their ground, and clear what grew there", () => {
    const claims = new Claims();
    built(claims, Held.Wild, 3413, 1356);
    const cleared: Bundle[] = [];
    const { named } = earth(claims, cleared);
    expect(cleared).toHaveLength(1);
    const uluru = named("uluru");
    expect(uluru.stands).toBe(true);
    const [, row] = uluru.ground;
    expect(claims.free({ x: row.x + 6, y: row.y, w: 12, h: 6 })).toBe(false);
    // Nothing that happens to the houses around takes it down.
    expect(uluru.ground.every((c) => !c.bundle.standing && c.soft)).toBe(true);
  });

  it("give their place to a building, and take it back", () => {
    const { claims, sights, round, named } = earth();
    const uluru = named("uluru");
    expect(sights.at(3415, 1357)).toBe(uluru);
    expect(round(1)).toEqual([]);
    // At its edge there is room for both.
    const post = built(claims, Held.Core, 3408, 1354);
    expect(round(1)).toEqual([]);
    claims.remove(post);
    const silo = built(claims, Held.Core, 3413, 1356);
    expect(round(2)).toEqual([uluru]);
    expect(uluru.stands).toBe(false);
    expect(sights.at(3415, 1357)).toBeNull();
    expect(claims.hits(silo).every((c) => c === silo)).toBe(true);
    for (const key of sights.chunksOf(uluru)) {
      expect(sights.shows(key)).toBe(false);
    }
    claims.remove(silo);
    expect(round(3)).toEqual([uluru]);
    expect(sights.at(3415, 1357)).toBe(uluru);
  });

  it("are black after a bomb, and heal", () => {
    const { harms, round, named } = earth();
    const canyon = named("canyon");
    harms.blast(645, 632, 12, 100);
    expect(round(110)).toContain(canyon);
    expect(burntOf(canyon)).toBeGreaterThan(0.6);
    round(100 + HEALED * 0.8);
    expect(burntOf(canyon)).toBeLessThan(0.6);
    round(120 + HEALED);
    expect(burntOf(canyon)).toBe(0);
  });

  it("are found in every chunk they reach into, and nowhere else", () => {
    const { sights } = earth();
    let n = 0;
    for (const s of sights.all) {
      for (const key of sights.chunksOf(s)) {
        n++;
        expect(sights.in(key)).toContain(s);
        const [i, j] = [key % WIDE, Math.floor(key / WIDE)];
        expect((i + 1) * CHUNK_W * PX).toBeGreaterThan(s.x);
        expect(i * CHUNK_W * PX).toBeLessThan(s.x + s.w);
        expect((j + 1) * CHUNK_H * PX).toBeGreaterThan(s.y);
        expect(j * CHUNK_H * PX).toBeLessThan(s.y + s.h);
      }
    }
    expect(n).toBeLessThan(150);
    expect(sights.in(0)).toBeUndefined();
  });
});
