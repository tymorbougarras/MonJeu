import {
  RESOURCE_TYPES,
  RESOURCES,
} from "@sovnation/engine-lib/game/Resources";
import {
  WORLD_EVENTS,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";

/**
 * The region key (under world_region in the language files) of a world
 * event, or null for one that hits the whole world.
 */
export function worldEventRegionKey(
  kind: WorldEventKind,
  region: number,
): string | null {
  const info = WORLD_EVENTS[kind];
  if (info.radius === 0) return null;
  if (kind === WorldEventKind.ResourceBoom) {
    const type = RESOURCE_TYPES[Math.floor(region / 16)];
    if (type === undefined) return null;
    return RESOURCES[type].regions[region % 16]?.name ?? null;
  }
  return info.regions[region]?.name ?? null;
}

/** Whether the event is good news for those it hits. */
export function isGoodWorldEvent(kind: WorldEventKind): boolean {
  return WORLD_EVENTS[kind].positive === true;
}
