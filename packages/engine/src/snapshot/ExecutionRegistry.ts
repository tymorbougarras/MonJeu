// Every entry is `<ClassName>Snapshot`, exported next to its class.
import { AircraftCarrierSnapshot } from "../execution/air/AircraftCarrierExecution";
import { AirliftSnapshot } from "../execution/air/AirliftExecution";
import { AirportSnapshot } from "../execution/air/AirportExecution";
import { BomberSnapshot } from "../execution/air/BomberExecution";
import { BombRunSnapshot } from "../execution/air/BombRunExecution";
import { CargoPlaneSnapshot } from "../execution/air/CargoPlaneExecution";
import { FighterJetSnapshot } from "../execution/air/FighterJetExecution";
import { AllianceExtensionExecutionSnapshot } from "../execution/alliance/AllianceExtensionExecution";
import { AllianceRejectExecutionSnapshot } from "../execution/alliance/AllianceRejectExecution";
import { AllianceRequestExecutionSnapshot } from "../execution/alliance/AllianceRequestExecution";
import { BreakAllianceExecutionSnapshot } from "../execution/alliance/BreakAllianceExecution";
import { ArmyExecutionSnapshot } from "../execution/ArmyExecution";
import { ArmyFieldSnapshot } from "../execution/ArmyFieldExecution";
import { AttackExecutionSnapshot } from "../execution/AttackExecution";
import { BoatRetreatExecutionSnapshot } from "../execution/BoatRetreatExecution";
import { BorderGarrisonSnapshot } from "../execution/BorderGarrisonExecution";
import { CheatDirectorSnapshot } from "../execution/cheat/CheatDirectorExecution";
import { CheatOrderSnapshot } from "../execution/cheat/CheatOrderExecution";
import { CheatStrikeSnapshot } from "../execution/cheat/CheatStrikeExecution";
import { CheatExecutionSnapshot } from "../execution/CheatExecution";
import { CityExecutionSnapshot } from "../execution/CityExecution";
import { CoastalBatterySnapshot } from "../execution/CoastalBatteryExecution";
import { ConstructionExecutionSnapshot } from "../execution/ConstructionExecution";
import { CrowdControlExecutionSnapshot } from "../execution/CrowdControlExecution";
import { DefensePostExecutionSnapshot } from "../execution/DefensePostExecution";
import { DeleteUnitExecutionSnapshot } from "../execution/DeleteUnitExecution";
import { DonateGoldExecutionSnapshot } from "../execution/DonateGoldExecution";
import { DonateTroopsExecutionSnapshot } from "../execution/DonateTroopExecution";
import { DoomsdayClockExecutionSnapshot } from "../execution/DoomsdayClockExecution";
import { EmbargoAllExecutionSnapshot } from "../execution/EmbargoAllExecution";
import { EmbargoExecutionSnapshot } from "../execution/EmbargoExecution";
import { EmojiExecutionSnapshot } from "../execution/EmojiExecution";
import { FactoryExecutionSnapshot } from "../execution/FactoryExecution";
import { FarmExecutionSnapshot } from "../execution/FarmExecution";
import { FleetSnapshot } from "../execution/fleet/FleetExecution";
import {
  FleetChangeSnapshot,
  FleetOrderSnapshot,
  SinkShipSnapshot,
} from "../execution/fleet/FleetOrderExecution";
import {
  InfluenceExecutionSnapshot,
  StopInfluenceSnapshot,
} from "../execution/InfluenceExecution";
import { MarkDisconnectedExecutionSnapshot } from "../execution/MarkDisconnectedExecution";
import { MilitaryBridgeSnapshot } from "../execution/MilitaryBridgeExecution";
import { MirvExecutionSnapshot } from "../execution/MIRVExecution";
import { MissileSiloExecutionSnapshot } from "../execution/MissileSiloExecution";
import { MoveWarshipExecutionSnapshot } from "../execution/MoveWarshipExecution";
import { NationExecutionSnapshot } from "../execution/NationExecution";
import { NoOpExecutionSnapshot } from "../execution/NoOpExecution";
import { NukeExecutionSnapshot } from "../execution/NukeExecution";
import { PauseExecutionSnapshot } from "../execution/PauseExecution";
import { PeaceOfferSnapshot } from "../execution/peace/PeaceOfferExecution";
import { PeaceReplySnapshot } from "../execution/peace/PeaceReplyExecution";
import { PlayerExecutionSnapshot } from "../execution/PlayerExecution";
import { PortExecutionSnapshot } from "../execution/PortExecution";
import { QuickChatExecutionSnapshot } from "../execution/QuickChatExecution";
import { RecomputeRailClusterExecutionSnapshot } from "../execution/RecomputeRailClusterExecution";
import { ResourceSiteSnapshot } from "../execution/ResourceSiteExecution";
import { RetreatExecutionSnapshot } from "../execution/RetreatExecution";
import { SAMLauncherExecutionSnapshot } from "../execution/SAMLauncherExecution";
import { SAMMissileExecutionSnapshot } from "../execution/SAMMissileExecution";
import { SeasonSnapshot } from "../execution/SeasonExecution";
import { ShellExecutionSnapshot } from "../execution/ShellExecution";
import { SpawnExecutionSnapshot } from "../execution/SpawnExecution";
import { SpawnTimerExecutionSnapshot } from "../execution/SpawnTimerExecution";
import { AirAssaultSnapshot } from "../execution/strike/AirAssaultExecution";
import { CoastalStrikeSnapshot } from "../execution/strike/CoastalStrikeExecution";
import { EmpMissileSnapshot } from "../execution/strike/EmpMissileExecution";
import { LandingSnapshot } from "../execution/strike/LandingExecution";
import { SaturationSnapshot } from "../execution/strike/SaturationExecution";
import { SubmarineSnapshot } from "../execution/SubmarineExecution";
import { TargetPlayerExecutionSnapshot } from "../execution/TargetPlayerExecution";
import { TradeShipExecutionSnapshot } from "../execution/TradeShipExecution";
import { TrainExecutionSnapshot } from "../execution/TrainExecution";
import { TrainStationExecutionSnapshot } from "../execution/TrainStationExecution";
import { TransportShipExecutionSnapshot } from "../execution/TransportShipExecution";
import { TribeExecutionSnapshot } from "../execution/TribeExecution";
import { UpgradeStructureExecutionSnapshot } from "../execution/UpgradeStructureExecution";
import { WarshipExecutionSnapshot } from "../execution/WarshipExecution";
import { WinCheckExecutionSnapshot } from "../execution/WinCheckExecution";
import { WonderSnapshot } from "../execution/WonderExecution";
import { WorldEventsSnapshot } from "../execution/WorldEventsExecution";
import type { ExecutionSnapshotType } from "./ExecutionSnapshot";

