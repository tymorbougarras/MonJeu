import atlas from "resources/atlases/beast-atlas.json";
import {
  Act,
  type Beast,
  Beasts,
  FADES,
  type Herd,
  PASTURE,
  whereIs,
} from "src/client/render/gl/places/Beasts";
import {
  FAUNA,
  Home,
  SPECIES,
  species,
} from "src/client/render/gl/places/Fauna";
import { PX } from "src/client/render/gl/places/PlaceAtlas";
import {
  type Bundle,
  Claims,
  Ground,
  Held,
  type Land,
  type Patch,
} from "src/client/render/gl/places/Plan";
import { STYLES } from "src/client/render/gl/places/Styles";
import { Laid } from "src/client/render/gl/seasons/Soil";
import { describe, expect, it } from "vitest";

const W = 440;
const H = 308;
const ALL = { minX: 0, minY: 0, maxX: W - 1, maxY: H - 1 };
const styleOf = (name: string) => STYLES.findIndex((s) => s.name === name);

/** One country on dry land; the sea from x = 400 on. */
class World implements Land {
  readonly claims = new Claims();
  style = 0;
  light = 1;
  lakes = new Set<string>();
  laid = (_x: number, _y: number): Laid => Laid.None;

  /** From here on it is another country's. */
  border = Infinity;
  ownerAt = (x: number) => (x < this.border ? 1 : 2);
  isLand(x: number, y: number): boolean {
    if (this.lakes.has(`${x},${y}`)) return false;
    return x >= 0 && y >= 0 && x < 400 && y < H;
  }
  taken = () => false;
  styleAt = () => this.style;
  heightAt(x: number, y: number): number {
    if (this.lakes.has(`${x},${y}`)) return 0;
    return x < 400 ? 4 : Math.min(30, x - 399);
  }
  /** Something stands there, tiles. */
  puts(held: Held, x: number, y: number, w: number, h: number): Bundle {
    const rect = { x: x * PX, y: y * PX, w: w * PX, h: h * PX };
    const bundle: Bundle = {
      ...{ site: 1, main: true, standing: true },
      ...{ since: -Infinity, harmed: false, looked: 0 },
      ...{ things: [], patches: [], spans: [], claims: [] },
      ...{ since: 0, harmed: false, looked: 0 },
    };
    const claim = { ...rect, held, bundle };
    bundle.claims.push(claim);
    this.claims.add(claim);
    return bundle;
  }
  pond(x: number, y: number): Patch {
    const bundle = this.puts(Held.Wild, x, y, 6, 4);
    const [{ x: px, y: py, w, h }] = bundle.claims;
    const patch = {
      ...{ kind: Ground.Pond, x: px, y: py, w, h, seed: 7, style: 0 },
      ...{ material: 0, wide: 0, dress: 0, only: 0, least: 0 },
      ...{ born: 0, gone: 0 },
    } as Patch;
    bundle.patches.push(patch);
    return patch;
  }
}

class Meadow {
  readonly world = new World();
  readonly beasts: Beasts;
  now = 0;

  constructor(style = "french") {
    this.world.style = styleOf(style);
    const { world } = this;
    this.beasts = new Beasts(
      {
        land: world,
        claims: world.claims,
        lightAt: () => world.light,
        wooded: () => false,
        laid: (x, y) => world.laid(x, y),
      },
      W,
      H,
    );
  }
  /** Looks on for so long, `each` time it looks. */
  live(secs: number, each?: (now: number) => void): this {
    for (const end = this.now + secs; this.now < end; this.now += 0.25) {
      this.beasts.work(ALL, this.now, Infinity);
      each?.(this.now);
    }
    return this;
  }
  herds(zoom = 20): Herd[] {
    return [...new Set(this.beasts.shown(ALL, zoom).map(([h]) => h))];
  }
  all(zoom = 20): Beast[] {
    return this.beasts.shown(ALL, zoom).map(([, b]) => b);
  }
}

const tileOf = (b: Beast, t: number) => {
  const { x, y } = whereIs(b, t);
  return { x: x / PX, y: y / PX };
};

