"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Pencil,
  Sparkles,
  Star,
} from "lucide-react";
import {
  MAX_BINDER_PAGES,
  type BinderDataDTO,
} from "@/lib/binder-config";
import type { CatalogCardDTO } from "@/lib/game";
import { BinderPageGrid } from "./BinderPageGrid";
import { CardDetailDialog } from "./CardDetailDialog";

interface PublicBinderViewProps {
  binder: BinderDataDTO;
  ownerStats: {
    ownedStandardUnique: number;
    totalStandardCards: number;
    completionPercent: number;
    ownedMythicCount: number;
    ownedIconicCount: number;
    totalOwnedCopies: number;
  };
  isOwnProfile: boolean;
}

export function PublicBinderView({
  binder,
  ownerStats,
  isOwnProfile,
}: PublicBinderViewProps) {
  const occupiedPages = Array.from(
    new Set(binder.slots.map((s) => s.pageNumber))
  ).sort((a, b) => a - b);
  const pagesToShow = occupiedPages.length > 0 ? occupiedPages : [1];

  const [pageNumber, setPageNumber] = useState(pagesToShow[0]);
  const [selectedCard, setSelectedCard] = useState<CatalogCardDTO | null>(null);
  const [copied, setCopied] = useState(false);

  const currentIdx = pagesToShow.indexOf(pageNumber);

  const handleCopy = async () => {
    const url =
      typeof window !== "undefined"
        ? window.location.href
        : `/binder/${encodeURIComponent(binder.owner.username)}`;
    await navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const ringCirc = 2 * Math.PI * 24;
  const ringOffset = ringCirc * (1 - ownerStats.completionPercent / 100);

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
      <div className="grid items-start gap-8 lg:grid-cols-[300px_1fr]">
        {/* Left: Collector Profile Sidebar (Kyara-style showcase column) */}
        <aside className="space-y-5">
          <div className="flex flex-col items-start">
            {/* Glowing Avatar with Renaissance Ring */}
            <div className="relative">
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-[#ff3d8b] via-fuchsia-500 to-violet-500 p-[3px] shadow-xl shadow-[#ff3d8b]/30">
                <div className="flex h-full w-full items-center justify-center rounded-full bg-[#141220] text-3xl font-black text-white">
                  {binder.owner.name.slice(0, 1).toUpperCase()}
                </div>
              </div>
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-[#ff3d8b] px-2.5 py-0.5 text-[10px] font-black text-white shadow">
                R{binder.owner.renaissanceLevel}
              </span>
            </div>

            <h1 className="mt-4 text-2xl font-black tracking-tight text-white">
              {binder.owner.name}
            </h1>
            <p className="font-mono text-xs text-zinc-400">
              @{binder.owner.username}
            </p>

            {/* Badges Row */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {binder.owner.ultGroup && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold text-white ring-1 ring-white/20"
                  style={{
                    background: `linear-gradient(135deg, ${binder.owner.ultGroup.accentColor}66, rgba(20,18,32,0.9))`,
                  }}
                >
                  <Star className="h-3 w-3 fill-amber-300 text-amber-300" />
                  Ult · {binder.owner.ultGroup.name}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#151320] px-3 py-1 text-[11px] font-semibold text-pink-200">
                <Sparkles className="h-3 w-3 text-[#ff3d8b]" />
                Renaissance {binder.owner.renaissanceLevel}
              </span>
              {isOwnProfile && (
                <span className="rounded-full bg-[#ff3d8b]/20 px-2.5 py-1 text-[11px] font-bold text-[#ff3d8b] ring-1 ring-[#ff3d8b]/40">
                  c&apos;est toi
                </span>
              )}
            </div>

            {/* Action Buttons */}
            <div className="mt-4 flex w-full gap-2">
              {isOwnProfile && (
                <Link
                  href="/binder"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-zinc-200"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Personnaliser
                </Link>
              )}
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#151320] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/10"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" /> Copié !
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copier mon lien
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Stats Card with Completion Ring */}
          <div className="rounded-2xl border border-white/10 bg-[#13111c] p-5">
            <div className="flex items-center gap-4">
              <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
                <svg className="h-14 w-14 -rotate-90" viewBox="0 0 56 56">
                  <circle
                    cx="28"
                    cy="28"
                    r="24"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="4"
                  />
                  <circle
                    cx="28"
                    cy="28"
                    r="24"
                    fill="none"
                    stroke="#ff3d8b"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <span className="absolute font-mono text-xs font-black text-white">
                  {ownerStats.completionPercent}%
                </span>
              </div>

              <div>
                <p className="font-mono text-xl font-black text-white">
                  {ownerStats.ownedStandardUnique}
                  <span className="text-sm font-medium text-zinc-500">
                    /{ownerStats.totalStandardCards}
                  </span>
                </p>
                <p className="text-[11px] text-zinc-400">Cartes uniques</p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-4 text-center">
              <div>
                <p className="font-mono text-base font-black text-[#ff3d8b]">
                  {ownerStats.ownedMythicCount}
                </p>
                <p className="text-[10px] text-zinc-400">Mythiques</p>
              </div>
              <div>
                <p className="font-mono text-base font-black text-cyan-300">
                  {ownerStats.ownedIconicCount}
                </p>
                <p className="text-[10px] text-zinc-400">Iconiques</p>
              </div>
              <div>
                <p className="font-mono text-base font-black text-white">
                  {ownerStats.totalOwnedCopies}
                </p>
                <p className="text-[10px] text-zinc-400">Photocards</p>
              </div>
            </div>
          </div>
        </aside>

        {/* Right: Public 3x3 Binder Showcase */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <p className="text-[10px] font-bold tracking-[0.2em] text-[#ff3d8b] uppercase">
                VITRINE · 포토카드 바인더
              </p>
              <h2 className="mt-1 text-xl font-black text-white">
                {binder.title}
              </h2>
            </div>

            {pagesToShow.length > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Page précédente"
                  disabled={currentIdx <= 0}
                  onClick={() => setPageNumber(pagesToShow[currentIdx - 1])}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-[#13111c] text-white disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                {pagesToShow.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPageNumber(p)}
                    className={`flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-full px-2 font-mono text-xs font-bold ${
                      p === pageNumber
                        ? "bg-[#ff3d8b] text-white shadow"
                        : "border border-white/10 bg-[#13111c] text-zinc-300 hover:bg-white/10"
                    }`}
                  >
                    {p}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Page suivante"
                  disabled={currentIdx >= pagesToShow.length - 1}
                  onClick={() => setPageNumber(pagesToShow[currentIdx + 1])}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-[#13111c] text-white disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <BinderPageGrid
            themeId={binder.themeId}
            pageNumber={Math.min(MAX_BINDER_PAGES, Math.max(1, pageNumber))}
            slots={binder.slots}
            editable={false}
            onInspectCard={setSelectedCard}
          />
        </section>
      </div>

      <CardDetailDialog
        card={selectedCard}
        onClose={() => setSelectedCard(null)}
      />
    </main>
  );
}
