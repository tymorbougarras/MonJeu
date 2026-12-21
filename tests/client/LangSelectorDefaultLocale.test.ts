import { afterEach, describe, expect, it, vi } from "vitest";
import { LangSelector, SOV_LANGUAGES } from "../../src/client/LangSelector";

// getClosestSupportedLang is private; drive it through a cast. Constructing
// without attaching skips connectedCallback's language bootstrap.
function resolve(lang: string | null): string {
  const selector = new LangSelector();
  return (
    selector as unknown as { getClosestSupportedLang(l: string | null): string }
  ).getClosestSupportedLang(lang);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("LangSelector languages (SovNation)", () => {
  it("ships English and French only", () => {
    expect(SOV_LANGUAGES.map((l) => l.code)).toEqual(["en", "fr"]);
  });

  it("defaults to English when nothing is saved, whatever the OS says", () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("de-DE");
    expect(resolve(null)).toBe("en");
  });

  it("follows a French browser until a language is chosen", () => {
    localStorage.removeItem("lang");
    const selector = new LangSelector() as unknown as {
      getClosestSupportedLang(l: string | null): string;
    };
    expect(selector.getClosestSupportedLang("fr-FR")).toBe("fr");
  });

  it("keeps a saved French choice, regional or not", () => {
    expect(resolve("fr")).toBe("fr");
    expect(resolve("fr-CA")).toBe("fr");
  });

  it("falls back to English for any other saved language", () => {
    expect(resolve("de")).toBe("en");
    expect(resolve("zh-CN")).toBe("en");
    expect(resolve("")).toBe("en");
  });
});
