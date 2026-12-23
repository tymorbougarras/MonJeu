import {
  ClientID,
  GameID,
  StampedIntent,
  Turn,
} from "@sovnation/engine-api/Schemas";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { simpleHash } from "@sovnation/engine-lib/Util";
import { Execution, Game } from "../game/Game";
import { AirliftExecution } from "./air/AirliftExecution";
import { BombRunExecution } from "./air/BombRunExecution";
import { AllianceExtensionExecution } from "./alliance/AllianceExtensionExecution";
import { AllianceRejectExecution } from "./alliance/AllianceRejectExecution";
import { AllianceRequestExecution } from "./alliance/AllianceRequestExecution";
import { BreakAllianceExecution } from "./alliance/BreakAllianceExecution";
import { ArmyExecution } from "./ArmyExecution";
import { AttackExecution } from "./AttackExecution";
import { BoatRetreatExecution } from "./BoatRetreatExecution";
import { BorderGarrisonExecution } from "./BorderGarrisonExecution";
import { CheatOrderExecution } from "./cheat/CheatOrderExecution";
import { CheatExecution } from "./CheatExecution";
import { ConstructionExecution } from "./ConstructionExecution";
import { CrowdControlExecution } from "./CrowdControlExecution";
import { DeleteUnitExecution } from "./DeleteUnitExecution";
import { DonateGoldExecution } from "./DonateGoldExecution";
import { DonateTroopsExecution } from "./DonateTroopExecution";
import { EmbargoAllExecution } from "./EmbargoAllExecution";
import { EmbargoExecution } from "./EmbargoExecution";
import { EmojiExecution } from "./EmojiExecution";
import {
  FleetChangeExecution,
  FleetOrderExecution,
  SinkShipExecution,
} from "./fleet/FleetOrderExecution";
import {
  InfluenceExecution,
  StopInfluenceExecution,
} from "./InfluenceExecution";
import { MarkDisconnectedExecution } from "./MarkDisconnectedExecution";
import { MoveWarshipExecution } from "./MoveWarshipExecution";
import { NationExecution } from "./NationExecution";
import { NoOpExecution } from "./NoOpExecution";
import { PauseExecution } from "./PauseExecution";
import { PeaceOfferExecution } from "./peace/PeaceOfferExecution";
import { PeaceReplyExecution } from "./peace/PeaceReplyExecution";
import { QuickChatExecution } from "./QuickChatExecution";
import { RetreatExecution } from "./RetreatExecution";
import { SpawnExecution } from "./SpawnExecution";
import { AirAssaultExecution } from "./strike/AirAssaultExecution";
import { CoastalStrikeExecution } from "./strike/CoastalStrikeExecution";
import { LandingExecution } from "./strike/LandingExecution";
import { SaturationExecution } from "./strike/SaturationExecution";
import { TargetPlayerExecution } from "./TargetPlayerExecution";
import { TransportShipExecution } from "./TransportShipExecution";
import { TribeSpawner } from "./TribeSpawner";
import { UpgradeStructureExecution } from "./UpgradeStructureExecution";
import { PlayerSpawner } from "./utils/PlayerSpawner";

export class Executor {
  // private random = new PseudoRandom(999)
  private random: PseudoRandom;

  constructor(
    private mg: Game,
    private gameID_: GameID,
    private clientID: ClientID | undefined,
    // Purchased bot tribe names drawn for this game (GameStartInfo.tribes).
    private purchasedTribeNames: string[] = [],
  ) {
    // Add one to avoid id collisions with tribes.
    this.random = new PseudoRandom(simpleHash(gameID_) + 1);
  }

  gameID(): GameID {
    return this.gameID_;
  }

  createExecs(turn: Turn): Execution[] {
    return turn.intents.map((i) => this.createExec(i));
  }

