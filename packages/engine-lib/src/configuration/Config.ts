import { CheatPower, CheatRules } from "@sovnation/engine-api/Cheats";
import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  GameType,
  PlayerType,
  Tick,
  UnitInfo,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { isMercenary } from "@sovnation/engine-api/game/Influences";
import { PlayerLike } from "@sovnation/engine-api/game/ReadViews";
import { GameConfig } from "@sovnation/engine-api/Schemas";
import { pow } from "../DetMath";
import {
  CARRIER_MAX_HEALTH,
  SUBMARINE_MAX_HEALTH,
  ENDGAME_MINUTE,
  ENDGAME_UNITS,
  ENDGAME_URANIUM_MINUTE,
  FARM_DECAY,
  FARM_MAX_BONUS,
  SILO_RELOAD_SECONDS,
  ATOM_BLAST,
  HYDROGEN_BLAST,
  SPAWN_PROTECTION_SECONDS,
  TROOPS_PER_CITY,
  TROOPS_PER_LAND,
  TRAITOR_SECONDS,
  OVER_CAP_LEAVE,
  TROOP_REGEN_MULT,
  endgameOpensAtSeconds,
} from "../game/Balance";
import { BRIDGE_BUILD_TICKS } from "../game/BridgeRules";
import { hasPolarClimate, isFrozenTile } from "../game/Climate";
import { DoomsdayClockSpeed } from "../game/DoomsdayClock";
import { Ground, groundAt, type Season, seasonAt } from "../game/Seasons";
import { assertNever } from "../Util";

export interface NukeMagnitude {
  inner: number;
  outer: number;
}

/** OpenFront's spawn immunity; a longer one counts as "extended" (HUD timer). */
const DEFAULT_SPAWN_IMMUNITY_TICKS = 5 * 10;
/** SovNation: nobody attacks a player or a nation for the first 3 minutes. */
const SPAWN_PROTECTION_TICKS = SPAWN_PROTECTION_SECONDS * 10;

/** SAM launcher construction duration in ticks (non-instant-build). */
export const SAM_CONSTRUCTION_TICKS = 30 * 10;

// Doomsday Clock tunables (anti-stall). Off unless enabled in GameConfig.
// Times in seconds. The required map share rises in waves (levels + times in
// DoomsdayClock.ts, chosen by `speed`). A side caught below the bar gets a
// warnSeconds cooldown ("Danger, decay in Xs"), then troops bleed DOWN TO A
// FLOOR (drainFloorPercent of max), not to zero: the warn (30s) + the linear
// drain (~90s from full troops, sooner with fewer troops or a shrinking
// territory) make ~2 minutes from caught to the floor. A doomed side is crippled
// to 5% of max, not eliminated, so a brief dip below the bar is recoverable (the
// drain stops the moment it climbs back); the rising bar still guarantees a
// finish by squeezing territory and leaving the doomed side easy to conquer.
const DOOMSDAY_CLOCK_DEFAULTS = {
  enabled: false,
  speed: "normal" as DoomsdayClockSpeed,
  warnSeconds: 30, // cooldown (the flashing danger cue) before decay begins
  drainStartPercent: 2, // starts bleeding at once (already beats troop income)
  drainMaxPercent: 5,
  drainRampSeconds: 90, // ramps LINEARLY to the max over this long
  drainFloorPercent: 5, // drain settles here: crippled to 5% of max, never wiped
  // The floor decays start -> drainFloorPercent over floorDecaySeconds, leaving
  // one comeback window with a usable army. It must not be permanent: maxTroops is
  // sublinear (~100k at one tile), so a fixed 40% is ~40k troops on a single tile.
  floorStartPercent: 40,
  floorDecaySeconds: 90,
  // TERRITORY ROT — the finisher, since the drain never kills. rotDeathSeconds is
  // a DEADLINE, not a rate: the territory is gone this long after the skull
  // appeared, whatever it holds. 0 disables rot. Timeline:
  //
  //   0s    skull blinks, warn countdown
  //   30s   skull steady, troops draining              (warnSeconds)
  //   120s  floor at 5%, territory rotting, skull RED  (warn + floorDecay)
  //   150s  nothing left, eliminated                   (rotDeathSeconds)
  rotDeathSeconds: 150,
  // Grainy opening: pinholes across this share of the territory before the holes
  // grow together. Held to a third of the rot window, so shortening the window
  // shortens this too: at 20s the speckle WAS the death rather than its opening.
  rotGrainSeconds: 10,
  rotSpecklePercent: 15,
  // Warships bleed on their OWN gentler start + a STEEP (convex) ramp to a much
  // higher ceiling. A ship caught when its side is first doomed lasts about as
  // long as troops (the low start + no income ≈ the troop net rate), but the rate
  // curves up sharply (warshipDrainCurveExponent), so once a side has been under
  // the clock the full ramp, ships drop to the same floor in ~2s (50%/s), not
  // sunk. Ships only.
  warshipDrainStartPercent: 1,
  warshipDrainMaxPercent: 50,
  warshipDrainCurveExponent: 8, // >1 = convex: stays gentle early, then spikes
};

