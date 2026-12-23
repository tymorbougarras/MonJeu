import { AllPlayersStats, ClientID } from "../Schemas";

import { TileRef } from "./GameMap";
import { GameUpdate, GameUpdateType } from "./GameUpdates";
import { GameMapType, maps, type MapInfo } from "./Maps.gen";

function isEnumValue<T extends Record<string, string | number>>(
  enumObj: T,
  value: unknown,
): value is T[keyof T] {
  return Object.values(enumObj).includes(value as T[keyof T]);
}

export type PlayerID = string;

export type Tick = number;

export type Gold = bigint;

export type WarshipState = {
  state: "patrolling" | "retreating" | "docked";
  patrolTile?: TileRef;
  retreatPort?: TileRef;
  isInCombat?: boolean;
  lastCombatTick: number;
  // Veterancy level (0–max) plus a shared integer progress meter fed by
  // transport kills and trade captures (see UnitImpl.addVeterancyProgress).
  veterancy: number;
  veterancyProgress: number;
};

export type TransportShipState = {
  isRetreating: boolean;
  troops: number;
};

export type NukeState = {
  trajectory?: TileRef[];
  trajectoryIndex?: number;
  targetedBySam: boolean;
  waitTicks: number;
};

export type SamLauncherState = {
  upgradeStartTick?: number;
  startRange: number;
  targetLevel: number;
  duration: number;
};

export const AllPlayers = "AllPlayers" as const;

// export type GameUpdates = Record<GameUpdateType, GameUpdate[]>;
// Create a type that maps GameUpdateType to its corresponding update type
type UpdateTypeMap<T extends GameUpdateType> = Extract<GameUpdate, { type: T }>;

// Then use it to create the record type
export type GameUpdates = {
  [K in GameUpdateType]: UpdateTypeMap<K>[];
};

export interface MapPos {
  x: number;
  y: number;
}

export enum Difficulty {
  Easy = "Easy",
  Medium = "Medium",
  Hard = "Hard",
  Impossible = "Impossible",
}

export const isDifficulty = (value: unknown): value is Difficulty =>
  isEnumValue(Difficulty, value);

export type Team = string;

export interface SpawnArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TeamGameSpawnAreas = Record<string, SpawnArea[]>;

export const Duos = "Duos" as const;

export const Trios = "Trios" as const;

export const Quads = "Quads" as const;

export const HumansVsNations = "Humans Vs Nations" as const;

export const ColoredTeams: Record<string, Team> = {
  Red: "Red",
  Blue: "Blue",
  Teal: "Teal",
  Purple: "Purple",
  Yellow: "Yellow",
  Orange: "Orange",
  Green: "Green",
  Bot: "Bot",
  Humans: "Humans",
  Nations: "Nations",
} as const;

// GameMapType and the maps list are generated from
// map-generator/assets/maps/<map>/info.json by the map-generator
// (`npm run gen-maps`).
export {
  GameMapType,
  mapCategoryOrder,
  maps,
  type CustomTribe,
  type GameMapName,
  type MapCategory,
  type MapInfo,
  type SpecialModifierKey,
} from "./Maps.gen";

/**
 * The map of a game whose map files came with its start (a scenario's own
 * terrain) rather than from resources/maps. It is not a stock map: it is not
 * in `GameMapType` or `maps`, so nothing lists, picks or fetches it, and the
 * engine accepts any files for it. A snapshot still refuses to restore onto
 * files other than the ones it was taken on.
 */
export const CustomGameMap = "Custom" as const;

/** A game's map: a stock map, or `CustomGameMap`. */
export type GameMapId = GameMapType | typeof CustomGameMap;

/**
 * The maps players can pick or be dealt: everything but `hidden` ones (the
 * tutorial map), which only code that names them starts.
 */
export const listedMaps: readonly MapInfo[] = maps.filter((m) => !m.hidden);

export enum GameType {
  Singleplayer = "Singleplayer",
  Public = "Public",
  Private = "Private",
}

