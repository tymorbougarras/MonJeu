/**
 * Finds the battles in a war: where two countries' soldiers fall in numbers,
 * around one place, for a while. Told of every blow and of the land that
 * changes hands, it says when a battle has become a great one, and when it is
 * over. No drawing, no names, no clock but the game's.
 *
 * A war has no place, only its land has: the losses of a tick go to where the
 * two countries took land from each other lately. When the front has moved on,
 * the battle is over and the next one is another.
 */

export interface Battle {
  /** Small ids: who attacked first here, and whom. */
  attacker: number;
  defender: number;
  start: number;
  /** Last tick with a blow. */
  last: number;
  /** Middle of the fighting, in tiles. */
  x: number;
  y: number;
  /** Soldiers lost by each. */
  lostByAttacker: number;
  lostByDefender: number;
  /** Land taken by the attacker, less what was taken back, in cells. */
  gained: number;
  /** Warships gone down on each side: a battle at sea. */
  shipsOfAttacker: number;
  shipsOfDefender: number;
  sea: boolean;
  /** Tick it became a great battle, 0 while it is not one. */
  great: number;
  /** Losses against a great army of the time: how great a battle. */
  weight: number;
}

/** Tiles between two spots of one battle, on land and at sea. */
const REACH = 64;
const SEA_REACH = 130;
/** Quiet for so long, it is over. */
const QUIET = 150;
const SEA_QUIET = 450;
/** Land taken by the way lets the middle of a battle move this much. */
const DRIFT = 0.02;
/** A battle lasts: a country overrun in a breath is a walk. */
const LASTS = 100;
/** The weaker side's part of the dead: it takes two. */
const BOTH = 0.18;

/** The dead of a great battle, against a great army of the day. */
const GREAT = 1.5;
/** The player's own is great sooner, and also against their own army. */
const GREAT_MINE = 0.6;
/** …but an army of this part of a great one still counts as that much. */
const LEAST_ARMY = 0.4;
/** Warships gone down in a great battle at sea. */
const GREAT_SEA = 6;
const GREAT_SEA_MINE = 4;
/** Every great battle of the last while makes the next one rarer. */
const RECENT = 6000;
const RARER = 0.6;
/** Ticks between two that are not the player's. */
const APART = 450;

export interface BattleHooks {
  /** Troops of a country, at home and on the march. */
  armyOf(id: number): number;
  /** Average of the five largest armies. */
  greatArmy(): number;
  /** The player's small id, 0 when nobody plays. */
  me(): number;
  onGreat(battle: Battle): void;
  onOver(battle: Battle): void;
}

interface War {
  /** The two, smaller id first. */
  a: number;
  b: number;
  battles: Battle[];
}

const keyOf = (a: number, b: number) => (a < b ? a * 4096 + b : b * 4096 + a);

export class BattleWatch {
  private readonly wars = new Map<number, War>();
  /** When the last great battles began. */
  private readonly greats: number[] = [];

  constructor(
    private readonly mapW: number,
    private readonly hooks: BattleHooks,
  ) {}

  /** `to` took a cell of land from `from`. */
  took(tick: number, x: number, y: number, from: number, to: number): void {
    const war = this.wars.get(keyOf(from, to));
    // Land taken without a blow: a bomb, a gift, the militia of a dead land.
    if (war === undefined) return;
    const battle = this.near(war, x, y, false);
    if (battle === undefined) {
      war.battles.push(this.begin(tick, x, y, to, from, false));
      return;
    }
    battle.x += this.across(battle.x, x) * DRIFT;
    battle.y += (y - battle.y) * DRIFT;
    battle.last = tick;
    battle.gained += to === battle.attacker ? 1 : -1;
  }

  /** A blow of `attacker`: what it cost both, wherever they fight. */
  blow(
    tick: number,
    attacker: number,
    defender: number,
    lost: number,
    killed: number,
  ): void {
    const war = this.warOf(attacker, defender);
    const live = war.battles.filter((b) => !b.sea);
    let heat = 0;
    for (const b of live) heat += this.heatOf(b, tick);
    if (heat <= 0) return;
    for (const b of live) {
      const part = this.heatOf(b, tick) / heat;
      if (part <= 0) continue;
      const same = b.attacker === attacker;
      b.lostByAttacker += (same ? lost : killed) * part;
      b.lostByDefender += (same ? killed : lost) * part;
    }
  }

  /** `by` sank a warship of `owner`. */
  sank(tick: number, x: number, y: number, owner: number, by: number): void {
    const war = this.warOf(by, owner);
    let battle = this.near(war, x, y, true);
    if (battle === undefined) {
      battle = this.begin(tick, x, y, by, owner, true);
      war.battles.push(battle);
    }
    if (battle.attacker === owner) battle.shipsOfAttacker++;
    else battle.shipsOfDefender++;
    const n = battle.shipsOfAttacker + battle.shipsOfDefender;
    battle.x += this.across(battle.x, x) / n;
    battle.y += (y - battle.y) / n;
    battle.last = tick;
  }

