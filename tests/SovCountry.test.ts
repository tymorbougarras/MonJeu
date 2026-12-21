import { countryOfFlag } from "@sovnation/shared/SovCountry";
import { FailOpenPrivilegeChecker } from "../src/server/Privilege";

describe("countryOfFlag", () => {
  test("reads a flag ref and a resolved flag URL", () => {
    expect(countryOfFlag("country:fr")).toBe("fr");
    expect(countryOfFlag("/flags/tn.svg")).toBe("tn");
    expect(countryOfFlag("https://cdn.example.com/flags/es.svg")).toBe("es");
    // A production build puts the content hash in the name.
    expect(countryOfFlag("/_assets/flags/br.0c9c437b360d.svg")).toBe("br");
    expect(countryOfFlag("/_assets/flags/us-tx.0c9c437b360d.svg")).toBe(
      "us-tx",
    );
  });

  test("no flag, the empty flag or a catalog flag is no country", () => {
    expect(countryOfFlag(undefined)).toBeUndefined();
    expect(countryOfFlag("country:xx")).toBeUndefined();
    expect(countryOfFlag("flag:rainbow")).toBeUndefined();
  });
});

describe("FailOpenPrivilegeChecker: play as a country", () => {
  const checker = new FailOpenPrivilegeChecker();

  test("keeps a country flag and a plain colour", () => {
    const r = checker.isAllowed([], { flag: "country:fr", color: "#8b3fd9" });
    expect(r).toEqual({
      type: "allowed",
      cosmetics: { flag: "/flags/fr.svg", color: { color: "#8b3fd9" } },
    });
  });

  test("drops an unknown country and a malformed colour", () => {
    const r = checker.isAllowed([], { flag: "country:nope", color: "red" });
    expect(r).toEqual({ type: "allowed", cosmetics: {} });
  });
});