export const isGameType = (value: unknown): value is GameType =>
  isEnumValue(GameType, value);

export enum GameMode {
  FFA = "Free For All",
  Team = "Team",
}

export enum RankedType {
  OneVOne = "1v1",
  TwoVTwo = "2v2",
  FreeForAll = "ffa",
  ClanWars = "clanwars",
}

export const isGameMode = (value: unknown): value is GameMode =>
  isEnumValue(GameMode, value);

export enum GameMapSize {
  Compact = "Compact",
  Normal = "Normal",
}

export interface PublicGameModifiers {
  isCompact?: boolean;
  isRandomSpawn?: boolean;
  isCrowded?: boolean;
  isHardNations?: boolean;
  startingGold?: number;
  goldMultiplier?: number;
  isAlliancesDisabled?: boolean;
  isPortsDisabled?: boolean;
  isNukesDisabled?: boolean;
  isSAMsDisabled?: boolean;
  isPeaceTime?: boolean;
  isWaterNukes?: boolean;
  isDoomsdayClock?: boolean;
}

// Largest bulk-purchase amount an intent may carry (mirrored by the intent
// schemas' max). Also the length of BuildableUnit.upgradeCosts.
export const MAX_UPGRADE_AMOUNT = 50;

export interface UnitInfo {
  maxHealth?: number;
  damage?: number;
  constructionDuration?: number;
  upgradable?: boolean;
}

function unitTypeGroup<T extends readonly UnitType[]>(types: T) {
  return {
    types,
    has(type: UnitType): type is T[number] {
      return (types as readonly UnitType[]).includes(type);
    },
  };
}

export enum UnitType {
  TransportShip = "Transport",
  Warship = "Warship",
  Shell = "Shell",
  SAMMissile = "SAMMissile",
  Port = "Port",
  AtomBomb = "Atom Bomb",
  HydrogenBomb = "Hydrogen Bomb",
  TradeShip = "Trade Ship",
  MissileSilo = "Missile Silo",
  DefensePost = "Defense Post",
  SAMLauncher = "SAM Launcher",
  City = "City",
  MIRV = "MIRV",
  MIRVWarhead = "MIRV Warhead",
  Train = "Train",
  Factory = "Factory",
  // SovNation: a body of troops marching over its own land (no teleport),
  // stationed to defend, or opening an attack on the side it marched to.
  Army = "Army",
  // SovNation air power. An airport is a port for planes: cargo planes trade
  // between airports, fighters patrol around their base and hunt enemy
  // planes, transport planes fly troops over mountains, ice and sea.
  Airport = "Airport",
  CargoPlane = "Cargo Plane",
  FighterJet = "Fighter Jet",
  TransportPlane = "Transport Plane",
  // A mobile air base: a huge, slow ship whose fighters guard the sea
  // around it and which can launch transport planes.
  AircraftCarrier = "Aircraft Carrier",
  // Farms speed up troop regrowth (cities raise the cap). Plains only.
  Farm = "Farm",
  // A missile submarine: torpedoes for ships, and salvos of cruise missiles
  // for coasts. Stealthy: hidden unless near enemy warships, ports or
  // airports, and revealed for a while when it fires.
  Submarine = "Submarine",
  // A gun on the coast: covers a round zone, walls its coasts and shells
  // enemy ships that come close.
  CoastalBattery = "Coastal Battery",
  // Regional resources (engine-lib/game/Resources.ts): gold every tick,
  // buildable only in the regions known for them.
  OilWell = "Oil Well",
  GasField = "Gas Field",
  GoldMine = "Gold Mine",
  GrainFields = "Grain Fields",
  UraniumMine = "Uranium Mine",
  Plantation = "Plantation",
  Fishery = "Fishery",
  RareEarthMine = "Rare Earth Mine",
  LumberCamp = "Lumber Camp",
  // Bought one by one, based at an airport or on a carrier: flies out to bomb
  // a point on the ground, then home to rearm (BomberExecution).
  Bomber = "Bomber",
  // What a submarine's salvo fires at a coast; nothing can shoot it down.
  CruiseMissile = "Cruise Missile",
  // The smallest missile, from any building, carrier or submarine: breaks
  // nothing, but what it hits stops working for a while (EmpRules.ts).
  EmpMissile = "EMP Missile",
  // Thrown from a coast to another over a narrow water (BridgeRules.ts): the
  // two banks then touch, for its owner and for everyone else.
  MilitaryBridge = "Military Bridge",
}

