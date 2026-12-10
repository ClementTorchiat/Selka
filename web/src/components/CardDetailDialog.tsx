"use client";

import { useEffect, useId, useRef } from "react";
import { Film, Heart, Palette, Sparkles, X } from "lucide-react";
import { RARITY_META, type CatalogCardDTO } from "@/lib/game";
import { getIconicCategoryMeta } from "@/lib/iconic-designs";
import { Photocard } from "./Photocard";

interface CardDetailDialogProps {
  card: CatalogCardDTO | null;
  onClose: () => void;
  onToggleWishlist?: (cardId: number) => void;
  canWishlist?: boolean;
}

function formatCompact(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)} Md`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)} M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)} k`;
  return String(n);
}

export function CardDetailDialog({
  card,
  onClose,
  onToggleWishlist,
  canWishlist = false,
}: CardDetailDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (card && !dialog.open) {
      dialog.showModal();
    } else if (!card && dialog.open) {
      dialog.close();
    }
  }, [card]);

  // Mandatory light-dismiss fallback for browsers without <dialog closedby="any"> (Safari)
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
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = "";
    }
    onClose();
  };

  const meta = card ? RARITY_META[card.rarity] : null;
  const snap = card?.scoreSnapshot ?? null;
  const iconicCat =
    card?.rarity === "iconic"
      ? getIconicCategoryMeta(card.iconicCategory)
      : null;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={handleClose}
      className="selka-dialog"
    >
      {card && meta && (
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <p className="text-xs font-semibold tracking-widest text-pink-300 uppercase">
                {card.groupName}
                {card.comebackTitle ? ` · ${card.comebackTitle}` : ""}
              </p>
              <h1 id={titleId} className="mt-1 text-2xl font-bold text-white">
                {card.stageName}
              </h1>
            </div>
            <form method="dialog">
              <button
                type="submit"
                autoFocus
                aria-label="Fermer la fiche carte"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/5 text-zinc-300 ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          </div>

          <div className="mt-5 grid gap-6 sm:grid-cols-[210px_1fr]">
            <div className="mx-auto w-full max-w-[210px]">
              <Photocard card={card} locked={card.quantity === 0} size="full" />
              <div className="mt-3 flex items-center justify-between text-xs text-zinc-300">
                <span>
                  Possédée :{" "}
                  <strong className="text-white">×{card.quantity}</strong>
                </span>
                {canWishlist && onToggleWishlist && (
                  <button
                    type="button"
                    onClick={() => onToggleWishlist(card.id)}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      card.wishlisted
                        ? "bg-pink-500 text-white"
                        : "bg-white/5 text-zinc-200 ring-1 ring-white/15 hover:bg-white/10"
                    }`}
                  >
                    <Heart
                      className={`h-3.5 w-3.5 ${card.wishlisted ? "fill-current" : ""}`}
                    />
                    {card.wishlisted ? "Wishlistée" : "Wishlist"}
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs uppercase ${meta.badgeClass}`}
                >
                  {card.rarity === "iconic" && <Sparkles className="h-3 w-3" />}
                  {meta.label}
                </span>
                {iconicCat && (
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${iconicCat.badgeClass}`}
                  >
                    {iconicCat.shortLabel}
                  </span>
                )}
                {card.mediaType && card.mediaType !== "webp" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-cyan-200 ring-1 ring-cyan-400/35 uppercase">
                    <Film className="h-3 w-3" />
                    {card.mediaType}
                  </span>
                )}
                {card.rarity !== "iconic" && (
                  <span className="rounded-full bg-white/5 px-3 py-1 font-mono text-xs text-zinc-200 ring-1 ring-white/10">
                    Score figé S = {card.scoreTotal.toFixed(2)}
                  </span>
                )}
                {card.releaseDate && (
                  <span className="rounded-full bg-white/5 px-3 py-1 text-xs text-zinc-300 ring-1 ring-white/10">
                    Sortie : {card.releaseDate}
                  </span>
                )}
              </div>

              {card.rarity === "iconic" ? (
                <div className="space-y-3 rounded-xl border border-pink-400/30 bg-pink-500/10 p-4 text-sm text-pink-100">
                  <div>
                    <p className="font-bold text-white">
                      {card.iconicTitle || "Carte Iconique — Sur-mesure"}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-pink-100/85">
                      {card.iconicDescription ||
                        iconicCat?.description ||
                        "Moment culte K-pop réalisé sur-mesure hors formule — conservé de façon permanente lors des Renaissances."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-2.5 text-[11px] text-pink-200/80">
                    <span className="inline-flex items-center gap-1">
                      <Palette className="h-3 w-3" />
                      Design unique :{" "}
                      <code className="text-white">
                        {card.customDesignKey || "sur-mesure"}
                      </code>
                    </span>
                    <span>·</span>
                    <span>Conservée après Renaissance</span>
                  </div>
                </div>
              ) : snap ? (
                <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                      Transparence de rareté (score_snapshot)
                    </h2>
                    <span className="font-mono text-[11px] text-zinc-400">
                      Formule {snap.formula_version}
                    </span>
                  </div>

                  {/* I — Notoriété Wikipédia (55%) */}
                  <ScoreBar
                    label="I · Notoriété Wikipédia (55 %)"
                    value={snap.wiki.score_i}
                    detail={`${formatCompact(snap.wiki.views_annual)} vues/an${
                      snap.wiki.used_group_fallback ? " (secours groupe)" : ""
                    }`}
                    barClass="bg-pink-400"
                  />

                  {/* C — Impact Comeback (35%) */}
                  <ScoreBar
                    label="C · Impact Comeback (35 %)"
                    value={snap.comeback.score_c}
                    detail={(() => {
                      const parts: string[] = [];
                      if (snap.comeback.mv_views > 0) {
                        parts.push(
                          `YouTube MV : ${formatCompact(snap.comeback.mv_views)} vues (${snap.comeback.age_years.toFixed(1)} ans)`
                        );
                      }
                      if (
                        snap.comeback.deezer_rank != null &&
                        snap.comeback.deezer_rank > 0
                      ) {
                        parts.push(
                          `Deezer : rang ${formatCompact(snap.comeback.deezer_rank)}`
                        );
                      }
                      if (parts.length === 0) {
                        return "Estimation de secours (aucun signal externe disponible)";
                      }
                      return parts.join(" · ");
                    })()}
                    barClass="bg-violet-400"
                  />

                  {/* B — Bonus Bias KProfiles (10%) */}
                  <ScoreBar
                    label="B · Bonus Bias KProfiles (10 %)"
                    value={snap.kprofiles.score_b}
                    detail={`${(snap.kprofiles.share * 100).toFixed(1)} % sur ${snap.kprofiles.active_members} membres actifs`}
                    barClass="bg-sky-400"
                  />

                  {/* Équilibrage hybride Option B (80 % Prestige Global + 20 % Rang Groupe) */}
                  {snap.balance && (
                    <ScoreBar
                      label="Rang intra-groupe (20 % du score final)"
                      value={snap.balance.r_group}
                      detail={`Prestige global ${snap.balance.s_global.toFixed(1)} (80 %) + Rang groupe ${snap.balance.r_group.toFixed(1)} (20 %) = S ${snap.balance.s_final.toFixed(2)}`}
                      barClass="bg-amber-400"
                    />
                  )}

                  <p className="pt-1 text-[11px] text-zinc-400">
                    Rareté figée définitivement · Sources :{" "}
                    <code className="text-zinc-300">{snap.wiki.source}</code>,{" "}
                    <code className="text-zinc-300">
                      {snap.comeback.youtube_source}
                    </code>
                    {snap.comeback.deezer_source &&
                    snap.comeback.deezer_source !== "unavailable" ? (
                      <>
                        ,{" "}
                        <code className="text-zinc-300">
                          {snap.comeback.deezer_source}
                        </code>
                      </>
                    ) : null}
                    {snap.comeback.lastfm_listeners
                      ? `, lastfm (${formatCompact(snap.comeback.lastfm_listeners)} auditeurs)`
                      : ""}
                    .
                  </p>
                </div>
              ) : (
                <p className="text-sm text-zinc-400">
                  Aucun snapshot de score enregistré pour cette carte.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}

function ScoreBar({
  label,
  value,
  detail,
  barClass,
}: {
  label: string;
  value: number;
  detail: string;
  barClass: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-zinc-200">{label}</span>
        <span className="font-mono font-semibold text-white">
          {value.toFixed(1)} / 100
        </span>
      </div>
      <div className="mt-1.5 h-2 w-full rounded-full bg-white/10 overflow-clip">
        <div
          className={`h-full rounded-full ${barClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <p className="mt-1 text-[11px] text-zinc-400">{detail}</p>
    </div>
  );
}
