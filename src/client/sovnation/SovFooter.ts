import { LitElement, html } from "lit";
import { customElement } from "lit/decorators.js";

/** The repository this fork's source is published in (AGPL v3 §13). */
export const SOURCE_URL = "https://github.com/tymorbougarras/MonJeu";
const UPSTREAM_URL = "https://github.com/openfrontio/OpenFrontIO";

/**
 * SovNation's footer: the licence notice OpenFront's AGPL terms require,
 * the link to this fork's source, the credit to OpenFront and MUN'int. The
 * language picker sits in the top bar (SovNav).
 */
@customElement("sov-footer")
export class SovFooter extends LitElement {
  createRenderRoot() {
    return this;
  }

  render() {
    return html`
      <footer class="da-footer">
        <div class="da-footer-row">
          <a
            class="da-footer-link"
            href=${SOURCE_URL}
            target="_blank"
            rel="noopener"
            data-i18n="sovnation.source_code"
          ></a>
          <span class="da-footer-sep" aria-hidden="true"></span>
          <a
            class="da-footer-link da-legal"
            href=${UPSTREAM_URL}
            target="_blank"
            rel="noopener"
            data-i18n="sovnation.based_on"
          ></a>
          <span class="da-footer-sep" aria-hidden="true"></span>
          <span class="da-legal" data-i18n="main.copyright"></span>
          <span class="da-footer-sep" aria-hidden="true"></span>
          <a
            class="da-footer-link munint-credit"
            href="https://munint.fr"
            target="_blank"
            rel="noopener"
            data-i18n="main.munint_credit"
          ></a>
        </div>
      </footer>
    `;
  }
}
