"use client";

import { useState, type MouseEvent } from "react";
import { Heart } from "lucide-react";
import { RARITY_META, type CatalogCardDTO } from "@/lib/game";

interface PhotocardProps {
  card: CatalogCardDTO;
  totalCatalogCount?: number;
  locked?: boolean;
  isNew?: boolean;
  size?: "thumb" | "full";
  onSelect?: (card: CatalogCardDTO) => void;
  onToggleWishlist?: (cardId: number) => void;
  canWishlist?: boolean;
}

export function Photocard({
  card,
  totalCatalogCount,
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

  const serialLabel =
    card.catalogNumber && totalCatalogCount
      ? `#${String(card.catalogNumber).padStart(3, "0")}/${totalCatalogCount}`
      : card.rarity !== "eveil"
        ? `S ${card.scoreTotal.toFixed(1)}`
        : "ÉVEIL";

  return (
    <div
      onMouseMove={handleMouseMove}
      className={`photocard group flex flex-col justify-between text-left ${meta.frameClass} ${
        locked ? "opacity-55 saturate-35" : ""
      }`}
    >
      {/* Clickable full-card inspection button */}
      <button
        type="button"
        onClick={() => onSelect?.(card)}
        className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff3d8b]"
        aria-label={`Inspecter ${card.stageName} — ${card.groupName} (${meta.label})`}
      />

      {/* Full-bleed WebP 2:3 studio concept photo */}
      {!imgFailed ? (
        <img
          src={imageSrc}
          alt={`${card.stageName} (${card.groupName})`}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className={`pointer-events-none absolute inset-0 block h-full w-full object-cover object-top ${
            locked ? "brightness-70 contrast-90" : ""
          }`}
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          style={{
            background: `radial-gradient(circle at 75% 18%, ${card.groupAccent}45, transparent 58%), linear-gradient(165deg, #1d1830 0%, #0f0d1b 100%)`,
          }}
        >
          <div className="flex h-20 w-20 items-center justify-center rounded-full border border-white/15 bg-white/5 text-2xl font-black text-white/80">
            {initials}
          </div>
        </div>
      )}

      {/* Holographic foil sheen */}
      {meta.isHolo && !locked && (
        <div
          aria-hidden="true"
          className={`holo-sheen ${card.rarity === "eveil" ? "eveil-sheen" : ""}`}
        />
      )}

      {/* Top signature Selka strip: Idol Name + circular 1-letter rarity pill */}
      <div className="pointer-events-none relative z-20 flex items-center justify-between gap-1.5 bg-gradient-to-b from-black/78 via-black/40 to-transparent px-2.5 pt-2.5 pb-5">
        <p className="min-w-0 truncate text-[13px] font-extrabold tracking-tight text-white drop-shadow">
          {card.stageName}
        </p>

        <div className="flex shrink-0 items-center gap-1">
          {isNew && (
            <span className="rounded-full bg-[#ff3d8b] px-1.5 py-0.5 text-[9px] font-black tracking-wide text-white shadow">
              NEW
            </span>
          )}
          {card.quantity > 1 && (
            <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-black text-zinc-950 shadow">
              ×{card.quantity}
            </span>
          )}
          <span
            title={meta.label}
            className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-black ${meta.circleClass}`}
          >
            {meta.letter}
          </span>
        </div>
      </div>

      {/* Bottom translucent caption strip + wishlist heart */}
      <div className="pointer-events-none relative z-20 mt-auto bg-gradient-to-t from-black/92 via-black/68 to-transparent px-2.5 pt-7 pb-2.5">
        <div className="flex items-end justify-between gap-1.5">
          <div className="min-w-0">
            <p className="truncate text-[10px] font-bold tracking-wider text-pink-200/95 uppercase">
              {card.groupName}
            </p>
            <p className="truncate text-[11px] font-medium text-zinc-200/90">
              {card.rarity === "eveil"
                ? card.eveilTitle || "Édition Éveil"
                : card.comebackTitle || "Archive"}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span className="font-mono text-[10px] font-semibold text-zinc-300/90">
              {serialLabel}
            </span>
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
                    ? "bg-[#ff3d8b] text-white shadow"
                    : "bg-black/65 text-zinc-300 ring-1 ring-white/20 hover:bg-black hover:text-pink-300"
                }`}
              >
                <Heart
                  className={`h-3 w-3 ${card.wishlisted ? "fill-current" : ""}`}
                />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
