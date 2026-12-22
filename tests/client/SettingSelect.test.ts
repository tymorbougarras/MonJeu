import "../../src/client/components/baseComponents/setting/SettingSelect";
import { afterEach, expect, it } from "vitest";
import type { SettingSelect } from "../../src/client/components/baseComponents/setting/SettingSelect";

/** SovNation: a choice in a list of the settings is told once, as a choice. */
afterEach(() => document.body.replaceChildren());

it("tells its choice once, never the list's own bare event", async () => {
  const select = document.createElement("setting-select") as SettingSelect;
  select.options = [
    { value: "auto", label: "Automatic" },
    { value: 1.25, label: "125%" },
  ];
  select.value = "auto";
  document.body.append(select);
  await select.updateComplete;
  const told: unknown[] = [];
  document.body.addEventListener("change", (e) =>
    told.push((e as CustomEvent<{ value: unknown }>).detail?.value),
  );
  const list = select.querySelector("select")!;
  list.value = "1.25";
  list.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  expect(told).toEqual([1.25]);
});
