"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Heart,
  Layers,
  RefreshCw,
  Sparkles,
  Zap,
} from "lucide-react";
import type { Rarity } from "@/db/schema";
import type { PlayerDashboardData } from "@/lib/catalog";
import {
  CARDS_PER_BOOSTER,
  RARITY_META,
  type CatalogCardDTO,
} from "@/lib/game";
import {
  BOOSTER_PACKS,
  filterCardsForPack,
  getPackRarityChances,
} from "@/lib/packs";
import { CardDetailDialog } from "./CardDetailDialog";
import { Photocard } from "./Photocard";

interface PullResult {
  card: {
    id: number;
    stageName: string;
    groupName: string;
    groupSlug: string;
    groupAccent: string;
    comebackTitle: string | null;
    releaseDate: string | null;
    rarity: Rarity;
    scoreTotal: number;
    scoreSnapshot: CatalogCardDTO["scoreSnapshot"];
    imageKey: string;
    eveilTitle: string | null;
  };
  isNew: boolean;
  newQuantity: number;
}

interface BoostersViewProps {
  initialData: PlayerDashboardData;
  isDevAuthEnabled: boolean;
}

function formatCountdown(isoTarget: string | null, nowMs: number): string | null {
  if (!isoTarget) return null;
  const diff = Math.max(0, new Date(isoTarget).getTime() - nowMs);
  if (diff <= 0) return "Prêt";
  const hrs = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function BoostersView({
  initialData,
  isDevAuthEnabled,
}: BoostersViewProps) {
  const router = useRouter();
  const [data, setData] = useState<PlayerDashboardData>(initialData);
  const [selectedPackId, setSelectedPackId] = useState<string>(
    BOOSTER_PACKS[0].id
  );
  const [opening, setOpening] = useState(false);
  const [lastPulls, setLastPulls] = useState<{
    packName: string;
    pulls: PullResult[];
  } | null>(null);
  const [selectedCard, setSelectedCard] = useState<CatalogCardDTO | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const selectedPack =
    BOOSTER_PACKS.find((p) => p.id === selectedPackId) ?? BOOSTER_PACKS[0];

  const packCards = useMemo(
    () => filterCardsForPack(data.cards, selectedPack),
    [data.cards, selectedPack]
  );

  const wishlistInPack = useMemo(
    () => packCards.filter((c) => c.wishlisted).length,
    [packCards]
  );

  const totalWishlisted = useMemo(
    () => data.cards.filter((c) => c.wishlisted).length,
    [data.cards]
  );

  const packChances = useMemo(() => {
    const weights: Record<string, number> = {};
    for (const [k, m] of Object.entries(RARITY_META)) {
      weights[k] = m.baseDropWeight;
    }
    return getPackRarityChances(
      packCards,
      data.user?.renaissanceLevel ?? 0,
      CARDS_PER_BOOSTER,
      weights,
      data.user?.eveilMultiplier ?? 1
    );
  }, [packCards, data.user]);

  // Pick 3 iconic real cards for the Hero Spotlight fan
  const heroSpotlightCards = useMemo(() => {
    const picks = [
      data.cards.find(
        (c) => c.groupSlug === "le-sserafim" && c.stageName === "Chaewon"
      ),
      data.cards.find(
        (c) => c.groupSlug === "blackpink" && c.stageName === "Lisa" && c.rarity !== "eveil"
      ),
      data.cards.find(
        (c) => c.groupSlug === "aespa" && c.stageName === "Karina" && c.rarity !== "eveil"
      ),
    ].filter((c): c is CatalogCardDTO => Boolean(c));
    return picks.length === 3 ? picks : data.cards.slice(0, 3);
  }, [data.cards]);

  const refreshAll = async () => {
    const res = await fetch("/api/collection", { cache: "no-store" });
    if (res.ok) {
      setData((await res.json()) as PlayerDashboardData);
    }
    router.refresh();
  };

  const handleQuickDevLogin = async () => {
    const res = await fetch("/api/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "minji" }),
    });
    if (res.ok) {
      await refreshAll();
    }
  };

  const handleOpenBooster = async (packId: string = selectedPack.id) => {
    if (!data.user) {
      if (isDevAuthEnabled) {
        await handleQuickDevLogin();
      }
      return;
    }
    setErrorMsg(null);
    setOpening(true);
    try {
      const res = await fetch("/api/boosters/open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packId }),
      });
      const payload = (await res.json()) as {
        pulls?: PullResult[];
        error?: string;
      };
      if (!res.ok || !payload.pulls) {
        setErrorMsg(payload.error || "Impossible d'ouvrir ce booster.");
      } else {
        const chosen =
          BOOSTER_PACKS.find((p) => p.id === packId) ?? selectedPack;
        setLastPulls({ packName: chosen.name, pulls: payload.pulls });
        await refreshAll();
      }
    } finally {
      setOpening(false);
    }
  };

  const handleDevRefill = async () => {
    const res = await fetch("/api/boosters/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ devRefill: true }),
    });
    if (res.ok) {
      await refreshAll();
    }
  };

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

  const countdown = formatCountdown(data.user?.nextChargeAt ?? null, nowMs);

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6">
      {/* 1. Featured Comeback Spotlight Hero Banner */}
      <section className="selka-hero-banner px-6 py-8 sm:px-10 sm:py-10">
        <div className="grid items-center gap-8 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="relative z-10">
            <p className="text-[11px] font-bold tracking-[0.22em] text-[#ff3d8b] uppercase">
              SAISON V1 · 셀카 포토카드 · {data.groupMastery.length} GROUPES
            </p>
            <h1 className="mt-2 text-4xl font-black tracking-tight text-white sm:text-5xl">
              Comeback
              <br />
              <span className="bg-gradient-to-r from-[#ff3d8b] via-pink-300 to-violet-300 bg-clip-text text-transparent">
                All-Kill V1
              </span>
            </h1>
            <p className="mt-3 max-w-md text-sm text-zinc-300">
              {data.cards.length} photocards officielles réparties sur{" "}
              {data.families.length} comebacks emblématiques. Raretés calculées
              sur des chiffres publics.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={
                  opening ||
                  (Boolean(data.user) && data.user!.boosterCharges <= 0)
                }
                onClick={() => handleOpenBooster("all-kill")}
                className="inline-flex cursor-pointer items-center gap-2.5 rounded-full bg-[#ff3d8b] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-[#ff3d8b]/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span>
                  {opening
                    ? "Ouverture..."
                    : data.user
                      ? "Ouvrir un booster gratuit"
                      : "Jouer en dev (Minji)"}
                </span>
                {data.user && (
                  <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-black/30 px-1.5 font-mono text-xs">
                    {data.user.boosterCharges}
                  </span>
                )}
              </button>

              <Link
                href="/collection"
                className="rounded-full border border-white/15 bg-white/[0.04] px-5 py-3 text-sm font-semibold text-zinc-100 transition hover:bg-white/10"
              >
                Explorer le catalogue
              </Link>
            </div>
          </div>

          {/* Right: 3 Fanned Real HD Photocards */}
          <div className="relative mx-auto flex h-56 w-full max-w-sm items-center justify-center sm:h-64">
            {heroSpotlightCards.map((card, idx) => {
              const transforms = [
                "-translate-x-24 -rotate-9 scale-90 z-10",
                "translate-x-0 rotate-0 scale-100 z-20",
                "translate-x-24 rotate-9 scale-90 z-10",
              ];
              return (
                <div
                  key={card.id}
                  className={`absolute w-32 transition duration-300 hover:z-30 hover:scale-105 sm:w-36 ${transforms[idx]}`}
                >
                  <Photocard
                    card={card}
                    size="full"
                    onSelect={setSelectedCard}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Compact Status Strip (Kyara-inspired scannable HUD) */}
      <section className="mt-4 flex flex-wrap items-center gap-2.5">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#ff3d8b]/35 bg-[#151220] px-3.5 py-2 text-xs">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#ff3d8b]/20 text-[10px] font-bold text-[#ff3d8b]">
            팩
          </span>
          <strong className="font-mono text-white">
            {data.user
              ? `${data.user.boosterCharges}/${data.user.maxBoosterCharges}`
              : "5/5"}
          </strong>
          <span className="text-zinc-400">boosters gratuits</span>
          {countdown && (
            <span className="font-mono text-[11px] text-pink-300">
              · +1 dans {countdown}
            </span>
          )}
        </div>

        <Link
          href="/collection"
          className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#151220] px-3.5 py-2 text-xs transition hover:border-white/20"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-500/20 text-[10px] font-bold text-violet-300">
            집
          </span>
          <strong className="font-mono text-white">
            {data.stats.ownedStandardUnique}/{data.stats.totalStandardCards}
          </strong>
          <span className="text-zinc-400">
            cartes ({data.stats.completionPercent} %)
          </span>
        </Link>

        <Link
          href="/progression"
          className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#151220] px-3.5 py-2 text-xs transition hover:border-white/20"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-400/20 text-[10px] font-bold text-amber-300">
            ★
          </span>
          <strong className="text-white">
            Renaissance {data.user?.renaissanceLevel ?? 0}
          </strong>
          <span className="text-zinc-400">
            · Éveil ×{data.user?.eveilMultiplier ?? 1}
          </span>
        </Link>

        <Link
          href="/marche"
          className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#151220] px-3.5 py-2 text-xs transition hover:border-white/20"
        >
          <Heart className="h-3.5 w-3.5 text-[#ff3d8b]" />
          <strong className="font-mono text-white">{totalWishlisted}</strong>
          <span className="text-zinc-400">envies en wishlist</span>
        </Link>

        {isDevAuthEnabled && data.user && data.user.boosterCharges < 5 && (
          <button
            type="button"
            onClick={handleDevRefill}
            className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
          >
            <RefreshCw className="h-3 w-3" />
            Recharger 5/5 (dev)
          </button>
        )}
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      {/* 3. Live Pull Reveal Stage (appears right after opening a booster!) */}
      {lastPulls && (
        <section className="mt-6 rounded-2xl border border-[#ff3d8b]/35 bg-gradient-to-b from-[#1a1226] to-[#12101a] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold tracking-widest text-[#ff3d8b] uppercase">
                TIRAGE RÉVÉLÉ · {lastPulls.packName}
              </p>
              <h2 className="mt-0.5 text-xl font-black text-white">
                Tes 3 nouvelles photocards
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {data.user && data.user.boosterCharges > 0 && (
                <button
                  type="button"
                  disabled={opening}
                  onClick={() => handleOpenBooster(selectedPack.id)}
                  className="cursor-pointer rounded-full bg-[#ff3d8b] px-4 py-2 text-xs font-bold text-white shadow transition hover:brightness-110 disabled:opacity-45"
                >
                  Ouvrir encore ({data.user.boosterCharges})
                </button>
              )}
              <button
                type="button"
                onClick={() => setLastPulls(null)}
                className="cursor-pointer rounded-full border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-white/10"
              >
                Fermer
              </button>
            </div>
          </div>

          <div className="mx-auto mt-6 grid max-w-3xl grid-cols-1 gap-5 sm:grid-cols-3">
            {lastPulls.pulls.map((pull, idx) => {
              const fullCard =
                data.cards.find((c) => c.id === pull.card.id) ?? {
                  ...pull.card,
                  idolId: 0,
                  groupId: 0,
                  comebackId: null,
                  quantity: pull.newQuantity,
                  wishlisted: false,
                };
              return (
                <div
                  key={`${pull.card.id}-${idx}`}
                  className="card-reveal-enter"
                  style={{ animationDelay: `${idx * 110}ms` }}
                >
                  <Photocard
                    card={fullCard}
                    totalCatalogCount={data.cards.length}
                    isNew={pull.isNew}
                    size="full"
                    onSelect={setSelectedCard}
                    onToggleWishlist={handleToggleWishlist}
                    canWishlist={Boolean(data.user)}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. "Choisis ton booster" 2-Column Showcase */}
      <section className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold tracking-[0.2em] text-pink-300/80 uppercase">
              BOOSTERS · 포토카드 팩
            </p>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">
              Choisis ton booster
            </h2>
          </div>
          <span className="rounded-full border border-[#ff3d8b]/40 bg-[#ff3d8b]/15 px-3.5 py-1 text-xs font-bold text-pink-200">
            6 packs gratuits · 0 €
          </span>
        </div>

        <div className="mt-6 grid items-start gap-8 lg:grid-cols-[1fr_350px]">
          {/* Left: 6 Physical Sealed Foil K-pop Booster Packs */}
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
            {BOOSTER_PACKS.map((pack) => {
              const isSelected = pack.id === selectedPack.id;
              const count = filterCardsForPack(data.cards, pack).length;
              return (
                <div key={pack.id} className="flex flex-col items-center">
                  <button
                    type="button"
                    onClick={() => setSelectedPackId(pack.id)}
                    className={`selka-foil-pack flex cursor-pointer flex-col items-center justify-between px-4 py-6 text-center ${pack.foilClass} ${
                      isSelected
                        ? "ring-2 ring-white ring-offset-2 ring-offset-[#0b0a10]"
                        : "opacity-88 hover:opacity-100"
                    }`}
                  >
                    <span className="text-[10px] font-black tracking-[0.22em] text-white/80 uppercase">
                      ✦ SELKA
                    </span>

                    <div className="flex flex-col items-center">
                      <span
                        className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-white/30 bg-black/45 text-xl font-black tracking-tight text-white shadow-inner backdrop-blur-xs"
                        style={{
                          boxShadow: `0 0 28px -6px ${pack.accentHex}`,
                        }}
                      >
                        {pack.hangul}
                      </span>
                      <p className="mt-3.5 text-base font-black tracking-tight text-white">
                        {pack.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-white/70">
                        {pack.tagline}
                      </p>
                    </div>

                    <span className="rounded-full bg-black/45 px-3 py-1 text-[10px] font-bold text-white/90 ring-1 ring-white/15">
                      {CARDS_PER_BOOSTER} cartes · {count} pool
                    </span>
                  </button>

                  <span
                    className={`mt-2.5 text-xs font-semibold ${
                      isSelected ? "text-[#ff3d8b]" : "text-zinc-400"
                    }`}
                  >
                    {isSelected ? "Sélectionné · Gratuit" : "Gratuit"}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Right: Sticky Pack Inspector Panel (Kyara-style clarity!) */}
          <aside className="sticky top-22 rounded-2xl border border-white/10 bg-[#13111c] p-5 shadow-2xl">
            <div className="flex items-center gap-3.5">
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/25 bg-black/50 text-sm font-black text-white"
                style={{
                  boxShadow: `0 0 20px -4px ${selectedPack.accentHex}`,
                }}
              >
                {selectedPack.hangul}
              </span>
              <div className="min-w-0">
                <h3 className="text-lg font-black text-white">
                  {selectedPack.name}
                </h3>
                <p className="text-xs text-zinc-400">{selectedPack.tagline}</p>
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-zinc-300">
              {selectedPack.description}
            </p>

            {/* 2x2 Compact Specs */}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                <p className="font-mono text-base font-black text-white">
                  {CARDS_PER_BOOSTER}
                </p>
                <p className="text-[11px] text-zinc-400">cartes par booster</p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                <p className="font-mono text-base font-black text-sky-300">
                  {packCards.length}
                </p>
                <p className="text-[11px] text-zinc-400">photocards éligibles</p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                <p className="font-mono text-base font-black text-[#ff3d8b]">
                  ×{data.user?.eveilMultiplier ?? 1}
                </p>
                <p className="text-[11px] text-zinc-400">bonus drop Éveil</p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                <p className="font-mono text-base font-black text-amber-300">
                  {data.user
                    ? `${data.user.boosterCharges}/${data.user.maxBoosterCharges}`
                    : "5/5"}
                </p>
                <p className="text-[11px] text-zinc-400">charges dispo</p>
              </div>
            </div>

            <Link
              href="/collection"
              className="mt-3.5 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] py-2.5 text-xs font-semibold text-white transition hover:bg-white/10"
            >
              <Layers className="h-3.5 w-3.5 text-pink-300" />
              Voir les {packCards.length} photocards
            </Link>

            {/* Wishlist Callout inside selected pack */}
            <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-[#ff3d8b]/30 bg-[#ff3d8b]/10 px-3.5 py-2.5 text-xs text-pink-100">
              <Heart className="h-4 w-4 shrink-0 fill-[#ff3d8b] text-[#ff3d8b]" />
              <span>
                <strong>{wishlistInPack}</strong> de tes envies dans ce booster
              </span>
            </div>

            {/* Drop Chances per Booster */}
            <div className="mt-5 space-y-2.5">
              <p className="text-[10px] font-bold tracking-[0.18em] text-zinc-400 uppercase">
                CHANCE PAR BOOSTER ({CARDS_PER_BOOSTER} CARTES)
              </p>
              {packChances.map(({ rarity, chancePerBoosterPct }) => {
                const meta = RARITY_META[rarity as Rarity];
                const barColors: Record<string, string> = {
                  rare: "bg-sky-400",
                  epic: "bg-violet-400",
                  legendary: "bg-amber-400",
                  mythic: "bg-[#ff3d8b]",
                  eveil: "bg-gradient-to-r from-amber-300 via-pink-400 to-cyan-300",
                };
                return (
                  <div
                    key={rarity}
                    className="grid grid-cols-[88px_1fr_48px] items-center gap-2 text-xs"
                  >
                    <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                      <span
                        className={`h-2 w-2 rounded-full ${barColors[rarity] || "bg-zinc-400"}`}
                      />
                      {meta.label}
                    </span>
                    <div className="h-1.5 w-full rounded-full bg-white/10 overflow-clip">
                      <div
                        className={`h-full rounded-full ${barColors[rarity] || "bg-zinc-400"}`}
                        style={{
                          width: `${Math.max(3, Math.min(100, chancePerBoosterPct))}%`,
                        }}
                      />
                    </div>
                    <span className="text-right font-mono text-[11px] text-zinc-300">
                      {chancePerBoosterPct.toFixed(1)} %
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Primary Open CTA */}
            <button
              type="button"
              disabled={
                opening ||
                (Boolean(data.user) && data.user!.boosterCharges <= 0)
              }
              onClick={() => handleOpenBooster(selectedPack.id)}
              className="mt-5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#ff3d8b] py-3 text-sm font-black text-white shadow-lg shadow-[#ff3d8b]/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {opening ? (
                "Ouverture..."
              ) : data.user ? (
                <>
                  <Zap className="h-4 w-4 fill-current" />
                  Ouvrir · Gratuit · {data.user.boosterCharges} restant
                  {data.user.boosterCharges > 1 ? "s" : ""}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Se connecter pour ouvrir
                </>
              )}
            </button>

            <p className="mt-2.5 text-center font-mono text-[11px] text-zinc-400">
              {countdown
                ? `Prochain gratuit dans ${countdown}`
                : "Jauge pleine — prêt à tirer !"}
            </p>
          </aside>
        </div>
      </section>

      <CardDetailDialog
        card={selectedCard}
        onClose={() => setSelectedCard(null)}
        onToggleWishlist={handleToggleWishlist}
        canWishlist={Boolean(data.user)}
      />
    </main>
  );
}
