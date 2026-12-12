import { assetUrl } from "@sovnation/shared/AssetUrls";
import { LitElement, html } from "lit";
import { customElement } from "lit/decorators.js";

/** The repository this fork's source is published in (AGPL v3 §13). */
export const SOURCE_URL = "https://github.com/tymorbougarras/MonJeu";
const UPSTREAM_URL = "https://github.com/openfrontio/OpenFrontIO";

/**
 * The flags band: delegations of a model UN from every continent, as on
 * MUN'int's pages.
 */
const BAND = [
  "fr",
  "tn",
  "br",
  "jp",
  "sn",
  "de",
  "in",
  "mx",
  "ma",
  "gb",
  "kr",
  "za",
  "it",
  "eg",
  "ca",
  "ar",
  "ua",
  "ng",
  "es",
  "au",
  "tr",
  "id",
  "us",
  "dz",
  "cn",
  "ke",
  "sa",
];

function regionName(code: string, lang: string): string {
  try {
    return (
      new Intl.DisplayNames([lang], { type: "region" }).of(
        code.toUpperCase(),
      ) ?? code.toUpperCase()
    );
  } catch {
    return code.toUpperCase();
  }
}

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

  private band() {
    const lang = document.documentElement.lang || "en";
    const items = BAND.map(
      (code) =>
        html`<li class="sn-band-item">
          <img
            class="sn-band-flag"
            src=${assetUrl(`flags/${code}.svg`)}
            alt=""
            loading="lazy"
          />${regionName(code, lang)}
        </li>`,
    );
    // Two copies side by side: the band slides by one copy, then loops.
    return html`<div class="sn-band" aria-hidden="true">
      <ul class="sn-band-track">
        ${items}${items}
      </ul>
    </div>`;
  }

  render() {
    return html`
      <footer class="sn-footer">
        ${this.band()}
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
