"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Search,
  Sparkles,
} from "lucide-react";
import type { Rarity } from "@/db/schema";
import type { PlayerDashboardData } from "@/lib/catalog";
import { RARITY_META, type CatalogCardDTO } from "@/lib/game";
import { getIconicCategoryMeta } from "@/lib/iconic-designs";
import { CardDetailDialog } from "./CardDetailDialog";
import { Photocard } from "./Photocard";

interface WikiViewProps {
  initialData: PlayerDashboardData;
}

type WikiFilter = "all" | "owned" | "unowned" | "wishlist";
type SortOption = "catalog" | "score_desc" | "group_asc" | "newest";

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

export function WikiView({ initialData }: WikiViewProps) {
  const [data, setData] = useState<PlayerDashboardData>(initialData);
  const [query, setQuery] = useState("");
  const [rarityFilter, setRarityFilter] = useState<Rarity | "all">("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [eraFilter, setEraFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<WikiFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("catalog");
  const [page, setPage] = useState(1);
  const [selectedCard, setSelectedCard] = useState<CatalogCardDTO | null>(null);

  const uniqueGroups = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of data.cards) map.set(c.groupSlug, c.groupName);
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [data.cards]);

  const availableEras = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of data.cards) {
      if (groupFilter !== "all" && c.groupSlug !== groupFilter) continue;
      if (c.comebackTitle) {
        map.set(`${c.groupSlug}::${c.comebackTitle}`, `${c.groupName} — ${c.comebackTitle}`);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [data.cards, groupFilter]);

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data.cards.filter((c) => {
      if (statusFilter === "owned" && c.quantity <= 0) return false;
      if (statusFilter === "unowned" && c.quantity > 0) return false;
      if (statusFilter === "wishlist" && !c.wishlisted) return false;
      if (rarityFilter !== "all" && c.rarity !== rarityFilter) return false;
      if (groupFilter !== "all" && c.groupSlug !== groupFilter) return false;
      if (eraFilter !== "all") {
        const key = c.comebackTitle ? `${c.groupSlug}::${c.comebackTitle}` : "";
        if (key !== eraFilter) return false;
      }
      if (q) {
        const numTag = `#${String(c.catalogNumber ?? c.id).padStart(4, "0")}`;
        const catLabel = getIconicCategoryMeta(c.iconicCategory)?.label ?? "";
        const hay =
          `${c.stageName} ${c.groupName} ${c.comebackTitle ?? ""} ${c.iconicTitle ?? ""} ${c.iconicDescription ?? ""} ${catLabel} ${numTag} ${RARITY_META[c.rarity].label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "score_desc") {
      return [...list].sort((a, b) => b.scoreTotal - a.scoreTotal);
    }
    if (sortBy === "group_asc") {
      return [...list].sort(
        (a, b) =>
          a.groupName.localeCompare(b.groupName) ||
          (a.comebackTitle ?? "").localeCompare(b.comebackTitle ?? "") ||
          a.stageName.localeCompare(b.stageName)
      );
    }
    if (sortBy === "newest") {
      return [...list].sort((a, b) =>
        (b.releaseDate ?? "").localeCompare(a.releaseDate ?? "")
      );
    }
    return list;
  }, [
    data.cards,
    statusFilter,
    rarityFilter,
    groupFilter,
    eraFilter,
    query,
    sortBy,
  ]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredCards.length / CARDS_PER_PAGE)
  );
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
      {/* Editorial Wiki Header + Public Catalog Summary */}
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-[11px] font-bold tracking-[0.22em] text-cyan-300 uppercase">
            ENCYCLOPÉDIE · 셀카 위키 · INDEX FACE VISIBLE
          </p>
          <h1 className="mt-1.5 text-3xl font-black tracking-tight text-white sm:text-4xl">
            Wiki des cartes
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
            Consulte toutes les photocards du catalogue face visible, vérifie
            leur formule publique{" "}
            <code className="text-pink-300">S = 0.55 I + 0.35 C + 0.10 B</code>{" "}
            et ajoute tes bias directement à ta Wishlist pour le Marché.
          </p>
        </div>

        <div className="flex flex-wrap items-center divide-x divide-white/10 rounded-2xl border border-white/10 bg-[#13111c]">
          <div className="px-5 py-3">
            <p className="font-mono text-xl font-black text-white">
              {data.cards.length}
            </p>
            <p className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
              Cartes indexées
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="font-mono text-xl font-black text-cyan-300">
              {uniqueGroups.length}
            </p>
            <p className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
              Groupes
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="font-mono text-xl font-black text-[#ff3d8b]">
              {data.families.length}
            </p>
            <p className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
              Comebacks
            </p>
          </div>
          <div className="px-5 py-3">
            <p className="font-mono text-xl font-black text-amber-300">
              {data.stats.totalIconicCards}
            </p>
            <p className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
              Iconiques
            </p>
          </div>
        </div>
      </header>

      {/* Filter & Sort Toolbar */}
      <section className="mt-6 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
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
              placeholder="Rechercher une idol, un groupe, un comeback ou #0042…"
              className="w-full rounded-xl border border-white/10 bg-[#13111c] py-2.5 pr-4 pl-10 text-xs text-white placeholder:text-zinc-500 focus:border-cyan-400 focus:outline-none"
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
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Group Selector */}
          <select
            aria-label="Filtrer par groupe"
            value={groupFilter}
            onChange={(e) => {
              setGroupFilter(e.target.value);
              setEraFilter("all");
              setPage(1);
            }}
            className="rounded-xl border border-white/10 bg-[#13111c] px-3 py-2 text-xs font-medium text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="all">Tous les {uniqueGroups.length} groupes</option>
            {uniqueGroups.map(([slug, name]) => (
              <option key={slug} value={slug}>
                {name}
              </option>
            ))}
          </select>

          {/* Comeback / Era Selector */}
          <select
            aria-label="Filtrer par comeback"
            value={eraFilter}
            onChange={(e) => {
              setEraFilter(e.target.value);
              setPage(1);
            }}
            className="max-w-xs rounded-xl border border-white/10 bg-[#13111c] px-3 py-2 text-xs font-medium text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="all">
              Toutes les eras ({availableEras.length})
            </option>
            {availableEras.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          {/* Sort Selector */}
          <select
            aria-label="Trier les cartes"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as SortOption);
              setPage(1);
            }}
            className="rounded-xl border border-white/10 bg-[#13111c] px-3 py-2 text-xs font-medium text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="catalog">Tri : # Catalogue</option>
            <option value="score_desc">Tri : Score S décroissant</option>
            <option value="group_asc">Tri : Groupe A–Z</option>
            <option value="newest">Tri : Comebacks récents</option>
          </select>

          {/* Ownership / Wishlist Filter */}
          {data.user && (
            <div className="ml-auto flex items-center rounded-xl border border-white/10 bg-[#13111c] p-1">
              {(
                [
                  ["all", "Tout"],
                  ["owned", "Obtenues"],
                  ["unowned", "À chasser"],
                  ["wishlist", "Wishlist"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setStatusFilter(k);
                    setPage(1);
                  }}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    statusFilter === k
                      ? "bg-white text-zinc-950"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {k === "wishlist" && (
                    <Heart className="h-3 w-3 text-[#ff3d8b]" />
                  )}
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Results Count + Top Pagination */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
        <span>
          <strong className="text-white">{filteredCards.length}</strong>{" "}
          photocard{filteredCards.length > 1 ? "s" : ""} face visible · clique
          pour inspecter son <code className="text-pink-300">score_snapshot</code>
        </span>
        {totalPages > 1 && (
          <PaginationBar
            page={safePage}
            totalPages={totalPages}
            onChange={setPage}
          />
        )}
      </div>

      {/* Full Face-Up Encyclopedia Grid */}
      {visibleCards.length > 0 ? (
        <section className="mt-4 card-catalog-grid">
          {visibleCards.map((card) => (
            <div key={card.id} className="relative">
              <Photocard
                card={card}
                totalCatalogCount={data.cards.length}
                onSelect={setSelectedCard}
                onToggleWishlist={handleToggleWishlist}
                canWishlist={Boolean(data.user)}
              />
              {data.user && card.quantity > 0 && (
                <span
                  title={`Possédée dans ta collection (×${card.quantity})`}
                  className="pointer-events-none absolute -top-1.5 -left-1.5 z-30 inline-flex items-center gap-0.5 rounded-full bg-emerald-400 px-1.5 py-0.5 text-[9px] font-black text-zinc-950 shadow-md"
                >
                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                  {card.quantity > 1 ? `×${card.quantity}` : "OK"}
                </span>
              )}
            </div>
          ))}
        </section>
      ) : (
        <div className="mt-8 rounded-2xl border border-dashed border-white/15 p-14 text-center text-sm text-zinc-400">
          {rarityFilter === "iconic" && data.stats.totalIconicCards === 0 ? (
            <div className="mx-auto max-w-md space-y-2">
              <Sparkles className="mx-auto h-6 w-6 text-pink-300" />
              <p className="font-semibold text-white">
                Aucune carte Iconique publiée pour le moment
              </p>
              <p className="text-xs text-zinc-400">
                Les cartes Iconiques sont réalisées 100 % sur-mesure à la main
                (image, GIF ou vidéo + design unique) depuis le Studio Admin.
              </p>
            </div>
          ) : (
            "Aucune photocard ne correspond à ces filtres."
          )}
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
