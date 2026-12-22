import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import type { ByHalf } from "@sovnation/engine-lib/game/Seasons";
import { WATER_TURNS_TICKS } from "@sovnation/engine-lib/game/WorldEvents";
import {
  type AbstractGraph,
  AbstractGraphBuilder,
} from "../pathfinding/algorithms/AbstractGraph";
import type { BFSGrid } from "../pathfinding/algorithms/BFS.Grid";
import { ConnectedComponents } from "../pathfinding/algorithms/ConnectedComponents";
import type { ClosedWater, SeaChart } from "./SeaChart";

/** The ticks it takes to work out the seas of the next ice, one part each. */
export const ICE_LEAD = WATER_TURNS_TICKS;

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
  private graph: AbstractGraph | null = null;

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

  /** The next part of the work. */
  step(scratch: BFSGrid): void {
    if (this.ahead === null) {
      this.ahead = this.chart.ahead(this.levels, this.closed);
    } else if (this.seas === null) {
      this.seas = new ConnectedComponents(this.ahead.mini);
      this.seas.initialize();
    } else {
      this.graph ??= new AbstractGraphBuilder(
        this.ahead.mini,
        AbstractGraphBuilder.CLUSTER_SIZE,
        this.before,
        this.ahead.changed,
        this.seas,
        scratch,
      ).build();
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
