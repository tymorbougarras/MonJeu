import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type BridgeAim,
  type BridgeBlock,
  Structures,
  type Tick,
} from "@sovnation/engine-api/game/GameTypes";
import {
  bridgeCauseway,
  type BridgeSite,
  bridgeSiteAt,
  crossingLinks,
} from "@sovnation/engine-lib/game/BridgeRules";
import { landingRule } from "@sovnation/engine-lib/game/Continents";
import type { Game, Player } from "./Game";

/** A military bridge that is open: what it joins, and whose army walks on it. */
export interface OpenBridge extends BridgeSite {
  /** Its lanes, bank to bank (BridgeRules.bridgeLanes). */
  lanes: readonly (readonly [TileRef, TileRef])[];
  /** The army cells under it (ArmyField), each once. */
  cells: readonly number[];
  /** Who holds both banks, 0 when nobody does. */
  holder: number;
  /** Tick it last opened. */
  since: Tick;
}

/**
 * The military bridges open in one game (rules: engine-lib/game/BridgeRules).
 * Changed only by MilitaryBridgeExecution, on its ticks: what is read between
 * two of them, by the engine or for a player's screen, never moves it.
 */
export class Bridges {
  private readonly byId = new Map<number, OpenBridge>();
  /** What each keeps out of the floods, worked out when its lanes are. */
  private readonly causeways = new Map<number, ReadonlySet<TileRef>>();
  private sorted: readonly OpenBridge[] = [];

  constructor(private readonly mg: Game) {}

  /** Those open now, oldest first. */
  open(): readonly OpenBridge[] {
    return this.sorted;
  }

  /** The bridge of that unit id, null while it is closed. */
  of(id: number): OpenBridge | null {
    return this.byId.get(id) ?? null;
  }

  /** Those whose two banks one country holds. */
  decks(): readonly OpenBridge[] {
    return this.sorted.filter((b) => b.holder !== 0);
  }

  /** Whether one of them joins these two banks. */
  joins(a: TileRef, b: TileRef): boolean {
    return this.sorted.some(({ lanes }) =>
      lanes.some(([x, y]) => (x === a && y === b) || (x === b && y === a)),
    );
  }

  /** The land the open ones keep out of the floods (GameMap.isCauseway). */
  dryLand(): Iterable<ReadonlySet<TileRef>> {
    return this.causeways.values();
  }

  /** Opens the bridge `id`, changes it, or closes it (null). */
  set(id: number, bridge: OpenBridge | null): void {
    const before = this.byId.get(id);
    if (bridge === null) {
      if (before === undefined) return;
      this.byId.delete(id);
    } else {
      this.byId.set(id, bridge);
    }
    this.sorted = [...this.byId.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, b]) => b);
    if (before?.lanes === bridge?.lanes) return;
    if (bridge === null) this.causeways.delete(id);
    else {
      this.causeways.set(
        id,
        bridgeCauseway(this.mg.map(), bridge.near, bridge.far),
      );
    }
    this.mg.setCrossings(crossingLinks(this.sorted.flatMap((b) => b.lanes)), [
      ...this.causeways.values(),
    ]);
  }
}

const store = new WeakMap<Game, Bridges>();

export function bridges(mg: Game): Bridges {
  let all = store.get(mg);
  if (all === undefined) {
    all = new Bridges(mg);
    store.set(mg, all);
  }
  return all;
}

/** Says why no bridge of `player` may lead to some land, null when one may. */
export function bridgeJudge(
  mg: Game,
  player: Player,
): (far: TileRef) => BridgeBlock | null {
  const mayLand = landingRule(mg.map(), player);
  return (far) => {
    const across = mg.owner(far);
    if (across.isPlayer()) {
      if (player.isFriendly(across)) return "ally";
      if (mg.wars().atPeace(player, across)) return "peace";
    }
    return mayLand(far) ? null : "carrier";
  };
}

/** The bridge `player` would throw for a click at `click`, or why none. */
export function bridgeAim(mg: Game, player: Player, click: TileRef): BridgeAim {
  const none = { near: null, far: null };
  if (!mg.isValidRef(click)) return { ...none, block: "no_bank" };
  const minDist = mg.config().structureMinDist();
  const site = bridgeSiteAt(
    mg.map(),
    player.smallID(),
    click,
    bridgeJudge(mg, player),
    (near) =>
      !mg.anyUnitNearby(
        near,
        minDist,
        Structures.types,
        (u) => mg.euclideanDistSquared(u.tile(), near) < minDist * minDist,
        undefined,
        true,
      ),
  );
  return typeof site === "string"
    ? { ...none, block: site }
    : { near: site.near, far: site.far, block: null };
}
