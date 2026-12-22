import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  AllPlayers,
  type GameUpdates,
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  WORLD_EVENTS,
  WorldEventKind,
  WorldEventPhase,
} from "@sovnation/engine-lib/game/WorldEvents";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { preloadCue } from "../sound/CuePlayer";
import type { Ear } from "../sound/Ear";
import { PlaySoundEffectEvent, SoundEffect } from "../sound/Sounds";
import { SendDeleteUnitIntentEvent } from "../Transport";
import { GameView, PlayerView, UnitView } from "../view";

/** What is heard when I build one: each place and each unit has its own. */
const BUILT: Partial<Record<UnitType, SoundEffect>> = {
  [UnitType.City]: "build/city",
  [UnitType.Farm]: "build/farm",
  [UnitType.Port]: "build/port",
  [UnitType.Factory]: "build/factory",
  [UnitType.Airport]: "build/airport",
  [UnitType.DefensePost]: "build/post",
  [UnitType.SAMLauncher]: "build/sam",
  [UnitType.MissileSilo]: "build/silo",
  [UnitType.CoastalBattery]: "build/battery",
  [UnitType.OilWell]: "build/oil",
  [UnitType.GasField]: "build/gas",
  [UnitType.GoldMine]: "build/gold",
  [UnitType.GrainFields]: "build/grain",
  [UnitType.UraniumMine]: "build/uranium",
  [UnitType.Plantation]: "build/plantation",
  [UnitType.Fishery]: "build/fishery",
  [UnitType.RareEarthMine]: "build/rare-earth",
  [UnitType.LumberCamp]: "build/lumber",
  [UnitType.Warship]: "build/warship",
  [UnitType.AircraftCarrier]: "build/carrier",
  [UnitType.Submarine]: "build/submarine",
  [UnitType.Bomber]: "build/bomber",
  [UnitType.TransportShip]: "order/boat",
  [UnitType.TransportPlane]: "order/plane",
};

/** How each ship ends. */
const LOST: Partial<Record<UnitType, SoundEffect>> = {
  [UnitType.Warship]: "war/warship-lost",
  [UnitType.Submarine]: "war/sub-lost",
  [UnitType.AircraftCarrier]: "war/carrier-lost",
};

const SHIPS: ReadonlySet<UnitType> = new Set([
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
]);

const PLACES: ReadonlySet<UnitType> = new Set(
  (Object.keys(BUILT) as UnitType[]).filter(
    (t) =>
      !SHIPS.has(t) &&
      t !== UnitType.Bomber &&
      t !== UnitType.TransportShip &&
      t !== UnitType.TransportPlane,
  ),
);

/**
 * A bomb: its launch, its omen and how long that lasts, its blow. `far` is
 * what is left of it for someone looking elsewhere: a hydrogen bomb is heard
 * from the other side of the Earth.
 *
 * The omens last as long as the shadows the effects draw on the target
 * (ANNOUNCED in render/gl/effects/EffectsDirector.ts), and the blows follow
 * their scenes to the tenth of a second (cues_war.py). So do the losses at
 * sea and in the air, the landings and the drops.
 */
interface Bomb {
  launch: SoundEffect;
  omen: SoundEffect;
  omenS: number;
  hit: SoundEffect;
  far: number;
}

const BOMBS: Partial<Record<UnitType, Bomb>> = {
  [UnitType.AtomBomb]: {
    launch: "war/atom-launch",
    omen: "war/omen-atom",
    omenS: 2.6,
    hit: "war/atom-hit",
    far: 0.3,
  },
  [UnitType.HydrogenBomb]: {
    launch: "war/hydrogen-launch",
    omen: "war/omen-hydrogen",
    omenS: 4.2,
    hit: "war/hydrogen-hit",
    far: 0.5,
  },
  [UnitType.MIRV]: {
    launch: "war/mirv-launch",
    omen: "war/omen-mirv",
    omenS: 5,
    hit: "war/mirv-opens",
    far: 0.7,
  },
  [UnitType.CruiseMissile]: {
    launch: "war/sea-launch",
    omen: "war/omen-strike",
    omenS: 1.2,
    hit: "war/strike-hit",
    far: 0,
  },
};

const TICKS_A_SECOND = 10;

/** A building or a ship is new for this long. */
const NEW_TICKS = 25;

/** The raid is over after this many ticks without a warhead; fewer warheads
 *  than this was no raid. The effects end it by the same rule. */
