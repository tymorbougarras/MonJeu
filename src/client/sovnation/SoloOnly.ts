/**
 * True on the static Solo site (jeu.munint.fr, scripts/sovnation/
 * buildStatic.ts): there is no server behind it, so nothing that only makes
 * sense with other people (names, lobbies, chat, alliances) is shown.
 */
export function isSoloOnlyBuild(): boolean {
  return (
    (globalThis as { __SOV_SOLO_ONLY__?: boolean }).__SOV_SOLO_ONLY__ === true
  );
}
