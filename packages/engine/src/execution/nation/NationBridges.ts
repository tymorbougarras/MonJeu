import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { BRIDGE_SPAN } from "@sovnation/engine-lib/game/BridgeRules";
import { ClosedBy } from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { armyField, LOCAL_RADIUS } from "../../game/ArmyField";
import { bridgeAim, bridges } from "../../game/Bridges";
import type { Game, Player, Unit } from "../../game/Game";
import { ArmyExecution } from "../ArmyExecution";
import { isWalledCoast } from "../CoastalBatteryExecution";
import { ConstructionExecution } from "../ConstructionExecution";
import { DeleteUnitExecution } from "../DeleteUnitExecution";
import type { NationEmp } from "./NationEmp";
import type { NationSavings } from "./NationSavings";

/**
 * How nations use military bridges. To attack: when the war they decided on
 * is across a narrow water, some of them throw a bridge instead of sending a
 * boat, always (from Medium) where a coastal battery would halve the landing.
 * Once it is open the two countries touch, and they attack as over any
 * border. To defend: soldiers wait on the bank a bridge is being thrown to, an
 * EMP missile closes the bridge an enemy attacks over,
 * and they pull down one of their own that a stronger enemy could come by.
 *
 * Stateless, all randomness from the nation's own PseudoRandom: it needs no
 * snapshot of its own.
 */
interface BridgeTuning {
  /** 1 in N of its attacks over a narrow water goes by a bridge. */
  odds: number;
  /** Looks at the batteries, and for the bank with the fewest troops. */
  careful: boolean;
  /** Banks it compares to find that one. */
  looks: number;
  /** 1 in N attack ticks a bridge is a danger: does something about it. */
  answerOdds: number;
  /** Share of its army that waits where a bridge comes down. */
  guards: number;
}

export const BRIDGE_TUNING: Record<Difficulty, BridgeTuning> = {
  [Difficulty.Easy]: {
    odds: 4,
    careful: false,
    looks: 1,
    answerOdds: 6,
    guards: 0,
  },
  [Difficulty.Medium]: {
    odds: 3,
    careful: true,
    looks: 2,
    answerOdds: 3,
    guards: 0.15,
  },
  [Difficulty.Hard]: {
    odds: 2,
    careful: true,
    looks: 4,
    answerOdds: 2,
    guards: 0.22,
  },
  [Difficulty.Impossible]: {
    odds: 2,
    careful: true,
    looks: 6,
    answerOdds: 1,
    guards: 0.3,
  },
};

/** A bridge open for less than this (20 s) still waits for the attack it is for. */
const FOLLOW_TICKS = 200;
/** Two banks compared are at least this far apart (tiles). */
const LOOK_APART = 20;
/** An enemy with this many times our troops is not one to leave a bridge to. */
const STRONGER = 1.2;
/** An enemy this close to a bridge's bank is what the bridge feeds (tiles). */
const BANK_REACH = 24;
const BANK_STEP = 4;

export class NationBridges {
  private readonly tuning: BridgeTuning;

  constructor(
    private random: PseudoRandom,
    private game: Game,
    private player: Player,
    private savings: NationSavings | null,
    private emp: NationEmp | null,
  ) {
    this.tuning = BRIDGE_TUNING[game.config().gameConfig().difficulty];
  }

  /**
   * Throws a bridge to `target`, across the water between `ours` and `theirs`
   * (their shores): true when it does, or when one is on its way already.
   */
  throwTo(
    target: Player,
    shores: () => { ours: readonly TileRef[]; theirs: readonly TileRef[] },
  ): boolean {
    const { game, player } = this;
    if (
      target.type() === PlayerType.Bot ||
      game.config().isUnitDisabled(UnitType.MilitaryBridge)
    ) {
      return false;
    }
    if (this.awaitsOneTo(target)) return true;
    const cost = game.unitInfo(UnitType.MilitaryBridge).cost(game, player);
    const budget = this.savings?.budget(UnitType.MilitaryBridge);
    if ((budget ?? player.gold()) < cost) return false;
    const wanted = this.random.chance(this.tuning.odds);
    if (!wanted && !this.tuning.careful) return false;
    const { ours, theirs } = shores();
    const spot = this.bestSpot(target, ours, theirs, wanted);
    if (spot === null) return false;
    game.addExecution(
      new ConstructionExecution(player, UnitType.MilitaryBridge, spot),
    );
    return true;
  }

  private awaitsOneTo(target: Player): boolean {
    return this.player.units(UnitType.MilitaryBridge).some((b) => {
      const far = b.targetTile();
      return (
        b.isUnderConstruction() &&
        !b.isConverting() &&
        far !== undefined &&
        this.game.owner(far) === target
      );
    });
  }

  /** Those a bridge of ours just opened to, and we don't attack yet. */
  justOpenedTo(): Player[] {
    const { game, player } = this;
    const attacked = new Set(player.outgoingAttacks().map((a) => a.target()));
    const targets = new Set<Player>();
    for (const b of player.units(UnitType.MilitaryBridge)) {
      const open = bridges(game).of(b.id());
      if (open === null || game.ticks() - open.since > FOLLOW_TICKS) continue;
      const across = game.owner(open.far);
      if (across.isPlayer() && across !== player && !attacked.has(across)) {
        targets.add(across);
      }
    }
    return [...targets];
  }

