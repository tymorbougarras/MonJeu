/**
 * StoryNewsController — SovNation: the great moments of the player's own war,
 * told in the news of the game: a battle that gets a name and what it cost, a
 * ship that earns one or goes down, a wonder won or lost. What others do is
 * for the map, the film and the front page.
 */

import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import {
  WONDER_HOLD_TICKS,
  WONDER_MAX_COUNTED,
  wonderGoldPermille,
  WONDERS,
} from "@sovnation/engine-lib/game/Wonders";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import { TICKS_PER_SECOND } from "../hud/GameTicks";
import type { Hero, ShipKind } from "../story/Chronicle";
import type { Chronicler } from "../story/Chronicler";
import { capital, ofCountry, theCountry } from "../story/Countries";
import { battleName, type Place } from "../story/Places";
import { chroniclerOf } from "../story/Recorder";
import { shipLabel } from "../story/ShipNames";
import {
  BattleNamedEvent,
  BattleRememberedEvent,
  FamousShipLostEvent,
  NewsEvent,
  ShipNamedEvent,
  WonderPaysEvent,
  WonderTakenEvent,
} from "../story/StoryEvents";
import { storyLang } from "../story/Words";
import { renderDuration, renderPercent, translateText } from "../Utils";
import type { GameView } from "../view/GameView";
import type { PlayerView } from "../view/PlayerView";

const UNIT_KEY: Record<ShipKind, string> = {
  warship: "unit_type.warship",
  carrier: "unit_type.aircraft_carrier",
  submarine: "unit_type.submarine",
  transport: "unit_type.boat",
};
/** Fewer soldiers than this and it was the ships that fought. */
const FEW = 1;

