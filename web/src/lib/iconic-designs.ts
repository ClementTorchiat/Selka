/**
 * Selka — Cartes Iconiques (Tailor-Made)
 *
 * Les cartes Iconiques sont 100 % réalisées à la main (jamais générées par le
 * pipeline automatique). Elles supportent :
 *   - Image statique HD (WebP/PNG/JPG)
 *   - GIF animé
 *   - Vidéo boucle muette (MP4 / WebM) avec poster optionnel
 *   - Un design de carte unique par carte (`customDesignKey` + `customDesignConfig`)
 *
 * Elles immortalisent 5 grands types de moments cultes K-pop :
 *   1. Performances scéniques légendaires (`stage_performance`)
 *   2. Prouesses vocales (`vocal_prowess`)
 *   3. Tenues qui ont cassé Internet (`internet_outfit`)
 *   4. Jalons historiques (`historic_milestone`)
 *   5. Événements drôles / viraux (`viral_moment`)
 */

export type CardMediaType = "webp" | "gif" | "video";

export type IconicCategory =
  | "stage_performance"
  | "vocal_prowess"
  | "internet_outfit"
  | "historic_milestone"
  | "viral_moment";

export interface IconicDesignConfig {
  /** Classe CSS additionnelle spécifique à cette carte (ex: "iconic-design-coachella") */
  frameClass?: string;
  /** Couleur primaire d'accent/halo */
  accentPrimary?: string;
  /** Couleur secondaire d'accent/halo */
  accentSecondary?: string;
  /** Libellé court affiché sur le badge éditorial */
  badgeLabel?: string;
  /** Notes créatives pour la maquette sur-mesure à finaliser plus tard */
  designNotes?: string;
}

export interface IconicCategoryMeta {
  key: IconicCategory;
  label: string;
  shortLabel: string;
  badgeClass: string;
  description: string;
}

export const ICONIC_CATEGORIES: IconicCategoryMeta[] = [
  {
    key: "stage_performance",
    label: "Performance scénique légendaire",
    shortLabel: "Scène légendaire",
    badgeClass: "bg-amber-400/20 text-amber-200 ring-1 ring-amber-400/45",
    description:
      "Un live, une chorégraphie, un dance break ou un festival entré dans l'histoire.",
  },
  {
    key: "vocal_prowess",
    label: "Prouesse vocale",
    shortLabel: "Prouesse vocale",
    badgeClass: "bg-cyan-400/20 text-cyan-200 ring-1 ring-cyan-400/45",
    description:
      "Une high note, un a cappella ou une interprétation live inoubliable.",
  },
  {
    key: "internet_outfit",
    label: "Tenue qui a cassé Internet",
    shortLabel: "Tenue culte",
    badgeClass: "bg-pink-500/20 text-pink-200 ring-1 ring-pink-400/45",
    description:
      "Un look de tapis rouge, de MV ou de scène devenu instantanément iconique.",
  },
  {
    key: "historic_milestone",
    label: "Jalon historique",
    shortLabel: "Jalon historique",
    badgeClass: "bg-violet-400/20 text-violet-200 ring-1 ring-violet-400/45",
    description:
      "Un Daesang, un premier stade, un record mondial ou un moment fondateur.",
  },
  {
    key: "viral_moment",
    label: "Moment drôle / viral",
    shortLabel: "Moment viral",
    badgeClass: "bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-400/45",
    description:
      "Un mème légendaire, une réaction culte, un ending fairy ou un moment viral.",
  },
];

export const ICONIC_CATEGORY_MAP: Record<IconicCategory, IconicCategoryMeta> =
  Object.fromEntries(
    ICONIC_CATEGORIES.map((c) => [c.key, c])
  ) as Record<IconicCategory, IconicCategoryMeta>;

export function getIconicCategoryMeta(
  category: IconicCategory | null | undefined
): IconicCategoryMeta | null {
  if (!category) return null;
  return ICONIC_CATEGORY_MAP[category] ?? null;
}

/**
 * Registre extensible des designs uniques de cartes Iconiques.
 * Chaque carte sur-mesure pourra référencer son propre `customDesignKey`
 * (ex: "jennie-coachella-2023", "taemin-mama-flame", etc.) avec un style CSS dédié.
 */
export interface IconicDesignPreset {
  key: string;
  label: string;
  frameClass: string;
  accentPrimary: string;
  accentSecondary: string;
  badgeLabel?: string;
}

export const ICONIC_DESIGN_REGISTRY: Record<string, IconicDesignPreset> = {
  "custom-tbd": {
    key: "custom-tbd",
    label: "Sur-mesure (à définir)",
    frameClass: "card-rarity-iconic",
    accentPrimary: "#ff3d8b",
    accentSecondary: "#67e8f9",
  },
};

export function resolveIconicDesign(
  customDesignKey: string | null | undefined,
  customDesignConfig: IconicDesignConfig | null | undefined
): {
  designKey: string;
  frameClass: string;
  accentPrimary: string;
  accentSecondary: string;
  badgeLabel: string | null;
} {
  const preset =
    (customDesignKey && ICONIC_DESIGN_REGISTRY[customDesignKey]) ||
    ICONIC_DESIGN_REGISTRY["custom-tbd"];

  return {
    designKey: customDesignKey || preset.key,
    frameClass: customDesignConfig?.frameClass || preset.frameClass,
    accentPrimary: customDesignConfig?.accentPrimary || preset.accentPrimary,
    accentSecondary:
      customDesignConfig?.accentSecondary || preset.accentSecondary,
    badgeLabel: customDesignConfig?.badgeLabel || preset.badgeLabel || null,
  };
}

/**
 * Résout la source média (WebP standard, image sur-mesure, GIF animé ou vidéo MP4/WebM)
 * pour le rendu dans `Photocard`, `CardDetailDialog` et `PackOpeningArena`.
 */
export function resolveCardMedia(
  card: {
    imageKey: string;
    mediaType?: CardMediaType | null;
    mediaUrl?: string | null;
    posterUrl?: string | null;
  },
  size: "thumb" | "full" = "thumb"
): {
  mediaType: CardMediaType;
  src: string;
  posterSrc: string | null;
} {
  const mediaType: CardMediaType = card.mediaType ?? "webp";
  if (card.mediaUrl) {
    return {
      mediaType,
      src: card.mediaUrl,
      posterSrc: card.posterUrl ?? null,
    };
  }
  const src =
    size === "full"
      ? `/cards/${card.imageKey}.webp`
      : `/cards/${card.imageKey}_thumb.webp`;
  return {
    mediaType,
    src,
    posterSrc: card.posterUrl ?? null,
  };
}