  /** Where to throw it, or null: what the boats could do as well is left to them. */
  private bestSpot(
    target: Player,
    ours: readonly TileRef[],
    theirs: readonly TileRef[],
    wanted: boolean,
  ): TileRef | null {
    const { game, tuning } = this;
    const field = armyField(game);
    let best: TileRef | null = null;
    let fewest = Infinity;
    for (const spot of this.narrows(ours, theirs)) {
      const { far } = bridgeAim(game, this.player, spot);
      if (far === null || game.owner(far) !== target) continue;
      // Out of the water a bridge finds its way, not through fire or sand.
      if ((game.closedGround(far) ?? ClosedBy.Flood) !== ClosedBy.Flood) {
        continue;
      }
      if (!wanted && !isWalledCoast(game, target, far)) continue;
      const troops =
        tuning.careful && field !== null
          ? field.restNear(target, far, LOCAL_RADIUS)
          : 0;
      if (troops >= fewest) continue;
      best = spot;
      fewest = troops;
    }
    return best;
  }

  /** Spots of `theirs` a bridge could reach from `ours`, the nearest first. */
  private narrows(
    ours: readonly TileRef[],
    theirs: readonly TileRef[],
  ): TileRef[] {
    const { game } = this;
    const reach = BRIDGE_SPAN + 1;
    // Our shores by square of `reach` tiles: only the squares around one of
    // theirs are looked at.
    const squares = new Map<number, TileRef[]>();
    const wide = Math.ceil(game.width() / reach) + 2;
    const square = (x: number, y: number) =>
      (Math.floor(y / reach) + 1) * wide + Math.floor(x / reach) + 1;
    for (const t of ours) {
      const key = square(game.x(t), game.y(t));
      const list = squares.get(key);
      if (list === undefined) squares.set(key, [t]);
      else list.push(t);
    }
    const found: { tile: TileRef; d: number }[] = [];
    for (const t of theirs) {
      const at = square(game.x(t), game.y(t));
      let d = Infinity;
      for (let dy = -wide; dy <= wide; dy += wide) {
        for (let dx = -1; dx <= 1; dx++) {
          for (const o of squares.get(at + dy + dx) ?? []) {
            d = Math.min(d, game.euclideanDistSquared(o, t));
          }
        }
      }
      if (d <= reach * reach) found.push({ tile: t, d });
    }
    found.sort((a, b) => a.d - b.d || a.tile - b.tile);
    const picked: TileRef[] = [];
    for (const { tile } of found) {
      if (picked.length >= this.tuning.looks) break;
      if (picked.every((p) => game.manhattanDist(p, tile) >= LOOK_APART)) {
        picked.push(tile);
      }
    }
    return picked;
  }

  /** Called on the nation's attack ticks: shuts the bridges that let an enemy in. */
  defend(): void {
    const all = this.game.units(UnitType.MilitaryBridge);
    if (all.length === 0) return;
    const attackers = new Set(
      this.player.incomingAttacks().map((a) => a.attacker()),
    );
    for (const bridge of all) {
      const far = bridge.targetTile();
      if (far === undefined) continue;
      if (bridge.isUnderConstruction()) {
        if (this.guard(bridge, far)) return;
        continue;
      }
      const shut =
        bridge.owner() === this.player
          ? () => this.pullDown(bridge, far)
          : () =>
              attackers.has(bridge.owner()) &&
              (this.holdsLandBy(far) || this.holdsLandBy(bridge.tile())) &&
              this.random.chance(this.tuning.answerOdds) &&
              this.emp?.closeBridge(bridge) === true;
      if (shut()) return;
    }
  }

  /** Sends soldiers to its bank a bridge is being thrown to, if too few are
   *  there: whether it does. */
  private guard(bridge: Unit, far: TileRef): boolean {
    const { game, player } = this;
    const by = bridge.owner();
    if (
      this.tuning.guards === 0 ||
      bridge.isConverting() ||
      by === player ||
      game.owner(far) !== player ||
      player.isFriendly(by) ||
      game.wars().atPeace(player, by) ||
      !this.random.chance(this.tuning.answerOdds)
    ) {
      return false;
    }
    const wanted = Math.floor(player.troops() * this.tuning.guards);
    const there =
      armyField(game)?.restNear(player, far, LOCAL_RADIUS) ?? wanted;
    if (there >= wanted) return false;
    game.addExecution(new ArmyExecution(player, far, wanted - there));
    return true;
  }

  /**
   * Whether it pulls its own bridge down: the war it was for is over on our
   * side, not on that of a country with more troops than us. Once they are
   * over it, the bridge is theirs.
   */
  private pullDown(bridge: Unit, far: TileRef): boolean {
    const { game, player } = this;
    const across = game.owner(far);
    if (
      !this.tuning.careful ||
      bridge.isMarkedForDeletion() ||
      !player.canDeleteUnit() ||
      !across.isPlayer() ||
      across === player ||
      !game.wars().atWar(player, across) ||
      across.troops() < player.troops() * STRONGER ||
      player.outgoingAttacks().some((a) => a.target() === across) ||
      !this.random.chance(this.tuning.answerOdds)
    ) {
      return false;
    }
    game.addExecution(new DeleteUnitExecution(player, bridge.id()));
    return true;
  }

  /** Whether we hold land around `tile`: the bank they took, or are about to. */
  private holdsLandBy(tile: TileRef): boolean {
    const { game } = this;
    const me = this.player.smallID();
    const x0 = game.x(tile);
    const y0 = game.y(tile);
    for (let y = y0 - BANK_REACH; y <= y0 + BANK_REACH; y += BANK_STEP) {
      for (let x = x0 - BANK_REACH; x <= x0 + BANK_REACH; x += BANK_STEP) {
        if (game.isValidCoord(x, y) && game.ownerID(game.ref(x, y)) === me) {
          return true;
        }
      }
    }
    return false;
  }
}
