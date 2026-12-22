import type { PeaceReason } from "@sovnation/engine-api/game/GameTypes";
import { translateText } from "../Utils";

/** What weighs most in a nation's mind about a peace, in a few words. */
export function peaceReason(reason: PeaceReason): string {
  return translateText(`peace_reason.${reason}`);
}
