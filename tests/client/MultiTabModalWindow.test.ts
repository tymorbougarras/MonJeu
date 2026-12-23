import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../src/client/hud/layers/MultiTabModal";
import type { MultiTabModal } from "../../src/client/hud/layers/MultiTabModal";

vi.mock("../../src/client/Utils", async (original) => ({
  ...(await original<typeof import("../../src/client/Utils")>()),
  translateText: (key: string) => key,
}));

describe("the warning about several open tabs", () => {
  let modal: MultiTabModal;

  beforeEach(() => {
    vi.useFakeTimers();
    modal = document.createElement("multi-tab-modal") as MultiTabModal;
    modal.game = { myPlayer: () => ({ isAlive: () => true }) } as never;
    document.body.append(modal);
    modal.init();
  });

  afterEach(() => {
    modal.remove();
    vi.useRealTimers();
  });

  const left = () => modal.querySelector(".tab-count")?.textContent;

  it("says all of it in the player's language", async () => {
    modal.show(10_000);
    await modal.updateComplete;
    for (const key of [
      "warning",
      "recording",
      "detected",
      "ip",
      "device_fingerprint",
      "reported",
      "value_true",
      "explanation",
      "repeat",
    ]) {
      expect(modal.textContent).toContain(`multi_tab.${key}`);
    }
  });

  it("counts once a second, also when shown again while it counts", async () => {
    modal.show(10_000);
    modal.show(10_000);
    vi.advanceTimersByTime(3_000);
    await modal.updateComplete;
    expect(left()).toBe("7");
    vi.advanceTimersByTime(7_000);
    await modal.updateComplete;
    expect(modal.querySelector(".tab-card")).toBeNull();
  });
});
