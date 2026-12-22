import { Relation } from "@sovnation/engine-api/game/GameTypes";
import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import "../../components/OfIcon";
import type { OfIconName } from "../../components/OfIcon";

const FACES: Partial<Record<Relation, { icon: OfIconName; color: string }>> = {
  [Relation.Hostile]: { icon: "face-hostile", color: "#ef4444" },
  [Relation.Distrustful]: { icon: "face-wary", color: "#f97316" },
  [Relation.Friendly]: { icon: "face-friendly", color: "#22c55e" },
};

@customElement("relation-smiley")
export class RelationSmiley extends LitElement {
  @property({ type: Number })
  relation: Relation = Relation.Neutral;

  createRenderRoot() {
    return this;
  }

  render() {
    const face = FACES[this.relation];
    if (!face) return html``;
    return html`<of-icon
      .name=${face.icon}
      .size=${13}
      style="color: ${face.color}"
    ></of-icon>`;
  }
}
