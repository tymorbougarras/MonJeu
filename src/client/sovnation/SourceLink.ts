import { currentGitCommit } from "../GameVersion";

/** The repository this fork's source is published in (AGPL v3 §13). */
const REPOSITORY = "https://github.com/tymorbougarras/MonJeu";

/**
 * Where to read the source of the very version being played, or one `file` of
 * it. The licence asks for that version's code: the repository's front page
 * shows the default branch, which is another one. A build with no commit of
 * its own (development) links to the front page.
 */
export function sourceUrl(file?: string): string {
  const commit = currentGitCommit();
  const known = /^[0-9a-f]{7,40}$/.test(commit);
  if (file !== undefined) {
    return `${REPOSITORY}/blob/${known ? commit : "HEAD"}/${file}`;
  }
  return known ? `${REPOSITORY}/tree/${commit}` : REPOSITORY;
}
