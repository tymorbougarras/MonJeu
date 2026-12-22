/**
 * How a country's name goes into a sentence: "le Brésil", "du Brésil", "au
 * Brésil", "les États-Unis"; in English, which of them take a "the". By the
 * name the game shows. A name that is no country's, a player's own, stays as
 * it is.
 */
import type { StoryLang } from "./Places";

/** The names of a French country, by the little word it takes. */
const FRENCH: Record<"m" | "f" | "mp" | "fp" | "none", string> = {
  m: `Afghanistan,Alaska,Alberta,Amazonas,Angola,Antarctique,Azerbaïdjan,Bangladesh,Belize,Bénin,Bhoutan,Botswana,Brésil,Brunei,Burkina Faso,Burundi,Cambodge,Cameroun,Canada,Cap-Vert,Chili,Congo,Congo-Brazzaville,Congo-Kinshasa,RD Congo,Costa Rica,Danemark,Équateur,Eswatini,Gabon,Ghana,Groenland,Guatemala,Guyana,Honduras,Irak,Iran,Japon,Kansas,Kazakhstan,Kenya,Kirghizstan,Kosovo,Koweït,Laos,Lesotho,Liban,Liberia,Libéria,Liechtenstein,Luxembourg,Malawi,Mali,Manitoba,Maroc,Massachusetts,Mexique,Michigan,Minnesota,Mississippi,Monténégro,Montana,Mozambique,Myanmar,Myanmar (Birmanie),Népal,Nicaragua,Niger,Nigeria,Nigéria,Nunavut,Ouganda,Ouzbékistan,Pakistan,Panama,Paraguay,Pérou,Portugal,Qatar,Québec,Royaume-Uni,Rwanda,Salvador,Sénégal,Soudan,Soudan du Sud,Sri Lanka,Suriname,Tadjikistan,Tchad,Texas,Timor oriental,Togo,Turkménistan,Uruguay,Utah,Vanuatu,Venezuela,Viêt Nam,Vietnam,Washington,Yémen,Yukon,Zimbabwe`,
  f: `Afrique du Sud,Albanie,Algérie,Allemagne,Andorre,Arabie saoudite,Argentine,Arménie,Australie,Autriche,Barbade,Belgique,Biélorussie,Birmanie,Bolivie,Bosnie-Herzégovine,Bulgarie,Californie,Centrafrique,Chine,Colombie,Colombie-Britannique,Corée du Nord,Corée du Sud,Côte d’Ivoire,Côte d'Ivoire,Croatie,Dominique,Égypte,Érythrée,Espagne,Estonie,Éthiopie,Finlande,France,Gambie,Géorgie,Grèce,Grenade,Guadeloupe,Guinée,Guinée équatoriale,Guinée-Bissau,Guyane française,Hongrie,Inde,Indonésie,Irlande,Islande,Italie,Jamaïque,Jordanie,Lettonie,Libye,Lituanie,Macédoine du Nord,Malaisie,Martinique,Mauritanie,Micronésie,Moldavie,Mongolie,Namibie,Norvège,Nouvelle-Calédonie,Nouvelle-Zélande,Palestine,Papouasie,Papouasie-Nouvelle-Guinée,Pologne,Polynésie française,République centrafricaine,République dominicaine,Roumanie,Russie,Saskatchewan,Serbie,Sibérie,Sierra Leone,Slovaquie,Slovénie,Somalie,Suède,Suisse,Syrie,Tanzanie,Tchéquie,Thaïlande,Tunisie,Turquie,Ukraine,Zambie`,
  mp: "Émirats arabes unis,États-Unis,Pays-Bas,Territoires palestiniens,Territoires du Nord-Ouest",
  fp: "Bahamas,Bermudes,Comores,Fidji,Îles Canaries,Îles Féroé,Îles Malouines,Îles Salomon,Maldives,Philippines,Seychelles",
  none: "Bahreïn,Chypre,Cuba,Djibouti,Haïti,Hawaï,Hawaii,Israël,Madagascar,Malte,Maurice,Nawan-mirri,Oman,Singapour,Taïwan,Terre-Neuve-et-Labrador",
};

const ENGLISH_THE = new Set(
  "Bahamas,Central African Republic,Czech Republic,Dominican Republic,Gambia,Maldives,Netherlands,Northwest Territories,Philippines,Seychelles,Solomon Islands,United Arab Emirates,United Kingdom,United States".split(
    ",",
  ),
);

type Kind = keyof typeof FRENCH;
const kinds = new Map<string, Kind>(
  (Object.keys(FRENCH) as Kind[]).flatMap((kind) =>
    FRENCH[kind].split(",").map((name): [string, Kind] => [name, kind]),
  ),
);

/** L'Inde, l'Égypte; but le Honduras, le Yémen and le Yukon. */
export function startsWithVowel(name: string): boolean {
  return /^[aeiou]/i.test(name.normalize("NFD"));
}

/** "le Brésil", "the United States", "Tymor". */
export function theCountry(name: string, lang: StoryLang): string {
  if (lang === "en") return ENGLISH_THE.has(name) ? `the ${name}` : name;
  const kind = kinds.get(name);
  if (kind === undefined || kind === "none") return name;
  if (kind === "mp" || kind === "fp") return `les ${name}`;
  if (startsWithVowel(name)) return `l'${name}`;
  return `${kind === "m" ? "le" : "la"} ${name}`;
}

/** "du Brésil", "of the United States", "de Tymor". */
export function ofCountry(name: string, lang: StoryLang): string {
  const the = theCountry(name, lang);
  if (lang === "en") return `of ${the}`;
  if (the.startsWith("les ")) return `des ${name}`;
  if (the.startsWith("le ")) return `du ${name}`;
  if (the !== name) return `de ${the}`;
  return startsWithVowel(name) ? `d'${name}` : `de ${name}`;
}

/** "au Brésil", "en France", "aux Philippines", "in Brazil"; a player: "chez
 *  Tymor". */
export function inCountry(name: string, lang: StoryLang): string {
  if (lang === "en") return `in ${theCountry(name, lang)}`;
  const kind = kinds.get(name);
  if (kind === undefined) return `chez ${name}`;
  if (kind === "none") return `à ${name}`;
  if (kind === "mp" || kind === "fp") return `aux ${name}`;
  if (kind === "m" && !startsWithVowel(name)) return `au ${name}`;
  return `en ${name}`;
}

/** What the words around it agree with. */
export function agreement(
  name: string,
  lang: StoryLang,
): { feminine: boolean; plural: boolean } {
  if (lang === "en") return { feminine: false, plural: false };
  const kind = kinds.get(name);
  return {
    feminine: kind === "f" || kind === "fp",
    plural: kind === "mp" || kind === "fp",
  };
}

/** The first letter of a sentence. */
export function capital(text: string): string {
  return text.slice(0, 1).toLocaleUpperCase() + text.slice(1);
}