/** SovNation: the steps of a landing under a carrier (LandingExecution). */
export type LandingPhase = "sail" | "notice" | "boats" | "hold";

/** What its owner's screen shows of a landing under way. */
export interface LandingStatus {
  tile: number;
  phase: LandingPhase;
  /** Tick of its next step: the boats land, or fresh troops leave (0: not known). */
  until: Tick;
}

export enum TrainType {
  Engine = "Engine",
  TailEngine = "TailEngine",
  Carriage = "Carriage",
}

export const Nukes = unitTypeGroup([
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRVWarhead,
  UnitType.MIRV,
] as const);

export const BuildableAttacks = unitTypeGroup([
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRV,
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
  UnitType.Bomber,
  UnitType.EmpMissile,
] as const);

/** What takes soldiers over the sea. */
export const TROOP_CARRIERS = [
  UnitType.TransportShip,
  UnitType.TransportPlane,
] as const;

export const Structures = unitTypeGroup([
  UnitType.City,
  UnitType.DefensePost,
  UnitType.SAMLauncher,
  UnitType.MissileSilo,
  UnitType.Port,
  UnitType.Factory,
  UnitType.Airport,
  UnitType.Farm,
  UnitType.CoastalBattery,
  UnitType.OilWell,
  UnitType.GasField,
  UnitType.GoldMine,
  UnitType.GrainFields,
  UnitType.UraniumMine,
  UnitType.Plantation,
  UnitType.Fishery,
  UnitType.RareEarthMine,
  UnitType.LumberCamp,
  UnitType.MilitaryBridge,
] as const);

export const BuildMenus = unitTypeGroup([
  ...Structures.types,
  ...BuildableAttacks.types,
] as const);

export const PlayerBuildable = unitTypeGroup([
  ...BuildMenus.types,
  UnitType.TransportShip,
] as const);

export type PlayerBuildableUnitType = (typeof PlayerBuildable.types)[number];

export enum Relation {
  Hostile = 0,
  Distrustful = 1,
  Neutral = 2,
  Friendly = 3,
}

export class Nation {
  constructor(
    public readonly spawnCell: Cell | undefined,
    public readonly playerInfo: PlayerInfo,
  ) {}
}

export class Cell {
  public index: number;

  private strRepr: string;

  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {
    this.strRepr = `Cell[${this.x},${this.y}]`;
  }

  pos(): MapPos {
    return {
      x: this.x,
      y: this.y,
    };
  }

  toString(): string {
    return this.strRepr;
  }
}

export enum TerrainType {
  Plains,
  Highland,
  Mountain,
  Ocean,
  Impassable,
}

export enum PlayerType {
  Bot = "BOT",
  Human = "HUMAN",
  Nation = "NATION",
}

export class PlayerInfo {
  public readonly displayName: string;

  constructor(
    public readonly name: string,
    public readonly playerType: PlayerType,
    // null if tribe.
    public readonly clientID: ClientID | null,
    // TODO: make player id the small id
    public readonly id: PlayerID,
    public readonly isLobbyCreator: boolean = false,
    public readonly clanTag: string | null = null,
    public readonly friends: ClientID[] = [],
    // Server-pinned team slot (index into the game's team list) for
    // matchmade team games; null = assign normally.
    public readonly teamIndex: number | null = null,
    // Manifest flag code (e.g. "in", "pk") for PlayerType.Nation players.
    // Carried from the map manifest through to the client so it can render
    // the correct flag even when multiple nations on a map share a display
    // name (e.g. India's and Pakistan's "Punjab").
    public readonly nationFlag: string | null = null,
  ) {
    this.displayName = formatPlayerDisplayName(this.name, this.clanTag);
  }
}

