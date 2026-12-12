/**
 * SovNation globe view: zooming out past the whole flat map rolls the map
 * up into a turning globe; zooming back in unrolls it. Render-only: the
 * engine and every input stay on the flat grid.
 *
 * Both the camera (TransformHandler, CSS px per tile) and the renderer
 * (canvas px per tile) use this, with sizes in the same unit as the zoom.
 */

/** Zoom at which the whole flat map just fits the view. */
export function fitZoom(
  viewW: number,
  viewH: number,
  mapW: number,
  mapH: number,
): number {
  return Math.min(viewW / mapW, viewH / mapH);
}

/** The globe starts below this share of the fit zoom… */
export const GLOBE_START = 0.92;
/** …and is whole at this share (also the zoom floor). */
export const GLOBE_FULL = 0.5;

/** 0 = flat map, 1 = whole globe, eased. */
export function globeAmount(
  zoom: number,
  viewW: number,
  viewH: number,
  mapW: number,
  mapH: number,
): number {
  const fit = fitZoom(viewW, viewH, mapW, mapH);
  if (!(fit > 0)) return 0;
  const k = (fit * GLOBE_START - zoom) / (fit * (GLOBE_START - GLOBE_FULL));
  const t = Math.max(0, Math.min(1, k));
  return t * t * (3 - 2 * t);
}

/** The smallest zoom: the whole globe. */
export function minGlobeZoom(
  viewW: number,
  viewH: number,
  mapW: number,
  mapH: number,
): number {
  return fitZoom(viewW, viewH, mapW, mapH) * GLOBE_FULL;
}
