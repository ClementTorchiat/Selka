"use client";

import { useEffect, useId, useRef } from "react";
import { AlertTriangle, Sparkles, X } from "lucide-react";
import { getIconicMultiplier } from "@/lib/game";

interface RenaissanceDialogProps {
  open: boolean;
  currentLevel: number;
  ownedStandardUnique: number;
  ownedIconicUnique: number;
  isDevBypass: boolean;
  submitting: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function RenaissanceDialog({
  open,
  currentLevel,
  ownedStandardUnique,
  ownedIconicUnique,
  isDevBypass,
  submitting,
  onClose,
  onConfirm,
}: RenaissanceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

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

  const nextLevel = currentLevel + 1;
  const currentMult = getIconicMultiplier(currentLevel);
  const nextMult = getIconicMultiplier(nextLevel);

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
      {open && (
        <div className="max-w-lg p-6">
          <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-pink-500 to-amber-400 text-zinc-950">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold tracking-widest text-amber-300 uppercase">
                  Encore / Rebirth
                </p>
                <h1 id={titleId} className="text-xl font-bold text-white">
                  Passer au niveau Renaissance {nextLevel} ?
                </h1>
              </div>
            </div>
            <form method="dialog">
              <button
                type="submit"
                aria-label="Fermer"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/5 text-zinc-300 ring-1 ring-white/10 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          </div>

          <div className="mt-4 space-y-3 text-xs">
            {isDevBypass && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Mode test local actif (seuil des 60 % contourné pour tester la
                  transaction SQL).
                </span>
              </div>
            )}

            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-rose-100">
              <p className="font-semibold">Réinitialisé (transaction SQL) :</p>
              <ul className="mt-1 space-y-0.5 text-rose-100/85">
                <li>
                  • Toutes tes cartes standards ({ownedStandardUnique} cartes
                  uniques, Commune → Mythique)
                </li>
                <li>
                  • Les emplacements de binder liés aux cartes standards &
                  échanges en attente
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-emerald-100">
              <p className="font-semibold">Conservé & Récompenses :</p>
              <ul className="mt-1 space-y-0.5 text-emerald-100/85">
                <li>
                  • Toutes tes cartes <strong>Iconiques</strong> ({ownedIconicUnique}{" "}
                  conservée{ownedIconicUnique > 1 ? "s" : ""}) et cosmétiques de
                  binder
                </li>
                <li>
                  • Multiplicateur permanent de drop Iconique :{" "}
                  <strong>
                    ×{currentMult} → ×{nextMult}
                  </strong>
                </li>
                <li>• Recharge complète de 5/5 boosters offerte</li>
              </ul>
            </div>
          </div>

          {/* Safe action receives autofocus per Modern Web Guidance destructive confirmation rule */}
          <div className="mt-6 flex justify-end gap-2 border-t border-white/10 pt-4">
            <button
              type="button"
              autoFocus
              disabled={submitting}
              onClick={handleClose}
              className="cursor-pointer rounded-full bg-white/10 px-4 py-2 text-xs font-semibold text-white ring-1 ring-white/15 hover:bg-white/15"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onConfirm}
              className="cursor-pointer rounded-full bg-gradient-to-r from-amber-400 via-pink-500 to-fuchsia-500 px-5 py-2 text-xs font-bold text-white shadow hover:brightness-110 disabled:opacity-50"
            >
              {submitting
                ? "Transaction en cours..."
                : `Confirmer Renaissance ${nextLevel}`}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
