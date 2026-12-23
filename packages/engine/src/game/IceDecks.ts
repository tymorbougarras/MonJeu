import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { renderTroops } from "@sovnation/engine-lib/Format";
import type { FootWays } from "@sovnation/engine-lib/game/FootWays";
import { armyField } from "./ArmyField";
import type { Attack, Game, Player } from "./Game";

/** Part of an attack that is on the ice when all its front is beyond it. */
const ON_THE_ICE = 0.5;
/** Fewer troops lost than this (share of the army) is not worth a word. */
const WORD_SHARE = 0.01;

/** Both banks in one number: a map has fewer than 2^26 tiles. */
function keyOf(near: TileRef, far: TileRef): number {
  return near * 0x4000000 + far;
}

/** A way over the ice whose two banks one country holds. */
interface IceDeck {
  near: TileRef;
  far: TileRef;
  holder: number;
  /** The army cells under it (ArmyField), each once. */
  cells: readonly number[];
}

/**
 * The ice as ground: over a frozen sea or river too wide to step across, the
 * army of whoever holds both banks walks on it as on its own land, as it does
 * on a military bridge (Bridges). Changed only by step(), on the ticks of
 * SeasonExecution, and when the ice breaks.
 */
export class IceDecks {
  /** By the two banks (keyOf): the numbers of the ways change each time land
   *  is blown away, and the decks stay where they are. */
  private readonly decks = new Map<number, IceDeck>();
  /** The ways last looked at. */
  private ways: FootWays | null = null;
  /** Of those, the ways with army cells under them that touch neither bank:
   *  their number, by their banks. */
  private wide: ReadonlyMap<number, number> = new Map();

  constructor(private readonly mg: Game) {}

  held(): Iterable<Readonly<IceDeck>> {
    return this.decks.values();
  }

  /** Follows what froze, what thawed, and who holds the banks now. */
  step(): void {
    const ways = this.mg.footWays();
    if (ways === null || armyField(this.mg) === null) return;
    this.know(ways);
    for (const [key, deck] of [...this.decks]) {
      if (this.holderOf(ways, this.wide.get(key)!) !== deck.holder) {
        this.drop(key);
      }
    }
    for (const [key, way] of this.wide) {
      if (this.decks.has(key)) continue;
      const holder = this.holderOf(ways, way);
      if (holder !== 0) this.lay(ways, way, holder);
    }
  }

  /** After a restore, before the army's land is counted: those held then. */
  restore(held: readonly { near: TileRef; far: TileRef; holder: number }[]) {
    const ways = this.mg.footWays();
    if (ways === null || held.length === 0) return;
    this.know(ways);
    for (const { near, far, holder } of held) {
      const way = this.wide.get(keyOf(near, far));
      if (way !== undefined) this.lay(ways, way, holder);
    }
  }

  /** The deck between these banks is gone, and what stood on it with it. */
  sink(
    near: TileRef,
    far: TileRef,
  ): { holder: number; cells: readonly number[] } | null {
    const key = keyOf(near, far);
    const deck = this.decks.get(key);
    if (deck === undefined) return null;
    this.drop(key);
    return deck;
  }

  private know(ways: FootWays): void {
    if (this.ways === ways) return;
    this.ways = ways;
    const wide = new Map<number, number>();
    for (let way = 0; way < ways.size; way++) {
      if (this.isWide(ways, way)) wide.set(keyOf(...ways.banks(way)), way);
    }
    this.wide = wide;
    for (const key of [...this.decks.keys()]) {
      if (!wide.has(key)) this.drop(key);
    }
  }

  private isWide(ways: FootWays, way: number): boolean {
    const field = armyField(this.mg)!;
    const [near, far] = ways.banks(way);
    return field.cheb(field.cellOf(near), field.cellOf(far)) > 1;
  }

  private holderOf(ways: FootWays, way: number): number {
    if (!ways.open(way)) return 0;
    const map = this.mg.map();
    const [near, far] = ways.banks(way);
    const holder = map.ownerID(near);
    return holder === map.ownerID(far) ? holder : 0;
  }

  private lay(ways: FootWays, way: number, holder: number): void {
    const field = armyField(this.mg)!;
    const cells = new Set<number>();
    ways.eachTile(way, (tile) => cells.add(field.cellOf(tile)));
    const [near, far] = ways.banks(way);
    const deck = { near, far, holder, cells: [...cells] };
    this.decks.set(keyOf(near, far), deck);
    field.changeDeck(deck.cells, 0, holder);
  }

  private drop(key: number): void {
    const deck = this.decks.get(key)!;
    this.decks.delete(key);
    armyField(this.mg)!.changeDeck(deck.cells, deck.holder, 0);
  }
}

const store = new WeakMap<Game, IceDecks>();

export function iceDecks(mg: Game): IceDecks {
  let all = store.get(mg);
  if (all === undefined) {
    all = new IceDecks(mg);
    store.set(mg, all);
  }
  return all;
}

/**
 * These ways over the ice were just broken: the troops standing there are
 * lost, and so are those of an attack that was crossing.
 */
export function iceGaveWay(
  mg: Game,
  ways: FootWays,
  broken: readonly number[],
  at: TileRef,
): void {
  const lost = new Map<Player, number>();
  const lose = (player: Player, troops: number) => {
    lost.set(player, (lost.get(player) ?? 0) + troops);
  };
  const sunk = new Map<number, Set<number>>();
  for (const way of broken) {
    const deck = iceDecks(mg).sink(...ways.banks(way));
    if (deck === null) continue;
    const cells = sunk.get(deck.holder) ?? new Set<number>();
    for (const cell of deck.cells) cells.add(cell);
    sunk.set(deck.holder, cells);
  }
  for (const [holder, cells] of sunk) {
    const player = mg.playerBySmallID(holder);
    if (!player.isPlayer()) continue;
    lose(player as Player, armyField(mg)!.drown(player as Player, [...cells]));
  }
  for (const [attack, front] of crossing(mg, ways, broken)) {
    const share = Math.min(1, front / Math.max(1, attack.borderSize()));
    const dead = Math.floor(attack.atFront() * share * ON_THE_ICE);
    if (dead < 1) continue;
    attack.setTroops(attack.troops() - dead);
    lose(attack.attacker(), dead);
  }
  for (const [player, troops] of lost) {
    if (player.type() !== PlayerType.Human) continue;
    if (troops < Math.max(1, player.troops() * WORD_SHARE)) continue;
    mg.displayMessage(
      "events_display.ice_gave_way",
      MessageType.UNIT_DESTROYED,
      player.id(),
      undefined,
      { troops: renderTroops(troops) },
      undefined,
      undefined,
      at,
    );
  }
}

/** The attacks whose front lies beyond these ways, and how much of it. */
function crossing(
  mg: Game,
  ways: FootWays,
  broken: readonly number[],
): Map<Attack, number> {
  const fronts = new Map<Attack, Set<TileRef>>();
  const look = (from: TileRef, to: TileRef) => {
    const attacker = mg.owner(from);
    if (!attacker.isPlayer()) return;
    const defender = mg.owner(to);
    for (const attack of (attacker as Player).outgoingAttacks()) {
      if (attack.target() !== defender || !attack.borderTiles().has(to)) {
        continue;
      }
      const front = fronts.get(attack) ?? new Set<TileRef>();
      front.add(to);
      fronts.set(attack, front);
    }
  };
  for (const way of broken) {
    const [near, far] = ways.banks(way);
    if (mg.ownerID(near) === mg.ownerID(far)) continue;
    look(near, far);
    look(far, near);
  }
  return new Map([...fronts].map(([attack, front]) => [attack, front.size]));
}
