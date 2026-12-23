import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type GroundForecast,
  type Hardship,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderTroops } from "@sovnation/engine-lib/Format";
import type { OfIconName } from "../../components/OfIcon";
import { renderDecimal } from "../../Utils";
import type { GameView, PlayerView } from "../../view";
import { attackRefusal, truceSecondsLeft } from "../Refusal";
import { line, type Line, type Look } from "./Look";

interface Forecast {
  cost: GroundForecast;
  /** The soldiers it was asked for. */
  troops: number;
  boat: boolean | null;
}

/** An answer is asked again after this long (ms): fronts move. */
const FRESH = 1000;

/**
 * What an attack would cost under the cursor. Only the engine knows: it is
 * asked for the tile the cursor stops on, one question at a time.
 */
export class Forecasts {
  private tile: TileRef | null = null;
  private troops = 0;
  private answer: GroundForecast | null = null;
  /** Whether a boat of mine lands there; null while not known. */
  private boat: boolean | null = null;
  private at = -Infinity;
  private asking = false;

  constructor(
    private readonly game: GameView,
    private readonly onAnswer: () => void,
  ) {}

  /** The answer for that tile, or null when there is none yet. */
  of(tile: TileRef): Forecast | null {
    const { answer, troops, boat } = this;
    return this.tile === tile && answer !== null
      ? { cost: answer, troops, boat }
      : null;
  }

  ask(me: PlayerView, tile: TileRef, troops: number): void {
    const now = performance.now();
    if (this.asking || (this.tile === tile && now - this.at < FRESH)) return;
    this.asking = true;
    this.at = now;
    this.game.worker
      .groundForecast(me.id(), tile, troops)
      .then(async (answer) => {
        // No way on foot: is there one by sea?
        const { buildableUnits } =
          answer === null || answer.open
            ? { buildableUnits: null }
            : await me.actions(tile, [UnitType.TransportShip]);
        this.asking = false;
        this.tile = tile;
        this.troops = troops;
        this.answer = answer;
        this.boat =
          buildableUnits?.some(
            ({ type, canBuild }) =>
              type === UnitType.TransportShip && canBuild !== false,
          ) ?? null;
        this.onAnswer();
      })
      .catch((error: unknown) => {
        this.asking = false;
        console.warn("No forecast for the attack:", error);
      });
  }
}

interface AttackHere {
  line: Line;
  more: Line[];
  /** Whether the engine should be asked. */
  asks: boolean;
}

/**
 * What an attack on this land would cost me, or why I can't: null on my own
 * land, at sea, and for who only watches.
 */
export function attackHere(look: Look): AttackHere | null {
  const { game, me, tile, forecasts } = look;
  if (me === null || forecasts === null || !me.isAlive?.()) return null;
  if (game.inSpawnPhase() || !game.isLand(tile)) return null;
  const owner = game.owner(tile);
  if (owner === me) return null;
  // Under water, in a sandstorm or on fire: the ground says it, and nobody
  // gets through on foot.
  const closed = CLOSED.has(game.seasonEventAt(tile)?.kind ?? "");
  const said = forecasts.of(tile);
  // Why a click there does nothing, and what no border nor boat changes.
  const no = attackRefusal(game, me, tile);
  if (no !== null && (HARD.has(no.key) || said?.cost.open === false)) {
    const refused = refusal(look, no.key);
    if (refused !== null && said?.boat !== true) {
      return { line: refused, more: [], asks: !HARD.has(no.key) };
    }
  }
  if (closed) return null;
  if (said === null) {
    return {
      line: line("sword", "attack.wait", {}, { tone: "quiet" }),
      ...{ more: [], asks: true },
    };
  }
  const { cost, troops, boat } = said;
  const { open, shut, loss, kill, pace } = cost;
  const more = cost.hardships
    .filter(({ what }) => HARDSHIPS[what] !== undefined)
    .map(hardship);
  if (!open) {
    const way =
      boat === true
        ? line("boat", "attack.by_boat")
        : line("lock", "refuse.out_of_reach");
    // There is a border, but all of it is under water, sand or fire.
    if (shut !== null) {
      return {
        line: line("lock", `attack.shut_${shut}`, {}, { tone: "bad" }),
        more: boat === true ? [way, ...more] : more,
        asks: true,
      };
    }
    return { line: way, more, asks: true };
  }
  if (pace > 0) {
    more.unshift(
      line("speed", "attack.pace", {
        n: renderDecimal(pace, pace < 10 ? 1 : 0),
        troops: renderTroops(troops),
      }),
    );
  }
  return { line: price(owner.isPlayer(), loss, kill), more, asks: true };
}

/** What each tile costs, against what it costs whoever holds it. */
function price(held: boolean, loss: number, kill: number): Line {
  if (!held) {
    const men = Math.round(loss / 10);
    return men < 1
      ? line("sword", "attack.free_easy", {}, { tone: "good" })
      : line("sword", "attack.free", { n: men });
  }
  if (!(kill > 0)) {
    return line("sword", "attack.no_defence", {}, { tone: "good" });
  }
  const swap = loss / kill;
  const [mine, theirs] = swap >= 1 ? [swap, 1] : [1, 1 / swap];
  return line(
    "sword",
    "attack.swap",
    { mine: short(mine), theirs: short(theirs) },
    { tone: swap > 1.5 ? "bad" : swap < 1 ? "good" : undefined },
  );
}

/** "2,3", "1", "12". */
const short = (n: number): string =>
  renderDecimal(n, n < 9.95 && Math.abs(n - Math.round(n)) >= 0.05 ? 1 : 0);

/** What closes land to attacks on foot (engine-lib/game/ClosedGround.ts). */
const CLOSED: ReadonlySet<string> = new Set([
  "monsoon",
  "flood",
  "sandstorm",
  "forest_fire",
]);

/** Those no border nor boat changes. */
const HARD: ReadonlySet<string> = new Set([
  "impassable",
  "ally",
  "at_peace",
  "truce",
  "no_troops",
]);

/** That nobody crosses a glacier is told with the ground. */
const REFUSED: Readonly<Record<string, OfIconName>> = {
  ally: "alliance",
  at_peace: "peace",
  truce: "peace",
  no_troops: "troops",
  needs_carrier: "carrier",
  needs_carrier_none: "carrier",
  coast_frozen: "snowflake",
};

function refusal({ game, me, tile }: Look, key: string): Line | null {
  const icon = REFUSED[key];
  if (icon === undefined) return null;
  const owner = game.owner(tile);
  let left: number | null = null;
  if (key === "truce") left = truceSecondsLeft(game);
  if (key === "at_peace" && me !== null && owner.isPlayer()) {
    left = Math.ceil((me.peaceUntil(owner as PlayerView) - game.ticks()) / 10);
  }
  return line(icon, `refuse.${key}`, {}, { left });
}

/** The season and the fallout are told with the ground. */
const HARDSHIPS: Partial<Record<Hardship["what"], OfIconName>> = {
  highland: "terrain",
  mountain: "terrain",
  post: "defense-post",
  traitor: "traitor",
  ships: "warship",
  held_ships: "warship",
};

/** "Montagnes : pertes ×1,5, 1,5 fois moins vite". */
export function hardship({ what, loss, slow }: Hardship): Line {
  const params = { loss: short(loss), slow: short(slow) };
  const same = Math.abs(loss - 1) < 0.05;
  return line(HARDSHIPS[what] ?? "warning", `hard.${what}`, params, {
    tone: loss < 1 ? "good" : same ? undefined : "warn",
  });
}
