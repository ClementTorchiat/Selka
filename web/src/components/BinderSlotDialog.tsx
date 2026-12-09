"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Trash2, X } from "lucide-react";
import {
  TOPLOADER_STYLES,
  type BinderSlotDTO,
} from "@/lib/binder-config";
import type { CatalogCardDTO } from "@/lib/game";
import { Photocard } from "./Photocard";

interface BinderSlotDialogProps {
  openState: {
    pageNumber: number;
    slotIndex: number;
    existing: BinderSlotDTO | null;
  } | null;
  ownedCards: CatalogCardDTO[];
  saving: boolean;
  onClose: () => void;
  onSave: (
    pageNumber: number,
    slotIndex: number,
    cardId: number | null,
    toploaderStyle: string
  ) => Promise<void>;
}

export function BinderSlotDialog({
  openState,
  ownedCards,
  saving,
  onClose,
  onSave,
}: BinderSlotDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<string>("clear");
  const [groupFilter, setGroupFilter] = useState<string>("all");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (openState) {
      setSelectedCardId(openState.existing?.cardId ?? ownedCards[0]?.id ?? null);
      setSelectedStyle(openState.existing?.toploaderStyle ?? "holo-stars");
      setGroupFilter("all");
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [openState, ownedCards]);

  // Safari light-dismiss fallback for <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof HTMLDialogElement === "undefined") return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const ownedGroups = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of ownedCards) {
      map.set(c.groupSlug, c.groupName);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [ownedCards]);

  const filteredOwned = useMemo(
    () =>
      ownedCards.filter(
        (c) => groupFilter === "all" || c.groupSlug === groupFilter
      ),
    [ownedCards, groupFilter]
  );

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = "";
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={handleClose}
      className="selka-dialog"
    >
      {openState && (
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <p className="text-xs font-semibold tracking-widest text-pink-300 uppercase">
                Page {openState.pageNumber} · Pochette #{openState.slotIndex + 1}
              </p>
              <h1 id={titleId} className="mt-1 text-xl font-bold text-white">
                {openState.existing
                  ? "Personnaliser cette pochette"
                  : "Placer une photocard dans le binder"}
              </h1>
            </div>
            <form method="dialog">
              <button
                type="submit"
                autoFocus
                aria-label="Fermer"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/5 text-zinc-300 ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          </div>

          {ownedCards.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-300">
              Tu ne possèdes pas encore de photocard. Ouvre d&apos;abord un
              booster gratuit !
            </div>
          ) : (
            <div className="mt-5 space-y-5">
              {/* Step 1: Toploader style selector */}
              <div>
                <p className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                  Style de toploader (pur CSS)
                </p>
                <div className="pill-row mt-2.5">
                  {TOPLOADER_STYLES.map((st) => {
                    const active = selectedStyle === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setSelectedStyle(st.id)}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                          active
                            ? "bg-pink-500 text-white shadow"
                            : "bg-white/5 text-zinc-200 ring-1 ring-white/15 hover:bg-white/10"
                        }`}
                      >
                        <span>{st.badgeIcon}</span>
                        <span>{st.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Pick an owned card */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                    Choisis une photocard possédée ({filteredOwned.length})
                  </p>
                  {ownedGroups.length > 1 && (
                    <div className="pill-row">
                      <button
                        type="button"
                        onClick={() => setGroupFilter("all")}
                        className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] ${
                          groupFilter === "all"
                            ? "bg-white text-zinc-950 font-semibold"
                            : "bg-white/5 text-zinc-300"
                        }`}
                      >
                        Tous
                      </button>
                      {ownedGroups.map(([slug, name]) => (
                        <button
                          key={slug}
                          type="button"
                          onClick={() => setGroupFilter(slug)}
                          className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] ${
                            groupFilter === slug
                              ? "bg-white text-zinc-950 font-semibold"
                              : "bg-white/5 text-zinc-300"
                          }`}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-3 grid max-h-72 grid-cols-3 gap-3 overflow-y-auto pr-1 sm:grid-cols-4">
                  {filteredOwned.map((card) => {
                    const isSelected = selectedCardId === card.id;
                    return (
                      <div
                        key={card.id}
                        className={`relative rounded-xl p-0.5 transition ${
                          isSelected
                            ? "ring-2 ring-pink-400"
                            : "opacity-85 hover:opacity-100"
                        }`}
                      >
                        <Photocard
                          card={card}
                          onSelect={() => setSelectedCardId(card.id)}
                        />
                        {isSelected && (
                          <span className="pointer-events-none absolute top-2 right-2 z-30 flex h-5 w-5 items-center justify-center rounded-full bg-pink-500 text-white shadow">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Action footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                {openState.existing ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      onSave(
                        openState.pageNumber,
                        openState.slotIndex,
                        null,
                        selectedStyle
                      )
                    }
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 ring-1 ring-rose-500/35 transition hover:bg-rose-500/25 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Retirer de la pochette
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="cursor-pointer rounded-full bg-white/5 px-4 py-2 text-xs font-medium text-zinc-200 ring-1 ring-white/10 hover:bg-white/10"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={saving || !selectedCardId}
                    onClick={() =>
                      selectedCardId &&
                      onSave(
                        openState.pageNumber,
                        openState.slotIndex,
                        selectedCardId,
                        selectedStyle
                      )
                    }
                    className="cursor-pointer rounded-full bg-gradient-to-r from-pink-500 to-violet-500 px-5 py-2 text-xs font-semibold text-white shadow transition hover:brightness-110 disabled:opacity-50"
                  >
                    {saving ? "Enregistrement..." : "Placer dans le binder"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
