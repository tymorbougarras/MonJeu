import { setBedPlayer, setCuePlayer } from "../../src/client/sound/CuePlayer";
import type { Ear, Heard, Source } from "../../src/client/sound/Ear";

/** What is left of a sound between others, for whoever leans over it. */
export const MURMUR = 0.2;

/** An ear for which `heard` says what is in view: null, it isn't. */
export function stubEar(
  heard: (tile: number) => Heard | null = () => ({ gain: 0.5, pan: 0 }),
): Ear {
  return {
    at: (tile: number, { least = 0, always = 0, others }: Source = {}) => {
      const near = heard(tile);
      if (others === true) {
        return near && { ...near, gain: near.gain * MURMUR, others };
      }
      if (near === null) return always > 0 ? { gain: always, pan: 0 } : null;
      return { ...near, gain: Math.max(near.gain, least, always) };
    },
  } as unknown as Ear;
}

/** Stands in for the mixer: the cues played, and where each bed is. */
export function listenIn(): {
  cues: string[];
  preloaded: string[];
  stopped: string[];
  beds: Map<string, { level: number; pan: number }>;
  stop(): void;
} {
  const cues: string[] = [];
  const preloaded: string[] = [];
  const stopped: string[] = [];
  const beds = new Map<string, { level: number; pan: number }>();
  setCuePlayer({
    play: (cue) => cues.push(cue),
    preload: (cue) => preloaded.push(cue),
    stop: (cue) => stopped.push(cue),
  });
  setBedPlayer({
    set: (bed, level, pan = 0) => beds.set(bed, { level, pan }),
  });
  return {
    cues,
    preloaded,
    stopped,
    beds,
    stop: () => {
      setCuePlayer(null);
      setBedPlayer(null);
    },
  };
}
