import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import type { Tick } from "@sovnation/engine-api/game/GameTypes";
import {
  INFLUENCE_KINDS,
  InfluenceKind,
  InfluenceTick,
  InfluenceView,
  OwnInfluence,
  PlayerInfluence,
} from "@sovnation/engine-api/game/Influences";
import {
  INFLUENCE_AT_ONCE,
  INFLUENCE_REPEAT_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import {
  snapshotType,
  zFinite,
  zInt,
  zPlayerRef,
  zTile,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { LostLand, LostLandStateSchema } from "./LostLand";
import { standingLevy } from "./Mobilization";

/** Every one starts with its kind, then these: a save keeps the order. */
const COMMON = {
  id: zInt(),
  /** Small id of who ordered it. Never sent to anyone but them. */
  author: zPlayerRef(),
  /** Small id of the country it is on: a guerrilla is on the invader. */
  target: zPlayerRef(),
  since: zInt(),
  until: zInt(),
  /** Gold it cost its author so far. */
  paid: zFinite(),
};

const PaySchema = z.object({
  taker: zPlayerRef(),
  gold: zFinite(),
  /** Where it was won last, for the coins. */
  tile: zTile().nullable(),
});

const BountySchema = z.object({
  kind: z.literal("bounty"),
  ...COMMON,
  /** Its capital when gold was last put on its head: where it is shown. */
  tile: zTile(),
  /** Gold left on its head. */
  pot: zFinite(),
  /** What each tile taken from it pays. */
  perTile: zFinite(),
  /** Who put how much, fees off: what nobody claims goes back to them. */
  stakes: z.array(z.object({ author: zPlayerRef(), gold: zFinite() })),
  /** Tiles paid for: the same land never pays twice. */
  counted: z.array(zTile()),
  /** Earned but not handed over yet, then in all. */
  due: z.array(PaySchema),
  won: z.array(z.object({ taker: zPlayerRef(), gold: zFinite() })),
});

const EmbargoSchema = z.object({
  kind: z.literal("embargo"),
  ...COMMON,
  /** No oil: warships and planes stay home. */
  grounded: z.boolean(),
});

const CyberSchema = z.object({
  kind: z.literal("cyberattack"),
  ...COMMON,
  /** Where the dark comes from, and how far (tiles) its last building is. */
  from: zTile(),
  reach: zFinite(),
});

const MobilizationSchema = z.object({
  kind: z.literal("mobilization"),
  ...COMMON,
  tile: zTile(),
  /** Soldiers the towns send in all, then those sent so far. */
  levy: zFinite(),
  raised: zFinite(),
  /** Those alive when it ends, then those of them gone home so far. */
  back: zFinite(),
  home: zFinite(),
  /** The whole army when the last of them left the towns. */
  army: zFinite(),
});

const GuerrillaSchema = z.object({
  kind: z.literal("guerrilla"),
  ...COMMON,
  tile: zTile(),
  /** The land they rise on, square by square. */
  groups: z.array(
    z.object({
      tiles: z.array(zTile()),
      /** Ticks soldiers have been standing there; chased off past a limit. */
      hunted: zInt(),
      chased: z.boolean(),
    }),
  ),
  /** Tiles they rose on at first. */
  land: zInt(),
  progress: zInt(),
});

const MercenariesSchema = z.object({
  kind: z.literal("mercenaries"),
  ...COMMON,
  tile: zTile(),
  /** Small id of the grey army once it landed, else 0. */
  army: zPlayerRef(),
  soldiers: zFinite(),
  left: zFinite(),
  perSecond: zFinite(),
  /** Since when they have had nobody to fight (0: they do). */
  idle: zInt(),
});

const InfluenceSchema = z.discriminatedUnion("kind", [
  BountySchema,
  EmbargoSchema,
  CyberSchema,
  MobilizationSchema,
  GuerrillaSchema,
  MercenariesSchema,
]);

export type Influence =
  | Bounty
  | z.infer<typeof EmbargoSchema>
  | z.infer<typeof CyberSchema>
  | z.infer<typeof MobilizationSchema>
  | z.infer<typeof GuerrillaSchema>
  | z.infer<typeof MercenariesSchema>;
/** In play the tiles paid for are a set: every tile taken is looked up. */
export type Bounty = Omit<z.infer<typeof BountySchema>, "counted"> & {
  counted: Set<TileRef>;
};
export type InfluenceOf<K extends InfluenceKind> = Extract<
  Influence,
  { kind: K }
>;

/** Gold put on a head and not posted yet. */
const SealedSchema = z.object({
  author: zPlayerRef(),
  target: zPlayerRef(),
  gold: zFinite(),
  paid: zFinite(),
  at: zInt(),
});
export type SealedBounty = z.infer<typeof SealedSchema>;

/** One of the things done to a country lately, over or not. */
const BlowSchema = z.object({
  kind: z.enum(INFLUENCE_KINDS),
  author: zPlayerRef(),
  target: zPlayerRef(),
  tick: zInt(),
  /** Until when it holds one of the places on that country. */
  until: zInt(),
});
export type Blow = z.infer<typeof BlowSchema>;

const KIND_SPAN = 8;

/** How often a veil wears thin, and by how much: half of it in 40 s. */
const VEIL_TICKS = 10;
const VEIL_SHARE = 60;
const VEIL_LEAST = 1_000;

/** One key for a country (small id) and a kind. */
function slot(player: number, kind: InfluenceKind): number {
  return player * KIND_SPAN + INFLUENCE_KINDS.indexOf(kind);
}

/**
 * SovNation: every influence under way, who may not be touched by what for
 * now, and who ordered what lately. This only remembers and answers; what
 * each kind does is in its own file here, and Influence.ts runs them.
 *
 * It is the one place that knows who ordered what. What it shows of a
 * country (`shown`) never says so, except to a person about themselves.
 */
export class InfluenceBook {
  private influences: Influence[] = [];
  /** Bounties paid for, waiting to be posted. */
  sealed: SealedBounty[] = [];
  private nextID = 1;
  /** slot(author, kind) → ticks they ordered it, within the last minutes. */
  private uses = new Map<number, Tick[]>();
  /** slot(target, kind) → until when it is left alone by it. */
  private safe = new Map<number, Tick>();
  /** What was done to countries lately: it raises prices and takes places. */
  private blows: Blow[] = [];
  /** Person → gold spent here that the others' screens still show them. */
  private veils = new Map<number, number>();
  readonly lostLand: LostLand;

  /** The running ones by the country they are on, for the busy questions. */
  private byTarget = new Map<number, Influence[]>();
  /** What each country's screen shows, made again only when it changed. */
  private shownMemo = new Map<number, PlayerInfluence | null>();
  /** Whether the clients know what runs (they have to be told on a resume). */
  private told = true;

  constructor(map: GameMap) {
    this.lostLand = new LostLand(map);
  }

  newID(): number {
    return this.nextID++;
  }

  add(influence: Influence): void {
    this.influences.push(influence);
    this.reindex();
    this.changed(influence);
  }

  remove(influence: Influence): void {
    this.influences = this.influences.filter((i) => i !== influence);
    this.reindex();
    this.changed(influence);
  }

  /** Something shown of it is no longer the same. */
  changed(influence: Influence): void {
    this.shownMemo.delete(influence.target);
    this.shownMemo.delete(influence.author);
    if (influence.kind !== "bounty") return;
    for (const { author } of influence.stakes) this.shownMemo.delete(author);
  }

  running(): readonly Influence[] {
    return this.influences;
  }

  /** Those on the country of this small id. */
  on(target: number): readonly Influence[] {
    return this.byTarget.get(target) ?? NONE;
  }

  find<K extends InfluenceKind>(
    target: number,
    kind: K,
  ): InfluenceOf<K> | null {
    const on = this.byTarget.get(target);
    if (on === undefined) return null;
    return (on.find((i) => i.kind === kind) as InfluenceOf<K>) ?? null;
  }

  byID(id: number): Influence | null {
    return this.influences.find((i) => i.id === id) ?? null;
  }

  /** Whether nothing runs, waits or is remembered. */
  isEmpty(): boolean {
    return (
      this.influences.length === 0 &&
      this.sealed.length === 0 &&
      this.uses.size === 0 &&
      this.safe.size === 0 &&
      this.blows.length === 0 &&
      this.veils.size === 0 &&
      this.lostLand.isEmpty()
    );
  }

  // -------------------------------------------------- who may do what again

  noteUse(author: number, kind: InfluenceKind, tick: Tick): void {
    const key = slot(author, kind);
    this.uses.set(key, [...(this.uses.get(key) ?? []), tick]);
    this.shownMemo.delete(author);
  }

  /** What `author` ordered of late, of every kind. */
  usesOf(author: number): InfluenceTick[] {
    const out: InfluenceTick[] = [];
    if (this.uses.size === 0) return out;
    for (const kind of INFLUENCE_KINDS) {
      for (const tick of this.uses.get(slot(author, kind)) ?? []) {
        out.push({ kind, tick });
      }
    }
    return out;
  }

  noteBlow(blow: Blow): void {
    this.blows.push(blow);
  }

  /**
   * How many orders make the next one of `kind`, by `author` on `target`,
   * dearer: theirs of that kind, and anyone's on that country.
   */
  recentAgainst(
    author: number,
    target: number,
    kind: InfluenceKind,
    now: Tick,
  ): number {
    const since = now - INFLUENCE_REPEAT_TICKS;
    let recent = 0;
    for (const tick of this.uses.get(slot(author, kind)) ?? []) {
      if (tick > since) recent++;
    }
    for (const b of this.blows) {
      if (b.target !== target || b.tick <= since) continue;
      // Counted above already.
      if (b.author !== author || b.kind !== kind) recent++;
    }
    return recent;
  }

  /** Tick a place on `target` is free from; 0 when there is one now. */
  placeFrom(target: number, now: Tick): Tick {
    const taken: Tick[] = [];
    for (const b of this.blows) {
      if (b.target === target && b.until > now) taken.push(b.until);
    }
    if (taken.length < INFLUENCE_AT_ONCE) return 0;
    return taken.sort((a, b) => b - a)[INFLUENCE_AT_ONCE - 1];
  }

  leaveAlone(target: number, kind: InfluenceKind, until: Tick): void {
    this.safe.set(slot(target, kind), until);
    this.shownMemo.delete(target);
  }

  /** Tick until which `target` is safe from `kind`; 0 when it isn't. */
  safeUntil(target: number, kind: InfluenceKind): Tick {
    return this.safe.get(slot(target, kind)) ?? 0;
  }

  private safeties(target: number): InfluenceTick[] {
    const out: InfluenceTick[] = [];
    if (this.safe.size === 0) return out;
    for (const kind of INFLUENCE_KINDS) {
      const tick = this.safeUntil(target, kind);
      if (tick > 0) out.push({ kind, tick });
    }
    return out;
  }

  /** `gold` left the purse of `author`, or came back to it (negative). */
  veil(author: number, gold: number): void {
    if (gold === 0) return;
    this.veils.set(author, (this.veils.get(author) ?? 0) + gold);
    this.shownMemo.delete(author);
  }

  /** The veils wear thin: a share of each, and never less than a little. */
  private unveil(): void {
    for (const [author, gold] of this.veils) {
      const size = Math.abs(gold);
      const left = size - Math.max(VEIL_LEAST, Math.ceil(size / VEIL_SHARE));
      if (left <= 0) this.veils.delete(author);
      else this.veils.set(author, gold < 0 ? -left : left);
      this.shownMemo.delete(author);
    }
  }

  /** Forgets what is over. */
  tidy(now: Tick): void {
    this.lostLand.forget(now);
    if (this.veils.size > 0 && now % VEIL_TICKS === 0) this.unveil();
    for (const [key, until] of this.safe) {
      if (until > now) continue;
      this.safe.delete(key);
      this.shownMemo.delete(Math.floor(key / KIND_SPAN));
    }
    if (this.blows.length > 0) {
      const since = now - INFLUENCE_REPEAT_TICKS;
      const over = (b: Blow) => b.until <= now && b.tick <= since;
      if (this.blows.some(over)) {
        this.blows = this.blows.filter((b) => !over(b));
      }
    }
    for (const [key, ticks] of this.uses) {
      if (now - ticks[0] < INFLUENCE_REPEAT_TICKS) continue;
      const kept = ticks.filter((t) => now - t < INFLUENCE_REPEAT_TICKS);
      if (kept.length === 0) this.uses.delete(key);
      else this.uses.set(key, kept);
      this.shownMemo.delete(Math.floor(key / KIND_SPAN));
    }
  }

  // ---------------------------------------------------------------- shown

  /**
   * What the screens show of a country; the same object until something
   * changed, and null when there is nothing. `person`: it is one, so what
   * they ordered themselves is there too, for their own screen.
   */
  shown(player: number, person: boolean): PlayerInfluence | null {
    let view = this.shownMemo.get(player);
    if (view === undefined) {
      view = this.look(player, person);
      this.shownMemo.set(player, view);
    }
    return view;
  }

  private look(player: number, person: boolean): PlayerInfluence | null {
    const on = this.on(player).map(influenceView);
    const safe = this.safeties(player);
    const own = person ? this.ownOf(player) : [];
    const uses = person ? this.usesOf(player) : [];
    const veil = person ? (this.veils.get(player) ?? 0) : 0;
    const nothing =
      on.length + safe.length + own.length + uses.length === 0 && veil === 0;
    return nothing ? null : { on, safe, own, uses, veil };
  }

  private ownOf(author: number): OwnInfluence[] {
    const own: OwnInfluence[] = [];
    for (const i of this.influences) {
      const paid = i.kind === "bounty" ? stakeOf(i, author) : i.paid;
      if (i.kind === "bounty" ? paid === 0 : i.author !== author) continue;
      own.push({
        id: i.id,
        kind: i.kind,
        target: i.target,
        until: i.until,
        paid,
        perSecond: i.kind === "mercenaries" ? i.perSecond : 0,
      });
    }
    return own;
  }

  // -------------------------------------------------------------- resuming

  /** True once after a game was restored: the clients know nothing of it. */
  takeUntold(): boolean {
    const untold = !this.told;
    this.told = true;
    return untold;
  }

  private reindex(): void {
    this.byTarget.clear();
    for (const i of this.influences) {
      const on = this.byTarget.get(i.target);
      if (on === undefined) this.byTarget.set(i.target, [i]);
      else on.push(i);
    }
  }

  snapshot(): InfluenceBookState {
    return {
      nextID: this.nextID,
      influences: this.influences.map((i) =>
        i.kind === "bounty"
          ? { ...i, counted: [...i.counted] }
          : structuredCopy(i),
      ),
      sealed: this.sealed.map((s) => ({ ...s })),
      uses: [...this.uses].map(([key, ticks]) => ({ key, ticks: [...ticks] })),
      safe: [...this.safe].map(([key, until]) => ({ key, until })),
      blows: this.blows.map((b) => ({ ...b })),
      veils: [...this.veils].map(([author, gold]) => ({ author, gold })),
      lostLand: this.lostLand.snapshot(),
    };
  }

  restoreSnapshot(s: InfluenceBookState): void {
    this.nextID = s.nextID;
    this.influences = s.influences.map((i) =>
      i.kind === "bounty" ? { ...i, counted: new Set(i.counted) } : i,
    );
    this.sealed = s.sealed;
    this.uses = new Map(s.uses.map(({ key, ticks }) => [key, ticks]));
    this.safe = new Map(s.safe.map(({ key, until }) => [key, until]));
    this.blows = s.blows;
    this.veils = new Map(s.veils.map(({ author, gold }) => [author, gold]));
    this.lostLand.restoreSnapshot(s.lostLand);
    this.shownMemo.clear();
    this.reindex();
    this.told = false;
  }
}

const NONE: readonly Influence[] = [];

/** What `author` put on that head, in all. */
function stakeOf(bounty: Bounty, author: number): number {
  let gold = 0;
  for (const stake of bounty.stakes) {
    if (stake.author === author) gold += stake.gold;
  }
  return gold;
}

/** An influence as everybody sees it: never who ordered it. */
export function influenceView(i: Influence): InfluenceView {
  const view: InfluenceView = {
    id: i.id,
    kind: i.kind,
    since: i.since,
    until: i.until,
    tile: null,
    other: 0,
    progress: 1000,
    troops: 0,
    pot: 0,
  };
  switch (i.kind) {
    case "bounty":
      view.tile = i.tile;
      view.pot = i.pot;
      break;
    case "embargo":
      view.progress = i.grounded ? 1000 : 0;
      break;
    case "cyberattack":
      view.tile = i.from;
      break;
    case "mobilization":
      view.tile = i.tile;
      view.troops = standingLevy(i);
      break;
    case "guerrilla":
      view.tile = i.tile;
      view.other = i.author;
      view.progress = i.progress;
      break;
    case "mercenaries":
      view.tile = i.tile;
      view.other = i.army;
      view.troops = i.left;
      view.progress = Math.round((1000 * i.left) / Math.max(1, i.soldiers));
      break;
  }
  return view;
}

/** Plain records of numbers, lists and flags: what every kind but one is. */
function structuredCopy<T>(value: T): T {
  if (Array.isArray(value)) return value.map(structuredCopy) as T;
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, structuredCopy(v)]),
  ) as T;
}

const InfluenceBookStateSchema = z.object({
  nextID: zInt(),
  influences: z.array(InfluenceSchema),
  sealed: z.array(SealedSchema),
  uses: z.array(z.object({ key: zInt(), ticks: z.array(zInt()) })),
  safe: z.array(z.object({ key: zInt(), until: zInt() })),
  blows: z.array(BlowSchema),
  veils: z.array(z.object({ author: zPlayerRef(), gold: zFinite() })),
  lostLand: LostLandStateSchema,
});
export type InfluenceBookState = z.infer<typeof InfluenceBookStateSchema>;

export const InfluenceBookSnapshot = snapshotType({
  name: "InfluenceBook",
  version: 3,
  migrations: {
    // Before the veils: every purse was shown as it is.
    1: (state) => ({ ...(state as object), veils: [] }),
    // Before the two places: what was done to a country was forgotten.
    2: (state) => ({ ...(state as object), blows: [] }),
  },
  schema: InfluenceBookStateSchema,
});
