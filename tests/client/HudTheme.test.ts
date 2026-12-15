import { afterEach, describe, expect, it } from "vitest";
import {
  applyHudTheme,
  loadHudTheme,
  saveHudTheme,
} from "../../src/client/sovnation/HudTheme";

describe("HUD theme", () => {
  const root = document.documentElement;

  afterEach(() => {
    localStorage.removeItem("settings.hudTheme");
    root.classList.remove("sov-hud-light");
  });

  it("is light by default", () => {
    expect(loadHudTheme()).toBe("light");
    applyHudTheme();
    expect(root.classList.contains("sov-hud-light")).toBe(true);
  });

  it("keeps the dark choice and takes the light class off", () => {
    saveHudTheme("dark");
    expect(loadHudTheme()).toBe("dark");
    expect(root.classList.contains("sov-hud-light")).toBe(false);
    saveHudTheme("light");
    expect(root.classList.contains("sov-hud-light")).toBe(true);
  });

  it("reads anything else as light", () => {
    localStorage.setItem("settings.hudTheme", "sepia");
    expect(loadHudTheme()).toBe("light");
  });
});
