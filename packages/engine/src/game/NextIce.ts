import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import type { ByHalf } from "@sovnation/engine-lib/game/Seasons";
import { WATER_TURNS_TICKS } from "@sovnation/engine-lib/game/WorldEvents";
import {
  type AbstractGraph,
  AbstractGraphBuilder,
} from "../pathfinding/algorithms/AbstractGraph";
import { ConnectedComponents } from "../pathfinding/algorithms/ConnectedComponents";
import type { ClosedWater, SeaChart } from "./SeaChart";

/** How long before the day a cold wave or a drought tells which water closes. */
export const ICE_LEAD = WATER_TURNS_TICKS;

/** The parts the work is cut into. */
const PARTS = 6;
/** The winter is known longer ahead: one part a tick. */
export const WINTER_LEAD = PARTS;

/**
 * SovNation: the seas and the routes of the day the ice moves next, worked
 * out over the ticks before it, so that no tick has it all to do. A mere
 * head start: what a game does is the same without it. When the water
 * changed meanwhile (a ship broke the ice), it is of no use and the day
 * itself does the work.
 */
export class NextIce {
  private readonly version: number;
  private ahead: { mini: GameMapImpl; changed: Set<TileRef> } | null = null;
  private seas: ConnectedComponents | null = null;
  private builder: AbstractGraphBuilder | null = null;
  private graph: AbstractGraph | null = null;
  private done = 0;

  constructor(
    private readonly chart: SeaChart,
    private readonly before: AbstractGraph,
    readonly levels: ByHalf,
    readonly closed: ClosedWater,
  ) {
    this.version = chart.version();
  }

  /** Whether it is about that day, and the water is still what it was. */
  suits(levels: ByHalf, closed: ClosedWater, before: AbstractGraph): boolean {
    return (
      this.version === this.chart.version() &&
      this.before === before &&
      this.levels[0] === levels[0] &&
      this.levels[1] === levels[1] &&
      this.closed === closed
    );
  }

  /** The next part of the work, or several: it is over in `ticks` times. */
  step(ticks: number): void {
    const end = this.done + Math.ceil((PARTS - this.done) / ticks);
    while (this.done < end) this.part(++this.done);
  }

  private part(n: number): void {
    if (n === 1) {
      this.ahead = this.chart.ahead(this.levels, this.closed);
      return;
    }
    const { mini, changed } = this.ahead!;
    if (n === 2) {
      this.seas = new ConnectedComponents(mini);
      this.seas.initialize();
    } else if (n === 3) {
      this.builder = new AbstractGraphBuilder(
        mini,
        AbstractGraphBuilder.CLUSTER_SIZE,
        this.before,
        changed,
        this.seas!,
      );
      this.builder.findNodes();
    } else if (n < PARTS) {
      this.builder!.connect(1 / 3);
    } else {
      this.builder!.connect();
      this.graph = this.builder!.finish();
    }
  }

  /** The routes of that day, `seas` told of its waters; null when it isn't
   *  done. */
  take(seas: ConnectedComponents): AbstractGraph | null {
    if (this.graph === null) return null;
    seas.adopt(this.seas!);
    this.graph.setWaterComponents(seas);
    return this.graph;
  }
}