export interface TerraNullius {
  isPlayer(): false;
  id(): null;
  clientID(): ClientID;
  smallID(): number;
}

export interface PlayerActions {
  canAttack: boolean;
  buildableUnits: BuildableUnit[];
  canSendEmojiAllPlayers: boolean;
  canEmbargoAll?: boolean;
  interaction?: PlayerInteraction;
}

/**
 * SovNation: what a click would do now, worked out by the very functions the
 * attack goes through (engine's GroundForecast). To be read, never to be
 * acted on.
 */
export interface ClickForecast {
  /** The soldiers who would leave. 0: none can walk there. */
  sent: number;
  /** Those the front it would strengthen has already, there or on the way. */
  joined: number;
  /** Seconds until the last of them all is there. */
  seconds: number;
  /** That would be one front too many: nobody would leave. */
  full: boolean;
  /** Once they are all there. Null on free land. */
  battle: {
    /** The defenders around that front. */
    theirs: number;
    /** A defence post makes some of them count double. */
    post: boolean;
    /** Attackers for each defender, the ground counted (verdictOf). */
    ratio: number;
  } | null;
}

/** SovNation: what makes a tile harder to take than a plain, or easier. */
export interface Hardship {
  what: "highland" | "mountain" | "post" | "traitor" | "ships" | "held_ships";
  /** Attackers each soldier who holds it is worth, and times slower it goes. */
  worth: number;
  slow: number;
}

/**
 * SovNation: what a ground attack would cost on a tile, from the same
 * functions. To be read, never to be acted on.
 */
export interface GroundForecast {
  /** An attack of this country can reach the tile's owner by land. */
  open: boolean;
  /** What closes all of the border by which it would (engine-lib's
   *  ClosedGround), null when nothing does. */
  shut: "flood" | "sandstorm" | "fire" | null;
  /** The soldiers who would be at that front. */
  troops: number;
  /** What it loses for each tile of free land; what both sides lose in a
   *  second at a front. */
  loss: number;
  kill: number;
  /** Tiles the front moves forward in a second. */
  pace: number;
  /** For whoever attacks that very tile. */
  hardships: Hardship[];
}

export interface BuildableUnit {
  canBuild: TileRef | false;
  // unit id of the existing unit that can be upgraded, or false if it cannot be upgraded.
  canUpgrade: number | false;
  type: PlayerBuildableUnitType;
  cost: Gold;
  // Cumulative cost of upgrading 1..MAX_UPGRADE_AMOUNT times (upgrade costs
  // escalate per level, so a bulk total is NOT cost * amount). Only set when
  // canUpgrade is not false.
  upgradeCosts?: Gold[];
  overlappingRailroads: TileRef[];
  ghostRailPaths: TileRef[][];
  /** EMP missile only: what it would hit, or why none leaves. */
  emp?: EmpAim;
  /** SovNation: the military bridge a click there would throw, or why none. */
  bridge?: BridgeAim;
}

/** SovNation: why no EMP missile can be sent at a spot (engine's EmpShot). */
export type EmpBlock =
  | "no_target"
  | "ally"
  | "peace"
  | "truce"
  | "off"
  | "sheltered"
  | "too_many"
  | "too_far"
  | "reloading";

export interface EmpAim {
  /** The building it is aimed at, if there is one near the spot. */
  target: TileRef | null;
  block: EmpBlock | null;
  /** Tick from which the block is over, 0 when that is not known. */
  until: Tick;
}

