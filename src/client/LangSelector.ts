import { assetUrl } from "@sovnation/shared/AssetUrls";
import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { formatDebugTranslation } from "./Utils";

import en from "../../resources/lang/en.json";

/** The languages SovNation ships. English is the default. */
export const SOV_LANGUAGES = [
  { code: "en", label: "EN", native: "English" },
  { code: "fr", label: "FR", native: "Français" },
] as const;

@customElement("lang-selector")
export class LangSelector extends LitElement {
  @state() public translations: Record<string, string> | undefined;
  @state() public defaultTranslations: Record<string, string> | undefined;
  @state() public currentLang: string = "en";
  @state() isVisible = true;

  private languageCache = new Map<string, Record<string, string>>();
  private langRequestVersion = 0;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    void this.initializeLanguage();
    window.addEventListener(
      "language-selected",
      this.handleLanguageSelected as EventListener,
    );
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener(
      "language-selected",
      this.handleLanguageSelected as EventListener,
    );
  }

  private handleLanguageSelected = (e: CustomEvent) => {
    if (e.detail && e.detail.lang) {
      void this.changeLanguage(e.detail.lang);
    }
  };

  /**
   * SovNation speaks two languages, English and French. Until one is chosen
   * the browser's is used; anything else, saved or not, is English.
   */
  private getClosestSupportedLang(lang: string | null): string {
    if (lang === "debug") return "debug";
    const base = (lang ?? "").slice(0, 2).toLowerCase();
    return SOV_LANGUAGES.some((l) => l.code === base) ? base : "en";
  }

  private async initializeLanguage() {
    // A saved choice is the last word on every platform. Everything else is
    // just how the DEFAULT is picked -- see defaultLocale, and note it is
    // consulted afresh each launch rather than persisted, so a player who
    // changes their Steam language sees the game follow.
    const requestVersion = ++this.langRequestVersion;
    const userLang = this.getClosestSupportedLang(
      localStorage.getItem("lang") ?? navigator.language,
    );

    // Populate the bundled English fallback synchronously so components
    // rendering before a non-English locale finishes fetching never flash raw keys.
    // Keep currentLang at "en" until translations arrive so listeners like
    // UsernameInput re-validate once the target locale is actually loaded.
    const bundledEn = this.languageCache.get("en") ?? flattenTranslations(en);
    this.languageCache.set("en", bundledEn);
    this.defaultTranslations = bundledEn;

    const translations =
      userLang === "en" ? bundledEn : await this.loadLanguage(userLang);

    // Let the page's Lit components render first, so their data-i18n
    // elements exist when the strings are applied.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (requestVersion !== this.langRequestVersion) return;

    this.translations = translations;
    this.currentLang = userLang;
    this.applyTranslation();
  }

  private async loadLanguage(lang: string): Promise<Record<string, string>> {
    if (!lang) return {};
    const cached = this.languageCache.get(lang);
    if (cached) return cached;

    if (lang === "debug") {
      const empty: Record<string, string> = {};
      this.languageCache.set(lang, empty);
      return empty;
    }

    if (lang === "en") {
      const flat = flattenTranslations(en);
      this.languageCache.set(lang, flat);
      return flat;
    }

    try {
      const response = await fetch(
        assetUrl(`lang/${encodeURIComponent(lang)}.json`),
      );
      if (!response.ok) {
        throw new Error(`Failed to fetch language ${lang}: ${response.status}`);
      }
      const language = (await response.json()) as Record<string, any>;
      const flat = flattenTranslations(language);
      this.languageCache.set(lang, flat);
      return flat;
    } catch (err) {
      console.warn(`Failed to load language ${lang}:`, err);
      return {};
    }
  }

  private async changeLanguage(lang: string) {
    const requestVersion = ++this.langRequestVersion;
    localStorage.setItem("lang", lang);
    const translations = await this.loadLanguage(lang);
    if (requestVersion !== this.langRequestVersion) return;
    this.translations = translations;
    this.currentLang = lang;
    this.applyTranslation();
  }

  private applyTranslation() {
    const components = [
      "banned-modal",
      "single-player-modal",
      "host-lobby-modal",
      "map-picker",
      "join-lobby-modal",
      "emoji-table",
      "player-stats",
      "team-stats",
      "leaderboard-player-list",
      "leaderboard-clan-table",
      "win-modal",
      "game-starting-modal",
      "top-bar",
      "player-panel",
      "replay-panel",
      "help-modal",
      "settings-modal",
      "username-input",
      "game-mode-selector",
      "graphics-preset-selector",
      "graphics-preset-tools",
      "graphics-advanced-settings",
      "graphics-settings-modal",
      "crowd-control-settings",
      "troubleshooting-modal",
      "user-setting",
      "o-modal",
      "o-button",
      "inventory-modal",
      "store-modal",
      "sale-banner",
      "steam-awards-banner",
      "sale-countdown",
      "cosmetic-card",
      "cosmetic-info",
      "cosmetic-preview",
      "difficulty-info",
      "saved-games-panel",
      "map-details",
      "atlas-map",
      "inventory-loadout-bar",
      "inventory-item-tile",
      "purchase-button",
      "currency-display",
      "custom-currency-card",
      "fluent-slider",
      "nav-account-menu",
      "level-badge",
      "game-xp-panel",
      "past-game-xp-card",
      "news-modal",
      "account-modal",
      "game-stats-modal",
      "player-profile-modal",
      "game-info-view",
      "ranking-controls",
      "leaderboard-modal",
      "effects-grid",
      "token-login",
      "tribes-panel",
      "steam-wishlist",
      "steam-wishlist-button",
      "streaming-now",
      "tutorial-panel",
      "start-card",
      // Re-sends its strings to the clan map frame.
      "clan-map-view",
      // The flags band's country names.
      "sov-footer",
      // The home page's own pieces: they render before the language loads.
      "sov-home",
      "small-screen-note",
      "sov-nav",
      "sov-country-picker",
      // The art-direction chooser and its setting (Da.ts).
      "sov-da-chooser",
      "sov-da-setting",
    ];

    document.title = this.translateText("main.title") ?? document.title;
    // The page's language: screen readers, and the homepage backdrop's
    // giant word, follow it.
    if (this.currentLang !== "debug") {
      document.documentElement.lang = this.currentLang;
    }

    document.querySelectorAll("[data-i18n]").forEach((element) => {
      const key = element.getAttribute("data-i18n");
      if (key === null) return;
      const text = this.translateText(key);
      if (text === null) {
        console.warn(`Translation key not found: ${key}`);
        return;
      }
      element.textContent = text;
    });

    const applyAttributeTranslation = (
      dataAttr: string,
      targetAttr: string,
    ): void => {
      document.querySelectorAll(`[${dataAttr}]`).forEach((element) => {
        const key = element.getAttribute(dataAttr);
        if (key === null) return;
        const text = this.translateText(key);
        if (text === null) {
          console.warn(`Translation key not found: ${key}`);
          return;
        }
        element.setAttribute(targetAttr, text);
      });
    };

    applyAttributeTranslation("data-i18n-title", "title");
    applyAttributeTranslation("data-i18n-alt", "alt");
    applyAttributeTranslation("data-i18n-aria-label", "aria-label");
    applyAttributeTranslation("data-i18n-placeholder", "placeholder");

    components.forEach((tag) => {
      document.querySelectorAll(tag).forEach((el) => {
        if (typeof (el as any).requestUpdate === "function") {
          (el as any).requestUpdate();
        }
      });
    });
  }

  public translateText(
    key: string,
    params: Record<string, string | number> = {},
  ): string {
    if (this.currentLang === "debug") {
      return formatDebugTranslation(key, params);
    }

    let text: string | undefined;
    if (this.translations && key in this.translations) {
      text = this.translations[key];
    } else if (this.defaultTranslations && key in this.defaultTranslations) {
      text = this.defaultTranslations[key];
    } else {
      console.warn(`Translation key not found: ${key}`);
      return key;
    }

    for (const param in params) {
      const value = params[param];
      text = text.replace(`{${param}}`, String(value));
    }

    return text;
  }

  public close() {
    this.isVisible = false;
    this.requestUpdate();
  }

  render() {
    if (!this.isVisible) {
      return html``;
    }
    return html`
      <div class="sn-lang-toggle" role="group" aria-label="Language">
        ${SOV_LANGUAGES.map(
          (l) => html`
            <button
              type="button"
              class="sn-lang-btn"
              lang=${l.code}
              title=${l.native}
              aria-pressed=${this.currentLang === l.code ? "true" : "false"}
              @click=${() => void this.changeLanguage(l.code)}
            >
              ${l.label}
            </button>
          `,
        )}
      </div>
    `;
  }
}

function flattenTranslations(
  obj: Record<string, any>,
  parentKey = "",
  result: Record<string, string> = {},
): Record<string, string> {
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    const fullKey = parentKey ? `${parentKey}.${key}` : key;
    if (typeof value === "string") {
      result[fullKey] = value;
    } else if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value)
    ) {
      flattenTranslations(value, fullKey, result);
    } else {
      console.warn("Unknown type", typeof value, value);
    }
  }
  return result;
}
