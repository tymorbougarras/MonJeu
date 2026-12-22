import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { ClientEnv } from "../ClientEnv";
import { gamePortal } from "../GamePortal";
import { copyToClipboard, showToast, translateText } from "../Utils";
import type { GameView } from "../view";

/** Whether the game's link leads somewhere: a solo game lives here alone. */
export function isShareable(game: GameView | null | undefined): boolean {
  const config = game?.config?.();
  return (
    config?.gameConfig?.()?.gameType !== GameType.Singleplayer &&
    !config?.isReplay?.()
  );
}

/**
 * Copies the game link to the clipboard and shows a toast.
 * On game portals (CrazyGames, Poki), generates a portal invite link.
 * On desktop shell and web, uses ClientEnv.shareOrigin() to ensure valid links.
 */
export async function shareGame(gameId: string | undefined): Promise<void> {
  if (!gameId) {
    showToast(translateText("common.failed_copy"), "red");
    return;
  }

  try {
    // VIVERSE has no invite links of its own, so it shares a plain link.
    const text =
      gamePortal.isOnGamePortal() && gamePortal.name?.() !== "viverse"
        ? await gamePortal.createInviteLink(gameId)
        : `${ClientEnv.shareOrigin()}${ClientEnv.gamePath(gameId)}`;

    if (!text) {
      showToast(translateText("common.failed_copy"), "red");
      return;
    }

    await copyToClipboard(text);
    showToast(translateText("common.copied"), "green");
  } catch {
    showToast(translateText("common.failed_copy"), "red");
  }
}
