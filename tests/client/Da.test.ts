import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyDa,
  currentDa,
  daLeave,
  DEFAULT_DA,
  hasChosenDa,
  onDaChange,
  saveDa,
  savedDa,
} from "../../src/client/sovnation/Da";

describe("art direction (Da)", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.da;
    document.documentElement.classList.remove("reduce-motion");
  });
  afterEach(() => {
    localStorage.clear();
  });

  it("has no saved choice on first launch and shows the default", () => {
    expect(savedDa()).toBeNull();
    expect(hasChosenDa()).toBe(false);
    expect(currentDa()).toBe(DEFAULT_DA);
  });

  it("ignores a stored value that is not an art direction", () => {
    localStorage.setItem("sovnation:da", "dark");
    expect(savedDa()).toBeNull();
    expect(currentDa()).toBe(DEFAULT_DA);
  });

  it("saves the choice and puts it on <html>", () => {
    saveDa("dossier");
    expect(savedDa()).toBe("dossier");
    expect(hasChosenDa()).toBe(true);
    expect(document.documentElement.dataset.da).toBe("dossier");
    expect(currentDa()).toBe("dossier");
  });

  it("previews without saving", () => {
    saveDa("atlas");
    applyDa("crise");
    expect(currentDa()).toBe("crise");
    expect(savedDa()).toBe("atlas");
    applyDa();
    expect(currentDa()).toBe("atlas");
  });

  it("tells listeners once per change and stops after unsubscribing", () => {
    const seen: string[] = [];
    const off = onDaChange((da) => seen.push(da));
    applyDa("crise");
    applyDa("crise");
    applyDa("dossier");
    off();
    applyDa("atlas");
    expect(seen).toEqual(["crise", "dossier"]);
  });

  it("gives each direction its own exit, and none when motion is reduced", () => {
    applyDa("atlas");
    const atlas = daLeave();
    applyDa("dossier");
    const dossier = daLeave();
    applyDa("crise");
    const crise = daLeave("toast");
    expect(atlas).not.toBeNull();
    expect(dossier).not.toBeNull();
    expect(crise).not.toBeNull();
    expect(atlas).not.toEqual(dossier);
    document.documentElement.classList.add("reduce-motion");
    expect(daLeave()).toBeNull();
  });
});