describe("Fauna", () => {
  it("gives every part of the world three animals of its own at least", () => {
    for (const { name } of STYLES) {
      const region = FAUNA[name];
      expect(region, name).toBeDefined();
      expect(new Set(region.of).size, name).toBeGreaterThanOrEqual(3);
      expect(region.life).toBeGreaterThan(0.3);
      for (const one of region.of) expect(species(one).name).toBe(one);
    }
    expect(Object.keys(FAUNA)).toHaveLength(STYLES.length);
  });

  it("knows how each animal that is drawn lives, and uses them all", () => {
    expect(SPECIES).toHaveLength(atlas.beasts.length);
    const used = new Set(Object.values(FAUNA).flatMap(({ of }) => of));
    for (const { name } of SPECIES) {
      expect(used.has(name as never), name).toBe(true);
    }
  });

  it("keeps them small: no wider than a cow, but for the elephant", () => {
    for (const { name, grown, young, gap } of SPECIES) {
      const most = name === "elephant" ? 18 : 15;
      expect(grown.long, name).toBeLessThanOrEqual(most);
      expect(young.long, name).toBeLessThanOrEqual(grown.long);
      expect(gap, name).toBeGreaterThan(grown.long / 2);
      // A muzzle that reaches the water before its feet do.
      expect(grown.mouth, name).toBeGreaterThan(0);
    }
  });
});

