/**
 * SovNation "play as a country": the country code of a player's flag, as
 * the map's nations name their flags ("fr", "tn"…). Accepts a resolved flag
 * URL (".../flags/fr.svg", or ".../flags/fr.0c9c437b360d.svg" once a build
 * has hashed the asset names) or a flag ref ("country:fr"); anything else (a
 * custom catalog flag, no flag) is no country.
 */
export function countryOfFlag(
  flag: string | undefined | null,
): string | undefined {
  if (!flag) return undefined;
  if (flag.startsWith("country:")) {
    const code = flag.slice("country:".length);
    return code && code !== "xx" ? code : undefined;
  }
  const m = /\/flags\/([a-zA-Z0-9_-]+)(?:\.[0-9a-f]{8,})?\.svg$/.exec(flag);
  return m && m[1] !== "xx" ? m[1] : undefined;
}