/** SovNation: why no military bridge goes up at a spot (BridgeRules). */
export type BridgeBlock =
  /** No coast of ours near the click. */
  | "no_bank"
  /** The nearest land across is too far away. */
  | "too_wide"
  /** Our coast there is taken by other buildings. */
  | "crowded"
  /** The land across is ours too, or an ally's. */
  | "own"
  | "ally"
  /** At peace with the country across. */
  | "peace"
  /** Another continent: it takes a carrier, as a landing does. */
  | "carrier";

export interface BridgeAim {
  /** Its two ends: our bank, and the land across (null when it is blocked). */
  near: TileRef | null;
  far: TileRef | null;
  block: BridgeBlock | null;
}

// Total price of buying `amount` of a buildable in one intent. Upgrades use
// the escalating totals from core; flat-cost units (nukes) scale linearly.
export function bulkCost(bu: BuildableUnit, amount: number): Gold {
  return bu.upgradeCosts?.[amount - 1] ?? bu.cost * BigInt(amount);
}

// Largest amount (up to MAX_UPGRADE_AMOUNT) whose bulk total fits in `gold`.
// 0 when not even a single purchase is affordable.
export function maxBulkAmount(bu: BuildableUnit, gold: Gold): number {
  let max = 0;
  for (let n = 1; n <= MAX_UPGRADE_AMOUNT; n++) {
    // Never price upgrades past the shipped totals — beyond the array,
    // bulkCost would silently fall back to linear pricing.
    if (bu.upgradeCosts !== undefined && n > bu.upgradeCosts.length) {
      break;
    }
    if (bulkCost(bu, n) > gold) {
      break;
    }
    max = n;
  }
  return max;
}

// Fixed mid-ladder steps for the bulk menus. Bombs come in smaller batches
// than structure upgrades — x2 is the standard play against a single SAM.
export const NUKE_BULK_STEPS: readonly number[] = [2, 5];

export const STRUCTURE_BULK_STEPS: readonly number[] = [5, 10];

export interface PlayerProfile {
  relations: Record<number, Relation>;
  alliances: number[];
  /** SovNation: a nation's temper and how it looks at each person. */
  stance?: NationStanceView;
}

/** SovNation rapport de force: how a nation goes about its neighbours. */
export type NationTemperament =
  | "conqueror"
  | "builder"
  | "opportunist"
  | "guardian";

/**
 * SovNation rapport de force: how a nation looks at a person right now.
 * atWar: attacking them or massing troops to. vengeful: they took its
 * land lately. watching: they are the neighbour it would attack next.
 * afraid: they are too strong, beat it lately, or are the conqueror
 * everyone fears. tired: it lost too many troops to start a war. calm:
 * none of these.
 */
export type NationMood =
  | "atWar"
  | "vengeful"
  | "watching"
  | "afraid"
  | "tired"
  | "calm";

export interface NationStanceView {
  temperament: NationTemperament;
  /** One of the few nations that play for the win (GreatPowers.ts). */
  power?: boolean;
  /** Keyed by the person's small id. */
  moods: Record<number, NationMood>;
}

export interface PlayerBorderTiles {
  borderTiles: ReadonlySet<TileRef>;
}

/**
 * The humans' stats as they stand right now, for the client's provisional XP
 * figure (src/client/ProvisionalXp.ts): the player's own XP is scored from
 * the same per-player stats the end-of-game record carries, and in FFA from
 * who went out before them. Built by the engine's humanStatsSnapshot().
 */
export interface HumanStatsSnapshot extends HumanDisconnects {
  // Every human's stats, keyed by clientID: the object the archived record
  // carries per player (players who never spawned have none).
  stats: AllPlayersStats;
}

/**
 * Just the snapshot's tick and who is disconnected, without the stats: what
 * the client needs at the end of the game, where it has the stats from the
 * Win update already. Built by the engine's humanDisconnects().
 */
export interface HumanDisconnects {
  // The tick the snapshot was taken at.
  tick: number;
  // Humans whose connection is currently marked lost: clientID -> the tick
  // it was. The API reads a player who never came back as having left then.
  disconnectedAt: Record<ClientID, number>;
}

