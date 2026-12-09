import type { Rarity, ScoreSnapshot } from "@/db/schema";
import type {
  CardMediaType,
  IconicCategory,
  IconicDesignConfig,
} from "./iconic-designs";

// Calibrated V1 economy (pipeline/data/output/economy_v1.json — N=490 standard cards):
// 3 cards/booster, 5 max charges, 180 min regen -> 60% Renaissance in ~32 days with trades (~38 days solo)
export const MAX_BOOSTER_CHARGES = 5;
export const CHARGE_REGEN_MINUTES = 180;
export const CHARGE_REGEN_MS = CHARGE_REGEN_MINUTES * 60 * 1000;
export const CARDS_PER_BOOSTER = 3;
export const RENAISSANCE_THRESHOLD_PCT = 60;

export interface RarityMeta {
  key: Rarity;
  label: string;
  shortLabel: string;
  letter: string;
  order: number;
  baseDropWeight: number;
  badgeClass: string;
  circleClass: string;
  frameClass: string;
  glowColor: string;
  isHolo: boolean;
}

export const RARITY_ORDER: Rarity[] = [
  "iconic",
  "mythic",
  "legendary",
  "epic",
  "rare",
  "uncommon",
  "common",
];

export const RARITY_META: Record<Rarity, RarityMeta> = {
  iconic: {
    key: "iconic",
    label: "Iconique",
    shortLabel: "ICONIQUE",
    letter: "★",
    order: 6,
    baseDropWeight: 0.4,
    badgeClass:
      "bg-gradient-to-r from-amber-300 via-fuchsia-400 to-cyan-300 text-zinc-950 font-bold",
    circleClass:
      "bg-gradient-to-br from-amber-300 via-pink-400 to-cyan-300 text-zinc-950 shadow-md shadow-pink-500/40",
    frameClass: "card-rarity-iconic",
    glowColor: "rgba(244, 114, 182, 0.65)",
    isHolo: true,
  },
  mythic: {
    key: "mythic",
    label: "Mythique",
    shortLabel: "MYTHIQUE",
    letter: "M",
    order: 5,
    baseDropWeight: 1.6,
    badgeClass:
      "bg-gradient-to-r from-[#ff3d8b] via-rose-500 to-amber-400 text-white font-semibold",
    circleClass:
      "bg-gradient-to-br from-[#ff3d8b] to-orange-400 text-white shadow-md shadow-pink-600/40",
    frameClass: "card-rarity-mythic",
    glowColor: "rgba(255, 61, 139, 0.6)",
    isHolo: true,
  },
  legendary: {
    key: "legendary",
    label: "Légendaire",
    shortLabel: "LÉGENDAIRE",
    letter: "L",
    order: 4,
    baseDropWeight: 6.5,
    badgeClass: "bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/50",
    circleClass: "bg-amber-400 text-zinc-950 shadow-sm shadow-amber-500/40",
    frameClass: "card-rarity-legendary",
    glowColor: "rgba(251, 191, 36, 0.48)",
    isHolo: true,
  },
  epic: {
    key: "epic",
    label: "Épique",
    shortLabel: "ÉPIQUE",
    letter: "E",
    order: 3,
    baseDropWeight: 13.5,
    badgeClass: "bg-violet-400/20 text-violet-200 ring-1 ring-violet-400/50",
    circleClass: "bg-violet-500 text-white",
    frameClass: "card-rarity-epic",
    glowColor: "rgba(167, 139, 250, 0.4)",
    isHolo: false,
  },
  rare: {
    key: "rare",
    label: "Rare",
    shortLabel: "RARE",
    letter: "R",
    order: 2,
    baseDropWeight: 21.0,
    badgeClass: "bg-sky-400/20 text-sky-200 ring-1 ring-sky-400/40",
    circleClass: "bg-sky-400 text-zinc-950",
    frameClass: "card-rarity-rare",
    glowColor: "rgba(56, 189, 248, 0.35)",
    isHolo: false,
  },
  uncommon: {
    key: "uncommon",
    label: "Peu commune",
    shortLabel: "PEU COMM.",
    letter: "U",
    order: 1,
    baseDropWeight: 28.0,
    badgeClass: "bg-emerald-400/15 text-emerald-200 ring-1 ring-emerald-400/35",
    circleClass: "bg-emerald-400 text-zinc-950",
    frameClass: "card-rarity-uncommon",
    glowColor: "rgba(52, 211, 153, 0.28)",
    isHolo: false,
  },
  common: {
    key: "common",
    label: "Commune",
    shortLabel: "COMMUNE",
    letter: "C",
    order: 0,
    baseDropWeight: 29.0,
    badgeClass: "bg-zinc-700/70 text-zinc-200 ring-1 ring-zinc-500/40",
    circleClass: "bg-zinc-600 text-zinc-100",
    frameClass: "card-rarity-common",
    glowColor: "rgba(161, 161, 170, 0.2)",
    isHolo: false,
  },
};

