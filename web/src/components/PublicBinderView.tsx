"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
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
}

export function PublicBinderView({ binder }: PublicBinderViewProps) {
  const occupiedPages = Array.from(
    new Set(binder.slots.map((s) => s.pageNumber))
  ).sort((a, b) => a - b);
  const pagesToShow = occupiedPages.length > 0 ? occupiedPages : [1];

  const [pageNumber, setPageNumber] = useState(pagesToShow[0]);
  const [selectedCard, setSelectedCard] = useState<CatalogCardDTO | null>(null);

  const currentIdx = pagesToShow.indexOf(pageNumber);

  return (
    <div className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6">
      <div className="mb-5 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3.5 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-white/10 transition hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Retour sur Selka
        </Link>

        <span className="font-mono text-xs text-zinc-400">
          @{binder.owner.username}
        </span>
      </div>

      {/* Collector Showcase Header */}
      <header className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-pink-300 uppercase">
              Vitrine Publique Selka
            </p>
            <h1 className="mt-1 text-2xl font-black text-white">
              {binder.title}
            </h1>
            <p className="mt-1 text-xs text-zinc-300">
              Collection de{" "}
              <strong className="text-white">{binder.owner.name}</strong> ·{" "}
              {binder.slots.length} photocard
              {binder.slots.length > 1 ? "s" : ""} exposée
              {binder.slots.length > 1 ? "s" : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {binder.owner.ultGroup && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold text-white ring-1 ring-white/20"
                style={{
                  background: `linear-gradient(135deg, ${binder.owner.ultGroup.accentColor}66, rgba(24,20,38,0.85))`,
                }}
              >
                <Star className="h-3.5 w-3.5 fill-amber-300 text-amber-300" />
                Ult : {binder.owner.ultGroup.name}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 text-xs font-medium text-pink-200 ring-1 ring-white/10">
              <Sparkles className="h-3.5 w-3.5" />
              Renaissance {binder.owner.renaissanceLevel}
            </span>
          </div>
        </div>
      </header>

      {/* Page Navigation */}
      <div className="mt-6 mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-zinc-400">
          Clique sur n&apos;importe quelle photocard pour consulter sa rareté et
          son <code className="text-pink-300">score_snapshot</code>.
        </p>

        {pagesToShow.length > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Page précédente"
              disabled={currentIdx <= 0}
              onClick={() => setPageNumber(pagesToShow[currentIdx - 1])}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/5 text-white ring-1 ring-white/10 disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            {pagesToShow.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPageNumber(p)}
                className={`flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-full px-2 font-mono text-xs font-semibold ${
                  p === pageNumber
                    ? "bg-pink-500 text-white shadow"
                    : "bg-white/5 text-zinc-300 ring-1 ring-white/10 hover:bg-white/10"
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
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/5 text-white ring-1 ring-white/10 disabled:opacity-35"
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

      <CardDetailDialog
        card={selectedCard}
        onClose={() => setSelectedCard(null)}
      />
    </div>
  );
}
