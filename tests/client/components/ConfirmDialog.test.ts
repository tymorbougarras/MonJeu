import { afterEach, describe, expect, it } from "vitest";
import type { ConfirmDialog } from "../../../src/client/components/ConfirmDialog";
import "../../../src/client/components/ConfirmDialog";
import {
  questionAndRest,
  showInGameConfirm,
} from "../../../src/client/InGameModal";

describe("<confirm-dialog> message", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("keeps the message's paragraph breaks and adds none of its own", async () => {
    const dialog = document.createElement("confirm-dialog") as ConfirmDialog;
    dialog.message = "First paragraph.\n\nSecond paragraph.";
    document.body.appendChild(dialog);
    await dialog.updateComplete;

    // The dialog renders into a portal on <body>, not inside itself.
    const p = document.body.querySelector("p.whitespace-pre-line")!;
    expect(p.textContent).toBe("First paragraph.\n\nSecond paragraph.");
    expect(p.classList.contains("whitespace-pre-line")).toBe(true);
  });
});

describe("a question over the game", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("puts the question in the title and the rest under it", () => {
    expect(questionAndRest("Leave the game? It is saved.")).toEqual({
      heading: "Leave the game?",
      message: "It is saved.",
    });
    expect(questionAndRest("Delete this save?")).toEqual({
      heading: "Delete this save?",
      message: "",
    });
    expect(questionAndRest("The save is damaged.")).toEqual({
      heading: "",
      message: "The save is damaged.",
    });
  });

  it("is cancelled by Escape, and keeps the keys from the game", async () => {
    const heard: string[] = [];
    const game = (e: Event) => heard.push((e as KeyboardEvent).key);
    window.addEventListener("keydown", game);
    try {
      const button = document.createElement("button");
      document.body.appendChild(button);
      button.focus();
      const answer = showInGameConfirm("Leave the game? It is saved.");
      await new Promise((r) => setTimeout(r));
      const dialog = document.querySelector('[role="alertdialog"]')!;
      expect(dialog.contains(document.activeElement)).toBe(true);
      for (const key of ["g", "Escape"]) {
        document.activeElement!.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true }),
        );
      }
      expect(await answer).toBe(false);
      expect(heard).toEqual([]);
      expect(document.activeElement).toBe(button);
    } finally {
      window.removeEventListener("keydown", game);
    }
  });
});
