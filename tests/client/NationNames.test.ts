import { afterEach, describe, expect, it } from "vitest";
import {
  countryName,
  localNationName,
} from "../../src/client/sovnation/NationNames";

describe("nation names in the page's language", () => {
  afterEach(() => {
    document.documentElement.lang = "";
  });

  it("leaves the engine's English names alone in English", () => {
    document.documentElement.lang = "en";
    expect(localNationName("Germany")).toBe("Germany");
  });

  it("names the Earth's countries in French", () => {
    document.documentElement.lang = "fr";
    expect(localNationName("Germany")).toBe("Allemagne");
    expect(localNationName("Brazil")).toBe("Brésil");
    expect(localNationName("United States")).toBe("États-Unis");
  });

  it("keeps the names that are not countries: regions and players", () => {
    document.documentElement.lang = "fr";
    expect(localNationName("Texas")).toBe("Texas");
    expect(localNationName("AnonSphinx")).toBe("AnonSphinx");
  });

  it("names in French the regions whose name differs", () => {
    document.documentElement.lang = "fr";
    expect(localNationName("Siberia")).toBe("Sibérie");
    expect(localNationName("Quebec")).toBe("Québec");
    document.documentElement.lang = "en";
    expect(localNationName("Siberia")).toBe("Siberia");
  });

  it("tells Hawaii from the United States, whose flag it flies", () => {
    document.documentElement.lang = "fr";
    expect(localNationName("Hawaii")).toBe("Hawaï");
    document.documentElement.lang = "en";
    expect(localNationName("Hawaii")).toBe("Hawaii");
  });

  it("follows a change of language", () => {
    document.documentElement.lang = "fr";
    expect(localNationName("Spain")).toBe("Espagne");
    document.documentElement.lang = "en";
    expect(localNationName("Spain")).toBe("Spain");
  });

  it("falls back on what is not a country code", () => {
    expect(countryName("Alaska", "fr", "Alaska")).toBe("Alaska");
    expect(countryName("jp", "fr", "Japan")).toBe("Japon");
  });
});
