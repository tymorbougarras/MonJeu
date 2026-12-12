/**
 * TroopDensityController — SovNation: gathers where every country keeps its
 * troops and hands it to the renderer as density blobs, a few times a
 * second. Armies are blobs where they stand; the unassigned pool is shared
 * out around the cities (by level), farms and the capital, where troops
 * grow.
 */

import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { Controller } from "../Controller";
import { MapRenderer } from "../render/gl";
import {
  DENSITY_FLOATS,
  DensityScale,
  densityRadius,
  densityStrength,
} from "../render/gl/passes/TroopDensityPass";
import { GameView } from "../view";

/** Ticks between two refreshes. */
const REFRESH_TICKS = 3;

export class TroopDensityController implements Controller {
  private ticks = 0;
  private buf = new Float32Array(0);

  constructor(
    private game: GameView,
    private view: MapRenderer,
  ) {}

  init() {}

  tick() {
    if (this.ticks++ % REFRESH_TICKS !== 0) return;
    if (this.game.inSpawnPhase()) return;
    const out: number[] = [];
    let scale: DensityScale = { maxTroops: 1, tiles: 1 };
    const push = (x: number, y: number, troops: number, owner: number) => {
      if (troops < 1) return;
      const r = densityRadius(troops, scale);
      const f = densityStrength(troops, r, scale);
      if (f < 0.02) return;
      out.push(x, y, r, f, owner);
    };
    for (const p of this.game.playerViews()) {
      if (!p.isAlive() || p.numTilesOwned() === 0) continue;
      const owner = p.smallID();
      scale = {
        maxTroops: this.game.config().maxTroops(p),
        tiles: p.numTilesOwned(),
      };
      for (const army of p.units(UnitType.Army)) {
        push(
          this.game.x(army.tile()),
          this.game.y(army.tile()),
          army.troops(),
          owner,
        );
      }
      // The pool, around where troops grow.
      const sources: { x: number; y: number; w: number }[] = [];
      for (const u of p.units(UnitType.City, UnitType.Farm)) {
        if (!u.isActive() || u.isUnderConstruction()) continue;
        if (this.game.owner(u.tile()) !== p) continue;
        const w = (u.type() === UnitType.City ? 2 : 1) * Math.max(1, u.level());
        sources.push({ x: this.game.x(u.tile()), y: this.game.y(u.tile()), w });
      }
      const capital = p.nameLocation();
      if (capital && (capital.x !== 0 || capital.y !== 0)) {
        sources.push({ x: capital.x, y: capital.y, w: 3 });
      }
      if (sources.length === 0) continue;
      const total = sources.reduce((s, src) => s + src.w, 0);
      const pool = p.troops();
      for (const src of sources)
        push(src.x, src.y, (pool * src.w) / total, owner);
    }
    if (this.buf.length !== out.length) this.buf = new Float32Array(out.length);
    this.buf.set(out);
    this.view.setTroopDensity(
      this.buf.subarray(0, (out.length / DENSITY_FLOATS) * DENSITY_FLOATS),
    );
  }
}
