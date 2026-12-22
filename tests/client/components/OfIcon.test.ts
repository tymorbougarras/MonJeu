import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { OF_ICONS, type OfIcon } from "../../../src/client/components/OfIcon";
import { applyDa, DAS } from "../../../src/client/sovnation/Da";
import { UI_ICONS } from "../../../src/client/sovnation/DaIcons";

const IMAGES_DIR = path.join(__dirname, "../../../resources/images");

async function mount(name: string, size?: number): Promise<OfIcon> {
  const el = document.createElement("of-icon") as OfIcon;
  el.setAttribute("name", name);
  if (size !== undefined) el.size = size;
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

describe("of-icon", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("points every icon at a file, in every art direction", () => {
    for (const [name, icon] of Object.entries(OF_ICONS)) {
      const files =
        "ui" in icon ? DAS.map((da) => `ui/${da}/${icon.ui}.svg`) : [icon.file];
      for (const file of files) {
        expect(
          fs.existsSync(path.join(IMAGES_DIR, file)),
          `${name}: ${file}`,
        ).toBe(true);
      }
    }
  });

  it("ships exactly the interface icons the code names, in the three sets", () => {
    for (const da of DAS) {
      const shipped = fs
        .readdirSync(path.join(IMAGES_DIR, "ui", da))
        .map((file) => path.basename(file, ".svg"))
        .sort();
      expect(shipped, da).toEqual([...UI_ICONS].sort());
    }
  });

  it("paints an icon from its file, hidden from screen readers", async () => {
    const el = await mount("city", 20);
    expect(el.children).toHaveLength(1);
    const node = el.firstElementChild as HTMLElement;
    expect(node.getAttribute("aria-hidden")).toBe("true");
    expect(node.getAttribute("style")).toContain("images/sov/city.svg");
  });

  it("sizes its own box: about 1.25x the asked size, even, never under 16px", async () => {
    const box = (el: OfIcon) => el.style.getPropertyValue("--of-icon");
    expect(box(await mount("swap", 20))).toBe("24px");
    expect(box(await mount("swap", 18))).toBe("22px");
    expect(box(await mount("close"))).toBe("20px");
    expect(box(await mount("close", 10))).toBe("16px");
  });

  // The drawing used to have a size of its own and spilled out of the box a
  // stylesheet gave the element, so every such icon sat off centre.
  it("leaves the drawing no size of its own: it fills the box", async () => {
    const el = await mount("gold", 16);
    const node = el.firstElementChild as HTMLElement;
    expect(node.style.width).toBe("");
    expect(node.style.height).toBe("");
    expect(node.classList.contains("size-full")).toBe(true);
    expect(el.querySelector("img")).toBeNull();
  });

  it("follows the art direction while it is on screen", async () => {
    document.documentElement.dataset.da = "atlas";
    const el = await mount("settings");
    const style = () => el.firstElementChild!.getAttribute("style");
    expect(style()).toContain("images/ui/atlas/settings.svg");
    applyDa("dossier");
    await el.updateComplete;
    expect(style()).toContain("images/ui/dossier/settings.svg");
  });

  it("renders nothing for an unknown name", async () => {
    const el = await mount("no-such-icon");
    expect(el.children).toHaveLength(0);
    expect(el.textContent!.trim()).toBe("");
  });

  it("follows a change of name", async () => {
    const el = await mount("plus");
    el.name = "check";
    await el.updateComplete;
    const style = el.firstElementChild!.getAttribute("style");
    expect(style).toContain("/check.svg");
    expect(style).not.toContain("/plus.svg");
  });
});
