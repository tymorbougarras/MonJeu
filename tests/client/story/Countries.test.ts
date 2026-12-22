import manifest from "resources/maps/world4000/manifest.json";
import { localNationName } from "../../../src/client/sovnation/NationNames";
import {
  agreement,
  capital,
  inCountry,
  ofCountry,
  theCountry,
} from "../../../src/client/story/Countries";

describe("Countries", () => {
  it.each([
    ["Brésil", "le Brésil", "du Brésil", "au Brésil"],
    ["Tunisie", "la Tunisie", "de la Tunisie", "en Tunisie"],
    ["Inde", "l'Inde", "de l'Inde", "en Inde"],
    ["Iran", "l'Iran", "de l'Iran", "en Iran"],
    ["États-Unis", "les États-Unis", "des États-Unis", "aux États-Unis"],
    ["Madagascar", "Madagascar", "de Madagascar", "à Madagascar"],
    ["Yémen", "le Yémen", "du Yémen", "au Yémen"],
    ["Hawaii", "Hawaii", "de Hawaii", "à Hawaii"],
    ["Tymor", "Tymor", "de Tymor", "chez Tymor"],
    ["Alice", "Alice", "d'Alice", "chez Alice"],
  ])("puts %s into a French sentence", (name, the, of, at) => {
    expect(theCountry(name, "fr")).toBe(the);
    expect(ofCountry(name, "fr")).toBe(of);
    expect(inCountry(name, "fr")).toBe(at);
  });

  it("puts them into an English one", () => {
    expect(theCountry("United States", "en")).toBe("the United States");
    expect(ofCountry("France", "en")).toBe("of France");
    expect(inCountry("Philippines", "en")).toBe("in the Philippines");
  });

  it("knows what the words around agree with", () => {
    expect(agreement("Philippines", "fr")).toEqual({
      feminine: true,
      plural: true,
    });
    expect(agreement("Pérou", "fr")).toEqual({
      feminine: false,
      plural: false,
    });
    expect(capital("l'Égypte")).toBe("L'Égypte");
    expect(capital("émirats")).toBe("Émirats");
  });

  it("knows every nation of the Earth", () => {
    document.documentElement.lang = "fr";
    // Those that take no little word are known all the same: "à", not "chez".
    const strangers = manifest.nations
      .map((n) => localNationName(n.name))
      .filter((name) => inCountry(name, "fr").startsWith("chez"));
    document.documentElement.lang = "en";
    expect(strangers).toEqual([]);
  });
});
