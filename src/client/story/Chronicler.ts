import {
  type GameUpdates,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type UnitUpdate,
  type WonderUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type { EventBus, GameEvent } from "@sovnation/shared/EventBus";
import { greatArmy } from "../render/gl/effects/warHeat";
import type { GameView } from "../view/GameView";
import type { UnitView } from "../view/UnitView";
import { type Battle, BattleWatch } from "./BattleWatch";
import {
  type BattleMoment,
  type BombMoment,
  type Chronicle,
  type Counted,
  countedAs,
  type Country,
  type DisasterMoment,
  type Hero,
  type LandingMoment,
  type Moment,
  readChronicle,
  type SecretMoment,
  type ShipKind,
  type Way,
  writeChronicle,
} from "./Chronicle";
import { LandLog } from "./LandLog";
import { Gazetteer, type Place } from "./Places";
import { flagCode, shipName } from "./ShipNames";
import {
  BattleNamedEvent,
  BattleRememberedEvent,
  FamousShipLostEvent,
  ShipMarkEvent,
  ShipNamedEvent,
  WonderPaysEvent,
  WonderTakenEvent,
} from "./StoryEvents";

/** Ticks between two steps of the film. */
const STEP_EVERY = 50;
/** Ticks between two looks at the battles. */
const JUDGE_EVERY = 5;
/** Further than this from any city, a battle has no name. */
const NEAR_CITY = 90;
/** A save from before the wonders learns whose they are within this. */
const TOLD_TICKS = 12;
/** The warheads of one MIRV fall within this many ticks. */
const MIRV_FALLS = 400;
/** An unnamed battle worth remembering: against a great army. */
const NOTED = 0.4;

/** What a ship must have sunk to get a name; troop ships count for less. */
export const FAME = 4;
export const FAME_MINE = 3;
const TROOP_SHIP = 1 / 3;

/** Of each kind, this many are kept. */
const MOST: Record<Moment["k"], number> = {
  battle: 160,
  bomb: 500,
  city: 500,
  ship: 700,
  landing: 80,
  disaster: 60,
  secret: 60,
  wonder: 200,
  fall: 400,
  peace: 200,
  alliance: 200,
  betrayal: 300,
  win: 4,
  gap: 60,
};

const SHIP_KINDS: Partial<Record<string, ShipKind>> = {
  [UnitType.Warship]: "warship",
  [UnitType.AircraftCarrier]: "carrier",
  [UnitType.Submarine]: "submarine",
  [UnitType.TransportShip]: "transport",
};

const BOMB_KINDS: Partial<Record<string, BombMoment["kind"]>> = {
  [UnitType.AtomBomb]: "atom",
  [UnitType.HydrogenBomb]: "hydrogen",
  [UnitType.MIRVWarhead]: "mirv",
};

/** What the game tells a person that is worth a line of the paper. */
const DISASTER_NEWS: Partial<Record<string, DisasterMoment["what"]>> = {
  "events_display.harvest_ruined_drought": "drought",
  "events_display.harvest_ruined_flood": "flood",
  "events_display.harvest_ruined_forest_fire": "fire",
  "events_display.harvest_ruined_locusts": "locusts",
  "events_display.buildings_shaken": "quake",
  "events_display.buildings_flooded": "tsunami",
};
const SECRET_NEWS: Partial<Record<string, SecretMoment["what"]>> = {
  "events_display.cyberattack_on_you": "cyberattack",
  "events_display.embargo_on_you": "embargo",
  "events_display.embargo_on_you_oil": "embargo",
  "events_display.bounty_on_you": "bounty",
};
/** Told to whoever lost the land, and to whoever got it back. */
const RISING_LOST = "events_display.guerrilla_lost";
const RISING_WON = "events_display.guerrilla_won";
const LANDING_NEWS = "events_display.landing_incoming";
/** A beach is taken within these many ticks and tiles of what was told. */
const LANDS_WITHIN = 1800;
const BEACH = 24;
/** Tiles between a battle and the crossing that led there. */
const CROSSED = 60;
const AT_BRIDGE = 30;

/** Tiles: a battle whose stone is this close was fought around here. */
const AROUND = 45;
/** The most battles told of one place. */
const MOST_PAST = 3;

/** What the chronicle knows of a place (Chronicler.past). */
export interface PastOfPlace {
  /** The city or the sea it is closest to: atPlace (Places.ts) says it. */
  near: { place: Place; far: number };
  /** The named battles fought around it, the last one first. */
  battles: { battle: BattleMoment; place: Place; isOver: boolean }[];
  /** The first country that had it: null for nobody, or when not known. */
  first: number | null;
  /** How many times it went from a country to another, null if not known. */
  taken: number | null;
  /** Tick its owner took it, a few seconds late at most; null: not known. */
  since: number | null;
}

/** Ticks: a game shorter than a minute has no story yet. */
const LEAST_STORY = 600;

/**
 * Keeps the chronicle of the game being played: told of every tick after the
 * view has it, it reads what changed and writes down the great moments. It
 * draws nothing and slows nothing: a tick costs it a look at the tiles and
 * units that changed. It never looks at a clock, so that a game caught up with
 * or resumed gives the same chronicle.
 */
export class Chronicler {
  readonly chronicle: Chronicle;
  private readonly places: Gazetteer;
  private readonly battles: BattleWatch;
  private readonly heroes = new Map<number, Hero>();
  private readonly dead = new Map<number, [troops: number, ships: number]>();
  /** Who last took a country's land: ConquestEvent comes before its fall. */
  private readonly takenBy = new Map<number, number>();
  /** The moment of each named battle under way. */
  private readonly named = new Map<Battle, BattleMoment>();
  /** The landings told to whoever they are against, until a beach is taken. */
  private landings: Omit<LandingMoment, "k" | "place" | "far">[] = [];
  /** The battles whose soldiers crossed the water on foot. */
  private readonly ways = new WeakMap<Battle, Way>();
  private readonly kept = new Map<Moment["k"], number>();
  /** Whose each cell was that nobody has since this tick. */
  private readonly burnt = new Map<number, number>();
  private readonly tally = new Map<Counted, number>();
  /** Whose each city is. */
  private readonly cityOf = new Map<number, number>();
  private started = false;
  private readonly isResumed: boolean;
  private isLost = false;
  /** The last word on each wonder. */
  private readonly wonderNow = new Map<number, WonderUpdate>();
  /** Until this tick, a wonder that finds its owner is no news. */
  private wondersFrom = 0;
  private sawSpawn = false;

  constructor(
    private readonly game: GameView,
    private readonly bus: EventBus | null,
    saved: Uint8Array | null = null,
  ) {
    const [w, h] = [game.width(), game.height()];
    this.places = new Gazetteer(w, h);
    this.battles = new BattleWatch(w, {
      armyOf: (id) => this.armyOf(id),
      greatArmy: () => this.greatArmy(),
      me: () => this.me(),
      onGreat: (b) => this.nameBattle(b),
      onOver: (b) => this.endBattle(b),
    });
    const old = readChronicle(saved, w, h);
    this.chronicle = old ?? {
      since: 0,
      until: 0,
      moments: [],
      heroes: [],
      countries: [],
      open: [],
      dead: [],
      land: new LandLog(w, h),
    };
    this.isResumed = old !== null;
    if (old !== null) this.resume(old);
  }

  /** After each tick, once the view has it. No fault here stops the game. */
  tell(): void {
    if (this.isLost) return;
    try {
      this.update();
    } catch (e) {
      this.isLost = true;
      console.error("the chronicle of the game stops here", e);
    }
  }

  update(): void {
    const { game } = this;
    const tick = game.ticks();
    const updates = game.updatesSinceLastTick();
    if (updates === null) return;
    if (game.inSpawnPhase()) {
      this.sawSpawn = true;
      return;
    }
    const { land } = this.chronicle;
    this.burnt.clear();
    if (!this.started && !this.start(tick, updates)) return;
    this.chronicle.until = tick;
    this.blows(tick, updates);
    for (const tile of game.recentlyUpdatedTiles()) {
      const cell = land.cellAt(tile);
      if (cell < 0) continue;
      const to = game.ownerID(tile);
      const from = land.see(cell, to);
      if (from > 0 && to === 0) this.burnt.set(cell, from);
      if (from > 0 && to > 0) {
        this.battles.took(tick, game.x(tile), game.y(tile), from, to);
        if (this.landings.length > 0) this.beach(tick, tile, from, to);
      }
    }
    this.sunk(tick, updates);
    this.bombs(tick, updates);
    this.cities(tick, updates);
    this.wonders(tick, updates);
    this.news(tick, updates);
    this.crossings(updates);
    this.treaties(tick, updates);
    this.falls(tick, updates);
    if (tick % JUDGE_EVERY === 0) this.battles.judge(tick);
    if (tick % STEP_EVERY === 0) land.step(tick);
  }

  /** The chronicle as of now, for a save. */
  write(): Uint8Array {
    return writeChronicle(this.finished());
  }

  /** The same, for the film and the front page. */
  finished(): Chronicle {
    const c = this.chronicle;
    c.land.step(c.until);
    c.heroes = [...this.heroes.values()];
    c.dead = [...this.dead].map(([id, [men, ships]]) => [
      id,
      Math.round(men),
      ships,
    ]);
    c.open = this.battles.underWay();
    c.tally = [...this.tally];
    this.countries();
    return c;
  }

  /** Whether enough was seen for a film, or for a front page. */
  get isWorthTelling(): boolean {
    const { since, until, land } = this.chronicle;
    return (
      !this.isLost && until - since >= LEAST_STORY && land.steps.length > 1
    );
  }

  /**
   * The story of a tile, for the corner card. Cheap enough for each move of
   * the cursor: ten microseconds, but for the first call (LandLog.past).
   */
  past(x: number, y: number): PastOfPlace {
    const { game, chronicle } = this;
    const { land, moments } = chronicle;
    const tile = game.ref(x, y);
    const sea = game.isOcean(tile);
    const near = this.places.nearest(x, y, sea);
    const open = new Map([...this.named].map(([b, m]) => [m, b]));
    const battles: PastOfPlace["battles"] = [];
    for (let i = moments.length - 1; i >= 0; i--) {
      if (battles.length === MOST_PAST) break;
      const m = moments[i];
      if (m.k !== "battle" || m.named === null) continue;
      if (Math.hypot(m.x - x, m.y - y) > AROUND) continue;
      const b = open.get(m);
      battles.push({
        battle: b === undefined ? m : { ...m, ...this.countOf(b) },
        place: this.place(m)!,
        isOver: b === undefined,
      });
    }
    const said: PastOfPlace = {
      near,
      battles,
      first: null,
      taken: null,
      since: null,
    };
    // A game taken up without its chronicle: what came before is not known.
    const isWhole =
      chronicle.since <= game.config().numSpawnPhaseTurns() + TOLD_TICKS;
    if (game.isWater(tile) || this.isLost || !this.started) return said;
    const past = land.past(x, y);
    // The cell stands for a few tiles: near a border it may be the other's.
    if (past.owner !== game.ownerID(tile)) return said;
    const jumped = moments.some((m) => m.k === "gap" && m.end === past.since);
    if (isWhole) {
      said.first = past.first === 0 ? null : past.first;
      said.taken = past.taken;
    }
    if (past.owner > 0 && !jumped && (isWhole || past.since > chronicle.since))
      said.since = past.since;
    return said;
  }

  hero(unit: number): Hero | undefined {
    return this.heroes.get(unit);
  }

  /** Whose a wonder is and since when; undefined before the game says so. */
  wonder(number: number): Readonly<WonderUpdate> | undefined {
    return this.wonderNow.get(number);
  }

  /** How many wonders are this country's, paying or not. */
  wondersOf(id: number): number {
    let n = 0;
    for (const w of this.wonderNow.values()) if (w.owner === id) n++;
    return n;
  }

  /** The stones to stand on the map: the named battles that are over. */
  stones(): BattleMoment[] {
    const open = new Set(this.named.values());
    return this.chronicle.moments.filter(
      (m): m is BattleMoment =>
        m.k === "battle" && m.named !== null && !open.has(m),
    );
  }

  place(m: Pick<BattleMoment, "place" | "sea">): Place | undefined {
    return m.place === null ? undefined : this.places.find(m.place, m.sea);
  }

  // ── start and resume ────────────────────────────────────────────────────

  /**
   * The first tick says where things stand: nothing of it is news, but for a
   * game that goes on from the very tick its chronicle was saved at (true).
   */
  private start(tick: number, updates: GameUpdates): boolean {
    const c = this.chronicle;
    this.started = true;
    for (const city of this.game.units(UnitType.City)) {
      this.cityOf.set(city.id(), city.owner().smallID());
    }
    if (this.isResumed) {
      if (tick - c.until <= 2) return true;
      this.add({ k: "gap", t: c.until, end: tick });
    } else {
      c.since = tick;
      if (!this.sawSpawn) this.wondersFrom = tick + TOLD_TICKS;
    }
    for (const u of updates[GameUpdateType.Wonder] ?? []) {
      this.wonderNow.set(u.wonder, u);
    }
    c.land.seeAll((tile) => this.game.ownerID(tile));
    c.land.step(tick);
    c.until = tick;
    return false;
  }

  private resume(old: Chronicle): void {
    for (const h of old.heroes) this.heroes.set(h.unit, h);
    for (const [id, men, ships] of old.dead) this.dead.set(id, [men, ships]);
    for (const [what, n] of old.tally ?? []) {
      this.tally.set(what as Counted, n);
    }
    const greats: number[] = [];
    for (const m of old.moments) {
      this.kept.set(m.k, (this.kept.get(m.k) ?? 0) + 1);
      if (m.k === "battle" && m.named !== null) greats.push(m.named);
    }
    this.battles.resume(old.open, greats);
    for (const b of this.battles.underWay()) {
      if (b.great === 0) continue;
      const m = old.moments.find(
        (m): m is BattleMoment =>
          m.k === "battle" && m.named === b.great && m.attacker === b.attacker,
      );
      if (m !== undefined) this.named.set(b, m);
    }
  }

  // ── what is written down ────────────────────────────────────────────────

  private add(moment: Moment): void {
    const { moments } = this.chronicle;
    moments.push(moment);
    const n = (this.kept.get(moment.k) ?? 0) + 1;
    this.kept.set(moment.k, n);
    this.countOne(countedAs(moment));
    if (n > MOST[moment.k]) this.forgetOne(moment.k);
  }

  private countOne(what: Counted | null): void {
    if (what === null) return;
    this.tally.set(what, (this.tally.get(what) ?? 0) + 1);
  }

  /** The least of its kind makes room: the oldest, but for battles. */
  private forgetOne(kind: Moment["k"]): void {
    const { moments } = this.chronicle;
    let least = -1;
    let weight = Infinity;
    for (let i = 0; i < moments.length; i++) {
      const m = moments[i];
      if (m.k !== kind) continue;
      const w =
        m.k === "battle"
          ? (m.named === null ? 0 : 1000) + m.weight
          : m.k === "ship" && m.what !== "transport"
            ? 1
            : 0;
      if (w >= weight) continue;
      weight = w;
      least = i;
      if (kind !== "battle" && w === 0) break;
    }
    if (least < 0) return;
    moments.splice(least, 1);
    this.kept.set(kind, this.kept.get(kind)! - 1);
  }

  private blows(tick: number, updates: GameUpdates): void {
    for (const u of updates[GameUpdateType.Losses] ?? []) {
      this.battles.blow(tick, u.attacker, u.defender, u.lost, u.killed);
      this.toll(u.attacker)[0] += u.lost;
      this.toll(u.defender)[0] += u.killed;
    }
  }

  private toll(id: number): [troops: number, ships: number] {
    let toll = this.dead.get(id);
    if (toll === undefined) this.dead.set(id, (toll = [0, 0]));
    return toll;
  }

  private sunk(tick: number, updates: GameUpdates): void {
    const { game } = this;
    for (const u of updates[GameUpdateType.Kill] ?? []) {
      const prey = game.unit(u.unit);
      const what = prey && SHIP_KINDS[prey.type()];
      if (prey === undefined || what === undefined) continue;
      const of = prey.owner().smallID();
      if (of === u.by) continue;
      const [x, y] = [game.x(prey.tile()), game.y(prey.tile())];
      const hunter = u.with === null ? undefined : game.unit(u.with);
      this.toll(of)[1]++;
      this.add({
        k: "ship",
        t: tick,
        x,
        y,
        what,
        unit: u.unit,
        of,
        by: u.by,
        with: hunter && SHIP_KINDS[hunter.type()] ? u.with : null,
      });
      if (hunter !== undefined) {
        // Guns and torpedoes make a battle; a bomb on a port doesn't.
        if (what !== "transport") this.battles.sank(tick, x, y, of, u.by);
        this.mark(tick, hunter, what);
      }
      this.lost(tick, prey, u.by);
    }
  }

  /** One more on the board of the ship that fired. */
  private mark(tick: number, hunter: UnitView, prey: ShipKind): void {
    const what = SHIP_KINDS[hunter.type()];
    if (what === undefined || what === "transport") return;
    const of = hunter.owner().smallID();
    let hero = this.heroes.get(hunter.id());
    if (hero === undefined) {
      hero = {
        unit: hunter.id(),
        of,
        what,
        sunk: 0,
        transports: 0,
        name: null,
        namedAt: null,
        lost: null,
        lostTo: null,
      };
      this.heroes.set(hero.unit, hero);
    }
    if (prey === "transport") hero.transports++;
    else hero.sunk++;
    const mine = of === this.me();
    if (hero.name !== null) {
      this.say(new ShipMarkEvent(hero, hunter.tile(), mine));
      return;
    }
    const fame = hero.sunk + hero.transports * TROOP_SHIP;
    if (fame < (mine ? FAME_MINE : FAME) - 0.01) return;
    const taken = new Set([...this.heroes.values()].map((h) => h.name));
    hero.name = shipName(this.flagOf(of), hero.unit, taken);
    hero.namedAt = tick;
    this.say(new ShipNamedEvent(hero, hunter.tile(), mine));
  }

  /** A ship with a board of its own went down. */
  private lost(tick: number, ship: UnitView, by: number): void {
    const hero = this.heroes.get(ship.id());
    if (hero === undefined || hero.lost !== null) return;
    hero.lost = tick;
    hero.lostTo = by;
    if (hero.name === null) return;
    const me = this.me();
    this.say(
      new FamousShipLostEvent(hero, ship.tile(), hero.of === me, by === me),
    );
  }

  private bombs(tick: number, updates: GameUpdates): void {
    const { game } = this;
    const fallen: BombMoment[] = [];
    for (const d of game.frameData().events.deadUnits) {
      const kind = BOMB_KINDS[d.unitType];
      if (kind === undefined || !d.reachedTarget) continue;
      const [x, y] = [game.x(d.pos), game.y(d.pos)];
      if (kind === "mirv") {
        const same = this.mirvOf(d.ownerSmallID, tick);
        if (same !== undefined) {
          same.more ??= [];
          if (same.more.length < 120) same.more.push(x, y);
          same.warheads = (same.warheads ?? 1) + 1;
          this.hit(same, d.pos);
          continue;
        }
      }
      const bomb: BombMoment = {
        k: "bomb",
        t: tick,
        x,
        y,
        kind,
        by: d.ownerSmallID,
        on: [],
      };
      if (kind === "mirv") this.hit(bomb, d.pos);
      this.add(bomb);
      fallen.push(bomb);
    }
    if (fallen.length === 0) return;
    // One word to each country it hit.
    for (const u of updates[GameUpdateType.DisplayEvent] ?? []) {
      if (u.focusTile === undefined || u.playerID === null) continue;
      const [x, y] = [game.x(u.focusTile), game.y(u.focusTile)];
      for (const b of fallen) {
        if (b.by !== u.focusPlayerID || u.playerID === b.by) continue;
        if (Math.hypot(b.x - x, b.y - y) > 3) continue;
        if (!b.on.includes(u.playerID)) b.on.push(u.playerID);
      }
    }
  }

  /** The country under a warhead: its land is nobody's by now. */
  private hit(bomb: BombMoment, tile: number): void {
    const { game } = this;
    const owner = game.ownerID(tile);
    const under =
      owner > 0
        ? owner
        : (this.burnt.get(this.chronicle.land.cellNear(tile)) ?? 0);
    if (under > 0 && !bomb.on.includes(under)) bomb.on.push(under);
  }

  private mirvOf(by: number, tick: number): BombMoment | undefined {
    const { moments } = this.chronicle;
    for (let i = moments.length - 1; i >= 0; i--) {
      const m = moments[i];
      if (tick - m.t > MIRV_FALLS) return undefined;
      if (m.k === "bomb" && m.kind === "mirv" && m.by === by) return m;
    }
    return undefined;
  }

  private cities(tick: number, updates: GameUpdates): void {
    for (const u of (updates[GameUpdateType.Unit] ?? []) as UnitUpdate[]) {
      if (u.unitType !== UnitType.City) continue;
      const from = this.cityOf.get(u.id);
      if (!u.isActive) {
        this.cityOf.delete(u.id);
        continue;
      }
      this.cityOf.set(u.id, u.ownerID);
      if (from === undefined || from === u.ownerID) continue;
      this.add({
        k: "city",
        t: tick,
        x: this.game.x(u.pos),
        y: this.game.y(u.pos),
        size: Math.max(1, u.level),
        from,
        to: u.ownerID,
      });
    }
  }

  private wonders(tick: number, updates: GameUpdates): void {
    for (const u of updates[GameUpdateType.Wonder] ?? []) {
      const was = this.wonderNow.get(u.wonder);
      this.wonderNow.set(u.wonder, u);
      if (tick <= this.wondersFrom) continue;
      if (u.owner === u.before) {
        // The first word on it only says how things stand.
        if (u.held && was?.held === false) {
          this.say(new WonderPaysEvent(u.wonder, u.tile, u.owner));
        }
        continue;
      }
      this.add({
        k: "wonder",
        t: tick,
        wonder: u.wonder,
        from: u.before,
        to: u.owner,
      });
      this.say(new WonderTakenEvent(u.wonder, u.tile, u.before, u.owner));
    }
  }

  /** What people are told of a landing, a disaster or a plot against them:
   *  between nations it happens every minute, and nobody would read it. */
  private news(tick: number, updates: GameUpdates): void {
    this.landings = this.landings.filter((l) => tick - l.t < LANDS_WITHIN);
    for (const u of updates[GameUpdateType.DisplayEvent] ?? []) {
      const { message, playerID: on, focusPlayerID: by, focusTile } = u;
      if (on === null) continue;
      if (message === LANDING_NEWS) {
        if (by === undefined || focusTile === undefined) continue;
        if (!this.isPerson(on) && !this.isPerson(by)) continue;
        const [x, y] = [this.game.x(focusTile), this.game.y(focusTile)];
        this.landings.push({ t: tick, x, y, by, on });
        continue;
      }
      if (message === RISING_LOST && by !== undefined) {
        if (this.isPerson(on)) this.rising(tick, by, on);
        continue;
      }
      if (message === RISING_WON && by !== undefined) {
        // Both are told: once is enough.
        if (this.isPerson(on) && !this.isPerson(by)) this.rising(tick, on, by);
        continue;
      }
      const disaster = DISASTER_NEWS[message];
      const secret = SECRET_NEWS[message];
      if (disaster === undefined && secret === undefined) continue;
      if (!this.isPerson(on)) continue;
      const n = Math.floor(Number(u.params?.count));
      if (disaster !== undefined) {
        if (n >= 1) {
          this.add({ k: "disaster", t: tick, what: disaster, on, lost: n });
        }
      } else if (secret !== undefined) {
        const m: SecretMoment = { k: "secret", t: tick, what: secret, on };
        if (n >= 1) m.n = n;
        this.add(m);
      }
    }
  }

  private rising(tick: number, by: number, on: number): void {
    this.add({ k: "secret", t: tick, what: "guerrilla", on, by });
  }

  /** The first land of a landing: it has a beach. */
  private beach(tick: number, tile: number, from: number, to: number): void {
    const { game } = this;
    const i = this.landings.findIndex(
      (l) =>
        l.by === to &&
        l.on === from &&
        Math.hypot(l.x - game.x(tile), l.y - game.y(tile)) <= BEACH,
    );
    if (i < 0) return;
    const [{ x, y, by, on }] = this.landings.splice(i, 1);
    const { place, far } = this.places.nearest(x, y, false);
    const isKnown = far <= NEAR_CITY;
    this.add({
      k: "landing",
      t: tick,
      x,
      y,
      place: isKnown ? place.key : null,
      far: isKnown ? Math.round(far) : 0,
      by,
      on,
    });
  }

  /** Attacks that walk over the ice or a dry river, into which battle. */
  private crossings(updates: GameUpdates): void {
    const news = updates[GameUpdateType.IceCrossing] ?? [];
    if (news.length === 0) return;
    const { game } = this;
    const battles = this.battles.underWay();
    for (const { owner, from, to, open } of news) {
      if (!open) continue;
      const [x, y] = [game.x(to), game.y(to)];
      for (const b of battles) {
        if (b.attacker !== owner && b.defender !== owner) continue;
        if (Math.hypot(b.x - x, b.y - y) > CROSSED) continue;
        if (this.ways.has(b)) continue;
        const middle = game.ref(
          (game.x(from) + x) >> 1,
          (game.y(from) + y) >> 1,
        );
        this.ways.set(b, game.isDryRiver(middle) ? "river" : "ice");
      }
    }
  }

  /** Whether the two sides fight at the ends of a military bridge. */
  private isAtBridge(b: Battle): boolean {
    const { game } = this;
    const sides = [b.attacker, b.defender];
    return game.units(UnitType.MilitaryBridge).some((bridge) => {
      const far = bridge.targetTile();
      if (far === undefined || bridge.isUnderConstruction()) return false;
      return (
        sides.includes(bridge.owner().smallID()) &&
        [bridge.tile(), far].some(
          (end) =>
            Math.hypot(b.x - game.x(end), b.y - game.y(end)) <= AT_BRIDGE,
        )
      );
    });
  }

  private isPerson(id: number): boolean {
    const p = this.game.playerBySmallID(id);
    return p.isPlayer() && p.type() === PlayerType.Human;
  }

  private treaties(tick: number, updates: GameUpdates): void {
    const me = this.me();
    for (const u of updates[GameUpdateType.Peace] ?? []) {
      if (u.event !== "signed") continue;
      this.add({ k: "peace", t: tick, a: u.from, b: u.to });
    }
    for (const u of updates[GameUpdateType.AllianceRequestReply] ?? []) {
      const { requestorID: a, recipientID: b } = u.request;
      if (!u.accepted || (a !== me && b !== me)) continue;
      this.add({ k: "alliance", t: tick, a, b });
    }
    for (const u of updates[GameUpdateType.BrokeAlliance] ?? []) {
      this.add({ k: "betrayal", t: tick, a: u.traitorID, b: u.betrayedID });
    }
  }

  private falls(tick: number, updates: GameUpdates): void {
    const { game } = this;
    for (const u of updates[GameUpdateType.ConquestEvent] ?? []) {
      if (!game.hasPlayer(u.conquerorId) || !game.hasPlayer(u.conqueredId)) {
        continue;
      }
      this.takenBy.set(
        game.player(u.conqueredId).smallID(),
        game.player(u.conquerorId).smallID(),
      );
    }
    const { eliminations, victories } = game.frameData().events;
    for (const e of eliminations) {
      this.battles.fell(e.smallID);
      const p = game.playerBySmallID(e.smallID);
      // The tribes of the start are nobody's story.
      if (p.isPlayer() && p.type() === PlayerType.Bot) continue;
      this.add({
        k: "fall",
        t: tick,
        x: e.x,
        y: e.y,
        who: e.smallID,
        by: this.takenBy.get(e.smallID) ?? 0,
      });
    }
    for (const v of victories) this.add({ k: "win", t: tick, who: v.smallID });
  }

  // ── battles ─────────────────────────────────────────────────────────────

  private nameBattle(b: Battle): void {
    const m = this.momentOf(b);
    if (m === null) return;
    m.named = b.great;
    this.add(m);
    this.countOne("named");
    this.named.set(b, m);
    const place = this.place(m)!;
    this.say(new BattleNamedEvent(b, place, m.nth, this.isMine(b)));
  }

  private endBattle(b: Battle): void {
    const m = this.named.get(b);
    if (m === undefined) {
      if (b.weight < NOTED) return;
      const small = this.momentOf(b);
      if (small !== null) this.add(small);
      return;
    }
    this.named.delete(b);
    // The stone stands where the battle got its name.
    const { x, y } = m;
    Object.assign(m, this.countOf(b), { x, y });
    this.say(new BattleRememberedEvent(m, this.isMine(b)));
  }

  private countOf(b: Battle) {
    if (!b.sea && this.isAtBridge(b)) this.ways.set(b, "bridge");
    const way = this.ways.get(b);
    return {
      ...(way === undefined ? {} : { way }),
      end: b.last,
      x: Math.round(b.x),
      y: Math.round(b.y),
      lostByAttacker: Math.round(b.lostByAttacker),
      lostByDefender: Math.round(b.lostByDefender),
      shipsOfAttacker: b.shipsOfAttacker,
      shipsOfDefender: b.shipsOfDefender,
      gained: b.gained,
      weight: Math.round(b.weight * 1000) / 1000,
    };
  }

  /** Null when it was fought far from everything: no name, no story. */
  private momentOf(b: Battle): BattleMoment | null {
    const { place, far } = this.places.nearest(b.x, b.y, b.sea);
    if (!b.sea && far > NEAR_CITY) return null;
    let nth = 1;
    for (const m of this.chronicle.moments) {
      if (m.k !== "battle" || m.named === null) continue;
      if (m.place === place.key && m.sea === b.sea) nth++;
    }
    return {
      k: "battle",
      t: b.start,
      place: place.key,
      sea: b.sea,
      nth,
      attacker: b.attacker,
      defender: b.defender,
      named: null,
      ...this.countOf(b),
    };
  }

  private isMine(b: Battle): boolean {
    const me = this.me();
    return me > 0 && (b.attacker === me || b.defender === me);
  }

  // ── who is who ──────────────────────────────────────────────────────────

  /** The player's small id, 0 when nobody plays. */
  private me(): number {
    const me = this.game.myPlayer();
    return me !== null && me.isAlive() ? me.smallID() : 0;
  }

  private armyOf(id: number): number {
    const p = id > 0 ? this.game.playerBySmallID(id) : null;
    if (p === null || !p.isPlayer()) return 0;
    let army = p.troops();
    for (const a of p.outgoingAttacks()) army += a.troops;
    return army;
  }

  private greatArmy(): number {
    return greatArmy(
      this.game
        .playerViews()
        .filter((p) => p.isAlive())
        .map((p) => this.armyOf(p.smallID())),
    );
  }

  private flagOf(id: number): string | null {
    const p = this.game.playerBySmallID(id);
    if (!p.isPlayer()) return null;
    return flagCode(p.cosmetics.flag);
  }

  /** Everyone's name and colours, as they are now. */
  private countries(): void {
    const known = new Map(this.chronicle.countries.map((c) => [c.id, c]));
    for (const p of this.game.playerViews()) {
      const id = p.smallID();
      const country: Country = {
        id,
        name: p.static.name.slice(0, 100),
        flag: this.flagOf(id)?.slice(0, 40) ?? null,
        fill: p.territoryColor().toHex().slice(0, 7),
        edge: p.borderColor().toHex().slice(0, 7),
        human: p.type() === PlayerType.Human,
      };
      known.set(id, country);
    }
    this.chronicle.countries = [...known.values()].slice(0, 1000);
  }

  private say(event: GameEvent): void {
    if (!this.game.isCatchingUp()) this.bus?.emit(event);
  }
}
