import { html, LitElement } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { PageClass } from "../../../src/client/hud/PageClass";

class Panel extends LitElement {
  static properties = { open: { type: Boolean } };
  declare open: boolean;
  readonly pageClass = new PageClass(
    this,
    "with-panel",
    () => this.querySelector(".inside") !== null,
  );

  createRenderRoot() {
    return this;
  }

  render() {
    return this.open ? html`<div class="inside"></div>` : html``;
  }
}
customElements.define("page-class-panel", Panel);

async function panel(open: boolean): Promise<Panel> {
  const el = new Panel();
  el.open = open;
  document.body.append(el);
  await el.updateComplete;
  return el;
}

const said = () => document.body.classList.contains("with-panel");

describe("PageClass", () => {
  afterEach(() => document.body.replaceChildren());

  it("says so while something shows, and no longer", async () => {
    const el = await panel(false);
    expect(said()).toBe(false);
    el.open = true;
    await el.updateComplete;
    expect(said()).toBe(true);
    el.open = false;
    await el.updateComplete;
    expect(said()).toBe(false);
  });

  it("goes with the last one that shows", async () => {
    const [one, two] = [await panel(true), await panel(true)];
    one.remove();
    expect(said()).toBe(true);
    two.remove();
    expect(said()).toBe(false);
  });
});
