import type { PlayerState } from "../../types";

/** The most countries it holds. */
const RELATION_SIZE = 1024;
/** Its side grows by that many, so that its rows stay aligned. */
const STEP = 16;
const RELATION_NEUTRAL = 0;
const RELATION_FRIENDLY = 1;
const RELATION_EMBARGO = 2;

/** Reusable matrix buffer — one allocation, rewritten each frame. */
const buffer = new Uint8Array(RELATION_SIZE * RELATION_SIZE);

export interface RelationMatrixResult {
  matrix: Uint8Array;
  size: number;
}

/**
 * Build a relationship matrix from player alliance, embargo, and team data.
 * Indexed by `[ownerA * size + ownerB]` → 0=neutral, 1=friendly, 2=embargo.
 * As wide as the players in the game, not as there could be: it is read again
 * and sent to the graphics card several times a second.
 * Embargo overrides friendly (matching game priority).
 *
 * @param teams  Optional smallID→team map. Same-team players are marked friendly.
 */
export function buildRelationMatrix(
  players: ReadonlyMap<number, PlayerState>,
  teams?: ReadonlyMap<number, string>,
): RelationMatrixResult {
  const size = sideFor(players, teams);
  const matrix = buffer.subarray(0, size * size);
  matrix.fill(RELATION_NEUTRAL);

  // Teammates — mark same-team pairs as friendly (before embargoes, which override)
  if (teams && teams.size > 0) {
    const byTeam = new Map<string, number[]>();
    for (const [sid, team] of teams) {
      if (sid <= 0 || sid >= size) continue;
      let bucket = byTeam.get(team);
      if (!bucket) {
        bucket = [];
        byTeam.set(team, bucket);
      }
      bucket.push(sid);
    }
    for (const members of byTeam.values()) {
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          const a = members[i]!,
            b = members[j]!;
          matrix[a * size + b] = RELATION_FRIENDLY;
          matrix[b * size + a] = RELATION_FRIENDLY;
        }
      }
    }
  }

  // Alliances
  for (const ps of players.values()) {
    const sid = ps.smallID;
    if (sid <= 0 || sid >= size) continue;

    if (ps.allies) {
      for (const allyID of ps.allies) {
        if (allyID > 0 && allyID < size) {
          const ab = sid * size + allyID;
          const ba = allyID * size + sid;
          if (matrix[ab]! < RELATION_FRIENDLY) matrix[ab] = RELATION_FRIENDLY;
          if (matrix[ba]! < RELATION_FRIENDLY) matrix[ba] = RELATION_FRIENDLY;
        }
      }
    }

    if (ps.embargoes) {
      for (const eID of ps.embargoes) {
        if (eID > 0 && eID < size) {
          matrix[sid * size + eID] = RELATION_EMBARGO;
          matrix[eID * size + sid] = RELATION_EMBARGO;
        }
      }
    }
  }

  return { matrix, size };
}

/** Room for the highest smallID there is. */
function sideFor(
  players: ReadonlyMap<number, PlayerState>,
  teams?: ReadonlyMap<number, string>,
): number {
  let highest = 0;
  for (const { smallID } of players.values()) {
    if (smallID > highest) highest = smallID;
  }
  for (const smallID of teams?.keys() ?? []) {
    if (smallID > highest) highest = smallID;
  }
  return Math.min(RELATION_SIZE, Math.ceil((highest + 1) / STEP) * STEP);
}
