import type { CatalogCardDTO } from "./game";

export const MAX_BINDER_PAGES = 10;
export const SLOTS_PER_PAGE = 9;

export interface BinderThemeMeta {
  id: string;
  label: string;
  description: string;
  shellClass: string;
  swatch: string;
  isLight?: boolean;
}

export const BINDER_THEMES: BinderThemeMeta[] = [
  {
    id: "rose-quartz",
    label: "Rose Quartz",
    description: "Pastel rêveur rose & lavande",
    shellClass: "binder-theme-rose-quartz",
    swatch: "linear-gradient(135deg, #f9a8d4, #c4b5fd)",
  },
  {
    id: "midnight-hologram",
    label: "Midnight Holo",
    description: "Obsidienne & reflets irisés",
    shellClass: "binder-theme-midnight-hologram",
    swatch: "linear-gradient(135deg, #1e1b4b, #701a75)",
  },
  {
    id: "velvet-cherry",
    label: "Velvet Cherry",
    description: "Bordeaux velours & dorure",
    shellClass: "binder-theme-velvet-cherry",
    swatch: "linear-gradient(135deg, #4c0519, #be123c)",
  },
  {
    id: "y2k-chrome",
    label: "Y2K Chrome",
    description: "Métal argenté cyber-pop",
    shellClass: "binder-theme-y2k-chrome",
    swatch: "linear-gradient(135deg, #334155, #94a3b8)",
  },
  {
    id: "cream-polaroid",
    label: "Cream Scrapbook",
    description: "Papier crème doux & lilas",
    shellClass: "binder-theme-cream-polaroid",
    swatch: "linear-gradient(135deg, #f5ebe0, #d8b4fe)",
    isLight: true,
  },
];

export interface ToploaderStyleMeta {
  id: string;
  label: string;
  cssClass: string;
  badgeIcon: string;
  stickers: Array<{ symbol: string; posClass: string }>;
}

export const TOPLOADER_STYLES: ToploaderStyleMeta[] = [
  {
    id: "clear",
    label: "Cristal pur",
    cssClass: "toploader-clear",
    badgeIcon: "◇",
    stickers: [],
  },
  {
    id: "holo-stars",
    label: "Holo Étoiles",
    cssClass: "toploader-holo-stars",
    badgeIcon: "✦",
    stickers: [
      { symbol: "✦", posClass: "top-1.5 left-2 text-cyan-200 text-xs" },
      { symbol: "✧", posClass: "top-5 right-2 text-pink-200 text-[11px]" },
      { symbol: "✦", posClass: "bottom-12 right-2 text-amber-200 text-xs" },
    ],
  },
  {
    id: "pink-ribbon",
    label: "Ruban Coquette",
    cssClass: "toploader-pink-ribbon",
    badgeIcon: "🎀",
    stickers: [
      { symbol: "🎀", posClass: "top-1 right-1.5 text-sm drop-shadow" },
      { symbol: "♡", posClass: "bottom-11 left-2 text-pink-200 text-xs" },
    ],
  },
  {
    id: "y2k-chrome",
    label: "Y2K Cyber",
    cssClass: "toploader-y2k-chrome",
    badgeIcon: "✧",
    stickers: [
      { symbol: "✴", posClass: "top-1.5 left-2 text-slate-100 text-xs" },
      { symbol: "⚡", posClass: "bottom-11 right-2 text-sky-200 text-xs" },
    ],
  },
  {
    id: "gold-foil",
    label: "Dorure Prestige",
    cssClass: "toploader-gold-foil",
    badgeIcon: "♛",
    stickers: [
      { symbol: "♛", posClass: "top-1 right-2 text-amber-300 text-xs drop-shadow" },
      { symbol: "❖", posClass: "bottom-11 left-2 text-amber-200 text-[11px]" },
    ],
  },
  {
    id: "cherry-stickers",
    label: "Stickers Pop",
    cssClass: "toploader-cherry-stickers",
    badgeIcon: "🍒",
    stickers: [
      { symbol: "🍒", posClass: "top-1 right-1.5 text-sm drop-shadow" },
      { symbol: "✨", posClass: "bottom-11 left-1.5 text-xs" },
    ],
  },
];

export const VALID_THEME_IDS = new Set(BINDER_THEMES.map((t) => t.id));
export const VALID_TOPLOADER_IDS = new Set(TOPLOADER_STYLES.map((s) => s.id));

export function getBinderTheme(themeId: string): BinderThemeMeta {
  return BINDER_THEMES.find((t) => t.id === themeId) ?? BINDER_THEMES[0];
}

export function getToploaderStyle(styleId: string): ToploaderStyleMeta {
  return TOPLOADER_STYLES.find((s) => s.id === styleId) ?? TOPLOADER_STYLES[0];
}

export interface BinderSlotDTO {
  pageNumber: number;
  slotIndex: number;
  cardId: number;
  toploaderStyle: string;
  card: CatalogCardDTO;
}

export interface BinderDataDTO {
  owner: {
    id: string;
    name: string;
    username: string;
    renaissanceLevel: number;
    ultGroup: {
      id: number;
      slug: string;
      name: string;
      accentColor: string;
    } | null;
  };
  title: string;
  themeId: string;
  isPublic: boolean;
  slots: BinderSlotDTO[];
}