const RAID_OVER_TICKS = 6;
const RAID_LEAST = 10;

/** Its lance of light touches the ground this much earlier than in the file. */
const LANCE_FROM = 0.09;

/** Planes that drop their men this close to each other, in ticks and tiles,
 *  are one drop (they share their ripples, effects/airborne.ts): one whole sky
 *  of canopies is heard, the others only open theirs. */
const DROP_TICKS = 50;
const DROP_WIDE = 46;

/** A fighter fires at what it hunts from this near, one tick in four, as the
 *  effects draw it. */
const DOGFIGHT = 16;
const BURST_EVERY = 4;

/** Ticks before the same thing is worth hearing again. */
const EVERY = {
  warhead: 2,
  alarm: 10,
  ruin: 6,
  hands: 8,
  upgrade: 3,
  done: 4,
  shellHit: 3,
  burst: 5,
  station: 10,
  hull: 30,
  bonus: 20,
  salvo: 3,
  embargo: 300,
} as const;

/** Within this many tiles of where it was going, it had arrived. */
const ARRIVED = 4;

/** A shell leaving from this near a coastal battery is the battery's, a
 *  fighter from this near a carrier has left its deck. */
const MUZZLE = 3;

const INBOUND: Partial<Record<MessageType, SoundEffect>> = {
  [MessageType.NUKE_INBOUND]: "alert/nuclear-atom",
  [MessageType.HYDROGEN_BOMB_INBOUND]: "alert/nuclear-hydrogen",
  [MessageType.MIRV_INBOUND]: "alert/nuclear-mirv",
  [MessageType.NAVAL_INVASION_INBOUND]: "alert/landing",
};

/** News of the engine that has a sound of its own, by its key. */
const NEWS: Readonly<Record<string, SoundEffect>> = {
  port_blockaded: "alert/blockade",
  enemy_carrier_near: "alert/carrier-near",
  bombers_incoming: "alert/air-raid",
  salvo_incoming: "alert/salvo",
  assault_incoming: "alert/airborne",
  landing_incoming: "alert/landing",
  bridgehead_lost: "alert/bad-news",
  carrier_out_of_service: "alert/bad-news",
  trade_ship_captured: "alert/bad-news",
  cargo_plane_captured: "alert/bad-news",
  landing_repelled: "alert/bad-news",
  landing_guns_lost: "alert/bad-news",
  salvo_sunk: "alert/bad-news",
  idle_prey: "alert/bad-news",
  feared_conqueror: "state/great-power",
  bridgehead_opened: "alert/notice",
  carrier_back_in_service: "alert/notice",
  blockade_holds: "alert/notice",
  landing_guns_silenced: "alert/notice",
  alliance_renewed: "state/alliance-signed",
};

const WORLD: Record<WorldEventKind, SoundEffect> = {
  [WorldEventKind.Pirates]: "world/pirates",
  [WorldEventKind.SeaStorm]: "world/sea-storm",
  [WorldEventKind.Hurricane]: "world/hurricane",
  [WorldEventKind.Heatwave]: "world/heatwave",
  [WorldEventKind.Drought]: "world/drought",
  [WorldEventKind.Flood]: "world/flood",
  [WorldEventKind.GreatCold]: "world/great-cold",
  [WorldEventKind.Earthquake]: "world/earthquake",
  [WorldEventKind.Volcano]: "world/volcano",
  [WorldEventKind.ForestFire]: "world/forest-fire",
  [WorldEventKind.ResourceBoom]: "world/boom",
  [WorldEventKind.MarketCrash]: "world/crash",
  [WorldEventKind.Epidemic]: "world/epidemic",
  [WorldEventKind.PortStrike]: "world/strike",
  [WorldEventKind.Tsunami]: "world/tsunami",
  [WorldEventKind.Sandstorm]: "world/sandstorm",
  [WorldEventKind.SeaIce]: "world/sea-ice",
  [WorldEventKind.Coup]: "world/coup",
  [WorldEventKind.NewDeposit]: "world/deposit",
  [WorldEventKind.Locusts]: "world/locusts",
};
/** A storm on the other side of the Earth is news, not weather. */
const WORLD_FAR = 0.3;

/** Places among the countries worth a fanfare the first time, and how often
 *  mine is looked at, in ticks. */
const RANKS = [10, 5, 3, 1];
const RANK_EVERY = 20;
/** Everyone starts level: no rank means anything before this. */
const RANK_FROM_S = 90;

