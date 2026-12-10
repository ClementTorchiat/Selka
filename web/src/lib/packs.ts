import type { CatalogCardDTO } from "./game";

export interface BoosterPackMeta {
  id: string;
  name: string;
  hangul: string;
  tagline: string;
  description: string;
  foilClass: string;
  accentHex: string;
  groupSlugs: string[] | null; // null = all 33 groups
}

const GIRL_GROUPS = [
  "blackpink",
  "twice",
  "red-velvet",
  "mamamoo",
  "aespa",
  "le-sserafim",
  "newjeans",
  "ive",
  "itzy",
  "gi-dle",
  "nmixx",
  "illit",
  "babymonster",
  "fifty-fifty",
  "kiss-of-life",
  "stayc",
  "kep1er",
  "dreamcatcher",
  "fromis-9",
  "oh-my-girl",
  "everglow",
  "viviz",
  "purple-kiss",
  "billlie",
  "h1-key",
];

const BOY_GROUPS = [
  "bts",
  "seventeen",
  "exo",
  "stray-kids",
  "txt",
  "enhypen",
  "ateez",
  "zerobaseone",
  "monsta-x",
  "shinee",
];

const GEN3_LEGENDS = [
  "blackpink",
  "bts",
  "twice",
  "seventeen",
  "red-velvet",
  "exo",
  "mamamoo",
  "oh-my-girl",
  "monsta-x",
  "shinee",
  "kard",
];

const GEN45_NEW_WAVE = [
  "stray-kids",
  "aespa",
  "le-sserafim",
  "newjeans",
  "ive",
  "itzy",
  "gi-dle",
  "txt",
  "enhypen",
  "ateez",
  "nmixx",
  "illit",
  "babymonster",
  "fifty-fifty",
  "kiss-of-life",
  "stayc",
  "kep1er",
  "zerobaseone",
  "h1-key",
  "billlie",
];

const RISING_GEMS = [
  "illit",
  "babymonster",
  "fifty-fifty",
  "kiss-of-life",
  "stayc",
  "dreamcatcher",
  "fromis-9",
  "everglow",
  "viviz",
  "purple-kiss",
  "billlie",
  "h1-key",
  "kard",
  "kep1er",
  "zerobaseone",
];

export const BOOSTER_PACKS: BoosterPackMeta[] = [
  {
    id: "all-kill",
    name: "All-Kill Mix",
    hangul: "올킬",
    tagline: "Tout le catalogue Selka",
    description:
      "Tous les groupes, toutes leurs eras/comebacks et les cartes Iconiques sur-mesure.",
    foilClass: "pack-foil-allkill",
    accentHex: "#ff3d8b",
    groupSlugs: null,
  },
  {
    id: "girl-groups",
    name: "Girl Groups",
    hangul: "걸그룹",
    tagline: "Reines des charts",
    description:
      "BLACKPINK, TWICE, aespa, LE SSERAFIM, IVE, NewJeans, ITZY, (G)I-DLE, NMIXX…",
    foilClass: "pack-foil-girl",
    accentHex: "#f472b6",
    groupSlugs: GIRL_GROUPS,
  },
  {
    id: "boy-groups",
    name: "Boy Groups",
    hangul: "보이그룹",
    tagline: "Scènes & stades",
    description:
      "BTS, SEVENTEEN, Stray Kids, TXT, ENHYPEN, ATEEZ, EXO, ZEROBASEONE, SHINee…",
    foilClass: "pack-foil-boy",
    accentHex: "#38bdf8",
    groupSlugs: BOY_GROUPS,
  },
  {
    id: "gen3-legends",
    name: "3e Gén Legends",
    hangul: "3세대",
    tagline: "Titans & classiques",
    description:
      "L'âge d'or : BTS, BLACKPINK, TWICE, SEVENTEEN, Red Velvet, EXO, MAMAMOO, SHINee.",
    foilClass: "pack-foil-gen3",
    accentHex: "#fbbf24",
    groupSlugs: GEN3_LEGENDS,
  },
  {
    id: "gen45-wave",
    name: "4e & 5e Gén",
    hangul: "신세대",
    tagline: "Nouvelle vague",
    description:
      "aespa, LE SSERAFIM, IVE, NewJeans, Stray Kids, ITZY, TXT, ENHYPEN, KISS OF LIFE…",
    foilClass: "pack-foil-gen45",
    accentHex: "#a855f7",
    groupSlugs: GEN45_NEW_WAVE,
  },
  {
    id: "rising-gems",
    name: "Rising & Gems",
    hangul: "라이징",
    tagline: "Pépites & mid-tier",
    description:
      "KISS OF LIFE, STAYC, Dreamcatcher, fromis_9, EVERGLOW, Purple Kiss, Billlie, H1-KEY.",
    foilClass: "pack-foil-rising",
    accentHex: "#2dd4bf",
    groupSlugs: RISING_GEMS,
  },
];

export function getBoosterPack(packId: string | null | undefined): BoosterPackMeta {
  return BOOSTER_PACKS.find((p) => p.id === packId) ?? BOOSTER_PACKS[0];
}

export function filterCardsForPack<T extends { groupSlug: string }>(
  cards: T[],
  pack: BoosterPackMeta
): T[] {
  if (!pack.groupSlugs) return cards;
  const allowed = new Set(pack.groupSlugs);
  const filtered = cards.filter((c) => allowed.has(c.groupSlug));
  return filtered.length > 0 ? filtered : cards;
}

export function getPackRarityChances(
  packCards: CatalogCardDTO[],
  renaissanceLevel: number,
  cardsPerBooster: number,
  baseWeights: Record<string, number>,
  iconicMultiplier: number
): Array<{ rarity: string; chancePerBoosterPct: number }> {
  const present = new Set(packCards.map((c) => c.rarity));
  const keys = ["rare", "epic", "legendary", "mythic", "iconic"];
  const allPresent = Array.from(present);
  const totalWeight = allPresent.reduce((sum, r) => {
    const w = baseWeights[r] ?? 0;
    return sum + (r === "iconic" ? w * iconicMultiplier : w);
  }, 0);

  if (totalWeight <= 0) return [];
  void renaissanceLevel;

  return keys
    .filter((r) => present.has(r as CatalogCardDTO["rarity"]))
    .map((r) => {
      const w = baseWeights[r] ?? 0;
      const singleP = (r === "iconic" ? w * iconicMultiplier : w) / totalWeight;
      const atLeastOne = 1 - Math.pow(1 - singleP, cardsPerBooster);
      return {
        rarity: r,
        chancePerBoosterPct: Math.round(atLeastOne * 1000) / 10,
      };
    });
}
