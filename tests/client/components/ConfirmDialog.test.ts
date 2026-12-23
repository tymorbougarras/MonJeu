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

  const press = (
    type: "keydown" | "keyup" | "keypress",
    key: string,
    init: KeyboardEventInit = {},
  ) => {
    const e = new KeyboardEvent(type, {
      key,
      code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    (document.activeElement ?? document.body).dispatchEvent(e);
    return e;
  };
  const opened = () => new Promise((r) => setTimeout(r));

  it("keeps a key's release too, but gives back one held since before", async () => {
    const heard: string[] = [];
    const game = (e: Event) =>
      heard.push(`${e.type} ${(e as KeyboardEvent).key}`);
    window.addEventListener("keydown", game);
    window.addEventListener("keyup", game);
    try {
      press("keydown", "g");
      const answer = showInGameConfirm("Leave the game?");
      await opened();
      // The game breaks an alliance on L's release, not on its press.
      press("keydown", "l");
      press("keyup", "l");
      // G was held before the question: still down, then let go.
      press("keydown", "g", { repeat: true });
      press("keyup", "g");
      // Escape answers; its release comes after the question is gone.
      press("keydown", "Escape");
      expect(await answer).toBe(false);
      press("keyup", "Escape");
      expect(heard).toEqual(["keydown g", "keyup g"]);
      press("keydown", "l");
      press("keyup", "l");
      expect(heard.slice(2)).toEqual(["keydown l", "keyup l"]);
    } finally {
      window.removeEventListener("keydown", game);
      window.removeEventListener("keyup", game);
    }
  });

  it("is not answered by the Enter that opened it", async () => {
    const answer = showInGameConfirm("Change your name?");
    await opened();
    expect(press("keypress", "Enter").defaultPrevented).toBe(true);
    expect(press("keydown", "Enter", { repeat: true }).defaultPrevented).toBe(
      true,
    );
    // A new press of Enter is an answer.
    expect(press("keydown", "Enter").defaultPrevented).toBe(false);
    expect(press("keypress", "Enter").defaultPrevented).toBe(false);
    press("keydown", "Escape");
    await answer;
  });

  it("hands the keys to the question under it at once, even while it leaves", async () => {
    const answers: string[] = [];
    void showInGameConfirm("First?").then((a) => answers.push(`first ${a}`));
    await opened();
    // jsdom has no animations: the leaving copy is what one would leave.
    const copy = document.createElement("div");
    copy.innerHTML = `<div class="da-ask" data-leaving></div>`;
    document.body.appendChild(copy);
    press("keydown", "Escape");
    await opened();
    expect(answers).toEqual(["first false"]);
  });
});