export interface AllianceInfo {
  expiresAt: Tick;
  inExtensionWindow: boolean;
  myPlayerAgreedToExtend: boolean;
  otherAgreedToExtend: boolean;
  canExtend: boolean;
}

/**
 * SovNation: what weighs most when a nation says yes or no to a peace. The
 * player reads it (peace.reason.*), so each one is something they can see
 * and act on.
 */
export const PEACE_REASONS = [
  // It leans towards peace because...
  "tired", // it threw most of its troops into wars lately
  "losing", // it is losing land in this war
  "outmatched", // the other is stronger, or about to break through
  "other_wars", // it fights others too
  "common_fear", // someone else took so much land that it fears them more
  "stalemate", // this war drags on and moves nothing
  "calm", // it had nothing much to gain
  // It leans towards war because...
  "winning", // it is taking land in this war
  "stronger", // it is far stronger
  "ambition", // it wants to grow: a conqueror, a great power
  "revenge", // it wants back the land it lost to them
  "too_soon", // this war has just begun
  "bomb_sent", // its own bomb is in the air
  "broken_peace", // they went back to war after an earlier peace
  "too_big", // they are close to winning the game
  "opening", // they are in trouble: attacked by others, short of troops
  "prey", // they sit on their land and take nothing
] as const;
export type PeaceReason = (typeof PEACE_REASONS)[number];

/** How a nation leans, before it is asked. */
export type PeaceLean = "open" | "hesitant" | "closed";

/** Why a country cannot offer peace to another right now. */
export type PeaceBlock =
  | "not_at_war"
  /** An offer waits for its answer. */
  | "waiting"
  /** They said no a moment ago. */
  | "refused";

/** SovNation: war and peace between a person and the country they look at. */
export interface PeaceInfo {
  /** The war there is between the two, if any. */
  war: {
    since: Tick;
    startedByMe: boolean;
    /** Tiles I took from them, and they from me, since it began. */
    taken: number;
    lost: number;
  } | null;
  /** The tick the peace between the two ends, 0 without one. */
  peaceUntil: Tick;
  /** They offered me peace and wait for my answer. */
  offered: boolean;
  /** Why I cannot offer peace now, null when I can. */
  block: PeaceBlock | null;
  /** The tick a "waiting" or "refused" block ends. */
  blockUntil: Tick;
  /** How a nation would answer, and what weighs most. */
  lean?: PeaceLean;
  reason?: PeaceReason;
}

/** SovNation: a person's own wars and peaces, for their screen. */
export interface Diplomacy {
  /** Small ids of the countries they are at war with. */
  wars: number[];
  peaces: { with: number; until: Tick }[];
  /** Offers of peace waiting for their answer. */
  offers: { from: number; until: Tick }[];
}

export interface PlayerInteraction {
  sharedBorder: boolean;
  canSendEmoji: boolean;
  canSendAllianceRequest: boolean;
  canBreakAlliance: boolean;
  canTarget: boolean;
  canDonateGold: boolean;
  canDonateTroops: boolean;
  /** SovNation: ticks before I can give to them again, 0 when I can. */
  donationWait?: Tick;
  canEmbargo: boolean;
  allianceInfo?: AllianceInfo;
  /** SovNation: absent with a tribe, an ally or a teammate. */
  peace?: PeaceInfo;
}

export interface EmojiMessage {
  message: string;
  senderID: number;
  recipientID: number | typeof AllPlayers;
  createdAt: Tick;
}