  /** Once in a few ticks: which battles are great, which are over. */
  judge(tick: number): void {
    const { hooks } = this;
    const me = hooks.me();
    let great = -1;
    for (const [key, war] of this.wars) {
      for (let i = war.battles.length - 1; i >= 0; i--) {
        const b = war.battles[i];
        if (tick - b.last > (b.sea ? SEA_QUIET : QUIET)) {
          war.battles.splice(i, 1);
          hooks.onOver(b);
          continue;
        }
        if (great < 0) great = hooks.greatArmy();
        b.weight = this.weigh(b, great);
        if (b.great > 0 || b.last - b.start < LASTS) continue;
        const mine = b.attacker === me || b.defender === me;
        if (!this.isGreat(b, tick, mine, great)) continue;
        b.great = tick;
        this.greats.push(tick);
        hooks.onGreat(b);
      }
      if (war.battles.length === 0) this.wars.delete(key);
    }
  }

  /** A country is gone: its battles are over at once. */
  fell(id: number): void {
    for (const [key, war] of this.wars) {
      if (war.a !== id && war.b !== id) continue;
      this.wars.delete(key);
      for (const b of war.battles) this.hooks.onOver(b);
    }
  }

  /** The battles under way, for a save. */
  underWay(): Battle[] {
    return [...this.wars.values()].flatMap((w) => w.battles);
  }

  /** Those of a save. `greats`: when the great ones began, the past too. */
  resume(battles: readonly Battle[], greats: readonly number[]): void {
    for (const b of battles) {
      this.warOf(b.attacker, b.defender).battles.push({ ...b });
    }
    this.greats.push(...greats);
  }

  private warOf(p: number, q: number): War {
    const key = keyOf(p, q);
    let war = this.wars.get(key);
    if (war === undefined) {
      war = { a: Math.min(p, q), b: Math.max(p, q), battles: [] };
      this.wars.set(key, war);
    }
    return war;
  }

  private begin(
    tick: number,
    x: number,
    y: number,
    attacker: number,
    defender: number,
    sea: boolean,
  ): Battle {
    return {
      attacker,
      defender,
      start: tick,
      last: tick,
      x,
      y,
      lostByAttacker: 0,
      lostByDefender: 0,
      gained: 0,
      shipsOfAttacker: 0,
      shipsOfDefender: 0,
      sea,
      great: 0,
      weight: 0,
    };
  }

  private near(war: War, x: number, y: number, sea: boolean) {
    let best: Battle | undefined;
    let least = sea ? SEA_REACH : REACH;
    for (const b of war.battles) {
      if (b.sea !== sea) continue;
      const far = Math.hypot(this.across(b.x, x), y - b.y);
      if (far >= least) continue;
      least = far;
      best = b;
    }
    return best;
  }

  /** From one x to another, by the short way round the Earth. */
  private across(from: number, to: number): number {
    const d = to - from;
    if (d > this.mapW / 2) return d - this.mapW;
    return d < -this.mapW / 2 ? d + this.mapW : d;
  }

  /** How much of a war is fought here: all of it lately, less and less. */
  private heatOf(b: Battle, tick: number): number {
    return Math.max(0, 1 - (tick - b.last) / 60);
  }

  private weigh(b: Battle, great: number): number {
    if (b.sea) return (b.shipsOfAttacker + b.shipsOfDefender) / GREAT_SEA;
    return (b.lostByAttacker + b.lostByDefender) / Math.max(1, great);
  }

  private isGreat(b: Battle, tick: number, mine: boolean, great: number) {
    const recent = this.greats.filter((t) => tick - t < RECENT);
    if (!mine && recent.some((t) => tick - t < APART)) return false;
    const bar = 1 + recent.length * (mine ? RARER / 2 : RARER);
    if (b.sea) {
      const sunk = b.shipsOfAttacker + b.shipsOfDefender;
      const both = Math.min(b.shipsOfAttacker, b.shipsOfDefender) > 0;
      return both && sunk >= (mine ? GREAT_SEA_MINE : GREAT_SEA) * bar;
    }
    const fallen = b.lostByAttacker + b.lostByDefender;
    if (Math.min(b.lostByAttacker, b.lostByDefender) < fallen * BOTH) {
      return false;
    }
    if (!mine) return fallen >= great * GREAT * bar;
    const army = this.hooks.armyOf(this.hooks.me()) + fallen;
    const against = Math.min(great, Math.max(great * LEAST_ARMY, army));
    return fallen >= against * GREAT_MINE * bar;
  }
}
