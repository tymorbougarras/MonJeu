export enum ReplaySpeedMultiplier {
  // The first two are only offered by the solo test panel.
  tenth = 10,
  quarter = 4,
  slow = 2,
  normal = 1,
  fast = 0.5,
  fastest = 0,
}

export const defaultReplaySpeedMultiplier = ReplaySpeedMultiplier.normal;