export enum MessageType {
  ATTACK_FAILED,
  ATTACK_CANCELLED,
  ATTACK_REQUEST,
  CONQUERED_PLAYER,
  MIRV_INBOUND,
  NUKE_INBOUND,
  NUKE_DETONATED,
  HYDROGEN_BOMB_INBOUND,
  NAVAL_INVASION_INBOUND,
  SAM_MISS,
  SAM_HIT,
  CAPTURED_ENEMY_UNIT,
  UNIT_DESTROYED,
  ALLIANCE_ACCEPTED,
  ALLIANCE_REJECTED,
  ALLIANCE_REQUEST,
  ALLIANCE_BROKEN,
  ALLIANCE_EXPIRED,
  DONATION_SENT,
  DONATION_RECEIVED,
  CHAT,
  RENEW_ALLIANCE,
  WORLD_EVENT,
  /** SovNation: someone started a land attack on me (client-side). */
  UNDER_ATTACK,
  /** SovNation: an offer of peace, its answer, a peace signed or over. */
  PEACE,
  /** SovNation: something was done to a country in the shadows (Influence). */
  INFLUENCE,
}

// Message categories used for filtering events in the EventsDisplay
export enum MessageCategory {
  ATTACK = "ATTACK",
  NUKE = "NUKE",
  ALLIANCE = "ALLIANCE",
  TRADE = "TRADE",
  CHAT = "CHAT",
  WORLD = "WORLD",
}

// Ensures that all message types are included in a category
export const MESSAGE_TYPE_CATEGORIES: Record<MessageType, MessageCategory> = {
  [MessageType.ATTACK_FAILED]: MessageCategory.ATTACK,
  [MessageType.ATTACK_CANCELLED]: MessageCategory.ATTACK,
  [MessageType.ATTACK_REQUEST]: MessageCategory.ATTACK,
  [MessageType.CONQUERED_PLAYER]: MessageCategory.ATTACK,
  [MessageType.MIRV_INBOUND]: MessageCategory.NUKE,
  [MessageType.NUKE_INBOUND]: MessageCategory.NUKE,
  [MessageType.NUKE_DETONATED]: MessageCategory.NUKE,
  [MessageType.HYDROGEN_BOMB_INBOUND]: MessageCategory.NUKE,
  [MessageType.NAVAL_INVASION_INBOUND]: MessageCategory.ATTACK,
  [MessageType.SAM_MISS]: MessageCategory.ATTACK,
  [MessageType.SAM_HIT]: MessageCategory.ATTACK,
  [MessageType.CAPTURED_ENEMY_UNIT]: MessageCategory.ATTACK,
  [MessageType.UNIT_DESTROYED]: MessageCategory.ATTACK,
  [MessageType.ALLIANCE_ACCEPTED]: MessageCategory.ALLIANCE,
  [MessageType.ALLIANCE_REJECTED]: MessageCategory.ALLIANCE,
  [MessageType.ALLIANCE_REQUEST]: MessageCategory.ALLIANCE,
  [MessageType.ALLIANCE_BROKEN]: MessageCategory.ALLIANCE,
  [MessageType.ALLIANCE_EXPIRED]: MessageCategory.ALLIANCE,
  [MessageType.RENEW_ALLIANCE]: MessageCategory.ALLIANCE,
  [MessageType.DONATION_SENT]: MessageCategory.TRADE,
  [MessageType.DONATION_RECEIVED]: MessageCategory.TRADE,
  [MessageType.CHAT]: MessageCategory.CHAT,
  [MessageType.WORLD_EVENT]: MessageCategory.WORLD,
  [MessageType.UNDER_ATTACK]: MessageCategory.ATTACK,
  [MessageType.PEACE]: MessageCategory.ALLIANCE,
  [MessageType.INFLUENCE]: MessageCategory.ATTACK,
} as const;

/**
 * Get the category of a message type
 */
export function getMessageCategory(messageType: MessageType): MessageCategory {
  return MESSAGE_TYPE_CATEGORIES[messageType];
}

export interface NameViewData {
  x: number;
  y: number;
  size: number;
}

export function formatPlayerDisplayName(
  username: string,
  clanTag?: string | null,
): string {
  return clanTag ? `[${clanTag}] ${username}` : username;
}