// Share of the land a side must hold to win, in every game mode.
const PERCENT_TILES_OWNED_TO_WIN = 80;

/** Lead over the next kingdom a win under half of the land takes: 5 points. */
export const WIN_LEAD_TENTHS = 50;

// Overtime tunables (anti-stalemate). Off unless enabled in GameConfig.
// After startMinutes the percentage of tiles required to win falls from the
// base by dropPercentPerMinute, with no floor: the bar keeps sinking until the
// leading side crosses it, so a stalled game always ends. Only `enabled` and
// `startMinutes` are wire-configurable.
const OVERTIME_DEFAULTS = {
  enabled: false,
  // SovNation: games last 45–60 min, so the bar starts sinking at 50.
  startMinutes: 50,
  dropPercentPerMinute: 2,
};

/** Farms' regrowth bonus tends toward this (see farmRegenMultiplier). */
export { FARM_DECAY, FARM_MAX_BONUS };

/** Cheats typed in a solo game (the cheat panel, CheatExecution). */
export type SoloCheat = "gold" | "troops" | "unlock" | "instant";

/** What the test panel's endless troops fill a country to (10M shown). */
export const CHEAT_FULL_TROOPS = 100_000_000;

/** An alliance this long (30 days of game time) never needs renewing. */
export const PERMANENT_ALLIANCE_TICKS = 30 * 24 * 60 * 60 * 10;

/** Whether an alliance with this many ticks left is a permanent one. */
export function isPermanentAlliance(remainingTicks: number): boolean {
  return remainingTicks > 24 * 60 * 60 * 10;
}

export class Config {
  private unitInfoCache = new Map<UnitType, UnitInfo>();
  constructor(
    protected _gameConfig: GameConfig,
    private _isReplay: boolean,
    public readonly listed: boolean = false,
    private _spectator: boolean = false,
  ) {}

  isReplay(): boolean {
    return this._isReplay;
  }

  /** True when the player joined the lobby as a spectator (watch-only). */
  isIntentionalSpectator(): boolean {
    return this._spectator;
  }

  traitorDefenseDebuff(): number {
    return 0.5;
  }
  traitorDuration(): number {
    return TRAITOR_SECONDS * 10;
  }

