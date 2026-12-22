import {
  ColoredTeams,
  PlayerType,
  Team,
} from "@sovnation/engine-api/game/GameTypes";
import { simpleHash } from "@sovnation/engine-lib/Util";
import { Colord, colord, LabaColor } from "colord";
import { PALETTE_NAMES } from "../render/gl/GraphicsOverrides";
import {
  createThemeSettings,
  ThemeName,
  ThemeSettings,
} from "../render/gl/RenderSettings";
import { UserSettings } from "../UserSettings";
import { PlayerView } from "../view";
import { ColorAllocator } from "./ColorAllocator";
import { flagKey, flagTones, SOFT_PAIRS, Tones } from "./SovTones";

/**
 * The color surface consumed by PlayerView and HUD components. Built from
 * `ThemeSettings` (a theme JSON like default-theme.json, combined with
 * render-settings.json into the graphics-configuration pipeline).
 */
export interface Theme {
  teamColor(team: Team): Colord;
  // Don't call directly, use PlayerView
  territoryColor(playerInfo: PlayerView): Colord;
  // Don't call directly, use PlayerView. The player's second tone (borders,
  // units, ships, buildings), or null to derive it from the territory.
  secondaryColor(playerInfo: PlayerView): Colord | null;
  // Don't call directly, use PlayerView
  structureColors(
    territoryColor: Colord,
    secondaryColor?: Colord | null,
  ): { light: Colord; dark: Colord };
  // Don't call directly, use PlayerView
  borderColor(territoryColor: Colord): Colord;
  // Don't call directly, use PlayerView
  defendedBorderColors(territoryColor: Colord): { light: Colord; dark: Colord };
  focusedBorderColor(): Colord;
  spawnHighlightColor(): Colord;
  /**
   * SovNation: give the human `id` (no country, no colour of their own) the
   * vivid pair colour farthest from `neighbours`. False when the theme has
   * no such pairs (colour-blind palette).
   */
  pinHumanColor?(id: string, neighbours: readonly Colord[]): boolean;
}

/** The map's own colours, which a country must stand out from. */
const GROUND = ["#5d7344", "#b79c6c", "#3b6484"].map((hex) => colord(hex));

/** A player of the game, as the server lists them to everyone. */
export interface RosterPlayer {
  clientID: string;
  cosmetics?: { flag?: string };
}

/**
 * Two friends may play the same country, and both would wear its colours.
 * The first of the roster keeps them; each other one gets the vivid pair
 * farthest from every colour the humans already have. The roster is the same
 * on every PC, so everyone sees the same colours.
 */
export function twinTones(roster: readonly RosterPlayer[]): Map<string, Tones> {
  const twins: RosterPlayer[] = [];
  const flags = new Set<string>();
  const taken: Colord[] = [...GROUND];
  for (const player of roster) {
    const flag = player.cosmetics?.flag;
    const tones = flagTones(flag);
    if (tones === null) continue;
    const key = flagKey(flag)!;
    if (flags.has(key)) {
      twins.push(player);
    } else {
      flags.add(key);
      taken.push(tones.primary);
    }
  }
  const pairs = new Map<string, Tones>();
  for (const { clientID } of twins) {
    const pair = farthestPair(taken);
    pairs.set(clientID, pair);
    taken.push(pair.primary);
  }
  return pairs;
}

/**
 * Vivid pairs only: the colour farthest from everything around is otherwise a
 * muddy brown that reads as nobody's.
 */
function vividPairs(): Tones[] {
  return SOFT_PAIRS.filter(({ primary }) => {
    const { l, c } = primary.toLch();
    return c >= 30 && l >= 35 && l <= 78;
  });
}

/** The vivid pair whose main colour is farthest from all of `others`. */
function farthestPair(others: readonly Colord[]): Tones {
  let best: Tones | null = null;
  let bestGap = -1;
  for (const pair of vividPairs()) {
    const gap = Math.min(...others.map((o) => pair.primary.delta(o)));
    if (gap > bestGap) {
      bestGap = gap;
      best = pair;
    }
  }
  return best ?? SOFT_PAIRS[0];
}

/**
 * Generate per-player color variations around a team's base color, spreading
 * hue/chroma/lightness so teammates stay recognizable as one team.
 */
