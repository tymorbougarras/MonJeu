import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  CoastalStrip,
  coastalBatteryRange,
  type CoastSurvey,
  surveyCoast,
} from "@sovnation/engine-lib/game/CoastalBattery";
import { GunSide, type GunZone } from "./render/frame/derive/GunWaters";
import type { GameView, PlayerView, UnitView } from "./view";

/** Whose guns those of `owner` are, for the person playing. */
export function gunSide(game: GameView, owner: PlayerView): GunSide {
  const me = game.myPlayer();
  if (owner === me) return GunSide.Mine;
  if (me === null || !me.isAlive()) return GunSide.Quiet;
  return me.isFriendly(owner) || me.peaceUntil(owner) > game.ticks()
    ? GunSide.Quiet
    : GunSide.Hostile;
}

/** Looks it takes `standing` to see every battery: they are many late in a
 *  game, and a coast that changes hands can wait a second. */
const TURNS = 10;

interface Shore {
  survey: CoastSurvey;
  terrain: number;
}

/**
 * SovNation: the strip of water each coastal battery holds under its guns,
 * worked out from the map this client sees with the engine's own rule
 * (CoastalStrip). Kept for as long as the coast doesn't change hands.
 */
export class GunZones {
  private readonly shores = new Map<string, Shore>();
  private zones = new Map<number, GunZone>();
  /** Whose turn it is to be looked at: everyone's the first time, as a saved
   *  game opens paused. */
  private turn: number | null = null;

  constructor(private readonly game: GameView) {}

  /** The zones of those of `batteries` that can fire, as they are now. */
  of(batteries: readonly UnitView[], shore = false): GunZone[] {
    return this.take(batteries, (battery, known) =>
      this.zone(battery, gunSide(this.game, battery.owner()), known, shore),
    );
  }

  /**
   * The zones that are always on the map: not those of friends. To call once
   * a tick: a few batteries are looked at each time, the others are given as
   * they were last seen.
   */
  standing(batteries: readonly UnitView[]): GunZone[] {
    const { turn } = this;
    this.turn = ((turn ?? 0) + 1) % TURNS;
    return this.take(batteries, (battery, known) => {
      if (turn !== null && battery.id() % TURNS !== turn) return known;
      const side = gunSide(this.game, battery.owner());
      if (side === GunSide.Quiet) return undefined;
      return this.zone(battery, side, known, false);
    });
  }

  /** The strip a battery of `owner` at `tile` would hold. */
  strip(
    tile: TileRef,
    range: number,
    owner: PlayerView,
    known?: CoastalStrip,
  ): CoastalStrip {
    const { game } = this;
    const survey = this.survey(tile, range);
    if (
      known !== undefined &&
      known.survey === survey &&
      known.owner === owner.smallID() &&
      known.isUpToDate(game)
    ) {
      return known;
    }
    return new CoastalStrip(game, survey, owner.smallID());
  }

  private take(
    batteries: readonly UnitView[],
    look: (battery: UnitView, known?: GunZone) => GunZone | undefined,
  ): GunZone[] {
    const zones = new Map<number, GunZone>();
    for (const battery of batteries) {
      if (!battery.isActive() || battery.isUnderConstruction()) continue;
      const zone = look(battery, this.zones.get(battery.id()));
      if (zone !== undefined) zones.set(battery.id(), zone);
    }
    this.zones = zones;
    return [...zones.values()];
  }

  private zone(
    battery: UnitView,
    side: GunSide,
    known: GunZone | undefined,
    shore: boolean,
  ): GunZone {
    const strip = this.strip(
      battery.tile(),
      coastalBatteryRange(battery.level()),
      battery.owner(),
      known?.strip,
    );
    return { id: battery.id(), side, strip, shore };
  }

  private survey(tile: TileRef, range: number): CoastSurvey {
    const { game, shores } = this;
    const terrain = game.terrainVersion();
    const key = `${tile}:${range}`;
    const known = shores.get(key);
    if (known?.terrain === terrain) return known.survey;
    // The pointer looks at many places: those are not worth keeping.
    if (shores.size > 1000) shores.clear();
    const survey = surveyCoast(game, tile, range);
    shores.set(key, { survey, terrain });
    return survey;
  }
}