  // Doomsday Clock config, resolved against defaults. One read per tick.
  doomsdayClockConfig(): typeof DOOMSDAY_CLOCK_DEFAULTS {
    const c = this._gameConfig.doomsdayClock;
    const d = DOOMSDAY_CLOCK_DEFAULTS;
    return {
      enabled: c?.enabled ?? d.enabled,
      speed: c?.speed ?? d.speed,
      // Drain/warn tuning is internal (not wire-configurable): always defaults.
      warnSeconds: d.warnSeconds,
      drainStartPercent: d.drainStartPercent,
      drainMaxPercent: d.drainMaxPercent,
      drainRampSeconds: d.drainRampSeconds,
      drainFloorPercent: d.drainFloorPercent,
      floorStartPercent: d.floorStartPercent,
      floorDecaySeconds: d.floorDecaySeconds,
      rotDeathSeconds: d.rotDeathSeconds,
      rotGrainSeconds: d.rotGrainSeconds,
      rotSpecklePercent: d.rotSpecklePercent,
      warshipDrainStartPercent: d.warshipDrainStartPercent,
      warshipDrainMaxPercent: d.warshipDrainMaxPercent,
      warshipDrainCurveExponent: d.warshipDrainCurveExponent,
    };
  }
  // Overtime config, resolved against defaults.
  overtimeConfig(): typeof OVERTIME_DEFAULTS {
    const c = this._gameConfig.overtime;
    const d = OVERTIME_DEFAULTS;
    const forced = this.cheats()?.finaleMinute;
    return {
      enabled: forced !== undefined || (c?.enabled ?? d.enabled),
      startMinutes: forced ?? c?.startMinutes ?? d.startMinutes,
      // The drop rate is internal (not wire-configurable): always the default.
      dropPercentPerMinute: d.dropPercentPerMinute,
    };
  }
  spawnImmunityDuration(): Tick {
    return this.truceTicks();
  }
  // SovNation: nations get the same start protection as players.
  nationSpawnImmunityDuration(): Tick {
    return this.truceTicks();
  }
  private truceTicks(): Tick {
    if (this.cheats()?.noTruce === true) return 0;
    return this._gameConfig.spawnImmunityDuration ?? SPAWN_PROTECTION_TICKS;
  }
  hasExtendedSpawnImmunity(): boolean {
    return this.spawnImmunityDuration() > DEFAULT_SPAWN_IMMUNITY_TICKS;
  }

  gameConfig(): GameConfig {
    return this._gameConfig;
  }

  cityTroopIncrease(): number {
    return TROOPS_PER_CITY;
  }
  msPerTick(): number {
    return 100;
  }
  SAMCooldown(): number {
    return 90;
  }
  SiloCooldown(): number {
    return SILO_RELOAD_SECONDS * 10;
  }

  defensePostRange(): number {
    return 30;
  }

  isUnitDisabled(unitType: UnitType): boolean {
    return this._gameConfig.disabledUnits?.includes(unitType) ?? false;
  }
  instantBuild(): boolean {
    return this._gameConfig.instantBuild;
  }
  disableAlliances(): boolean {
    // customAllianceDuration === 0 disables alliances (the "custom alliances"
    // control at 0). The legacy boolean is still honored for older configs.
    return (
      this._gameConfig.customAllianceDuration === 0 ||
      (this._gameConfig.disableAlliances ?? false)
    );
  }
  isRandomSpawn(): boolean {
    return this._gameConfig.randomSpawn;
  }
  infiniteTroops(): boolean {
    return this._gameConfig.infiniteTroops;
  }
  donateTroops(): boolean {
    return this._gameConfig.donateTroops;
  }
  trainStationMaxRange(): number {
    return 110;
  }