function generateTeamColors(baseColor: Colord): Colord[] {
  const lch = baseColor.toLch();
  const colorCount = 64;
  const goldenAngle = 137.508;

  return Array.from({ length: colorCount }, (_, index) => {
    if (index === 0) return baseColor;

    // Spread hues evenly across ±6° band using golden angle within that range
    const hueShift = ((index * goldenAngle) % 12) - 6;
    const h = (lch.h + hueShift + 360) % 360;

    // Chroma oscillates ±10% around the base to add variety without washing out
    const chromaFactor = 1.0 + 0.1 * Math.sin(index * 0.7);
    const c = Math.max(10, Math.min(130, lch.c * chromaFactor));

    // Lightness alternates above/below the base using golden angle spacing
    // Tighter range (±18) keeps teammates recognizable as the same team
    const lightOffset = 18 * Math.sin(index * goldenAngle * (Math.PI / 180));
    const l = Math.max(25, Math.min(80, lch.l + lightOffset));

    return colord({ l, c, h });
  });
}

/**
 * Build the per-team variation palettes from theme settings. The Bot team
 * stays a single flat color; every other team gets generated variations.
 */
function buildTeamPalettes(settings: ThemeSettings): Map<Team, Colord[]> {
  const palettes = new Map<Team, Colord[]>();
  for (const [team, hex] of Object.entries(settings.teamColors)) {
    const base = colord(hex);
    palettes.set(team, team === "Bot" ? [base] : generateTeamColors(base));
  }
  return palettes;
}

/**
 * A theme built entirely from `ThemeSettings` data. Owns the per-pool color
 * allocators and the territory/team color dispatch, plus the color math every
 * theme shares — a new theme is just a new theme JSON.
 */
export class SettingsTheme implements Theme {
  private humanColorAllocator: ColorAllocator;
  private nationColorAllocator: ColorAllocator;
  private classicBotColorAllocator: ColorAllocator;
  private humanPairAllocator: ColorAllocator;
  private nationPairAllocator: ColorAllocator;
  private pairSecondary = new Map<string, Colord>();
  private pinnedHumans = new Map<string, Colord>();
  private teamPalettes: Map<Team, Colord[]>;
  private teamPlayerColors = new Map<string, Colord>();

  /**
   * When true, teamless tribes draw from the classic (pre-v34) bot pool
   * instead of the flat Bot team color. Kept in sync with the
   * classicBotColors graphics override by ThemeProvider.current().
   */
  useClassicBotColors = false;

  /** The pairs of humans whose country another human already plays. */
  twins: ReadonlyMap<string, Tones> = new Map();

  private _focusedBorderColor: Colord;
  private _spawnHighlightColor: Colord;

  /**
   * @param twoTone SovNation's two-tone flag and pair colours. Off for the
   * colour-blind palette, which keeps its own accessible colours.
   */
  constructor(
    private settings: ThemeSettings,
    private twoTone = true,
  ) {
    const humanColors = settings.humanColors.map(colord);
    const nationColors = settings.nationColors.map(colord);
    const classicBotColors = settings.classicBotColors.map(colord);
    const fallbackColors = settings.fallbackColors.map(colord);

    this.humanColorAllocator = new ColorAllocator(humanColors, fallbackColors);
    this.nationColorAllocator = new ColorAllocator(nationColors, nationColors);
    this.classicBotColorAllocator = new ColorAllocator(
      classicBotColors,
      classicBotColors,
    );
    this.teamPalettes = buildTeamPalettes(settings);

    // SovNation's two-tone pairs.
    const primaries = SOFT_PAIRS.map((p) => p.primary);
    for (const p of SOFT_PAIRS) {
      this.pairSecondary.set(p.primary.toHex(), p.secondary);
    }
    this.humanPairAllocator = new ColorAllocator(primaries, primaries);
    this.nationPairAllocator = new ColorAllocator(primaries, primaries);

    this._focusedBorderColor = colord(settings.focusedBorderColor);
    this._spawnHighlightColor = colord(settings.spawnHighlightColor);
  }

  /** Per-team color variations; index 0 is the team's base color. */
  private teamColorVariations(team: Team): Colord[] {
    return (
      this.teamPalettes.get(team) ?? [
        this.humanColorAllocator.assignColor(team),
      ]
    );
  }

  /** Base color for a team (the first entry of its variations). */
  teamColor(team: Team): Colord {
    const rgb = this.teamColorVariations(team)[0].toRgb();
    return colord({
      r: Math.round(rgb.r),
      g: Math.round(rgb.g),
      b: Math.round(rgb.b),
    });
  }

