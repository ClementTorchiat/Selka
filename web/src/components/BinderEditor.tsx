"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Sparkles,
  Star,
} from "lucide-react";
import {
  BINDER_THEMES,
  MAX_BINDER_PAGES,
  type BinderDataDTO,
  type BinderSlotDTO,
} from "@/lib/binder-config";
import type { CatalogCardDTO } from "@/lib/game";
import { BinderPageGrid } from "./BinderPageGrid";
import { BinderSlotDialog } from "./BinderSlotDialog";

interface GroupOption {
  id: number;
  slug: string;
  name: string;
}

interface BinderEditorProps {
  binder: BinderDataDTO | null;
  ownedCards: CatalogCardDTO[];
  groups: GroupOption[];
  onBinderChange: (next: BinderDataDTO) => void;
  onLoginPrompt?: () => void;
}

export function BinderEditor({
  binder,
  ownedCards,
  groups,
  onBinderChange,
  onLoginPrompt,
}: BinderEditorProps) {
  const [pageNumber, setPageNumber] = useState(1);
  const [titleDraft, setTitleDraft] = useState(binder?.title ?? "");
  const [savingMeta, setSavingMeta] = useState(false);
  const [savingSlot, setSavingSlot] = useState(false);
  const [copied, setCopied] = useState(false);
  const [slotModal, setSlotModal] = useState<{
    pageNumber: number;
    slotIndex: number;
    existing: BinderSlotDTO | null;
  } | null>(null);

  if (!binder) {
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-12 text-center">
        <Sparkles className="mx-auto h-8 w-8 text-pink-400" />
        <h2 className="mt-3 text-lg font-bold text-white">
          Crée ton binder virtuel 3×3
        </h2>
        <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400">
          Connecte-toi pour personnaliser ton classeur (jusqu&apos;à 10 pages
          de 9 photocards), décorer tes toploaders en pur CSS et partager ta
          vitrine publique.
        </p>
        {onLoginPrompt && (
          <button
            type="button"
            onClick={onLoginPrompt}
            className="mt-5 cursor-pointer rounded-full bg-gradient-to-r from-pink-500 to-violet-500 px-5 py-2 text-xs font-semibold text-white shadow"
          >
            Jouer en dev (Minji)
          </button>
        )}
      </div>
    );
  }

  const patchBinder = async (payload: {
    title?: string;
    themeId?: string;
    isPublic?: boolean;
    ultGroupId?: number | null;
  }) => {
    setSavingMeta(true);
    try {
      const res = await fetch("/api/binder", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const { binder: updated } = (await res.json()) as {
          binder: BinderDataDTO;
        };
        onBinderChange(updated);
        setTitleDraft(updated.title);
      }
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSaveSlot = async (
    page: number,
    slotIndex: number,
    cardId: number | null,
    toploaderStyle: string
  ) => {
    setSavingSlot(true);
    try {
      const res = await fetch("/api/binder/slots", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pageNumber: page,
          slotIndex,
          cardId,
          toploaderStyle,
        }),
      });
      if (res.ok) {
        const { binder: updated } = (await res.json()) as {
          binder: BinderDataDTO;
        };
        onBinderChange(updated);
        setSlotModal(null);
      }
    } finally {
      setSavingSlot(false);
    }
  };

  const publicPath = `/binder/${encodeURIComponent(binder.owner.username)}`;
  const handleCopyShareLink = async () => {
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${publicPath}`
        : publicPath;
    await navigator.clipboard?.writeText(fullUrl).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const pageCounts = new Map<number, number>();
  for (const s of binder.slots) {
    pageCounts.set(s.pageNumber, (pageCounts.get(s.pageNumber) ?? 0) + 1);
  }

  return (
    <main className="mt-6 grid gap-6 lg:grid-cols-[310px_1fr]">
      {/* Left: Customization & Profile Showcase Controls */}
      <aside className="space-y-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div>
          <h2 className="text-base font-bold text-white">
            Mon Binder & Vitrine
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Clique sur n&apos;importe quelle pochette 3×3 pour placer une carte
            et choisir un toploader.
          </p>
        </div>

        {/* Binder Title */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            patchBinder({ title: titleDraft });
          }}
          className="space-y-1.5"
        >
          <label
            htmlFor="binder-title-input"
            className="text-[11px] font-semibold tracking-wider text-zinc-300 uppercase"
          >
            Titre du classeur
          </label>
          <div className="flex gap-2">
            <input
              id="binder-title-input"
              type="text"
              maxLength={48}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-white/15 bg-zinc-950/70 px-3 py-1.5 text-xs text-white focus:border-pink-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingMeta || titleDraft.trim() === binder.title}
              className="cursor-pointer rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/15 disabled:opacity-40"
            >
              OK
            </button>
          </div>
        </form>

        {/* Ult Group selector (GDD Section 1 Vitrine de profil) */}
        <div className="space-y-1.5">
          <label
            htmlFor="ult-group-select"
            className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-300 uppercase"
          >
            <Star className="h-3 w-3 text-amber-300" />
            Groupe Ult (vitrine)
          </label>
          <select
            id="ult-group-select"
            value={binder.owner.ultGroup?.id ?? ""}
            disabled={savingMeta}
            onChange={(e) => {
              const val = e.target.value;
              patchBinder({ ultGroupId: val ? Number(val) : null });
            }}
            className="w-full rounded-lg border border-white/15 bg-zinc-950/70 px-3 py-2 text-xs text-white focus:border-pink-400 focus:outline-none"
          >
            <option value="">Aucun groupe ult sélectionné</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        {/* Cover Themes */}
        <div className="space-y-2">
          <p className="text-[11px] font-semibold tracking-wider text-zinc-300 uppercase">
            Thème du classeur
          </p>
          <div className="grid grid-cols-1 gap-2">
            {BINDER_THEMES.map((t) => {
              const active = binder.themeId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={savingMeta}
                  onClick={() => patchBinder({ themeId: t.id })}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left transition ${
                    active
                      ? "bg-pink-500/20 ring-1 ring-pink-400"
                      : "bg-white/[0.03] ring-1 ring-white/10 hover:bg-white/[0.07]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-7 w-7 shrink-0 rounded-lg ring-1 ring-white/25"
                    style={{ background: t.swatch }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white">
                      {t.label}
                    </p>
                    <p className="truncate text-[11px] text-zinc-400">
                      {t.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Public Visibility & Shareable URL */}
        <div className="space-y-2.5 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-200">
              Binder public partageable
            </span>
            <button
              type="button"
              disabled={savingMeta}
              onClick={() => patchBinder({ isPublic: !binder.isPublic })}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                binder.isPublic
                  ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40"
                  : "bg-zinc-800 text-zinc-300 ring-1 ring-white/10"
              }`}
            >
              {binder.isPublic ? (
                <>
                  <Eye className="h-3 w-3" /> Public
                </>
              ) : (
                <>
                  <EyeOff className="h-3 w-3" /> Privé
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white ring-1 ring-white/15 transition hover:bg-white/15"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-300" /> Copié !
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copier le lien
                </>
              )}
            </button>
            <Link
              href={publicPath}
              className="inline-flex items-center gap-1 rounded-full bg-pink-500/20 px-3 py-1.5 text-xs font-semibold text-pink-200 ring-1 ring-pink-400/40 transition hover:bg-pink-500/30"
            >
              Vitrine
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        </div>
      </aside>

      {/* Right: Interactive 3x3 Binder Spread + Pagination (1..10) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">{binder.title}</h2>
            <p className="text-xs text-zinc-400">
              {binder.slots.length} photocard{binder.slots.length > 1 ? "s" : ""}{" "}
              exposée{binder.slots.length > 1 ? "s" : ""} sur{" "}
              {MAX_BINDER_PAGES} pages max.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Page précédente"
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/5 text-white ring-1 ring-white/10 transition hover:bg-white/10 disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="flex flex-wrap items-center gap-1">
              {Array.from({ length: MAX_BINDER_PAGES }).map((_, idx) => {
                const p = idx + 1;
                const count = pageCounts.get(p) ?? 0;
                const active = p === pageNumber;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPageNumber(p)}
                    className={`relative flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-full px-2 font-mono text-xs font-semibold transition ${
                      active
                        ? "bg-pink-500 text-white shadow"
                        : count > 0
                          ? "bg-white/10 text-white ring-1 ring-pink-400/40 hover:bg-white/15"
                          : "bg-white/5 text-zinc-400 ring-1 ring-white/10 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-label="Page suivante"
              disabled={pageNumber >= MAX_BINDER_PAGES}
              onClick={() =>
                setPageNumber((p) => Math.min(MAX_BINDER_PAGES, p + 1))
              }
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/5 text-white ring-1 ring-white/10 transition hover:bg-white/10 disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <BinderPageGrid
          themeId={binder.themeId}
          pageNumber={pageNumber}
          slots={binder.slots}
          editable
          onEditSlot={(slotIndex, existing) =>
            setSlotModal({ pageNumber, slotIndex, existing })
          }
        />

        <BinderSlotDialog
          openState={slotModal}
          ownedCards={ownedCards}
          saving={savingSlot}
          onClose={() => setSlotModal(null)}
          onSave={handleSaveSlot}
        />
      </section>
    </main>
  );
}