  unitInfo(type: UnitType): UnitInfo {
    const cached = this.unitInfoCache.get(type);
    if (cached !== undefined) {
      return cached;
    }

    let info: UnitInfo;
    switch (type) {
      case UnitType.Warship:
        info = { maxHealth: 1000 };
        break;
      case UnitType.AircraftCarrier:
        info = { maxHealth: CARRIER_MAX_HEALTH };
        break;
      case UnitType.Submarine:
        info = { maxHealth: SUBMARINE_MAX_HEALTH };
        break;
      case UnitType.Airport:
        info = {
          constructionDuration: this.instantBuild() ? 0 : 8 * 10,
          upgradable: true,
        };
        break;
      case UnitType.Shell:
        info = { damage: 250 };
        break;
      case UnitType.Port:
        info = {
          constructionDuration: this.instantBuild() ? 0 : 5 * 10,
          upgradable: true,
        };
        break;
      case UnitType.MissileSilo:
        info = {
          constructionDuration: this.instantBuild() ? 0 : 10 * 10,
          upgradable: true,
        };
        break;
      case UnitType.DefensePost:
        info = { constructionDuration: this.instantBuild() ? 0 : 5 * 10 };
        break;
      case UnitType.OilWell:
      case UnitType.GoldMine:
      case UnitType.UraniumMine:
      case UnitType.Plantation:
      case UnitType.Fishery:
      case UnitType.RareEarthMine:
      case UnitType.GasField:
      case UnitType.GrainFields:
      case UnitType.LumberCamp:
        info = { constructionDuration: this.instantBuild() ? 0 : 8 * 10 };
        break;
      case UnitType.CoastalBattery:
        info = {
          constructionDuration: this.instantBuild() ? 0 : 6 * 10,
          upgradable: true,
        };
        break;
      case UnitType.MilitaryBridge:
        info = {
          constructionDuration: this.instantBuild() ? 0 : BRIDGE_BUILD_TICKS,
        };
        break;
      case UnitType.SAMLauncher:
        info = {
          constructionDuration: this.instantBuild()
            ? 0
            : SAM_CONSTRUCTION_TICKS,
          upgradable: true,
        };
        break;
      case UnitType.City:
      case UnitType.Factory:
      case UnitType.Farm:
        info = {
          constructionDuration: this.instantBuild() ? 0 : 2 * 10,
          upgradable: true,
        };
        break;
      case UnitType.TransportShip:
      case UnitType.SAMMissile:
      case UnitType.AtomBomb:
      case UnitType.HydrogenBomb:
      case UnitType.MIRV:
      case UnitType.MIRVWarhead:
      case UnitType.TradeShip:
      case UnitType.Train:
      case UnitType.Army:
      case UnitType.CargoPlane:
      case UnitType.FighterJet:
      case UnitType.TransportPlane:
      case UnitType.Bomber:
      case UnitType.CruiseMissile:
      case UnitType.EmpMissile:
        info = {};
        break;
      default:
        assertNever(type);
    }

    this.unitInfoCache.set(type, info);
    return info;
  }

  /**
   * SovNation: the test panel's switches, or undefined when none was ever
   * used. Only a solo game has any, whatever a lobby's config says.
   */
  cheats(): CheatRules | undefined {
    const cheats = this._gameConfig.cheats;
    return cheats !== undefined &&
      this._gameConfig.gameType === GameType.Singleplayer
      ? cheats
      : undefined;
  }

  /**
   * Replaces the switches. As for applySoloCheat, the engine does it on a
   * tick and the client does the same to its own copy of the rules.
   */
  setCheats(rules: CheatRules | undefined): void {
    this._gameConfig = { ...this._gameConfig, cheats: rules };
  }

  /** The nations' level, changed mid-game (the client's copy follows). */
  setDifficulty(difficulty: Difficulty): void {
    this._gameConfig = { ...this._gameConfig, difficulty };
  }

  /** Lets `player` hold `troops`, whatever its land (given by the panel). */
  raiseCheatCap(player: PlayerLike, troops: number): void {
    const cheats = this._gameConfig.cheats ?? {};
    const id = player.id();
    this.setCheats({
      ...cheats,
      caps: [
        ...(cheats.caps ?? []).filter((c) => c.player !== id),
        { player: id, troops },
      ],
    });
  }

  /** Undoes the switches of the first test panel (applySoloCheat). */
  clearSoloCheats(): void {
    const hc = { ...this._gameConfig.hostCheats };
    delete hc.infiniteTroops;
    delete hc.unlockEndgame;
    this._gameConfig = {
      ...this._gameConfig,
      hostCheats: Object.keys(hc).length > 0 ? hc : undefined,
      instantBuild: false,
    };
    this.clearUnitInfoCache();
  }

  /** Whether the test panel's `power` is on for `player`. */
  cheatApplies(power: CheatPower, player: PlayerLike): boolean {
    const who = this.cheats()?.[power];
    if (who === undefined) return false;
    return (
      who === "all" || (who === "me") === (player.type() === PlayerType.Human)
    );
  }

  /** Whether the test panel stopped `player`, a nation or a tribe. */
  isCheatFrozen(player: PlayerLike): boolean {
    const frozen = this.cheats()?.frozen;
    if (frozen === undefined || player.type() === PlayerType.Human)
      return false;
    return frozen === "all" || frozen.includes(player.id());
  }