export class StoryNewsController implements Controller {
  private chronicler: Chronicler | undefined;
  private unsubscribe: (() => void)[] = [];

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
  ) {}

  init(): void {
    this.chronicler = chroniclerOf(this.game);
    const { eventBus: bus } = this;
    const on: typeof bus.on = (type, callback) => {
      bus.on(type, callback);
      this.unsubscribe.push(() => bus.off(type, callback));
    };
    on(BattleNamedEvent, (e) => this.battleNamed(e));
    on(BattleRememberedEvent, (e) => this.battleOver(e));
    on(ShipNamedEvent, (e) => this.shipNamed(e));
    on(FamousShipLostEvent, (e) => this.shipLost(e));
    on(WonderTakenEvent, (e) => this.wonderTaken(e));
    on(WonderPaysEvent, (e) => this.wonderPays(e));
  }

  dispose(): void {
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
  }

  private say(news: NewsEvent["news"]): void {
    this.eventBus.emit(new NewsEvent(news));
  }

  // ── battles ─────────────────────────────────────────────────────────────

  private battleNamed({ battle, place, nth, mine }: BattleNamedEvent): void {
    if (!mine) return;
    const { attacker, defender } = battle;
    this.say({
      key: "events_display.battle_named",
      params: {
        battle: battleName(place, nth, storyLang()),
        name: this.nameOf(attacker === this.me() ? defender : attacker),
      },
      strong: ["battle", "name"],
      icon: "sword",
      tile: this.tileAt(battle),
    });
  }

  private battleOver({ battle: b, mine }: BattleRememberedEvent): void {
    const place: Place | undefined = this.chronicler?.place(b);
    if (!mine || place === undefined) return;
    const attacked = b.attacker === this.me();
    const soldiers = [b.lostByAttacker, b.lostByDefender];
    const ships = [b.shipsOfAttacker, b.shipsOfDefender];
    const bySea = soldiers[0] + soldiers[1] < FEW;
    const counts = bySea
      ? ships.map((n) => renderNumber(n))
      : soldiers.map((n) => renderTroops(n));
    if (!attacked) counts.reverse();
    this.say({
      key: bySea
        ? "events_display.battle_over_at_sea"
        : "events_display.battle_over",
      params: {
        battle: battleName(place, b.nth, storyLang()),
        mine: counts[0],
        theirs: counts[1],
      },
      strong: ["battle", "mine", "theirs"],
      icon: "sword",
      tile: this.tileAt(b),
    });
  }

  // ── ships ───────────────────────────────────────────────────────────────

  private shipNamed({ ship, tile, mine }: ShipNamedEvent): void {
    if (!mine) return;
    this.say({
      key: "events_display.ship_named",
      params: this.shipParams(ship),
      strong: ["ship"],
      icon: "medal",
      tile,
    });
  }

  private shipLost({ ship, tile, mine, byMe }: FamousShipLostEvent): void {
    if (mine) {
      // Not by whom: it may have been a submarine nobody saw.
      this.say({
        key: "events_display.ship_lost",
        params: this.shipParams(ship),
        strong: ["ship"],
        icon: "warship",
        tile,
        insteadOfLoss: ship.unit,
      });
    } else if (byMe) {
      this.say({
        key: "events_display.ship_sunk",
        params: { ...this.shipParams(ship), of: this.ofName(ship.of) },
        strong: ["ship"],
        icon: "medal",
        tile,
      });
    }
  }

  private shipParams(ship: Readonly<Hero>) {
    return {
      ship: shipLabel(ship.name ?? "", storyLang()),
      unit: translateText(UNIT_KEY[ship.what]).toLocaleLowerCase(),
      count: ship.sunk + ship.transports,
    };
  }

  // ── wonders ─────────────────────────────────────────────────────────────

  private wonderTaken({ wonder, tile, from, to }: WonderTakenEvent): void {
    const me = this.me();
    if (me === 0) return;
    const params = { wonder: wonderName(wonder) };
    if (to === me) {
      const held = this.chronicler?.wondersOf(me) ?? 1;
      this.say({
        key:
          held > WONDER_MAX_COUNTED
            ? "events_display.wonder_won_more"
            : "events_display.wonder_won",
        params: {
          ...params,
          time: spell(WONDER_HOLD_TICKS / TICKS_PER_SECOND),
          gold: goldFor(1),
          most: WONDER_MAX_COUNTED,
        },
        strong: ["wonder", "gold"],
        icon: "star",
        tile,
      });
    } else if (from === me) {
      this.say({
        key:
          to === 0
            ? "events_display.wonder_lost"
            : "events_display.wonder_lost_to",
        params: { ...params, name: to === 0 ? "" : this.nameOf(to) },
        strong: ["wonder", "name"],
        icon: "star",
        tile,
      });
    }
  }

  private wonderPays({ wonder, tile, owner }: WonderPaysEvent): void {
    if (owner !== this.me()) return;
    const paying = WONDERS.filter((_, i) => {
      const w = this.chronicler?.wonder(i);
      return w?.owner === owner && w.held;
    }).length;
    if (paying > WONDER_MAX_COUNTED) return;
    this.say({
      key: "events_display.wonder_pays",
      params: {
        wonder: capital(wonderName(wonder)),
        gold: goldFor(Math.max(1, paying)),
      },
      strong: ["wonder", "gold"],
      icon: "gold",
      tile,
      minor: true,
    });
  }

  // ── who and where ───────────────────────────────────────────────────────

  private me(): number {
    const me = this.game.myPlayer();
    return me !== null && me.isAlive() ? me.smallID() : 0;
  }

  private display(id: number): string {
    const p = this.game.playerBySmallID(id);
    return p.isPlayer() ? p.displayName() : "";
  }

  private nameOf(id: number): string {
    const p = this.game.playerBySmallID(id);
    if (p.isPlayer() && (p as PlayerView).isMercenary()) {
      return translateText("film.mercenaries");
    }
    return theCountry(this.display(id), storyLang());
  }

  private ofName(id: number): string {
    return ofCountry(this.display(id), storyLang());
  }

  private tileAt({ x, y }: { x: number; y: number }): number {
    return this.game.ref(Math.round(x), Math.round(y));
  }
}

/** Inside a sentence: "la tour Eiffel". */
export function wonderName(wonder: number): string {
  return translateText(`wonder.name.${WONDERS[wonder].key}`);
}

/** "2 min", for a sentence. */
export function spell(seconds: number): string {
  return renderDuration(seconds).replace(/(\d)(\p{L})/gu, "$1\u00a0$2");
}

/** "2 %": the extra gold of a country with that many wonders. */
export function goldFor(wonders: number): string {
  return renderPercent(wonderGoldPermille(wonders) / 10);
}
