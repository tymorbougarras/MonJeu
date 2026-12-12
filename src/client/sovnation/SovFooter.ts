import { LitElement, html } from "lit";
import { customElement } from "lit/decorators.js";

/** The repository this fork's source is published in (AGPL v3 §13). */
export const SOURCE_URL = "https://github.com/tymorbougarras/MonJeu";
const UPSTREAM_URL = "https://github.com/openfrontio/OpenFrontIO";

/**
 * SovNation's footer: the licence notice OpenFront's AGPL terms require,
 * the link to this fork's source, the credit to OpenFront, MUN'int, and the
 * language picker.
 */
@customElement("sov-footer")
export class SovFooter extends LitElement {
  createRenderRoot() {
    return this;
  }

  render() {
    return html`
      <footer class="sn-footer">
        <div class="sn-footer-rule" aria-hidden="true"></div>
        <div class="sn-footer-row">
          <a
            class="sn-footer-link"
            href=${SOURCE_URL}
            target="_blank"
            rel="noopener"
            data-i18n="sovnation.source_code"
          ></a>
          <span class="sn-footer-sep" aria-hidden="true"></span>
          <a
            class="sn-footer-link sn-legal"
            href=${UPSTREAM_URL}
            target="_blank"
            rel="noopener"
            data-i18n="sovnation.based_on"
          ></a>
          <span class="sn-footer-sep" aria-hidden="true"></span>
          <span class="sn-legal" data-i18n="main.copyright"></span>
          <span class="sn-footer-sep" aria-hidden="true"></span>
          <a
            class="sn-footer-link munint-credit"
            href="https://munint.fr"
            target="_blank"
            rel="noopener"
            data-i18n="main.munint_credit"
          ></a>
        </div>
        <!-- Single instance: translateText() reads the active language from
             document.querySelector("lang-selector"). -->
        <lang-selector class="sn-lang"></lang-selector>
      </footer>
    `;
  }
}