  /** Whether the test panel keeps `attacker` from harming `target`. */
  cheatShields(target: PlayerLike, attacker: PlayerLike): boolean {
    const cheats = this.cheats();
    if (cheats === undefined) return false;
    if (this.cheatApplies("invincible", target)) return true;
    const person = target.type() === PlayerType.Human;
    switch (cheats.aggro) {
      case "nobody":
        return person;
      case "everyone":
        // They have one enemy left.
        return !person && attacker.type() !== PlayerType.Human;
      default:
        return false;
    }
  }

  /** Whether the test panel frees `player` from where things may be built. */
  isLawless(player: PlayerLike): boolean {
    return (
      this.cheats()?.lawless === true && player.type() === PlayerType.Human
    );
  }

  /** The least the test panel lets `player` hold, whatever its land. */
  private cheatTroopCap(player: PlayerLike): number {
    const cheats = this.cheats();
    if (cheats === undefined) return 0;
    const given =
      cheats.caps?.find((c) => c.player === player.id())?.troops ?? 0;
    return this.cheatApplies("troops", player)
      ? Math.max(given, CHEAT_FULL_TROOPS)
      : given;
  }

  private hasInfiniteTroopsFor(player: PlayerLike): boolean {
    if (this.infiniteTroops()) return true;
    return (
      (this._gameConfig.hostCheats?.infiniteTroops ?? false) &&
      this.isCheatHolder(player)
    );
  }

  /**
   * Who the host cheats apply to: the lobby creator, or in a solo game the
   * human playing it (the cheat panel, typed in game).
   */
  isCheatHolder(player: PlayerLike): boolean {
    return (
      player.isLobbyCreator() ||
      (this._gameConfig.gameType === GameType.Singleplayer &&
        player.type() === PlayerType.Human)
    );
  }

  /**
   * SovNation solo cheats. The engine applies one when CheatExecution runs;
   * the client applies the same to its own copy of the rules, so the HUD
   * (troop cap, build times) agrees. "gold" changes no rule.
   */
  applySoloCheat(cheat: SoloCheat): void {
    const hc = { ...this._gameConfig.hostCheats };
    switch (cheat) {
      case "gold":
        return;
      case "troops":
        hc.infiniteTroops = true;
        break;
      case "unlock":
        hc.unlockEndgame = true;
        break;
      case "instant":
        this._gameConfig = { ...this._gameConfig, instantBuild: true };
        this.clearUnitInfoCache();
        return;
      default:
        assertNever(cheat);
    }
    this._gameConfig = { ...this._gameConfig, hostCheats: hc };
  }

  protected clearUnitInfoCache(): void {
    this.unitInfoCache.clear();
  }

  /**
   * Whether `type` still waits for the endgame (phase 3) for `player`,
   * `elapsedSeconds` into the game (spawn phase excluded).
   */
  isEndgameLocked(
    type: UnitType,
    player: PlayerLike,
    elapsedSeconds: number,
  ): boolean {
    return (
      ENDGAME_UNITS.has(type) &&
      elapsedSeconds < this.endgameOpensAtSeconds(player, type)
    );
  }

  /**
   * Seconds of play from which `player` may build the endgame units, or
   * `type`, the one among them that is asked for.
   */
  endgameOpensAtSeconds(
    player: PlayerLike,
    type: UnitType | null = null,
  ): number {
    if (this._gameConfig.tutorial) return 0;
    if (this.cheatApplies("unlock", player)) return 0;
    if (
      (this._gameConfig.hostCheats?.unlockEndgame ?? false) &&
      this.isCheatHolder(player)
    ) {
      return 0;
    }
    return endgameOpensAtSeconds(
      player,
      type,
      this.endgameMinute(),
      ENDGAME_URANIUM_MINUTE,
    );
  }

  /** Minute of play the endgame opens for everyone. */
  endgameMinute(): number {
    return this._gameConfig.endgameMinute ?? ENDGAME_MINUTE;
  }
  deletionMarkDuration(): Tick {
    return 30 * 10;
  }