  /** Stable per-player variation within a team's color set. */
  teamColorForPlayer(team: Team, playerId: string): Colord {
    const cached = this.teamPlayerColors.get(playerId);
    if (cached !== undefined) {
      return cached;
    }
    const colors = this.teamColorVariations(team);
    const color = colors[simpleHash(playerId) % colors.length];
    this.teamPlayerColors.set(playerId, color);
    return color;
  }

  /**
   * Color for a player's territory: a per-player variation when the player is
   * on a team, the flat Bot team color for tribes, otherwise a distinct color
   * allocated from the matching pool (human / nation).
   */
  territoryColor(player: PlayerView): Colord {
    const team = player.team();
    if (team !== null) {
      return this.teamColorForPlayer(team, player.id());
    }
    if (player.type() === PlayerType.Human) {
      const pinned = this.pinnedHumans.get(player.id());
      if (pinned !== undefined) return pinned;
      if (!this.twoTone)
        return this.humanColorAllocator.assignColor(player.id());
      // Playing as a country: its flag's colours.
      const tones = this.countryTones(player);
      if (tones !== null) return tones.primary;
      return this.humanPairAllocator.assignColor(player.id());
    }
    if (player.type() === PlayerType.Bot) {
      if (this.useClassicBotColors) {
        return this.classicBotColorAllocator.assignColor(player.id());
      }
      // Tribes use the same palette in every mode: the flat Bot team color.
      return this.teamColorForPlayer(ColoredTeams.Bot, player.id());
    }
    if (!this.twoTone)
      return this.nationColorAllocator.assignColor(player.id());
    const tones = flagTones(player.cosmetics?.flag);
    if (tones !== null) return tones.primary;
    return this.nationPairAllocator.assignColor(player.id());
  }

  pinHumanColor(id: string, neighbours: readonly Colord[]): boolean {
    if (!this.twoTone || neighbours.length === 0) return false;
    this.pinnedHumans.set(id, farthestPair(neighbours).primary);
    return true;
  }

  /** A country's colours, or the pair of a human who shares theirs. */
  private countryTones(player: PlayerView): Tones | null {
    if (this.twins.size > 0 && player.type() === PlayerType.Human) {
      const twin = this.twins.get(player.clientID() ?? "");
      if (twin !== undefined) return twin;
    }
    return flagTones(player.cosmetics?.flag);
  }

  /**
   * A player's second tone: from the nation's flag, or the partner of the
   * pair its main colour came from. Teams and tribes keep a derived border.
   */
  secondaryColor(player: PlayerView): Colord | null {
    if (!this.twoTone || player.team() !== null) return null;
    if (player.type() === PlayerType.Bot) return null;
    const tones = this.countryTones(player);
    if (tones !== null) return tones.secondary;
    // A human's own colour has no partner: the border is derived from it.
    if (player.cosmetics?.color) return null;
    return this.pairSecondary.get(this.territoryColor(player).toHex()) ?? null;
  }

  /**
   * Derive the light/dark color pair used to render a structure icon over a
   * territory, nudging luminance until the two reach a minimum contrast so the
   * icon stays legible on any fill.
   */
  structureColors(
    territoryColor: Colord,
    secondaryColor: Colord | null = null,
  ): { light: Colord; dark: Colord } {
    // SovNation: with a second tone, icons, units and ships wear both — the
    // lighter of the two as the body, the darker as the outline.
    let lightBase = territoryColor.alpha(150 / 255);
    let darkBase = this.borderColor(territoryColor);
    if (secondaryColor) {
      const a = territoryColor;
      const b = secondaryColor;
      [lightBase, darkBase] =
        a.brightness() >= b.brightness() ? [a, b] : [b, a];
    }
    const lightLAB = lightBase.toLab();
    const darkLAB = darkBase.toLab();
    // Calculate the contrast of the two provided colors
    let contrast = this.contrast(lightLAB, darkLAB);

    // Don't want excessive contrast, so incrementally increase contrast within a loop.
    // Define target values, looping limits, and loop counter
    const loopLimit = 10; // Switch from darkening border to lightening fill if loopLimit is reached
    const maxIterations = 50; // maximum number of loops allowed, throw error above this limit
    const contrastTarget = this.settings.structureContrastTarget;
    let loopCount = 0;

    // Adjust luminance by 5 in each iteration. This is a balance between speed and not overdoing contrast changes.
    const luminanceChange = 5;

    while (contrast < contrastTarget) {
      if (loopCount > maxIterations) {
        // Prevent runaway loops
        console.warn(`Infinite loop detected during structure color calculation.
          Light color: ${colord(lightLAB).toRgbString()},
          Dark color: ${colord(darkLAB).toRgbString()},
          Contrast: ${contrast}`);
        break;
      } else if (loopCount > loopLimit) {
        // Increase the light color once the loop limit is reached (probably
        // because the dark color is already as dark as it can get).
        lightLAB.l = this.clamp(lightLAB.l + luminanceChange);
      } else {
        // Decrease the dark color first to keep the light color as close
        // to the territory color as possible.
        darkLAB.l = this.clamp(darkLAB.l - luminanceChange);
      }

      // re-calculate contrast and increment loop counter
      contrast = this.contrast(lightLAB, darkLAB);
      loopCount++;
    }
    return { light: colord(lightLAB), dark: colord(darkLAB) };
  }