  createExec(intent: StampedIntent): Execution {
    const player = this.mg.playerByClientID(intent.clientID);
    if (!player) {
      console.warn(`player with clientID ${intent.clientID} not found`);
      return new NoOpExecution();
    }

    // create execution
    switch (intent.type) {
      case "attack": {
        return new AttackExecution(
          intent.troops,
          player,
          intent.targetID,
          null,
          true,
          intent.frontTile ?? null,
        );
      }
      case "cancel_attack":
        return new RetreatExecution(player, intent.attackID);
      case "cancel_boat":
        return new BoatRetreatExecution(player, intent.unitID);
      case "move_warship":
        return new MoveWarshipExecution(player, intent.unitIds, intent.tile);
      case "spawn":
        // fromIntent: this one came off the wire, so it is subject to the
        // spawn-phase gate that internal spawns are not.
        return new SpawnExecution(
          this.gameID_,
          player.info(),
          intent.tile,
          true,
        );
      case "boat":
        return new TransportShipExecution(player, intent.dst, intent.troops);
      case "army":
        return new ArmyExecution(
          player,
          intent.tile,
          intent.troops,
          intent.hold ?? null,
        );
      case "garrison":
        return new BorderGarrisonExecution(player, intent.troops);
      case "cheat":
        return new CheatExecution(player, intent.cheat);
      case "cheat_order":
        return new CheatOrderExecution(player, intent.order, this.gameID_);
      case "airlift":
        return new AirliftExecution(player, intent.tile, intent.troops);
      case "coastal_strike":
        return new CoastalStrikeExecution(player, intent.tile);
      case "bomb_run":
        return new BombRunExecution(player, intent.tile);
      case "saturation":
        return new SaturationExecution(player, intent.tile, intent.amount);
      case "landing":
        return new LandingExecution(player, intent.tile, intent.troops, {
          salvo: intent.salvo ?? false,
          bombers: intent.bombers ?? false,
        });
      case "air_assault":
        return new AirAssaultExecution(player, intent.tile, intent.troops, {
          salvo: intent.salvo ?? false,
          bombers: intent.bombers ?? false,
        });
      case "fleet_order":
        return new FleetOrderExecution(player, {
          order: intent.order,
          tile: intent.tile,
          ships: [intent.warships, intent.submarines, intent.carriers],
          share: intent.share,
        });
      case "fleet_change":
        return new FleetChangeExecution(player, intent.id, [
          intent.warships,
          intent.submarines,
          intent.carriers,
        ]);
      case "sink_ship":
        return new SinkShipExecution(player, intent.unitID);
      case "allianceRequest":
        return new AllianceRequestExecution(player, intent.recipient);
      case "allianceReject":
        return new AllianceRejectExecution(intent.requestor, player);
      case "breakAlliance":
        return new BreakAllianceExecution(player, intent.recipient);
      case "peace_offer":
        return new PeaceOfferExecution(player, intent.recipient);
      case "peace_reply":
        return new PeaceReplyExecution(intent.requestor, player, intent.accept);
      case "influence":
        return new InfluenceExecution(player, intent);
      case "influence_stop":
        return new StopInfluenceExecution(player, intent.id);
      case "targetPlayer":
        return new TargetPlayerExecution(player, intent.target);
      case "emoji":
        return new EmojiExecution(player, intent.recipient, intent.emoji);
      case "donate_troops":
        return new DonateTroopsExecution(
          player,
          intent.recipient,
          intent.troops,
        );
      case "donate_gold":
        return new DonateGoldExecution(player, intent.recipient, intent.gold);
      case "embargo":
        return new EmbargoExecution(player, intent.targetID, intent.action);
      case "embargo_all":
        return new EmbargoAllExecution(player, intent.action);
      case "build_unit":
        return new ConstructionExecution(
          player,
          intent.unit,
          intent.tile,
          intent.rocketDirectionUp,
          intent.amount,
          intent.allowBetrayal,
        );
      case "allianceExtension": {
        return new AllianceExtensionExecution(player, intent.recipient);
      }

      case "upgrade_structure":
        return new UpgradeStructureExecution(
          player,
          intent.unitId,
          intent.amount,
        );
      case "delete_unit":
        return new DeleteUnitExecution(player, intent.unitId);
      case "quick_chat":
        return new QuickChatExecution(
          player,
          intent.recipient,
          intent.quickChatKey,
          intent.target,
        );
      case "mark_disconnected":
        return new MarkDisconnectedExecution(player, intent.isDisconnected);
      case "toggle_pause":
        return new PauseExecution(player, intent.paused);
      case "crowd_control":
        return new CrowdControlExecution(
          this.gameID_,
          player,
          intent.effect,
          intent.seed,
          intent.durationSec,
          intent.stop === true,
        );
      default:
        throw new Error(`intent type ${intent} not found`);
    }
  }

  spawnTribes(numTribes: number): SpawnExecution[] {
    const nationCells = this.mg
      .nations()
      .map((n) => n.spawnCell)
      .filter((c): c is NonNullable<typeof c> => c !== undefined);
    return new TribeSpawner(this.mg, this.gameID_, nationCells).spawnTribes(
      numTribes,
      this.purchasedTribeNames,
    );
  }

  spawnPlayers(): SpawnExecution[] {
    return new PlayerSpawner(this.mg, this.gameID_).spawnPlayers();
  }

  nationExecutions(): Execution[] {
    const execs: Execution[] = [];
    for (const nation of this.mg.nations()) {
      execs.push(new NationExecution(this.gameID_, nation));
    }
    return execs;
  }
}