  deleteUnitCooldown(): Tick {
    return 30 * 10;
  }
  /** SovNation: the map spans the globe, so its polar land is frozen. */
  polarClimate(): boolean {
    return hasPolarClimate(this._gameConfig.gameMap);
  }
  /** SovNation: regional resources exist on the Earth map only. */
  resourceRegions(): boolean {
    return hasPolarClimate(this._gameConfig.gameMap);
  }
  /** SovNation: crossing an ocean takes a carrier, on the Earth map (Continents.ts). */
  continents(): boolean {
    return hasPolarClimate(this._gameConfig.gameMap);
  }
  /** SovNation: the thirteen wonders stand on the Earth map only. */
  wonders(): boolean {
    return hasPolarClimate(this._gameConfig.gameMap);
  }
  /** SovNation: the seasons change the rules, on the Earth map unless the
   *  host turned them off (Seasons.ts). */
  seasons(): boolean {
    return (
      this._gameConfig.seasons !== false &&
      hasPolarClimate(this._gameConfig.gameMap)
    );
  }
  /** How far the test panel moved the calendar, ticks. */
  seasonShift(): number {
    return this.cheats()?.seasonShift ?? 0;
  }
  /** The season at that tick, null in a game without any. */
  seasonAt(ticks: Tick): Season | null {
    return this.seasons() ? seasonAt(ticks, this.seasonShift()) : null;
  }
  /** What an army walks on at `tile`: mud, snow... Without seasons, the land
   *  beyond the polar circles is frozen all year. */
  groundAt(map: GameMap, tile: TileRef, ticks: Tick): Ground {
    const season = this.seasonAt(ticks);
    if (season !== null) return groundAt(map, tile, season);
    return isFrozenTile(map, tile, this.polarClimate())
      ? Ground.Polar
      : Ground.Firm;
  }
  /** SovNation: world events, on the Earth map unless the host turned them off. */
  worldEvents(): boolean {
    return (
      this._gameConfig.worldEvents !== false &&
      hasPolarClimate(this._gameConfig.gameMap)
    );
  }

  allianceRequestDuration(): Tick {
    return 20 * 10;
  }
  allianceDuration(): Tick {
    // Host can set a custom alliance duration in minutes (1-15); 0 disables
    // alliances (see disableAlliances). Falls back to the 5 minute default.
    const m = this._gameConfig.customAllianceDuration;
    if (typeof m === "number" && m > 0) return m * 60 * 10;
    // SovNation: alliances last until broken; no renewal to babysit.
    return PERMANENT_ALLIANCE_TICKS;
  }

  // The win bar in tenths of a percent (800 = 80.0%). Integer math, so the
  // sim's check is exact; a host can set the base to any tenth (see
  // GameConfig.winThresholdTenths).
  percentageTilesOwnedToWinTenths(elapsedGameSeconds: number): number {
    const base =
      this._gameConfig.winThresholdTenths ?? PERCENT_TILES_OWNED_TO_WIN * 10;
    const sd = this.overtimeConfig();
    if (!sd.enabled) {
      return base;
    }
    // Whole seconds only: elapsedGameSeconds is ticks/10 and can carry a
    // fractional part. The bar moves in WHOLE percentage points (one step
    // every 60/dropPercentPerMinute seconds), so the HUD shows exactly the
    // integer the sim checks — and integer math is trivially deterministic.
    const secondsPastStart =
      Math.floor(elapsedGameSeconds) - sd.startMinutes * 60;
    if (secondsPastStart <= 0) {
      return base;
    }
    return Math.max(
      0,
      base - Math.floor((secondsPastStart * sd.dropPercentPerMinute) / 60) * 10,
    );
  }

  /**
   * SovNation: what the winner must also hold over the next kingdom, in
   * tenths of a percent of the land. With a bar under half of the land a
   * rival can stand right behind the leader, and a win by a hair says
   * nothing: it takes a clear lead (WIN_LEAD_TENTHS), until the finale
   * (overtime), where the bar falls and the first past it wins.
   */
  winLeadTenths(elapsedGameSeconds: number): number {
    const base =
      this._gameConfig.winThresholdTenths ?? PERCENT_TILES_OWNED_TO_WIN * 10;
    if (base >= 500) return 0;
    const sd = this.overtimeConfig();
    if (sd.enabled && elapsedGameSeconds >= sd.startMinutes * 60) return 0;
    return WIN_LEAD_TENTHS;
  }

