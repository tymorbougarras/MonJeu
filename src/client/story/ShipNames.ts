/**
 * Names for the ships that made theirs: real ships of each navy, whatever
 * their century, then names any navy would give. The chronicle keeps the
 * first form; shipLabel says it in the player's language.
 */

const NAVIES: Record<string, string> = {
  ar: "General Belgrano,Rivadavia,Moreno,Almirante Brown",
  at: "Viribus Unitis,Tegetthoff,Novara",
  au: "Sydney,Perth,Canberra,Hobart",
  bd: "Bangabandhu,Umar Farooq",
  bg: "Drazki,Smeli",
  bo: "Libertador Bolívar",
  br: "Minas Geraes,Riachuelo,Tamandaré",
  ca: "Bonaventure,Haida,Athabaskan,Fraser",
  cl: "Esmeralda,Almirante Cochrane,Almirante Latorre,O'Higgins",
  cn: "Dingyuan,Zhenyuan,Liaoning",
  co: "Almirante Padilla,Caldas",
  de: "Emden,Scharnhorst,Graf Spee,Bismarck,Gneisenau",
  dk: "Niels Juel,Absalon,Jylland",
  dz: "Raïs Hamidou,Kalaat Beni Abbès",
  eg: "Ibrahim el Awal,Domiat",
  es: "Numancia,Méndez Núñez,Príncipe de Asturias",
  fi: "Väinämöinen,Ilmarinen,Pohjanmaa",
  fr: "Surcouf,Richelieu,Jean Bart,Redoutable,Belle Poule,Casabianca",
  fj: "Kula,Savenaca",
  gb: "Warspite,Ark Royal,Dreadnought,Hood,Belfast,Victory",
  ge: "Tbilisi,Dioskuria",
  gr: "Georgios Averof,Elli,Psara",
  hu: "Szent István",
  id: "Dewaruci,Irian,Nanggala",
  ie: "Macha,Samuel Beckett",
  il: "Eilat,Leviathan",
  in: "Vikrant,Viraat,Mysore",
  ir: "Sahand,Sabalan,Palang",
  is: "Ægir,Óðinn,Týr",
  it: "Vittorio Veneto,Andrea Doria,Duilio,Garibaldi",
  jp: "Mikasa,Yamato,Nagato,Akagi,Musashi",
  kr: "Yi Sun-sin,Dokdo",
  kz: "Kazakhstan,Oral",
  ly: "Al Hani,Al Ghardabia",
  ma: "Tarik ben Ziyad,Allal ben Abdellah",
  mm: "Mayu,Aung Zeya",
  mr: "Arguin",
  mx: "Cuauhtémoc,Usumacinta",
  my: "Hang Tuah,Lekiu,Jebat",
  ng: "Aradu,Thunder",
  nl: "De Zeven Provinciën,De Ruyter,Tromp,Karel Doorman",
  no: "Eidsvold,Norge,Fridtjof Nansen",
  nz: "Achilles,Leander,Otago",
  pe: "Huáscar,Almirante Grau,Independencia",
  pg: "Tarangau",
  ph: "Gregorio del Pilar,Rajah Humabon",
  pk: "Babur,Khaibar,Ghazi",
  pl: "Orzeł,Błyskawica,Grom",
  pt: "Vasco da Gama,Sagres,São Gabriel",
  ro: "Regele Ferdinand,Regina Maria",
  ru: "Varyag,Aurora,Potemkin,Petropavlovsk",
  sa: "Al Riyadh",
  se: "Vasa,Gotland,Visby",
  th: "Thonburi,Sri Ayudhya,Chakri Naruebet",
  tn: "Carthage,Hannibal,Jugurtha,Syphax,Hannon,Sophonisbe",
  tr: "Yavuz,Hamidiye,Mesudiye",
  ua: "Hetman Sahaidachny",
  us: "Enterprise,Constitution,Missouri,Yorktown,Iowa",
  ve: "Mariscal Sucre,General Soublette",
  vn: "Dinh Tien Hoang,Tran Hung Dao,Quang Trung",
  za: "Amatola,Isandlwana,Spioenkop",
};

/** The map's regions sail with the navy of their country, by flag. */
const REGIONS: Record<string, string> = {
  us: "alaska california kansas massachusetts michigan minnesota mississippi montana texas utah washington",
  ca: "alberta britishcolumbia manitoba newfoundlandandlabrador northwestterritories nunavut quebec saskatchewan yukon",
  ru: "siberia",
  br: "amazonas",
  dk: "gl",
};

function navyOf(flag: string): string {
  for (const [code, regions] of Object.entries(REGIONS)) {
    if (regions.split(" ").includes(flag)) return code;
  }
  return flag;
}

const ANYONE = `
Intrepid/L'Intrépide
Indomitable/L'Indomptable
Fearless/Le Sans-Peur
Thunderer/Le Foudroyant
Hurricane/L'Ouragan
Sea Lion/Le Lion de mer
Orca/L'Orque
North Star/L'Étoile du Nord
Valiant/Le Vaillant
Triumphant/Le Triomphant
Terrible/Le Terrible
Fury/La Furie
Tempest/La Tempête
Falcon/Le Faucon
Phoenix/Le Phénix
Hydra/L'Hydre
Kraken/Le Kraken
Trident/Le Trident
Neptune/Le Neptune
Avenger/Le Vengeur
Eagle/L'Aigle
Panther/La Panthère
Meteor/Le Météore
Comet/La Comète
Lightning/L'Éclair
Guardian/Le Gardien
Conqueror/Le Conquérant
Swordfish/L'Espadon
Southern Cross/La Croix du Sud
Sea Wolf/Le Loup de mer
`
  .trim()
  .split("\n")
  .map((line) => line.split("/") as [en: string, fr: string]);

const FRENCH = new Map(ANYONE);

/** "tn", from the address of a player's flag; null without one. */
export function flagCode(url: string | undefined): string | null {
  return /flags\/([^/]+)\.svg$/.exec(url ?? "")?.[1] ?? null;
}

/** A name nobody has yet, always the same for the same ship. */
export function shipName(
  flag: string | null,
  unit: number,
  taken: ReadonlySet<string | null>,
): string {
  const navy = NAVIES[navyOf((flag ?? "").toLowerCase())];
  const own = navy?.split(",").find((name) => !taken.has(name));
  if (own !== undefined) return own;
  for (let round = 1; ; round++) {
    for (let i = 0; i < ANYONE.length; i++) {
      const [name] = ANYONE[(unit + i) % ANYONE.length];
      const full = round === 1 ? name : `${name} ${"I".repeat(round)}`;
      if (!taken.has(full) && round <= 3) return full;
    }
    if (round > 3) return `${ANYONE[unit % ANYONE.length][0]} ${unit}`;
  }
}

/** The name as the player reads it. */
export function shipLabel(name: string, lang: "en" | "fr"): string {
  if (lang === "en") return name;
  const [, first, rest] = /^(.*?)((?: I{2,3}| \d+)?)$/.exec(name)!;
  const fr = FRENCH.get(first);
  return fr === undefined ? name : fr + rest;
}
