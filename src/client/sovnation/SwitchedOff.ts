import { SOV_ACCOUNTS } from "./SovFeatures";

/**
 * The pages behind OpenFront's API (accounts, store, clans, rankings,
 * statistics, scenarios, its news), by their name in the address
 * (ModalRouter). They stay in the code, but while SovNation runs no such API
 * an address must not open them: they would load forever.
 */
export const SWITCHED_OFF_PAGES: readonly string[] = SOV_ACCOUNTS
  ? []
  : [
      "store",
      "leaderboard",
      "scenarios",
      "scenario-editor",
      "clan",
      "account",
      "account-settings",
      "change-username",
      "subscription",
      "stats",
      "profile",
      "news",
      "ranked",
      "detailed-view",
      "inventory",
    ];

/** Their other addresses, which Main reads itself. */
const SWITCHED_OFF_HASH =
  /^#(affiliate|purchase-completed|token-login|steam-link|scenario-editor)\b/;

/** Whether this hash leads to something SovNation has switched off. */
export function isSwitchedOffHash(hash: string): boolean {
  return !SOV_ACCOUNTS && SWITCHED_OFF_HASH.test(hash);
}
