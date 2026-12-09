"use client";

import { Plus, SlidersHorizontal } from "lucide-react";
import {
  getBinderTheme,
  getToploaderStyle,
  SLOTS_PER_PAGE,
  type BinderSlotDTO,
} from "@/lib/binder-config";
import type { CatalogCardDTO } from "@/lib/game";
import { Photocard } from "./Photocard";

interface BinderPageGridProps {
  themeId: string;
  pageNumber: number;
  slots: BinderSlotDTO[];
  editable?: boolean;
  onEditSlot?: (slotIndex: number, existing: BinderSlotDTO | null) => void;
  onInspectCard?: (card: CatalogCardDTO) => void;
}

export function BinderPageGrid({
  themeId,
  pageNumber,
  slots,
  editable = false,
  onEditSlot,
  onInspectCard,
}: BinderPageGridProps) {
  const theme = getBinderTheme(themeId);
  const slotMap = new Map<number, BinderSlotDTO>();
  for (const s of slots) {
    if (s.pageNumber === pageNumber) {
      slotMap.set(s.slotIndex, s);
    }
  }

  return (
    <div className={`binder-shell ${theme.shellClass}`}>
      {/* Decorative metallic binder rings */}
      <div aria-hidden="true" className="binder-rings">
        {Array.from({ length: 6 }).map((_, idx) => (
          <span key={idx} className="binder-ring" />
        ))}
      </div>

      <div className="mb-3 flex items-center justify-between text-xs">
        <span
          className={`font-semibold tracking-wider uppercase ${
            theme.isLight ? "text-zinc-700" : "text-white/75"
          }`}
        >
          Page {pageNumber} · Grille 3×3
        </span>
        <span
          className={`font-mono ${
            theme.isLight ? "text-zinc-600" : "text-white/60"
          }`}
        >
          {slotMap.size} / {SLOTS_PER_PAGE} pochettes
        </span>
      </div>

      <div className="binder-page-grid">
        {Array.from({ length: SLOTS_PER_PAGE }).map((_, slotIdx) => {
          const entry = slotMap.get(slotIdx) ?? null;
          if (!entry) {
            if (!editable) {
              return (
                <div
                  key={slotIdx}
                  aria-label={`Pochette ${slotIdx + 1} vide`}
                  className="binder-pocket flex items-center justify-center"
                >
                  <span
                    className={`font-mono text-[11px] ${
                      theme.isLight ? "text-zinc-400" : "text-white/25"
                    }`}
                  >
                    #{slotIdx + 1}
                  </span>
                </div>
              );
            }

            return (
              <button
                key={slotIdx}
                type="button"
                onClick={() => onEditSlot?.(slotIdx, null)}
                aria-label={`Ajouter une carte dans la pochette ${slotIdx + 1}`}
                className={`binder-pocket flex cursor-pointer flex-col items-center justify-center gap-1.5 text-center transition hover:border-pink-400/70 hover:bg-pink-500/10 ${
                  theme.isLight ? "text-zinc-500" : "text-white/50"
                }`}
              >
                <Plus className="h-5 w-5" />
                <span className="text-[11px] font-medium">Placer</span>
              </button>
            );
          }

          const toploader = getToploaderStyle(entry.toploaderStyle);

          return (
            <div
              key={slotIdx}
              className="binder-pocket binder-pocket-filled group/pocket"
            >
              <div className={`toploader-frame ${toploader.cssClass}`}>
                <Photocard
                  card={entry.card}
                  size="full"
                  onSelect={(card) => {
                    if (editable && onEditSlot) {
                      onEditSlot(slotIdx, entry);
                    } else if (onInspectCard) {
                      onInspectCard(card);
                    }
                  }}
                />

                {/* Pure-CSS Sticker overlays on top of the toploader */}
                {toploader.stickers.map((st, idx) => (
                  <span
                    key={idx}
                    aria-hidden="true"
                    className={`pointer-events-none absolute z-30 select-none ${st.posClass}`}
                  >
                    {st.symbol}
                  </span>
                ))}

                {/* Quick edit pill in edit mode */}
                {editable && onEditSlot && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditSlot(slotIdx, entry);
                    }}
                    aria-label={`Modifier la pochette ${slotIdx + 1}`}
                    className="absolute bottom-2 right-2 z-30 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-zinc-950/80 text-white opacity-0 ring-1 ring-white/20 backdrop-blur-xs transition group-hover/pocket:opacity-100 focus-visible:opacity-100"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