export function getIconicMultiplier(renaissanceLevel: number): number {
  if (renaissanceLevel <= 0) return 1;
  if (renaissanceLevel === 1) return 1.5;
  return renaissanceLevel;
}

export interface ChargeCalculation {
  charges: number;
  maxCharges: number;
  nextChargeAt: Date | null;
  effectiveLastChargeAt: Date;
}

export function computeBoosterCharges(
  storedCharges: number,
  lastChargeAt: Date,
  now: Date = new Date()
): ChargeCalculation {
  const clampedStored = Math.max(0, Math.min(MAX_BOOSTER_CHARGES, storedCharges));
  if (clampedStored >= MAX_BOOSTER_CHARGES) {
    return {
      charges: MAX_BOOSTER_CHARGES,
      maxCharges: MAX_BOOSTER_CHARGES,
      nextChargeAt: null,
      effectiveLastChargeAt: now,
    };
  }

  const elapsedMs = Math.max(0, now.getTime() - lastChargeAt.getTime());
  const gained = Math.floor(elapsedMs / CHARGE_REGEN_MS);
  const currentCharges = Math.min(MAX_BOOSTER_CHARGES, clampedStored + gained);

  if (currentCharges >= MAX_BOOSTER_CHARGES) {
    return {
      charges: MAX_BOOSTER_CHARGES,
      maxCharges: MAX_BOOSTER_CHARGES,
      nextChargeAt: null,
      effectiveLastChargeAt: now,
    };
  }

  const effectiveLastChargeAt = new Date(
    lastChargeAt.getTime() + gained * CHARGE_REGEN_MS
  );
  const nextChargeAt = new Date(
    effectiveLastChargeAt.getTime() + CHARGE_REGEN_MS
  );
  return {
    charges: currentCharges,
    maxCharges: MAX_BOOSTER_CHARGES,
    nextChargeAt,
    effectiveLastChargeAt,
  };
}

export interface CatalogCardDTO {
  id: number;
  idolId: number;
  stageName: string;
  groupId: number;
  groupSlug: string;
  groupName: string;
  groupAccent: string;
  comebackId: number | null;
  comebackTitle: string | null;
  releaseDate: string | null;
  rarity: Rarity;
  scoreTotal: number;
  scoreSnapshot: ScoreSnapshot | null;
  imageKey: string;
  mediaType?: CardMediaType;
  mediaUrl?: string | null;
  posterUrl?: string | null;
  iconicTitle: string | null;
  iconicCategory?: IconicCategory | null;
  iconicDescription?: string | null;
  customDesignKey?: string | null;
  customDesignConfig?: IconicDesignConfig | null;
  quantity: number;
  wishlisted: boolean;
  catalogNumber?: number;
}

export interface FamilyProgressDTO {
  comebackId: number;
  groupId: number;
  groupSlug: string;
  groupName: string;
  groupAccent: string;
  comebackTitle: string;
  releaseDate: string;
  ownedCount: number;
  totalCount: number;
  completed: boolean;
}

export interface GroupMasteryDTO {
  groupId: number;
  groupSlug: string;
  groupName: string;
  groupAccent: string;
  ownedCount: number;
  totalCount: number;
  percent: number;
  milestone: 0 | 25 | 50 | 75 | 100;
}

export function drawWeightedCards<T extends { id: number; rarity: Rarity }>(
  pool: T[],
  count: number,
  renaissanceLevel: number
): T[] {
  const byRarity = new Map<Rarity, T[]>();
  for (const card of pool) {
    const bucket = byRarity.get(card.rarity) ?? [];
    bucket.push(card);
    byRarity.set(card.rarity, bucket);
  }

  const iconicMult = getIconicMultiplier(renaissanceLevel);
  const availableRarities = RARITY_ORDER.filter(
    (r) => (byRarity.get(r)?.length ?? 0) > 0
  );
  if (availableRarities.length === 0) return [];

  const weights = availableRarities.map((r) => {
    const base = RARITY_META[r].baseDropWeight;
    return r === "iconic" ? base * iconicMult : base;
  });
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  const drawn: T[] = [];
  for (let i = 0; i < count; i++) {
    let roll = Math.random() * totalWeight;
    let chosenRarity = availableRarities[availableRarities.length - 1];
    for (let idx = 0; idx < availableRarities.length; idx++) {
      roll -= weights[idx];
      if (roll <= 0) {
        chosenRarity = availableRarities[idx];
        break;
      }
    }
    const bucket = byRarity.get(chosenRarity)!;
    const pick = bucket[Math.floor(Math.random() * bucket.length)];
    drawn.push(pick);
  }

  return drawn;
}

export function computeMasteryMilestone(
  percent: number
): 0 | 25 | 50 | 75 | 100 {
  if (percent >= 100) return 100;
  if (percent >= 75) return 75;
  if (percent >= 50) return 50;
  if (percent >= 25) return 25;
  return 0;
}
