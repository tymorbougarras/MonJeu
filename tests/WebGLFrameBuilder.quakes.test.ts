import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  WorldEventKind,
  WorldEventPhase,
} from "@sovnation/engine-lib/game/WorldEvents";
import { expect, it } from "vitest";
import { WebGLFrameBuilder } from "../src/client/WebGLFrameBuilder";

it("shakes the houses once, when the earth quakes or a great wave hits", () => {
  const shaken: number[][] = [];
  const builder = new WebGLFrameBuilder({
    shakeHouses: (...at: number[]) => shaken.push(at),
    setPolarClimate: () => {},
    setWorldEvents: () => {},
  } as never) as unknown as { syncWorldEvents(game: unknown): void };
  const says = (kind: number, phase: number, ticks: number, startAt = 500) =>
    builder.syncWorldEvents({
      config: () => ({ resourceRegions: () => true }),
      ticks: () => ticks,
      x: (t: number) => t % 100,
      y: (t: number) => Math.floor(t / 100),
      updatesSinceLastTick: () => ({
        [GameUpdateType.WorldEvent]: [
          { id: kind, kind, phase, tile: 730, radius: 40, startAt },
        ],
      }),
    });
  const { Earthquake, Tsunami, Drought } = WorldEventKind;
  const { Warning, Strike, End } = WorldEventPhase;
  says(Earthquake, Warning, 400);
  expect(shaken).toEqual([]);
  says(Earthquake, Strike, 500);
  expect(shaken).toEqual([[30, 7, 24]]);
  says(Earthquake, End, 520);
  says(Tsunami, Strike, 501);
  expect(shaken).toHaveLength(2);
  // A game that resumes tells what is still under way; a drought shakes none.
  says(Tsunami, Strike, 560);
  says(Drought, Strike, 500);
  expect(shaken).toHaveLength(2);
});
