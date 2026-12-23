/**
 * PowerLines — a station runs on steam, then on current: once it has stood for a
 * while, pylons walk from it straight across the land to the nearest town of
 * its country. Only to look at, like the roads.
 */

import { dice } from "./Dice";
import { picture, PX } from "./PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  type Claim,
  Held,
  type Rect,
  type Site,
  solid,
  Spare,
  State,
} from "./Plan";
import { type Ground, wireOf } from "./Roads";

/** The farthest town a line goes to, and the nearest one that needs it. */
const FAR = 48;
const NEAR = 9;
/** From one pylon to the next, pixels; it may stand a little aside. */
const STEP = 34;
const ASIDE = [0, 4, -4, 8, -8];
/** Seconds of the game a factory runs before it has one. */
const AFTER = 280;
const LATER = 300;
/** Seconds between two looks, and before a broken line is put up again. */
const LOOK = 4;
const MENDING = 25;
const LAYING = 0.25;
/** Bundles of the lines belong to no building. */
const NOBODY = -4;

interface Line {
  factory: Site;
  since: number;
  town: number;
  /** One bundle a pylon, with the cables to the one before. */
  pylons: Bundle[];
  due: number;
  seen: number;
}

export class PowerLines {
  private readonly lines = new Map<number, Line>();
  private towns: Site[] = [];
  private clock = 0;
  private first = true;

  constructor(
    private readonly on: Ground,
    private readonly long: number,
  ) {}

  tick(clock: number): void {
    this.clock = clock;
  }

  /** Every factory and every town there is. */
  update(factories: Site[], towns: Site[], now: number): void {
    this.towns = towns;
    const gone = new Set(this.lines.keys());
    for (const factory of factories) {
      gone.delete(factory.id);
      const line = this.lines.get(factory.id);
      if (line === undefined) {
        this.lines.set(factory.id, {
          factory,
          since: this.first ? 0 : this.clock,
          town: -1,
          pylons: [],
          due: 0,
          seen: -1,
        });
        continue;
      }
      if (line.factory.owner !== factory.owner) this.fell(line, now);
      line.factory = factory;
    }
    for (const id of gone) {
      this.fell(this.lines.get(id)!, now);
      this.lines.delete(id);
    }
    this.first = false;
  }

  /** Tracks were laid or taken up. */
  railsLaid(crossed: (c: Claim) => boolean, now: number): void {
    for (const { pylons } of this.lines.values()) {
      for (const b of pylons) {
        if (b.standing && b.claims.some(crossed)) this.on.clear(b, now);
      }
    }
  }

  /** Puts up what is missing in view (tiles). */
  work(
    view: { minX: number; minY: number; maxX: number; maxY: number },
    now: number,
  ): void {
    for (const line of this.lines.values()) {
      const { x, y, id } = line.factory;
      if (line.due > now) continue;
      if (x < view.minX - FAR || x > view.maxX + FAR) continue;
      if (y < view.minY - FAR || y > view.maxY + FAR) continue;
      line.due = now + LOOK * (0.7 + 0.6 * dice(id, 4));
      if (this.clock - line.since >= AFTER + LATER * dice(id, 5)) {
        this.tend(line, now);
      }
      line.seen = now;
    }
  }

  private tend(line: Line, now: number): void {
    const town = this.towns.find((t) => t.id === line.town);
    if (
      line.pylons.length > 0 &&
      (town === undefined ||
        town.owner !== line.factory.owner ||
        line.pylons.some((b) => !b.standing))
    ) {
      // One down, and all of it is dead.
      this.fell(line, now);
      line.due = now + MENDING;
      return;
    }
    if (line.pylons.length > 0) return;
    const next = this.nearest(line.factory);
    if (next === null) return;
    const pylons = this.plan(line.factory, next);
    if (pylons === null) {
      line.due = now + MENDING;
      return;
    }
    line.town = next.id;
    line.pylons = pylons;
    const fresh = line.seen >= 0 && now - line.seen < 3 * LOOK;
    pylons.forEach((b, i) => {
      this.on.put(b, fresh ? now + i * LAYING : this.long);
    });
  }

  private fell(line: Line, now: number): void {
    line.pylons.forEach((b, i) => {
      if (b.standing) this.on.clear(b, now + i * 0.12);
    });
    line.pylons = [];
    line.town = -1;
  }

  private nearest({ x, y, owner }: Site): Site | null {
    let best: Site | null = null;
    let least = FAR;
    for (const t of this.towns) {
      if (t.owner !== owner) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d >= least || d < NEAR) continue;
      least = d;
      best = t;
    }
    return best;
  }

  /** Its pylons, or null when it finds no footing on the way. */
  private plan(from: Site, to: Site): Bundle[] | null {
    const { land, claims } = this.on;
    const pylon = picture("pylon");
    const [w, d] = pylon.plot;
    const dx = (to.x - from.x) * PX;
    const dy = (to.y - from.y) * PX;
    const long = Math.hypot(dx, dy);
    const n = Math.floor((long - 60) / STEP);
    if (n < 2) return null;
    const out: Bundle[] = [];
    let last: { x: number; y: number } | null = null;
    let missed = 0;
    for (let i = 0; i <= n; i++) {
      const t = (30 + i * STEP) / long;
      const at = { x: from.x * PX + dx * t, y: from.y * PX + dy * t };
      const aside = ASIDE.find((off) => {
        const x = at.x - (dy / long) * off;
        const y = at.y + (dx / long) * off;
        const foot: Rect = { x: x - w / 2, y: y - d, w, h: d };
        return solid(land, foot, from.owner) && claims.free(foot);
      });
      if (aside === undefined) {
        // It may stride over a street or a river, not over a town.
        if (++missed > 2) return null;
        continue;
      }
      missed = 0;
      const x = Math.round(at.x - (dy / long) * aside);
      const y = Math.round(at.y + (dx / long) * aside);
      const style = land.styleAt(Math.floor(x / PX), Math.floor(y / PX));
      const b = bundleOf(NOBODY);
      b.things.push({
        picture: pylon,
        x,
        y,
        seed: from.id & 255,
        style,
        least: 3,
        spare: Spare.Late,
        afloat: 0,
        state: State.Well,
        born: 0,
        gone: 0,
      });
      const foot: Rect = { x: x - w / 2, y: y - d, w, h: d };
      b.claims.push({ ...foot, held: Held.Tree, bundle: b });
      if (last !== null) {
        const look = { style, seed: 0, least: 3.4 };
        for (const arm of [-4, 4]) {
          const up = pylon.rise - 3;
          b.spans.push(
            wireOf([last.x + arm, last.y - up], [x + arm, y - up], 3, look),
          );
        }
      }
      last = { x, y };
      out.push(b);
    }
    return out.length > 1 ? out : null;
  }
}
