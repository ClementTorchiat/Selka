"use client";

import { useState, type MouseEvent } from "react";
import { Heart, Sparkles } from "lucide-react";
import { RARITY_META, type CatalogCardDTO } from "@/lib/game";

interface PhotocardProps {
  card: CatalogCardDTO;
  locked?: boolean;
  isNew?: boolean;
  size?: "thumb" | "full";
  onSelect?: (card: CatalogCardDTO) => void;
  onToggleWishlist?: (cardId: number) => void;
  canWishlist?: boolean;
}

export function Photocard({
  card,
  locked = false,
  isNew = false,
  size = "thumb",
  onSelect,
  onToggleWishlist,
  canWishlist = false,
}: PhotocardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const meta = RARITY_META[card.rarity];

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!meta.isHolo || locked) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty("--holo-x", `${x.toFixed(1)}%`);
    e.currentTarget.style.setProperty("--holo-y", `${y.toFixed(1)}%`);
  };

  const initials = card.stageName.slice(0, 2).toUpperCase();
  const imageSrc =
    size === "full"
      ? `/cards/${card.imageKey}.webp`
      : `/cards/${card.imageKey}_thumb.webp`;

  return (
    <div
      onMouseMove={handleMouseMove}
      className={`photocard group flex flex-col justify-between text-left ${meta.frameClass} ${
        locked ? "opacity-65 saturate-40" : ""
      }`}
      style={{
        background: locked
          ? "linear-gradient(160deg, #161422 0%, #0d0b16 100%)"
          : `radial-gradient(circle at 75% 18%, ${card.groupAccent}45, transparent 58%), radial-gradient(circle at 20% 85%, ${card.groupAccent}28, transparent 55%), linear-gradient(165deg, #1d1830 0%, #0f0d1b 100%)`,
      }}
    >
      {/* Clickable main surface for card details */}
      <button
        type="button"
        onClick={() => onSelect?.(card)}
        className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-400"
        aria-label={`Inspecter ${card.stageName} — ${card.groupName} (${meta.label})`}
      />

      {/* Real WebP 2:3 photocard artwork with clean monogram fallback */}
      {!imgFailed ? (
        <img
          src={imageSrc}
          alt={`${card.stageName} (${card.groupName})`}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className={`pointer-events-none absolute inset-0 block h-full w-full object-cover object-top ${
            locked ? "brightness-75 contrast-90" : ""
          }`}
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div
            className="flex h-24 w-24 items-center justify-center rounded-full border border-white/15 text-3xl font-black tracking-tight text-white/85 shadow-inner backdrop-blur-xs"
            style={{
              background: locked
                ? "rgba(255,255,255,0.04)"
                : `linear-gradient(135deg, ${card.groupAccent}55, rgba(255,255,255,0.08))`,
            }}
          >
            {initials}
          </div>
        </div>
      )}

      {/* Pure-CSS holographic sheen for Legendary / Mythic / Éveil */}
      {meta.isHolo && !locked && (
        <div
          aria-hidden="true"
          className={`holo-sheen ${card.rarity === "eveil" ? "eveil-sheen" : ""}`}
        />
      )}

      {/* Top row: rarity badge + NEW / quantity / wishlist */}
      <div className="relative z-20 flex items-start justify-between gap-1.5 p-2.5 pointer-events-none">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] tracking-wider uppercase ${meta.badgeClass}`}
        >
          {card.rarity === "eveil" && <Sparkles className="h-2.5 w-2.5" />}
          {meta.shortLabel}
        </span>

        <div className="flex items-center gap-1">
          {isNew && (
            <span className="rounded-full bg-pink-500 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white shadow">
              NEW
            </span>
          )}
          {card.quantity > 1 && (
            <span className="rounded-full bg-zinc-950/80 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-100 ring-1 ring-white/15">
              ×{card.quantity}
            </span>
          )}
          {canWishlist && onToggleWishlist && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleWishlist(card.id);
              }}
              aria-label={
                card.wishlisted
                  ? `Retirer ${card.stageName} de la wishlist`
                  : `Ajouter ${card.stageName} à la wishlist`
              }
              aria-pressed={card.wishlisted}
              className={`pointer-events-auto relative z-30 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition ${
                card.wishlisted
                  ? "bg-pink-500 text-white shadow"
                  : "bg-zinc-950/65 text-zinc-300 ring-1 ring-white/15 hover:bg-zinc-900 hover:text-pink-300"
              }`}
            >
              <Heart
                className={`h-3.5 w-3.5 ${card.wishlisted ? "fill-current" : ""}`}
              />
            </button>
          )}
        </div>
      </div>

      {/* Bottom photocard caption */}
      <div className="relative z-20 mt-auto bg-gradient-to-t from-zinc-950/95 via-zinc-950/75 to-transparent p-3 pt-8 pointer-events-none">
        <p className="truncate text-[10px] font-semibold tracking-widest text-zinc-300/90 uppercase">
          {card.groupName}
        </p>
        <p className="truncate text-base font-bold leading-tight text-white">
          {card.stageName}
        </p>
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-zinc-300">
          <span className="truncate">
            {card.rarity === "eveil"
              ? card.eveilTitle || "Édition Éveil"
              : card.comebackTitle || "Archive"}
          </span>
          {card.rarity !== "eveil" && (
            <span className="shrink-0 font-mono text-[11px] font-semibold text-zinc-200">
              S {card.scoreTotal.toFixed(1)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
