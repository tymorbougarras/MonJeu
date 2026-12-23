import { describe, expect, it } from "vitest";
import en from "../../resources/lang/en.json";
import { OF_ICONS } from "../../src/client/components/OfIcon";
import { EVENT_LOOK_KEYS, eventLook } from "../../src/client/hud/EventLooks";
import { severityColors } from "../../src/client/Utils";

describe("the look of each message", () => {
  it("names only messages, icons and tones that exist", () => {
    for (const key of EVENT_LOOK_KEYS) {
      expect(en.events_display, key).toHaveProperty(key);
      const look = eventLook(`events_display.${key}`)!;
      if (look.icon !== undefined) expect(OF_ICONS).toHaveProperty(look.icon);
      if (look.tone !== undefined)
        expect(severityColors).toHaveProperty(look.tone);
    }
  });

  it("puts what is done to my country among the important news", () => {
    for (const key of Object.keys(en.events_display)) {
      if (!key.endsWith("_on_you") || key === "bounty_posted") continue;
      expect(eventLook(`events_display.${key}`), key).toMatchObject({
        important: true,
        tone: "fail",
      });
    }
  });

  it("says nothing of a message it does not know", () => {
    expect(eventLook("events_display.alliance_renewed")).toBeUndefined();
    expect(eventLook("chat.from")).toBeUndefined();
    expect(eventLook(undefined)).toBeUndefined();
  });
});