describe("Beasts", () => {
  it("stands side by side, not in each other", () => {
    let looks = 0;
    let piled = 0;
    let caught = 0;
    for (const style of ["french", "savanna", "steppe"]) {
      const m = new Meadow(style);
      m.live(5).live(300, (now) => {
        for (const h of m.herds()) {
          const all = h.beasts.filter((b) => b.gone === 0);
          const at = all.map((b) => whereIs(b, now));
          const long = ({ species: s, young }: Beast) =>
            (young ? s.young : s.grown).long;
          // Two thirds of a body between them, but for those who push.
          const near = (i: number, j: number) => {
            const [a, b] = [all[i], all[j]];
            if (a.act === Act.Push && b.act === Act.Push) return false;
            const dx = Math.abs(at[i].x - at[j].x);
            const dy = Math.abs(at[i].y - at[j].y);
            return dx < (long(a) + long(b)) / 3 - 1 && dy < 7;
          };
          looks++;
          if (all.some((_, i) => all.some((_, j) => j < i && near(i, j)))) {
            piled++;
          }
          const runners = all.flatMap((b, i) =>
            b.act === Act.Loop && now > b.begin && now < b.until ? [i] : [],
          );
          if (runners.length === 2) {
            const [i, j] = runners;
            const far = Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y);
            if (far < (long(all[i]) + long(all[j])) / 4) caught++;
          }
        }
      });
    }
    expect(looks).toBeGreaterThan(5000);
    expect(piled / looks).toBeLessThan(0.05);
    // Who runs after another never catches it.
    expect(caught).toBe(0);
  });

  it("puts small herds of what lives there on open land", () => {
    for (const style of ["french", "saharan", "savanna", "australian"]) {
      const m = new Meadow(style).live(20);
      const herds = m.herds();
      expect(herds.length, style).toBeGreaterThan(8);
      for (const h of herds) {
        expect(FAUNA[style].of).toContain(h.species.name);
        const kin = h.beasts.filter((b) => b.species === h.species);
        expect(kin.length).toBeGreaterThanOrEqual(h.species.least);
        expect(kin.length).toBeLessThanOrEqual(h.species.most);
        expect(kin.filter((b) => b.young).length).toBeLessThan(kin.length);
      }
      const kinds = new Set(herds.map((h) => h.species.name));
      expect(kinds.size, style).toBeGreaterThanOrEqual(3);
    }
  });

  it("shows two herds at most on a screen at zoom 5, one at 4, none below", () => {
    const m = new Meadow().live(20);
    for (const [zoom, most] of [
      [3.6, 0],
      [4.4, 1],
      [5, 2],
    ]) {
      const w = 1920 / zoom;
      const h = 1080 / zoom;
      for (let x = 0; x < W; x += 20) {
        for (let y = 0; y < H; y += 20) {
          const view = { minX: x, minY: y, maxX: x + w, maxY: y + h };
          const seen = m.beasts.shown(view, zoom).filter(([, b]) => {
            const at = tileOf(b, m.now);
            return at.x < x + w && at.x > x && at.y < y + h && at.y > y;
          });
          const herds = new Set(seen.map(([one]) => one));
          expect(herds.size).toBeLessThanOrEqual(most);
        }
      }
    }
    expect(m.herds(20).length).toBeGreaterThan(3 * m.herds(6).length);
  });

  it("moves them bit by bit, and never into the sea", () => {
    const m = new Meadow("savanna").live(3);
    const last = new Map<Beast, { x: number; y: number }>();
    const leaps: string[] = [];
    const wet: string[] = [];
    const step = 0.05;
    for (let t = m.now; t < 200; t += step) {
      m.beasts.work(ALL, t, Infinity);
      for (const b of m.all()) {
        const at = whereIs(b, t);
        const was = last.get(b);
        last.set(b, at);
        if (!m.world.isLand(Math.floor(at.x / PX), 5)) wet.push(b.species.name);
        if (was === undefined) continue;
        const far = Math.hypot(at.x - was.x, at.y - was.y);
        // As fast as it runs, a jump included.
        if (far > b.species.run * 1.2 * step + 0.8) leaps.push(b.species.name);
      }
    }
    expect(last.size).toBeGreaterThan(30);
    expect(leaps).toEqual([]);
    expect(wet).toEqual([]);
  });

  it("lets them do everything in turn: eat, drink, walk, rest and play", () => {
    const m = new Meadow("british");
    for (let x = 12; x < 380; x += PASTURE) {
      for (let y = 12; y < 290; y += PASTURE) m.world.pond(x, y);
    }
    const done = new Set<Act>();
    let walks = 0;
    m.live(180, (now) => {
      for (const b of m.all()) {
        if (now >= b.begin && now < b.until) done.add(b.act);
        if (now > b.start && now < b.begin && !b.runs) walks++;
      }
    });
    for (const act of [Act.Graze, Act.Stand, Act.Lie, Act.Drink]) {
      expect(done.has(act), `${act}`).toBe(true);
    }
    expect(done.has(Act.Push)).toBe(true);
    expect(done.has(Act.Loop)).toBe(true);
    expect(walks).toBeGreaterThan(100);
  });

  it("has them drink with their muzzle in the water, and their feet dry", () => {
    const m = new Meadow("levant");
    const ponds: Patch[] = [];
    for (let x = 12; x < 380; x += PASTURE) {
      for (let y = 12; y < 290; y += PASTURE) ponds.push(m.world.pond(x, y));
    }
    let drunk = 0;
    m.live(240, (now) => {
      for (const b of m.all()) {
        if (b.act !== Act.Drink || now < b.begin || now > b.until) continue;
        const { x, y } = whereIs(b, now);
        const { mouth } = b.species[b.young ? "young" : "grown"];
        const lips = x + (b.left ? -mouth : mouth);
        const at = ponds.find(
          (p) => lips > p.x && lips < p.x + p.w && y > p.y && y < p.y + p.h,
        );
        expect(at, `${b.species.name} at ${x},${y}`).toBeDefined();
        // Its feet at the edge at most.
        const mid = at!.x + at!.w / 2;
        expect(Math.abs(x - mid)).toBeGreaterThan(at!.w * 0.3);
        drunk++;
      }
    });
    expect(drunk).toBeGreaterThan(50);
  });

  it("sleeps at night", () => {
    const m = new Meadow("french");
    m.world.light = 0;
    m.live(90);
    const down = m.all().filter((b) => b.act === Act.Sleep);
    expect(down.length).toBeGreaterThan(m.all().length * 0.5);
  });

  it("keeps twelve tiles away from what people build", () => {
    const m = new Meadow("french");
    m.world.puts(Held.Core, 100, 100, 6, 6);
    m.world.puts(Held.House, 200, 200, 3, 3);
    m.live(40);
    expect(m.all().length).toBeGreaterThan(10);
    for (const b of m.all()) {
      const { x, y } = tileOf(b, m.now);
      const far = Math.max(100 - x, x - 106, 100 - y, y - 106);
      expect(far).toBeGreaterThan(11);
    }
  });

  it("keeps those who hunt away from those who graze", () => {
    const m = new Meadow("savanna").live(40);
    const herds = m.herds();
    const fierce = herds.filter((h) => h.species.fierce);
    expect(fierce.length).toBeGreaterThan(0);
    for (const a of fierce) {
      for (const b of herds) {
        if (b.species.fierce) continue;
        const far = Math.hypot(a.spot.x - b.spot.x, a.spot.y - b.spot.y);
        expect(far / PX).toBeGreaterThan(29);
      }
    }
  });

  it("sends something small past the hunters, and never lets them catch it", () => {
    const m = new Meadow("savanna");
    let hunts = 0;
    let caught = 0;
    m.live(400, (now) => {
      for (const h of m.herds()) {
        const prey = h.beasts.find((b) => b.species !== h.species);
        if (prey === undefined) continue;
        hunts++;
        const at = whereIs(prey, now);
        for (const b of h.beasts) {
          if (b === prey || !b.runs || now < b.start) continue;
          const { x, y } = whereIs(b, now);
          if (Math.hypot(x - at.x, y - at.y) < 6 && now < prey.gone) caught++;
        }
      }
    });
    expect(hunts).toBeGreaterThan(20);
    expect(caught).toBe(0);
  });

  it("lives in one country: no herd lies across a border", () => {
    const m = new Meadow("french");
    m.world.border = 210;
    m.live(40);
    expect(m.all().length).toBeGreaterThan(10);
    for (const b of m.all()) {
      expect(Math.abs(tileOf(b, m.now).x - 210)).toBeGreaterThan(4);
    }
  });

  it("walks away when something is built where it lives", () => {
    const m = new Meadow("french").live(30);
    const [h] = m.herds();
    m.world.puts(Held.Core, h.x / PX - 2, h.y / PX - 2, 5, 5);
    m.live(2);
    expect(h.away).toBe(true);
    expect(h.beasts.every((b) => b.act !== Act.Fall)).toBe(true);
    m.live(40);
    expect(m.herds()).not.toContain(h);
  });

  it("stays when a bush shows up beside it, not when a pond does", () => {
    const m = new Meadow("french").live(30);
    const [h, other] = m.herds();
    m.world.puts(Held.Wild, h.x / PX, h.y / PX, 1, 2);
    m.world.puts(Held.Wild, other.x / PX - 3, other.y / PX - 3, 6, 6);
    m.live(5);
    expect(m.herds()).toContain(h);
    expect(h.away).toBe(false);
    expect(other.away).toBe(true);
  });

  it("is gone at once from where a village was only just drawn", () => {
    const m = new Meadow("french").live(3);
    const [h] = m.herds();
    m.world.puts(Held.House, h.x / PX - 2, h.y / PX - 2, 5, 5);
    m.live(FADES + 0.6);
    expect(m.herds()).not.toContain(h);
  });

  describe("in a war", () => {
    it("runs from a bomb, all together, away from it, and is out of sight", () => {
      const m = new Meadow("french").live(30);
      const h = m.herds().find((one) => one.x / PX > 120)!;
      const from = { x: h.x / PX - 9, y: h.y / PX };
      m.beasts.blow(from.x, from.y, 3, m.now);
      m.live(0.5);
      expect(h.away).toBe(true);
      const was = h.beasts.map((b) => tileOf(b, m.now).x);
      m.live(2);
      h.beasts.forEach((b, i) => {
        expect(b.act).not.toBe(Act.Fall);
        expect(tileOf(b, m.now).x).toBeGreaterThan(was[i]);
      });
      m.live(12);
      expect(m.herds()).not.toContain(h);
    });

    it("kills those who stand where it falls; the shadow before it does not", () => {
      const m = new Meadow("french").live(30);
      const [a, b] = m.herds();
      const [first] = a.beasts;
      const at = tileOf(first, m.now);
      m.beasts.blow(at.x, at.y, 6, m.now);
      m.live(0.5);
      expect(first.act).toBe(Act.Fall);
      m.live(14);
      expect(m.all()).not.toContain(first);
      const c = tileOf(b.beasts[0], m.now);
      m.beasts.blow(c.x, c.y, 0, m.now);
      m.live(0.5);
      expect(b.away).toBe(true);
      expect(b.beasts.some((one) => one.act === Act.Fall)).toBe(false);
    });

    it("runs from a flood and from a fire, and none settles there meanwhile", () => {
      for (const what of [Laid.Flood, Laid.Fire]) {
        const m = new Meadow("french").live(30);
        const h = m.herds().find((one) => one.x / PX > 120)!;
        const [x, y] = [h.x / PX, h.y / PX];
        const there = (margin: number) =>
          m
            .herds()
            .filter(
              ({ spot }) =>
                Math.abs(spot.x / PX - x) < 30 + margin &&
                Math.abs(spot.y / PX - y) < 30 + margin,
            );
        m.world.laid = (tx, ty) =>
          Math.abs(tx - x) < 30 && Math.abs(ty - y) < 30 ? what : Laid.None;
        m.live(2);
        expect(h.away).toBe(true);
        expect(h.beasts.some((b) => b.act === Act.Fall)).toBe(false);
        m.live(20);
        expect(there(-2)).toEqual([]);
        // Nobody comes and goes at its edge either.
        const seen = new Set<Herd>();
        m.live(60, () => there(20).forEach((one) => seen.add(one)));
        expect([...seen].every((one) => !one.away)).toBe(true);
        expect(there(-2)).toEqual([]);
        m.world.laid = () => Laid.None;
        m.live(150);
        expect(there(-2).length).toBeGreaterThan(0);
      }
    });

    it("leaves the ashes of a bomb empty, though nobody saw it fall", () => {
      const m = new Meadow("french").live(30);
      const h = m.herds().find((one) => one.x / PX > 120)!;
      const [x, y] = [h.x / PX, h.y / PX];
      const there = () =>
        m.herds().filter((o) => Math.hypot(o.x / PX - x, o.y / PX - y) < 30);
      m.now += 5;
      m.beasts.burnt(x, y, 30, m.now);
      m.now += 10;
      let fell = false;
      m.live(80, () => {
        expect(there()).toEqual([]);
        fell ||= m.all().some((b) => b.act === Act.Fall);
      });
      expect(fell).toBe(false);
      m.live(200);
      expect(there().length).toBeGreaterThan(0);
    });

    it("remembers an older bomb after the hundreds of one missile", () => {
      const m = new Meadow("french").live(30);
      const h = m.herds().find((one) => one.x / PX > 120)!;
      m.beasts.burnt(h.x / PX, h.y / PX, 20, m.now);
      for (let i = 0; i < 300; i++) {
        m.beasts.burnt((i % 20) * 2, Math.floor(i / 20) * 2, 14, m.now);
      }
      m.now += 5;
      m.live(20);
      expect(m.herds()).not.toContain(h);
    });

    it("comes back once peace lasts, and not before", () => {
      const m = new Meadow("french").live(30);
      const h = m.herds().find((one) => one.x / PX > 120)!;
      const near = () =>
        m
          .herds()
          .some(
            (o) => Math.hypot(o.spot.x - h.spot.x, o.spot.y - h.spot.y) < 1,
          );
      const front = [{ x: h.x / PX - 8, y: h.y / PX }];
      m.beasts.war(front, []);
      m.live(20);
      expect(near()).toBe(false);
      m.live(150);
      expect(near()).toBe(false);
      m.beasts.war([], []);
      m.live(60);
      expect(near()).toBe(true);
    });

    it("lets a front that stays kill some who are caught in it", () => {
      const m = new Meadow("french").live(30);
      let fell = 0;
      for (const h of m.herds()) {
        m.beasts.war([{ x: h.x / PX, y: h.y / PX }], []);
        m.live(0.5);
        fell += h.beasts.filter((b) => b.act === Act.Fall).length;
      }
      expect(fell).toBeGreaterThan(2);
    });
  });

  it("stands still when no motion is wanted, and still leaves a war", () => {
    const m = new Meadow("french");
    m.beasts.still = true;
    m.live(20);
    const was = new Map(m.all().map((b) => [b, whereIs(b, m.now)]));
    const { version } = m.beasts;
    m.live(60);
    for (const b of m.all()) expect(whereIs(b, m.now)).toEqual(was.get(b));
    expect(m.beasts.version).toBe(version);
    const [h] = m.herds();
    m.beasts.blow(h.x / PX, h.y / PX + 8, 2, m.now);
    m.live(3);
    expect(m.herds()).not.toContain(h);
  });

  it("sends nothing new while nobody begins anything", () => {
    const m = new Meadow("french").live(30);
    let changes = 0;
    let seen = "";
    m.live(60, () => {
      const now = `${m.beasts.version} ${m.beasts.framing(ALL, 20)}`;
      if (now !== seen) changes++;
      seen = now;
    });
    // 240 looks, sixty herds' worth of land.
    expect(changes).toBeLessThan(235);
  });

  it("asks nothing of the land for herds nobody can see from so far", () => {
    const m = new Meadow("french").live(30);
    let asked = 0;
    const { isLand } = m.world;
    m.world.isLand = (x, y) => {
      asked++;
      return isLand.call(m.world, x, y);
    };
    for (let i = 0; i < 40; i++) {
      m.beasts.work(ALL, (m.now += 0.25), Infinity, 3);
    }
    expect(asked).toBe(0);
  });

  it("is no longer where something was built while nobody looked", () => {
    const m = new Meadow("french").live(30);
    const [h] = m.herds();
    m.world.puts(Held.Core, h.x / PX - 2, h.y / PX - 2, 5, 5);
    m.now += 60;
    m.live(0.25);
    // Not in flight before one's eyes: gone.
    expect(m.herds()).not.toContain(h);
  });

  describe("whoever points at one", () => {
    it("is told what it is, what it does and how many they are", () => {
      const m = new Meadow("french").live(40);
      for (const h of m.herds()) {
        const [b] = h.beasts;
        const at = tileOf(b, m.now);
        const seen = m.beasts.near(ALL, 20, { x: at.x, y: at.y }, 2, m.now);
        expect(seen).not.toBeNull();
        expect(seen!.kind).toBe(h.species.name);
        expect(seen!.n).toBeGreaterThanOrEqual(h.species.least);
        expect(Math.hypot(seen!.x - at.x, seen!.y - at.y)).toBeLessThan(4);
      }
    });

    it("hears nothing of one that is far, or that does not show", () => {
      const m = new Meadow("french").live(40);
      const h = m.herds().find((one) => one.least >= 7)!;
      const at = tileOf(h.beasts[0], m.now);
      expect(m.beasts.near(ALL, 20, at, 1, m.now)).not.toBeNull();
      expect(m.beasts.near(ALL, 5, at, 1, m.now)).toBeNull();
      const off = { x: at.x + 30, y: at.y - 14 };
      expect(m.beasts.near(ALL, 20, off, 1, m.now)?.kind).toBeUndefined();
    });

    it("is told of a flight and of a death", () => {
      const m = new Meadow("french").live(40);
      const h = m.herds().find((one) => one.beasts.length > 2)!;
      const dead = h.beasts[0];
      const at = tileOf(dead, m.now);
      m.beasts.blow(at.x, at.y, 0.6, m.now);
      m.live(1);
      const here = m.beasts.near(ALL, 20, tileOf(dead, m.now), 0.5, m.now);
      expect(here?.does).toBe("dead");
      const other = h.beasts.find((b) => b.act !== Act.Fall)!;
      const there = m.beasts.near(ALL, 20, tileOf(other, m.now), 0.5, m.now);
      expect(there?.does).toBe("flee");
    });
  });

  it("only sends who lives by the water to the water", () => {
    const wet = SPECIES.filter((s) => s.home === Home.Water);
    expect(wet.length).toBeGreaterThan(3);
    const m = new Meadow("amazonian").live(30);
    for (const h of m.herds()) expect(h.species.home).not.toBe(Home.Water);
  });
});