  /** Perceptual (CIE76 delta-E) distance between two LAB colors. */
  private contrast(first: LabaColor, second: LabaColor): number {
    return colord(first).delta(colord(second));
  }

  /** Clamp a number into the inclusive [low, high] range (default 0–100). */
  private clamp(num: number, low: number = 0, high: number = 100): number {
    return Math.min(Math.max(low, num), high);
  }

  /**
   * Border color for a territory. Don't call directly — use PlayerView.
   * `borderLightnessScale` darkens *relative* to the fill's own lightness
   * (so dark fills don't collapse to black); `borderDarken` is an absolute
   * darken on top. Each theme JSON uses one or the other.
   */
  borderColor(territoryColor: Colord): Colord {
    let out = territoryColor;
    const scale = this.settings.borderLightnessScale;
    if (scale !== 1) {
      const hsl = out.toHsl();
      out = colord({ ...hsl, l: hsl.l * scale });
    }
    const darken = this.settings.borderDarken;
    if (darken !== 0) {
      out = out.darken(darken);
    }
    return out;
  }

  /** Light/dark border pair used to render a defended (fortified) border. */
  defendedBorderColors(territoryColor: Colord): {
    light: Colord;
    dark: Colord;
  } {
    return {
      light: territoryColor.darken(this.settings.defendedBorderDarkenLight),
      dark: territoryColor.darken(this.settings.defendedBorderDarkenDark),
    };
  }

  /** Border color used to highlight the currently focused player. */
  focusedBorderColor(): Colord {
    return this._focusedBorderColor;
  }

  /** Highlight color for a spawnable tile during the spawn phase. */
  spawnHighlightColor(): Colord {
    return this._spawnHighlightColor;
  }
}

/**
 * Client-side source of truth for the active theme. Themes were moved out of
 * the engine (the simulation never reads colors); this singleton replaces the
 * old `Config.theme()` accessor.
 */
class ThemeProvider {
  private readonly userSettings = new UserSettings();
  private themes = createThemes();

  /** The active theme, selected from the palette graphics override. */
  current(): Theme {
    const overrides = this.userSettings.graphicsOverrides();
    const theme = this.themes[overrides.palette ?? "default"];
    theme.useClassicBotColors = overrides.classicBotColors ?? false;
    return theme;
  }

  /**
   * Recreate the themes so their colour allocators start empty. Call once per
   * game — matches the previous per-`Config` theme lifecycle and prevents
   * colour-pool depletion across games in a single session.
   */
  reset(): void {
    this.themes = createThemes();
  }

  /**
   * Who plays this game, in the server's order. Call once the game starts,
   * before its players are drawn (see twinTones).
   */
  setRoster(roster: readonly RosterPlayer[]): void {
    const twins = twinTones(roster);
    for (const theme of Object.values(this.themes)) theme.twins = twins;
  }
}

function createThemes(): Record<ThemeName, SettingsTheme> {
  return Object.fromEntries(
    PALETTE_NAMES.map((name) => [
      name,
      new SettingsTheme(createThemeSettings(name), name === "default"),
    ]),
  ) as Record<ThemeName, SettingsTheme>;
}

export const themeProvider = new ThemeProvider();
