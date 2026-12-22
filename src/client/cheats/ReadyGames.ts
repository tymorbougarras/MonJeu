/**
 * Games ready to play, shipped with the site, by minute of play. Made by
 * scripts/sovnation/readyGames.ts, which reads this list.
 */
export const READY_GAMES = [
  { key: "early", minute: 5, file: "ready-games/early.snap.gz" },
  { key: "middle", minute: 20, file: "ready-games/middle.snap.gz" },
  { key: "late", minute: 35, file: "ready-games/late.snap.gz" },
  { key: "final", minute: 50, file: "ready-games/final.snap.gz" },
] as const;
export type ReadyGame = (typeof READY_GAMES)[number];