/**
 * Every execution class, by the type name its snapshots are stored under.
 * A class missing here cannot be snapshotted (snapshotGame throws), and a
 * stored type missing here cannot be restored. Retiring a class means
 * keeping an entry whose restoreSnapshot maps old records onto whatever
 * replaced it.
 */
export const EXECUTION_SNAPSHOT_TYPES = [
  AllianceExtensionExecutionSnapshot,
  AllianceRejectExecutionSnapshot,
  AllianceRequestExecutionSnapshot,
  AircraftCarrierSnapshot,
  SubmarineSnapshot,
  CoastalBatterySnapshot,
  WonderSnapshot,
  SeasonSnapshot,
  MilitaryBridgeSnapshot,
  WorldEventsSnapshot,
  ResourceSiteSnapshot,
  AirliftSnapshot,
  AirportSnapshot,
  BomberSnapshot,
  BombRunSnapshot,
  CoastalStrikeSnapshot,
  EmpMissileSnapshot,
  LandingSnapshot,
  FleetSnapshot,
  FleetOrderSnapshot,
  FleetChangeSnapshot,
  SinkShipSnapshot,
  AirAssaultSnapshot,
  SaturationSnapshot,
  ArmyExecutionSnapshot,
  ArmyFieldSnapshot,
  BorderGarrisonSnapshot,
  CheatExecutionSnapshot,
  CheatDirectorSnapshot,
  CheatOrderSnapshot,
  CheatStrikeSnapshot,
  CargoPlaneSnapshot,
  FarmExecutionSnapshot,
  FighterJetSnapshot,
  AttackExecutionSnapshot,
  BoatRetreatExecutionSnapshot,
  BreakAllianceExecutionSnapshot,
  CityExecutionSnapshot,
  ConstructionExecutionSnapshot,
  CrowdControlExecutionSnapshot,
  DefensePostExecutionSnapshot,
  DeleteUnitExecutionSnapshot,
  DonateGoldExecutionSnapshot,
  DonateTroopsExecutionSnapshot,
  DoomsdayClockExecutionSnapshot,
  EmbargoAllExecutionSnapshot,
  EmbargoExecutionSnapshot,
  EmojiExecutionSnapshot,
  FactoryExecutionSnapshot,
  MarkDisconnectedExecutionSnapshot,
  MirvExecutionSnapshot,
  MissileSiloExecutionSnapshot,
  MoveWarshipExecutionSnapshot,
  NationExecutionSnapshot,
  NoOpExecutionSnapshot,
  NukeExecutionSnapshot,
  PauseExecutionSnapshot,
  PeaceOfferSnapshot,
  PeaceReplySnapshot,
  InfluenceExecutionSnapshot,
  StopInfluenceSnapshot,
  PlayerExecutionSnapshot,
  PortExecutionSnapshot,
  QuickChatExecutionSnapshot,
  RecomputeRailClusterExecutionSnapshot,
  RetreatExecutionSnapshot,
  SAMLauncherExecutionSnapshot,
  SAMMissileExecutionSnapshot,
  ShellExecutionSnapshot,
  SpawnExecutionSnapshot,
  SpawnTimerExecutionSnapshot,
  TargetPlayerExecutionSnapshot,
  TradeShipExecutionSnapshot,
  TrainExecutionSnapshot,
  TrainStationExecutionSnapshot,
  TransportShipExecutionSnapshot,
  TribeExecutionSnapshot,
  UpgradeStructureExecutionSnapshot,
  WarshipExecutionSnapshot,
  WinCheckExecutionSnapshot,
] as unknown as readonly ExecutionSnapshotType<unknown>[];
