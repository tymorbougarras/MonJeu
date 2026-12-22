import { CheatRules } from "@sovnation/engine-api/Cheats";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameID } from "@sovnation/engine-api/Schemas";
import { SALVO_NOTICE_TICKS } from "@sovnation/engine-lib/game/StrikeRules";
import { z } from "zod";
import type { Execution, Game, Player } from "../../game/Game";
import { canBuildTransportShip } from "../../game/TransportShipUtils";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
} from "../../snapshot/SnapshotContext";
import { AttackExecution } from "../AttackExecution";
import { NationExecution } from "../NationExecution";
import { TransportShipExecution } from "../TransportShipExecution";
import { nationExecution, nationOf } from "./CheatLand";

/** Endless gold is filled up to this whenever half of it is spent. */
export const CHEAT_FULL_GOLD = 1_000_000_000n;
/** Every nation united against the player attacks them this often. */
const RAID_TICKS = 150;
/** Share of its army each of these attacks takes. */
const RAID_SHARE = 0.4;
/** Boats of one nation at sea at once, for it. */
const RAID_BOATS = 2;
/** What the reload of a launcher is emptied of. */
const LOADED_TYPES = [
  UnitType.MissileSilo,
  UnitType.SAMLauncher,
  UnitType.Submarine,
  UnitType.Bomber,
] as const;

/**
 * SovNation: keeps the test panel's switches true, tick after tick: chests
 * and barracks full, launchers loaded, everyone at the player's throat, a
 * nation's mind at the helm. There is one while any switch is on; the rules
 * read straight from the config (Config.cheatApplies) need nobody.
 */
export class CheatDirectorExecution implements Execution {
  private active = true;
  private mg: Game;

  constructor(private gameID: GameID) {}

  /** Makes sure a game with switches on has its director. */
  static ensure(mg: Game, gameID: GameID): void {
    if (mg.config().cheats() === undefined) return;
    if (mg.executions().some((e) => e instanceof CheatDirectorExecution)) {
      return;
    }
    mg.addExecution(new CheatDirectorExecution(gameID));
  }

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
  }

  tick(ticks: number): void {
    const cheats = this.mg.config().cheats();
    this.pilot(cheats?.autoplay === true);
    if (cheats === undefined) {
      this.active = false;
      return;
    }
    if (cheats.gold !== undefined || cheats.troops !== undefined) this.fill();
    if (cheats.ready !== undefined) this.reload(ticks, cheats);
    if (cheats.aggro === "everyone") this.raid(ticks);
  }

  private fill(): void {
    const config = this.mg.config();
    for (const p of this.mg.players()) {
      if (config.cheatApplies("gold", p) && p.gold() < CHEAT_FULL_GOLD / 2n) {
        p.setGold(CHEAT_FULL_GOLD);
      }
      if (config.cheatApplies("troops", p)) {
        const missing = config.maxTroops(p) - config.heldTroops(p);
        if (missing > 0) p.addTroops(missing);
      }
    }
  }

  private reload(ticks: number, cheats: CheatRules): void {
    const config = this.mg.config();
    for (const unit of this.mg.units(LOADED_TYPES)) {
      const queue = unit.missileTimerQueue();
      if (queue.length === 0 || !config.cheatApplies("ready", unit.owner())) {
        continue;
      }
      // A submarine stays up until its salvo has left, a bomber busy until
      // it is home: that is their weakness, not their reload.
      if (
        unit.type() === UnitType.Submarine &&
        ticks - queue[0] <= SALVO_NOTICE_TICKS
      ) {
        continue;
      }
      if (
        unit.type() === UnitType.Bomber &&
        (unit.targetTile() !== undefined || unit.isTargetable())
      ) {
        continue;
      }
      while (unit.missileTimerQueue().length > 0) unit.reloadMissile();
    }
    // Offers of peace: a no is forgotten at once.
    if (cheats.ready === "nations") return;
    const me = this.person();
    if (me === null) return;
    for (const other of this.mg.players()) {
      if (other !== me) this.mg.wars().forgetRefusal(me, other);
    }
  }

  private raid(ticks: number): void {
    const me = this.person();
    if (me === null || !me.isAlive()) return;
    for (const p of this.mg.players()) {
      if (
        p.type() !== PlayerType.Nation ||
        (ticks + p.smallID() * 7) % RAID_TICKS !== 0 ||
        this.mg.config().isCheatFrozen(p) ||
        p.isFriendly(me)
      ) {
        continue;
      }
      this.sendAt(p, me);
    }
  }

  private sendAt(p: Player, me: Player): void {
    const mg = this.mg;
    mg.wars().tearUp(p, me);
    const troops = Math.floor(p.troops() * RAID_SHARE);
    if (troops < 1) return;
    if (p.sharesBorderWith(me)) {
      if (p.outgoingAttacks().some((a) => a.target() === me)) return;
      mg.addExecution(new AttackExecution(troops, p, me.id(), null));
      return;
    }
    if (p.unitCount(UnitType.TransportShip) >= RAID_BOATS) return;
    // A stretch of the player's coast, another one each time.
    const border = [...me.borderTiles()].filter((t) => mg.isShore(t));
    if (border.length === 0) return;
    const beach = border[(mg.ticks() * 31 + p.smallID() * 17) % border.length];
    if (canBuildTransportShip(mg, p, beach) === false) return;
    mg.addExecution(new TransportShipExecution(p, beach, troops / 2));
  }

  /** Hands the player's country to a nation's mind, or takes it back. */
  private pilot(on: boolean): void {
    const me = this.person();
    if (me === null) return;
    const exec = nationExecution(this.mg, me);
    if (on && exec === null && me.isAlive()) {
      this.mg.addExecution(
        new NationExecution(this.gameID, nationOf(this.mg, me)),
      );
    } else if (!on && exec !== null) {
      this.mg.removeExecution(exec);
    }
  }

  private person(): Player | null {
    return (
      this.mg.allPlayers().find((p) => p.type() === PlayerType.Human) ?? null
    );
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(): ExecRecord {
    return CheatDirectorSnapshot.write({
      active: this.active,
      initialized: this.mg !== undefined,
      gameID: this.gameID,
    });
  }

  restoreSnapshot(s: CheatDirectorState, r: SnapshotReader): void {
    this.active = s.active;
    if (s.initialized) this.mg = r.game;
    this.gameID = s.gameID;
  }
}

const CheatDirectorStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  gameID: z.string(),
});
type CheatDirectorState = z.infer<typeof CheatDirectorStateSchema>;

export const CheatDirectorSnapshot = execSnapshotType({
  name: "CheatDirector",
  version: 1,
  schema: CheatDirectorStateSchema,
  cls: () => CheatDirectorExecution,
});