/** The fireworks of a victory, in ticks (SHOW_TICKS in EffectsDirector), and
 *  the ticks between two that are heard. */
const SHOW_TICKS = 150;
const ROCKET_EVERY = 9;

/** What was last known of a unit, to hear it change. */
interface Known {
  type: UnitType;
  owner: number;
  level: number;
  up: boolean;
  health: number;
  station: boolean;
  building: boolean;
}

/**
 * The field: what the units and the news of a tick sound like, and where from
 * (sound/Ear.ts). What the player orders is in OrderSoundController, what
 * lasts in AmbienceController and FrontSoundController.
 */
export class SoundEffectController implements Controller {
  private readonly known = new Map<number, Known>();
  /** Bombs in the air whose omen hasn't been heard. */
  private readonly coming = new Set<number>();
  /** What I have just had pulled down: no ruin, only rubble. */
  private readonly sold = new Set<number>();
  private readonly last = new Map<keyof typeof EVERY, number>();
  /** Troops at sea or in the air on their way to somebody else's land. */
  private readonly assaults = new Set<number>();
  private drops: { tick: number; tile: TileRef }[] = [];
  private raid: { n: number; tick: number; tile: TileRef } | null = null;
  private me: PlayerView | null = null;
  /** What was there when this began (a saved game) isn't news. */
  private primed = false;
  private spawning = false;
  /** Best rank already celebrated. */
  private rank = Infinity;
  private show = 0;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly ear: Ear,
  ) {}

  init(): void {
    this.eventBus.on(SendDeleteUnitIntentEvent, this.onDelete);
  }

  dispose(): void {
    this.eventBus.off(SendDeleteUnitIntentEvent, this.onDelete);
  }

  private onDelete = (e: SendDeleteUnitIntentEvent): void => {
    this.sold.add(e.unitId);
  };

  tick(): void {
    const updates = this.game.updatesSinceLastTick();
    if (!updates) return;
    this.me = this.game.myPlayer();
    for (const u of updates[GameUpdateType.Unit] ?? []) {
      const unit = this.game.unit(u.id);
      if (unit !== undefined) this.handleUnit(unit);
    }
    this.omens();
    this.endOfRaid();
    this.news(updates);
    this.climb();
    this.fireworks(updates);
    this.primed = true;
    this.spawning = this.game.inSpawnPhase();
  }

  /** A country that enters the first ten, five, three, or leads. */
  private climb(): void {
    const me = this.me;
    if (me === null || !me.isAlive()) return;
    if (this.game.ticks() % RANK_EVERY !== 0) return;
    if (this.game.elapsedGameSeconds() < RANK_FROM_S) return;
    const land = me.numTilesOwned();
    let rank = 1;
    for (const p of this.game.playerViews()) {
      if (p !== me && p.numTilesOwned() > land) rank++;
    }
    const step = Math.min(...RANKS.filter((r) => rank <= r));
    // Where the game (or a save) starts is no feat.
    if (this.rank === Infinity) this.rank = Math.min(step, 100);
    if (step >= this.rank) return;
    this.rank = step;
    this.emit("state/great-power");
  }

  private fireworks(updates: GameUpdates): void {
    if ((updates[GameUpdateType.Win] ?? []).length > 0) this.show = SHOW_TICKS;
    if (this.show === 0) return;
    this.show--;
    if (this.show % ROCKET_EVERY !== 0) return;
    this.emit("world/fireworks", {
      gain: 0.35 + 0.4 * Math.random(),
      pan: Math.random() * 1.2 - 0.6,
    });
  }

  // ---------------------------------------------------------------- units

  private handleUnit(unit: UnitView): void {
    const id = unit.id();
    const type = unit.type();
    const was = this.known.get(id);
    if (!unit.isActive()) {
      this.known.delete(id);
      this.coming.delete(id);
      this.onGone(unit);
      this.sold.delete(id);
      this.assaults.delete(id);
      return;
    }
    if (type === UnitType.TransportShip) this.noteAssault(unit);
    else if (type === UnitType.FighterJet) this.dogfight(unit);
    if (was === undefined && unit.createdAt() === this.game.ticks()) {
      this.onCreated(unit);
    }
    if (!PLACES.has(type) && !SHIPS.has(type) && type !== UnitType.Bomber) {
      return;
    }
    const now: Known = {
      type,
      owner: unit.owner().smallID(),
      level: unit.level(),
      up: unit.targetable(),
      health: unit.hasHealth() ? unit.health() : 0,
      station: unit.hasTrainStation(),
      building: unit.isUnderConstruction(),
    };
    this.known.set(id, now);
    if (was !== undefined) this.onChanged(unit, was, now);
  }

  /** Whose beach it is has to be known before it is taken. */
  private noteAssault(unit: UnitView): void {
    const to = unit.targetTile();
    if (to === undefined || this.assaults.has(unit.id())) return;
    const there = this.game.owner(to);
    if (there.isPlayer() && there !== unit.owner()) {
      this.assaults.add(unit.id());
    }
  }

  private dogfight(unit: UnitView): void {
    if ((this.game.ticks() + unit.id()) % BURST_EVERY !== 0) return;
    const id = unit.targetUnitId();
    const prey = id === undefined ? undefined : this.game.unit(id);
    if (prey === undefined || !prey.isActive()) return;
    const tile = unit.tile();
    if (
      this.game.euclideanDistSquared(tile, prey.tile()) > DOGFIGHT ** 2 ||
      this.ear.at(tile) === null ||
      !this.due("burst")
    ) {
      return;
    }
    this.heard("war/gun-burst", tile);
  }

  private isMine(unit: UnitView): boolean {
    return this.me !== null && unit.owner() === this.me;
  }

  private onCreated(unit: UnitView): void {
    const type = unit.type();
    const mine = this.isMine(unit);
    const bomb = BOMBS[type];
    if (bomb !== undefined) {
      this.coming.add(unit.id());
      // A bomber's load appears right over what it falls on.
      if (unit.targetTile() === unit.tile()) {
        this.heard("war/bomb-stick", unit.tile(), mine ? 0.5 : 0);
        return;
      }
      this.heard(bomb.launch, unit.tile(), mine ? 0.9 : bomb.far);
      // These have to be ready to the tenth of a second.
      preloadCue(bomb.omen);
      preloadCue(bomb.hit);
      if (type === UnitType.MIRV) {
        preloadCue("war/mirv-lance");
        preloadCue("war/mirv-end");
      }
      return;
    }
    switch (type) {
      case UnitType.SAMMissile:
        this.heard("war/sam-launch", unit.tile(), mine ? 0.4 : 0);
        return;
      case UnitType.Shell:
        this.heard(
          this.leaves(unit, UnitType.CoastalBattery)
            ? "war/battery-shell"
            : "war/shell",
          unit.tile(),
          mine ? 0.15 : 0,
        );
        return;
      case UnitType.FighterJet:
        this.heard(
          this.leaves(unit, UnitType.AircraftCarrier)
            ? "war/catapult"
            : "war/jet-off",
          unit.tile(),
        );
        return;
    }
    const built = BUILT[type];
    if (built !== undefined && mine) this.heard(built, unit.tile(), 0.7);
  }

  /** Whether what has just appeared comes out of a `type`. */
  private leaves(unit: UnitView, type: UnitType): boolean {
    return this.game.nearbyUnits(unit.tile(), MUZZLE, type).length > 0;
  }

  private onChanged(unit: UnitView, was: Known, now: Known): void {
    const mine = this.isMine(unit);
    const tile = unit.tile();
    if (was.owner !== now.owner && PLACES.has(now.type)) {
      if (mine && this.due("hands")) this.heard("build/captured", tile, 0.6);
      else if (was.owner === this.me?.smallID() && this.due("hands")) {
        this.heard("build/lost", tile, 0.6);
      }
      return;
    }
    // What a new one does first is part of being built.
    if (this.game.ticks() - unit.createdAt() < NEW_TICKS) return;
    if (was.up !== now.up) {
      if (now.type === UnitType.Submarine) {
        this.heard(now.up ? "war/surface" : "war/dive", tile);
      } else if (now.type === UnitType.Bomber && now.up) {
        this.heard("war/bomber-off", tile, mine ? 0.5 : 0);
      }
    }
    if (!mine) return;
    if (was.building && !now.building && this.due("done")) {
      this.heard("build/done", tile, 0.4);
    }
    if (now.level > was.level && this.due("upgrade")) {
      this.heard("build/upgrade", tile, 0.7);
    }
    if (now.station && !was.station && this.due("station")) {
      this.heard("build/station", tile, 0.6);
    }
    if (SHIPS.has(now.type) && now.health < was.health && this.due("hull")) {
      this.heard("war/ship-hit", tile, 0.3);
    }
  }

  private onGone(unit: UnitView): void {
    const type = unit.type();
    const tile = unit.tile();
    const mine = this.isMine(unit);
    if (type === UnitType.MIRVWarhead) {
      if (unit.reachedTarget()) this.warhead(tile);
      else if (this.due("salvo")) this.heard("war/intercept", tile);
      return;
    }
    const bomb = BOMBS[type];
    if (bomb !== undefined) {
      // A MIRV doesn't land: it opens.
      if (unit.reachedTarget() || type === UnitType.MIRV) {
        const onMe = this.me !== null && this.game.owner(tile) === this.me;
        this.heard(bomb.hit, tile, mine || onMe ? 0.9 : bomb.far);
      } else this.heard("war/intercept", tile, mine ? 0.5 : 0.2);
      return;
    }
    if (this.sold.has(unit.id())) {
      this.heard("build/sell", tile, 0.7);
      return;
    }
    if (PLACES.has(type)) {
      if (this.due("ruin")) this.heard("build/destroyed", tile, mine ? 0.5 : 0);
      return;
    }
    const lost = LOST[type];
    if (lost !== undefined) {
      const carrier = type === UnitType.AircraftCarrier;
      this.heard(lost, tile, mine ? (carrier ? 0.8 : 0.6) : carrier ? 0.25 : 0);
      return;
    }
    switch (type) {
      case UnitType.FighterJet:
        this.heard("war/plane-falls", tile, mine ? 0.2 : 0);
        return;
      case UnitType.Bomber:
        // On the ground it goes with its airport.
        if (unit.targetable()) {
          this.heard("war/bomber-falls", tile, mine ? 0.5 : 0);
        }
        return;
      case UnitType.Shell:
        if (unit.reachedTarget() && this.due("shellHit")) {
          this.heard("war/shell-hit", tile);
        }
        return;
      case UnitType.TransportShip:
      case UnitType.TransportPlane: {
        const ship = type === UnitType.TransportShip;
        const to = unit.targetTile();
        const lost =
          to !== undefined &&
          this.game.euclideanDistSquared(tile, to) > ARRIVED ** 2;
        const least = mine ? 0.5 : 0;
        if (lost) {
          this.heard(ship ? "war/ship-sinks" : "war/bomber-falls", tile, least);
        } else if (ship) {
          const assault = this.assaults.has(unit.id());
          this.heard(assault ? "war/landing" : "war/beach", tile, least);
        } else this.drop(tile, least);
        return;
      }
    }
  }

  private drop(tile: TileRef, least: number): void {
    const tick = this.game.ticks();
    this.drops = this.drops.filter((d) => tick - d.tick < DROP_TICKS);
    const joins = this.drops.some(
      (d) => this.game.euclideanDistSquared(d.tile, tile) <= DROP_WIDE ** 2,
    );
    this.drops.push({ tick, tile });
    this.heard(joins ? "war/paradrop" : "war/airdrop", tile, least);
  }

  // ---------------------------------------------------------------- bombs

  private warhead(tile: TileRef): void {
    this.raid ??= { n: 0, tick: 0, tile };
    this.raid.n++;
    this.raid.tick = this.game.ticks();
    this.raid.tile = tile;
    if (this.due("warhead")) {
      this.heard("war/mirv-lance", tile, 0.35, LANCE_FROM);
    }
  }

  private endOfRaid(): void {
    const r = this.raid;
    if (r === null || this.game.ticks() - r.tick < RAID_OVER_TICKS) return;
    this.raid = null;
    if (r.n >= RAID_LEAST) this.heard("war/mirv-end", r.tile, 0.7);
  }

  /** A bomb whose shadow falls on its target: the air tightens until the
   *  blow, so the sound starts late rather than end late. */
  private omens(): void {
    for (const id of this.coming) {
      const unit = this.game.unit(id);
      const bomb = unit && BOMBS[unit.type()];
      const to = unit?.targetTile();
      if (unit === undefined || bomb === undefined || to === undefined) {
        this.coming.delete(id);
        continue;
      }
      const at = unit.tile();
      const step = Math.sqrt(
        this.game.euclideanDistSquared(at, unit.lastTile()),
      );
      if (step === 0) continue;
      const left =
        Math.sqrt(this.game.euclideanDistSquared(at, to)) /
        step /
        TICKS_A_SECOND;
      if (left > bomb.omenS) continue;
      this.coming.delete(id);
      if (left < bomb.omenS * 0.3) continue;
      this.heard(bomb.omen, to, bomb.far * 0.8, bomb.omenS - left);
    }
  }

  // ----------------------------------------------------------------- news

  private news(updates: GameUpdates): void {
    if (
      this.spawning &&
      (updates[GameUpdateType.SpawnPhaseEnd] ?? []).length > 0
    ) {
      this.emit("state/game-start");
    }
    for (const w of updates[GameUpdateType.WorldEvent] ?? []) {
      if (w.phase === WorldEventPhase.Warning) {
        const good = WORLD_EVENTS[w.kind as WorldEventKind]?.positive === true;
        this.emit(good ? "world/good-news" : "world/news");
      } else if (w.phase === WorldEventPhase.End) this.emit("world/over");
      else if (w.radius === 0) this.emit(WORLD[w.kind as WorldEventKind]);
      else this.heard(WORLD[w.kind as WorldEventKind], w.tile, WORLD_FAR);
    }
    const me = this.me;
    if (me === null) return;
    const mine = me.smallID();
    const id = me.id();

    for (const c of updates[GameUpdateType.ConquestEvent] ?? []) {
      if (c.conquerorId !== id) continue;
      const type = this.game.player(c.conqueredId).type();
      if (type === PlayerType.Human) this.emit("state/person-falls");
      else if (type === PlayerType.Nation) this.emit("state/nation-falls");
      else this.emit("state/gold");
    }
    for (const u of updates[GameUpdateType.UnitIncoming] ?? []) {
      const alarm = INBOUND[u.messageType];
      if (u.playerID !== mine || alarm === undefined) continue;
      if (this.due("alarm")) this.emit(alarm);
    }
    for (const d of updates[GameUpdateType.DisplayEvent] ?? []) {
      if (d.playerID !== mine) continue;
      const news = NEWS[d.message.replace("events_display.", "")];
      if (news !== undefined) this.emit(news);
      else if (d.messageType === MessageType.ATTACK_FAILED) {
        this.emit("ui/refuse");
      }
    }
    for (const d of updates[GameUpdateType.DonateEvent] ?? []) {
      if (d.recipientId === id) this.emit("state/gift-in");
      else if (d.senderId === id) this.emit("state/gift-out");
    }
    for (const e of updates[GameUpdateType.EmbargoEvent] ?? []) {
      if (e.playerID !== mine && e.embargoedID !== mine) continue;
      // A war closes one border after the other: the first one says it.
      if (!this.due("embargo")) continue;
      this.emit(e.event === "start" ? "state/embargo" : "state/embargo-end");
    }
    for (const { emoji } of updates[GameUpdateType.Emoji] ?? []) {
      if (emoji.senderID === mine) continue;
      if (emoji.recipientID === mine || emoji.recipientID === AllPlayers) {
        this.emit("state/emoji");
      }
    }
    for (const a of updates[GameUpdateType.AllianceExpired] ?? []) {
      if (a.player1ID === mine || a.player2ID === mine) {
        this.emit("state/alliance-over");
      }
    }
    // Trade pays all the time: a coin only for whoever is looking.
    for (const b of updates[GameUpdateType.BonusEvent] ?? []) {
      if (b.player !== id || b.gold <= 0) continue;
      const near = this.ear.at(b.tile);
      if (near === null || near.gain < 0.7 || !this.due("bonus")) continue;
      this.emit("state/gold", { gain: near.gain * 0.5, pan: near.pan });
    }
  }

  // -------------------------------------------------------------- helpers

  private due(what: keyof typeof EVERY): boolean {
    const tick = this.game.ticks();
    if (tick - (this.last.get(what) ?? -Infinity) < EVERY[what]) return false;
    this.last.set(what, tick);
    return true;
  }

  private heard(cue: SoundEffect, tile: TileRef, least = 0, from = 0): void {
    const at = this.ear.at(tile, least);
    if (at !== null) this.emit(cue, from > 0.05 ? { ...at, from } : at);
  }

  private emit(
    cue: SoundEffect,
    options?: PlaySoundEffectEvent["options"],
  ): void {
    // Joining late or coming back, the past goes by in a second: silently.
    if (!this.primed || this.game.isCatchingUp()) return;
    this.eventBus.emit(new PlaySoundEffectEvent(cue, options));
  }
}