  // The same bar as a percentage, for display (80, or 75.5 for a custom one).
  percentageTilesOwnedToWin(elapsedGameSeconds: number): number {
    return this.percentageTilesOwnedToWinTenths(elapsedGameSeconds) / 10;
  }
  armyLimitWarningThreshold(): number {
    return 0.8;
  }
  numSpawnPhaseTurns(): number {
    if (this._gameConfig.gameType === GameType.Singleplayer) {
      return 100;
    }
    if (this.isRandomSpawn()) {
      return 150;
    }
    // SovNation: the clock starts before the slowest PC has the map on
    // screen, so 30 seconds rather than 20.
    return 300;
  }

  maxTroops(player: PlayerLike): number {
    // Those a mobilization called up come on top: the army still grows.
    const cap =
      this.troopCap(player, this.cityLevels(player, false)) +
      (player.levied() ?? 0);
    return this._gameConfig.cheats === undefined
      ? cap
      : Math.max(cap, this.cheatTroopCap(player));
  }

  /** Soldiers it has room for once its cities out of service work again. */
  housedTroops(player: PlayerLike): number {
    return (
      this.troopCap(player, this.cityLevels(player, true)) +
      (player.levied() ?? 0)
    );
  }

  /** maxTroops without what cities add */
  maxTroopsWithoutCities(player: PlayerLike): number {
    return this.maxTroopsWith(player, 0);
  }

  /** maxTroops with cities of `cityLevels` in all, no levy and no cheat. */
  maxTroopsWith(player: PlayerLike, cityLevels: number): number {
    return this.troopCap(player, cityLevels);
  }

  /** Levels of its built cities, with or without those out of service. */
  private cityLevels(player: PlayerLike, stopped: boolean): number {
    let levels = 0;
    for (const city of player.units(UnitType.City)) {
      if (!city.isUnderConstruction() || (stopped && city.isConverting())) {
        levels += city.level();
      }
    }
    return levels;
  }

  private troopCap(player: PlayerLike, cityLevels: number): number {
    const cityTroops = cityLevels * this.cityTroopIncrease();
    const maxTroops =
      player.type() === PlayerType.Human && this.hasInfiniteTroopsFor(player)
        ? 1_000_000_000
        : 2 * (pow(player.numTilesOwned(), 0.6) * TROOPS_PER_LAND + 50000) +
          cityTroops;

    // The tutorial's nation and tribe never spend troops on attacks: at their
    // usual cap they'd bank more than a new player could beat.
    if (this._gameConfig.tutorial && player.type() !== PlayerType.Human) {
      return maxTroops * 0.1;
    }

    if (player.type() === PlayerType.Bot) {
      return maxTroops / 3;
    }

    if (player.type() === PlayerType.Human) {
      return maxTroops;
    }

    switch (this._gameConfig.difficulty) {
      case Difficulty.Easy:
        return maxTroops * 0.5;
      case Difficulty.Medium:
        return maxTroops * 0.75;
      case Difficulty.Hard:
        return maxTroops * 1; // Like humans
      case Difficulty.Impossible:
        return maxTroops * 1.25;
      default:
        assertNever(this._gameConfig.difficulty);
    }
  }

  /**
   * SovNation: every soldier a player has to feed, on guard, sent to attack,
   * at sea or in the air. Else a country that keeps its army out would raise
   * a second one.
   */
  heldTroops(player: PlayerLike): number {
    return player.troops() + player.troopsSent();
  }

  /** How many more it can feed (a gift, a hire). */
  roomForTroops(player: PlayerLike): number {
    return Math.max(0, this.maxTroops(player) - this.heldTroops(player));
  }

