import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../src/client/GameStartingModal";
import type { GameStartingModal } from "../../src/client/GameStartingModal";

describe("the screen shown while the world is prepared", () => {
  let modal: GameStartingModal;
  /** Ends the exit being played. */
  let end: () => void;
  const cancel = vi.fn();

  beforeEach(() => {
    modal = document.createElement("game-starting-modal") as GameStartingModal;
    document.body.append(modal);
    // jsdom plays no animation: one that ends when the test says so.
    Object.assign(HTMLElement.prototype, {
      animate: () => ({
        finished: new Promise<void>((resolve) => (end = resolve)),
      }),
      getAnimations: () => [{ cancel }],
    });
  });

  afterEach(() => {
    modal.remove();
    cancel.mockReset();
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
    Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
  });

  const panel = () => modal.querySelector<HTMLElement>(".sn-starting");
  const settle = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await modal.updateComplete;
    await modal.updateComplete;
  };

  it("is gone for its callers at once, and drawn until it has left", async () => {
    modal.show();
    await settle();
    expect(panel()).not.toBeNull();
    modal.hide();
    expect(modal.isVisible).toBe(false);
    await settle();
    expect(panel()?.hasAttribute("inert")).toBe(true);
    end();
    await settle();
    expect(panel()).toBeNull();
  });

  it("stays when it is asked back while it leaves", async () => {
    modal.show();
    await settle();
    modal.hide();
    await settle();
    modal.show();
    expect(cancel).toHaveBeenCalled();
    end();
    await settle();
    expect(panel()?.hasAttribute("inert")).toBe(false);
  });

  it("does nothing when hidden twice", async () => {
    modal.hide();
    await settle();
    expect(panel()).toBeNull();
  });
});
