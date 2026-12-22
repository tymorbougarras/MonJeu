import { drawnSize } from "../render/gl/units/UnitLooks";

/** On screen, however small a unit is drawn. */
const LEAST_PX = 18;
/** Of its drawing's length, from its middle: a little less than its ends. */
const PART = 0.42;

/**
 * SovNation: how far from the middle of a unit (tiles) the pointer is still on
 * it, `scale` CSS pixels a tile. Seen from close by a warship is a hundred
 * pixels long: its bow counts as well as its bridge.
 */
export function reachOf(type: string, scale: number): number {
  const zoom = Math.max(scale, 1e-3);
  return Math.max(1.5, LEAST_PX / zoom, drawnSize(type, zoom).length * PART);
}
