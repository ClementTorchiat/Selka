"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Heart,
  Search,
} from "lucide-react";
import type { Rarity } from "@/db/schema";
import type { PlayerDashboardData } from "@/lib/catalog";
import {
  RARITY_META,
  type CatalogCardDTO,
} from "@/lib/game";
import { CardDetailDialog } from "./CardDetailDialog";
import { Photocard } from "./Photocard";

interface CollectionViewProps {
  initialData: PlayerDashboardData;
}

type OwnershipFilter = "all" | "owned" | "missing" | "wishlist";

const RARITY_PILLS_ORDER: Rarity[] = [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
  "mythic",
  "iconic",
];

const CARDS_PER_PAGE = 36;

export function CollectionView({ initialData }: CollectionViewProps) {
  const [data, setData] = useState<PlayerDashboardData>(initialData);
  const [query, setQuery] = useState("");
  const [rarityFilter, setRarityFilter] = useState<Rarity | "all">("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>("all");
  const [page, setPage] = useState(1);
  const [selectedCard, setSelectedCard] = useState<CatalogCardDTO | null>(null);

  const uniqueGroups = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of data.cards) map.set(c.groupSlug, c.groupName);
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [data.cards]);

  const duplicateCount = useMemo(
    () =>
      data.cards.reduce((acc, c) => acc + Math.max(0, c.quantity - 1), 0),
    [data.cards]
  );

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.cards.filter((c) => {
      if (ownershipFilter === "owned" && c.quantity <= 0) return false;
      if (ownershipFilter === "missing" && c.quantity > 0) return false;
      if (ownershipFilter === "wishlist" && !c.wishlisted) return false;
      if (rarityFilter !== "all" && c.rarity !== rarityFilter) return false;
      if (groupFilter !== "all" && c.groupSlug !== groupFilter) return false;
      if (q) {
        const numTag = `#${String(c.catalogNumber ?? c.id).padStart(4, "0")}`;
        // For unowned mystery cards, only match by catalog number / rarity so names aren't spoiled
        const hay =
          c.quantity > 0
            ? `${c.stageName} ${c.groupName} ${c.comebackTitle ?? ""} ${c.iconicTitle ?? ""} ${c.iconicDescription ?? ""} ${numTag} ${RARITY_META[c.rarity].label}`.toLowerCase()
            : `${numTag} ${RARITY_META[c.rarity].label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.cards, ownershipFilter, rarityFilter, groupFilter, query]);

  const totalPages = Math.max(1, Math.ceil(filteredCards.length / CARDS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const visibleCards = useMemo(() => {
    const start = (safePage - 1) * CARDS_PER_PAGE;
    return filteredCards.slice(start, start + CARDS_PER_PAGE);
  }, [filteredCards, safePage]);

  const handleToggleWishlist = async (cardId: number) => {
    if (!data.user) return;
    const res = await fetch("/api/wishlist/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cardId }),
    });
    if (!res.ok) return;
    const { wishlisted } = (await res.json()) as { wishlisted: boolean };
    setData((prev) => ({
      ...prev,
      cards: prev.cards.map((c) =>
        c.id === cardId ? { ...c, wishlisted } : c
      ),
    }));
    setSelectedCard((prev) =>
      prev && prev.id === cardId ? { ...prev, wishlisted } : prev
    );
  };

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
      {/* Editorial Hangul Header + Compact Stat Box (Kyara-grade layout) */}
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-[11px] font-bold tracking-[0.22em] text-[#ff3d8b] uppercase">
            ALBUM · 포토카드 컬렉션
          </p>
          <h1 className="mt-1.5 text-3xl font-black tracking-tight text-white sm:text-4xl">
            Ma collection
          </h1>
        </div>

        <div className="flex flex-wrap items-center divide-x divide-white/10 rounded-2xl border border-white/10 bg-[#13111c]">
          <div className="px-5 py-3">
            <p className="font-mono text-xl font-black text-white">
              {data.stats.ownedStandardUnique}
              <span className="text-sm font-medium text-zinc-500">
                /{data.stats.totalStandardCards}
              </span>
            </p>
            <p className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
              Cartes uniques
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="font-mono text-xl font-black text-[#ff3d8b]">
              {data.stats.completionPercent} %
            </p>
            <p className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
              Complétion
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="font-mono text-xl font-black text-white">
              {duplicateCount}
            </p>
            <p className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
              Doublons
            </p>
          </div>
        </div>
      </header>

      {/* Compact Single-Row Filter Toolbar */}
      <section className="mt-6 flex flex-wrap items-center gap-3">
        {/* Search */}
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Rechercher une idol, un groupe ou une era…"
            className="w-full rounded-xl border border-white/10 bg-[#13111c] py-2.5 pr-4 pl-10 text-xs text-white placeholder:text-zinc-500 focus:border-[#ff3d8b] focus:outline-none"
          />
        </div>

        {/* Circular 1-letter Rarity Pills */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-[#13111c] px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => {
              setRarityFilter("all");
              setPage(1);
            }}
            className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold transition ${
              rarityFilter === "all"
                ? "bg-white text-zinc-950"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            Toutes
          </button>
          {RARITY_PILLS_ORDER.map((r) => {
            const meta = RARITY_META[r];
            const active = rarityFilter === r;
            return (
              <button
                key={r}
                type="button"
                title={meta.label}
                onClick={() => {
                  setRarityFilter(r);
                  setPage(1);
                }}
                className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[11px] font-black transition ${
                  meta.circleClass
                } ${
                  active
                    ? "scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#13111c]"
                    : "opacity-65 hover:opacity-100"
                }`}
              >
                {meta.letter}
              </button>
            );
          })}
        </div>

        {/* Group Selector */}
        <select
          aria-label="Filtrer par groupe"
          value={groupFilter}
          onChange={(e) => {
            setGroupFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/10 bg-[#13111c] px-3 py-2.5 text-xs font-medium text-white focus:border-[#ff3d8b] focus:outline-none"
        >
          <option value="all">Tous les {uniqueGroups.length} groupes</option>
          {uniqueGroups.map(([slug, name]) => (
            <option key={slug} value={slug}>
              {name}
            </option>
          ))}
        </select>

        {/* Ownership Segmented Toggle */}
        <div className="flex items-center rounded-xl border border-white/10 bg-[#13111c] p-1">
          {(
            [
              ["all", "Tout"],
              ["owned", "Possédées"],
              ["missing", "Manquantes"],
              ["wishlist", "Wishlist"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setOwnershipFilter(k);
                setPage(1);
              }}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                ownershipFilter === k
                  ? "bg-white text-zinc-950"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {k === "wishlist" && <Heart className="h-3 w-3 text-[#ff3d8b]" />}
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Results Count + Wiki Shortcut + Top Pagination */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            <strong className="text-white">{filteredCards.length}</strong>{" "}
            emplacement{filteredCards.length > 1 ? "s" : ""} · les cartes non
            obtenues restent secrètes
          </span>
          <Link
            href="/wiki"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1 text-[11px] font-semibold text-pink-200 transition hover:border-[#ff3d8b]/50 hover:bg-[#ff3d8b]/15 hover:text-white"
          >
            <BookOpen className="h-3 w-3" />
            Voir toutes les cartes dans le Wiki
          </Link>
        </div>
        {totalPages > 1 && (
          <PaginationBar
            page={safePage}
            totalPages={totalPages}
            onChange={setPage}
          />
        )}
      </div>

      {/* Photocard Grid (Owned = full HD, Missing = Mystery slot) */}
      {visibleCards.length > 0 ? (
        <section className="mt-4 card-catalog-grid">
          {visibleCards.map((card) => {
            const isOwned = card.quantity > 0;
            return (
              <Photocard
                key={card.id}
                card={card}
                totalCatalogCount={data.cards.length}
                mystery={!isOwned}
                onSelect={isOwned ? setSelectedCard : undefined}
                onToggleWishlist={isOwned ? handleToggleWishlist : undefined}
                canWishlist={Boolean(data.user) && isOwned}
              />
            );
          })}
        </section>
      ) : (
        <div className="mt-8 rounded-2xl border border-dashed border-white/15 p-14 text-center text-sm text-zinc-400">
          Aucune photocard ne correspond à ces filtres.
        </div>
      )}

      {totalPages > 1 && (
        <div className="mt-8 flex justify-center">
          <PaginationBar
            page={safePage}
            totalPages={totalPages}
            onChange={(p) => {
              setPage(p);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </div>
      )}

      <CardDetailDialog
        card={selectedCard}
        onClose={() => setSelectedCard(null)}
        onToggleWishlist={handleToggleWishlist}
        canWishlist={Boolean(data.user)}
      />
    </main>
  );
}

function PaginationBar({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        aria-label="Page précédente"
        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-[#13111c] text-white transition hover:bg-white/10 disabled:opacity-35"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="font-mono text-xs text-zinc-300">
        Page <strong className="text-white">{page}</strong> / {totalPages}
      </span>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
        aria-label="Page suivante"
        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-[#13111c] text-white transition hover:bg-white/10 disabled:opacity-35"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