  troopIncreaseRate(player: PlayerLike): number {
    // Hired by the head: nobody joins them, nobody leaves.
    if (isMercenary(player.id())) return 0;
    let max = this.maxTroops(player);
    const held = this.heldTroops(player);
    if (held > max) {
      // A city stopped for a moment by a missile or a bomb takes in nobody
      // new, but those it houses stay: only what it lost for good leaves.
      // `max` itself where a cheat holds it above what the land feeds.
      max = Math.max(max, this.housedTroops(player));
      if (held <= max) return 0;
      // Those too many go home little by little: a border doesn't empty in
      // the tick a city falls.
      const leaving = Math.max(10, (held - max) * OVER_CAP_LEAVE);
      return -Math.min(held - max, leaving, player.troops());
    }

    // The onboarding tutorial keeps the pace it was tuned for.
    const regenMult = this._gameConfig.tutorial ? 1 : TROOP_REGEN_MULT;
    let toAdd = (10 + pow(held, 0.73) / 4) * regenMult;

    const ratio = 1 - held / max;
    toAdd *= ratio;

    if (player.type() === PlayerType.Bot) {
      toAdd *= 0.5;
    }

    if (player.type() === PlayerType.Nation) {
      switch (this._gameConfig.difficulty) {
        case Difficulty.Easy:
          toAdd *= 0.9;
          break;
        case Difficulty.Medium:
          toAdd *= 0.95;
          break;
        case Difficulty.Hard:
          toAdd *= 1; // Like humans
          break;
        case Difficulty.Impossible:
          toAdd *= 1.05;
          break;
        default:
          assertNever(this._gameConfig.difficulty);
      }
    }

    toAdd *= this.farmRegenMultiplier(player);

    // Never above the cap, counting the armies.
    return Math.min(held + toAdd, max) - held;
  }

  /**
   * SovNation farms: troop regrowth x(1 + FARM_MAX_BONUS * (1 - FARM_DECAY^L))
   * for L farm levels in service: about +10% for the first level, fading
   * toward +80%, so a breadbasket helps but cannot be stacked forever.
   */
  farmRegenMultiplier(player: PlayerLike): number {
    let levels = 0;
    for (const farm of player.units(UnitType.Farm)) {
      if (!farm.isUnderConstruction()) levels += farm.level();
    }
    if (levels === 0) return 1;
    return 1 + this.farmRegenBonus(levels);
  }

  /** What `levels` farm levels add to troop regrowth: 0.1 is +10%. */
  farmRegenBonus(levels: number): number {
    return FARM_MAX_BONUS * (1 - pow(FARM_DECAY, levels));
  }

  nukeMagnitudes(unitType: UnitType): NukeMagnitude {
    switch (unitType) {
      case UnitType.MIRVWarhead:
        return { inner: 12, outer: 18 };
      case UnitType.AtomBomb:
        // The onboarding tutorial's nukes hurt without wiping out a new
        // player's small territory.
        if (this._gameConfig.tutorial) return { inner: 8, outer: 16 };
        return ATOM_BLAST;
      case UnitType.HydrogenBomb:
        return HYDROGEN_BLAST;
    }
    throw new Error(`Unknown nuke type: ${unitType}`);
  }

  // Weighted tiles of a player's territory (inner circle 1, outer ring 0.5)
  // a nuke must cover before it breaks the alliance.
  nukeAllianceBreakThreshold(unitType: UnitType): number {
    return unitType === UnitType.HydrogenBomb ? 1000 : 150;
  }

  /** Tiles a bomb flies in a tick. */
  nukeSpeed(unitType: UnitType): number {
    switch (unitType) {
      case UnitType.AtomBomb:
      case UnitType.HydrogenBomb:
        return 10;
      case UnitType.MIRV:
        return 15;
      case UnitType.MIRVWarhead:
        return 22;
    }
    throw new Error(`Unknown nuke type: ${unitType}`);
  }

  samRange(level: number): number {
    // rational growth function (level 1 = 70, level 5 just above hydro range, asymptotically approaches 150)
    return this.maxSamRange() - 480 / (level + 5);
  }

  maxSamRange(): number {
    return 150;
  }

  /** SovNation: with farms, airports, batteries and resource sites there
   *  are many more structures, so they pack tight (OpenFront kept 15):
   *  icons may overlap, the land is what counts (Tymor, 12 Dec). */
  structureMinDist(): number {
    return 6;
  }

  /** Max-health boost per veterancy level, as an integer percent of base max
   *  health. Integer-only to keep the engine deterministic (no float constants). */
  warshipVeterancyHealthBonus(): number {
    return 20;
  }

  allianceExtensionPromptOffset(): number {
    return 300; // 30 seconds before expiration
  }
}
