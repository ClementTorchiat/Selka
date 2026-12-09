"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Award,
  BookOpen,
  CheckCircle2,
  Grid2x2,
  Heart,
  Layers,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import type { Rarity } from "@/db/schema";
import { authClient } from "@/lib/auth-client";
import type { BinderDataDTO } from "@/lib/binder-config";
import type { PlayerDashboardData } from "@/lib/catalog";
import {
  getEveilMultiplier,
  RARITY_META,
  RARITY_ORDER,
  type CatalogCardDTO,
} from "@/lib/game";
import { BinderEditor } from "./BinderEditor";
import { CardDetailDialog } from "./CardDetailDialog";
import { Photocard } from "./Photocard";
import { RenaissanceDialog } from "./RenaissanceDialog";
import { TradesPanel } from "./TradesPanel";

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

interface SelkaWorkspaceProps {
  initialData: PlayerDashboardData;
  initialBinder: BinderDataDTO | null;
  isAdmin: boolean;
  isDiscordConfigured: boolean;
  isDevAuthEnabled: boolean;
}

type TabKey = "boosters" | "collection" | "binder" | "trades" | "families";
type OwnershipFilter = "all" | "owned" | "missing" | "wishlist";

function formatCountdown(isoTarget: string | null, nowMs: number): string | null {
  if (!isoTarget) return null;
  const diff = Math.max(0, new Date(isoTarget).getTime() - nowMs);
  if (diff <= 0) return "Prêt";
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

export function SelkaWorkspace({
  initialData,
  initialBinder,
  isAdmin,
  isDiscordConfigured,
  isDevAuthEnabled,
}: SelkaWorkspaceProps) {
  const [data, setData] = useState<PlayerDashboardData>(initialData);
  const [binder, setBinder] = useState<BinderDataDTO | null>(initialBinder);
  const [activeTab, setActiveTab] = useState<TabKey>("boosters");
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [rarityFilter, setRarityFilter] = useState<Rarity | "all">("all");
  const [selectedCard, setSelectedCard] = useState<CatalogCardDTO | null>(null);

  const [opening, setOpening] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [lastPulls, setLastPulls] = useState<PullResult[] | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [renaissanceOpen, setRenaissanceOpen] = useState(false);
  const [renaissanceDevBypass, setRenaissanceDevBypass] = useState(false);
  const [renaissanceSubmitting, setRenaissanceSubmitting] = useState(false);
  const [renaissanceSuccess, setRenaissanceSuccess] = useState<string | null>(
    null
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const refreshData = async () => {
    const res = await fetch("/api/collection", { cache: "no-store" });
    if (res.ok) {
      const next = (await res.json()) as PlayerDashboardData;
      setData(next);
      if (next.user) {
        const bRes = await fetch("/api/binder", { cache: "no-store" });
        if (bRes.ok) {
          const bJson = (await bRes.json()) as { binder: BinderDataDTO | null };
          setBinder(bJson.binder);
        }
      } else {
        setBinder(null);
      }
    }
  };

  const handleDiscordLogin = async () => {
    setErrorMsg(null);
    setAuthLoading(true);
    try {
      await authClient.signIn.social({
        provider: "discord",
        callbackURL: "/",
      });
    } catch {
      setErrorMsg("Erreur lors de la redirection Discord OAuth2.");
      setAuthLoading(false);
    }
  };

  const handleDevLogin = async (profile: "minji" | "hanni") => {
    setErrorMsg(null);
    setAuthLoading(true);
    try {
      const res = await fetch("/api/auth/dev-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(err.error || "Connexion dev impossible.");
      } else {
        setLastPulls(null);
        await refreshData();
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthLoading(true);
    try {
      await authClient.signOut();
      setLastPulls(null);
      await refreshData();
    } finally {
      setAuthLoading(false);
    }
  };

  const handleOpenBooster = async () => {
    setErrorMsg(null);
    setOpening(true);
    try {
      const res = await fetch("/api/boosters/open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = (await res.json()) as {
        pulls?: PullResult[];
        error?: string;
      };
      if (!res.ok || !payload.pulls) {
        setErrorMsg(payload.error || "Impossible d'ouvrir le booster.");
      } else {
        setLastPulls(payload.pulls);
        await refreshData();
      }
    } finally {
      setOpening(false);
    }
  };

  const handleDevRefill = async () => {
    setErrorMsg(null);
    const res = await fetch("/api/boosters/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ devRefill: true }),
    });
    if (res.ok) {
      await refreshData();
    }
  };

  const handleConfirmRenaissance = async () => {
    setErrorMsg(null);
    setRenaissanceSubmitting(true);
    try {
      const res = await fetch("/api/renaissance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ devForce: renaissanceDevBypass }),
      });
      const payload = (await res.json()) as {
        error?: string;
        renaissanceLevel?: number;
        eveilMultiplier?: number;
        preservedEveilUnique?: number;
      };
      if (!res.ok) {
        setErrorMsg(payload.error || "Renaissance impossible.");
      } else {
        setRenaissanceOpen(false);
        setLastPulls(null);
        setRenaissanceSuccess(
          `Renaissance niveau ${payload.renaissanceLevel} débloquée ! Multiplicateur Éveil ×${payload.eveilMultiplier} (${payload.preservedEveilUnique ?? 0} carte(s) Éveil conservée(s)) + 5 boosters offerts.`
        );
        await refreshData();
      }
    } finally {
      setRenaissanceSubmitting(false);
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

  const uniqueGroups = useMemo(() => {
    const map = new Map<string, { id: number; slug: string; name: string }>();
    for (const c of data.cards) {
      if (!map.has(c.groupSlug)) {
        map.set(c.groupSlug, {
          id: c.groupId,
          slug: c.groupSlug,
          name: c.groupName,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }, [data.cards]);

  const ownedCards = useMemo(
    () => data.cards.filter((c) => c.quantity > 0),
    [data.cards]
  );

  const filteredCards = useMemo(() => {
    return data.cards.filter((c) => {
      if (ownershipFilter === "owned" && c.quantity <= 0) return false;
      if (ownershipFilter === "missing" && c.quantity > 0) return false;
      if (ownershipFilter === "wishlist" && !c.wishlisted) return false;
      if (groupFilter !== "all" && c.groupSlug !== groupFilter) return false;
      if (rarityFilter !== "all" && c.rarity !== rarityFilter) return false;
      return true;
    });
  }, [data.cards, ownershipFilter, groupFilter, rarityFilter]);

  const countdown = formatCountdown(data.user?.nextChargeAt ?? null, nowMs);

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-4 pb-16 pt-5 sm:px-6">
      {/* Top Navigation Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-pink-500 via-fuchsia-500 to-violet-500 font-black text-white shadow-lg shadow-pink-500/25">
            S
          </div>
          <div>
            <p className="text-lg font-black tracking-tight text-white">
              SELKA
            </p>
            <p className="text-[11px] text-zinc-400">
              K-pop Photocard TCG · Prototype V1
            </p>
          </div>
        </div>

        {/* Auth & Player Status */}
        <div className="flex flex-wrap items-center gap-2.5">
          {data.user ? (
            <>
              <div className="flex items-center gap-2 rounded-full bg-white/5 px-3 py-1.5 text-xs ring-1 ring-white/10">
                <Zap className="h-3.5 w-3.5 text-amber-300" />
                <span className="font-semibold text-white">
                  {data.user.boosterCharges}/{data.user.maxBoosterCharges}
                </span>
                {countdown && (
                  <span className="font-mono text-[11px] text-zinc-400">
                    ({countdown})
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 rounded-full bg-white/5 px-3 py-1.5 text-xs ring-1 ring-white/10">
                <Sparkles className="h-3.5 w-3.5 text-pink-300" />
                <span className="text-zinc-300">
                  Renaissance {data.user.renaissanceLevel}
                </span>
                <span className="text-pink-300 font-semibold">
                  Éveil ×{data.user.eveilMultiplier}
                </span>
              </div>

              {(isAdmin || isDevAuthEnabled) && (
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1.5 text-xs font-semibold text-amber-200 ring-1 ring-amber-400/35 transition hover:bg-amber-400/25"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Admin
                </Link>
              )}

              <div className="flex items-center gap-2 rounded-full bg-pink-500/15 px-3 py-1.5 text-xs font-medium text-pink-100 ring-1 ring-pink-400/30">
                <span>{data.user.name}</span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={authLoading}
                  aria-label="Se déconnecter"
                  className="cursor-pointer text-pink-200/80 transition hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {isDiscordConfigured ? (
                <button
                  type="button"
                  onClick={handleDiscordLogin}
                  disabled={authLoading}
                  className="cursor-pointer rounded-full bg-[#5865F2] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#4752C4]"
                >
                  Connexion Discord
                </button>
              ) : (
                <span className="rounded-full bg-white/5 px-3 py-1.5 text-[11px] text-zinc-400 ring-1 ring-white/10">
                  Discord OAuth prêt (.env)
                </span>
              )}

              {isDevAuthEnabled && (
                <>
                  <button
                    type="button"
                    onClick={() => handleDevLogin("minji")}
                    disabled={authLoading}
                    className="cursor-pointer rounded-full bg-gradient-to-r from-pink-500 to-violet-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow transition hover:brightness-110"
                  >
                    Jouer en dev (Minji)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDevLogin("hanni")}
                    disabled={authLoading}
                    className="cursor-pointer rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-zinc-100 ring-1 ring-white/15 transition hover:bg-white/15"
                  >
                    Compte 2 (Hanni)
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Stats Strip */}
      <section className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile
          label="Catalogue standard"
          value={`${data.stats.ownedStandardUnique} / ${data.stats.totalStandardCards}`}
          sub={`${data.stats.completionPercent}% complété`}
        />
        <StatTile
          label="Cartes Éveil"
          value={`${data.stats.ownedEveilUnique} / ${data.stats.totalEveilCards}`}
          sub="Conservées à la Renaissance"
        />
        <StatTile
          label="Familles (Eras)"
          value={`${data.stats.completedFamilies} / ${data.stats.totalFamilies}`}
          sub="Comebacks complets"
        />
        <StatTile
          label="Objectif Renaissance"
          value={`${data.stats.completionPercent}% / ${data.stats.renaissanceThresholdPercent}%`}
          sub={`${data.stats.totalOwnedCopies} photocards au total`}
        />
      </section>

      {/* Main Navigation Tabs */}
      <nav
        aria-label="Sections du jeu"
        className="mt-6 flex flex-wrap items-center gap-2 border-b border-white/10 pb-3"
      >
        <TabButton
          active={activeTab === "boosters"}
          onClick={() => setActiveTab("boosters")}
          icon={<Sparkles className="h-4 w-4" />}
          label="Boosters gratuits"
        />
        <TabButton
          active={activeTab === "collection"}
          onClick={() => setActiveTab("collection")}
          icon={<Grid2x2 className="h-4 w-4" />}
          label={`Collection (${data.cards.length})`}
        />
        <TabButton
          active={activeTab === "binder"}
          onClick={() => setActiveTab("binder")}
          icon={<BookOpen className="h-4 w-4" />}
          label={`Mon Binder 3×3${binder ? ` (${binder.slots.length})` : ""}`}
        />
        <TabButton
          active={activeTab === "trades"}
          onClick={() => setActiveTab("trades")}
          icon={<ArrowLeftRight className="h-4 w-4" />}
          label="Échanges & Wishlist"
        />
        <TabButton
          active={activeTab === "families"}
          onClick={() => setActiveTab("families")}
          icon={<Award className="h-4 w-4" />}
          label="Familles & Maîtrise"
        />
      </nav>

      {errorMsg && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      {/* TAB 1: BOOSTERS */}
      {activeTab === "boosters" && (
        <main className="mt-6 grid gap-8 lg:grid-cols-[300px_1fr]">
          {/* Left: Booster Pack CTA */}
          <div className="flex flex-col items-center rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
            <button
              type="button"
              onClick={
                data.user ? handleOpenBooster : () => handleDevLogin("minji")
              }
              disabled={
                opening ||
                authLoading ||
                (Boolean(data.user) && data.user!.boosterCharges <= 0)
              }
              className="booster-pack flex cursor-pointer flex-col items-center justify-between p-5 text-left disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div className="flex w-full items-center justify-between text-[10px] font-bold tracking-widest text-pink-200 uppercase">
                <span>SELKA V1</span>
                <span>3 CARTES</span>
              </div>

              <div className="my-auto text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20 backdrop-blur-sm">
                  <Layers className="h-8 w-8 text-pink-300" />
                </div>
                <p className="mt-4 text-lg font-black tracking-tight text-white">
                  Booster K-pop
                </p>
                <p className="mt-1 text-xs text-pink-100/75">
                  Raretés factuelles · Éveil inclus
                </p>
              </div>

              <div className="w-full rounded-full bg-white/15 py-1.5 text-center text-xs font-semibold text-white backdrop-blur-xs">
                {opening
                  ? "Ouverture..."
                  : data.user
                    ? "Ouvrir maintenant"
                    : "Se connecter pour ouvrir"}
              </div>
            </button>

            <div className="mt-5 w-full space-y-2">
              {data.user ? (
                <>
                  <p className="text-sm font-medium text-white">
                    Charges : {data.user.boosterCharges} /{" "}
                    {data.user.maxBoosterCharges}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {countdown
                      ? `Prochaine charge gratuite dans ${countdown}`
                      : "Jauge pleine — prête à tirer !"}
                  </p>
                  {isDevAuthEnabled && data.user.boosterCharges < 5 && (
                    <button
                      type="button"
                      onClick={handleDevRefill}
                      className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 text-xs text-zinc-300 ring-1 ring-white/15 transition hover:bg-white/10 hover:text-white"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Recharger 5/5 (mode dev)
                    </button>
                  )}
                </>
              ) : (
                <p className="text-xs text-zinc-400">
                  Connecte-toi en un clic (mode dev ou Discord) pour ouvrir tes
                  5 boosters de démarrage.
                </p>
              )}
            </div>
          </div>

          {/* Right: Pull Reveal Stage */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-white">
                  {lastPulls
                    ? "Résultat du tirage"
                    : "Prêt pour ton prochain tirage"}
                </h2>
                <p className="text-xs text-zinc-400">
                  Clique sur n&apos;importe quelle photocard pour inspecter son{" "}
                  <code className="text-pink-300">score_snapshot</code> public.
                </p>
              </div>
              {lastPulls && data.user && data.user.boosterCharges > 0 && (
                <button
                  type="button"
                  onClick={handleOpenBooster}
                  disabled={opening}
                  className="cursor-pointer rounded-full bg-gradient-to-r from-pink-500 to-violet-500 px-4 py-2 text-xs font-semibold text-white shadow transition hover:brightness-110 disabled:opacity-50"
                >
                  Ouvrir un autre booster
                </button>
              )}
            </div>

            {lastPulls ? (
              <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-3">
                {lastPulls.map((pull, idx) => {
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
            ) : (
              <div className="mt-8 flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 px-6 py-16 text-center">
                <Sparkles className="h-8 w-8 text-pink-400/70" />
                <p className="mt-3 text-sm font-medium text-zinc-200">
                  Aucun tirage affiché pour l&apos;instant
                </p>
                <p className="mt-1 max-w-md text-xs text-zinc-400">
                  Chaque booster contient 3 photocards tirées parmi les 8
                  groupes du prototype (40 cartes standards + 3 cartes Éveil).
                </p>
              </div>
            )}
          </div>
        </main>
      )}

      {/* TAB 2: COLLECTION & CATALOG */}
      {activeTab === "collection" && (
        <main className="mt-6 space-y-5">
          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
            {/* Ownership Filter */}
            <div className="pill-row">
              {(
                [
                  ["all", "Tout le catalogue"],
                  ["owned", "Possédées"],
                  ["missing", "Manquantes"],
                  ["wishlist", "Ma Wishlist"],
                ] as const
              ).map(([key, label]) => (
                <FilterPill
                  key={key}
                  active={ownershipFilter === key}
                  onClick={() => setOwnershipFilter(key)}
                >
                  {key === "wishlist" && <Heart className="h-3 w-3" />}
                  {label}
                </FilterPill>
              ))}
            </div>

            {/* Rarity Filter */}
            <div className="pill-row">
              <FilterPill
                active={rarityFilter === "all"}
                onClick={() => setRarityFilter("all")}
              >
                Toutes raretés
              </FilterPill>
              {RARITY_ORDER.map((r) => (
                <FilterPill
                  key={r}
                  active={rarityFilter === r}
                  onClick={() => setRarityFilter(r)}
                >
                  {RARITY_META[r].label}
                </FilterPill>
              ))}
            </div>

            {/* Group Filter */}
            <div className="pill-row">
              <FilterPill
                active={groupFilter === "all"}
                onClick={() => setGroupFilter("all")}
              >
                Tous les groupes
              </FilterPill>
              {uniqueGroups.map((g) => (
                <FilterPill
                  key={g.slug}
                  active={groupFilter === g.slug}
                  onClick={() => setGroupFilter(g.slug)}
                >
                  {g.name}
                </FilterPill>
              ))}
            </div>
          </div>

          <p className="text-xs text-zinc-400">
            {filteredCards.length} carte{filteredCards.length > 1 ? "s" : ""}{" "}
            affichée{filteredCards.length > 1 ? "s" : ""} · clique sur une
            photocard pour voir sa formule de rareté.
          </p>

          {filteredCards.length > 0 ? (
            <div className="card-catalog-grid">
              {filteredCards.map((card) => (
                <Photocard
                  key={card.id}
                  card={card}
                  locked={card.quantity === 0}
                  onSelect={setSelectedCard}
                  onToggleWishlist={handleToggleWishlist}
                  canWishlist={Boolean(data.user)}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-white/15 p-12 text-center text-sm text-zinc-400">
              Aucune carte ne correspond à ces filtres.
            </div>
          )}
        </main>
      )}

      {/* TAB 3: MON BINDER 3x3 */}
      {activeTab === "binder" && (
        <BinderEditor
          binder={binder}
          ownedCards={ownedCards}
          groups={uniqueGroups}
          onBinderChange={setBinder}
          onLoginPrompt={
            isDevAuthEnabled ? () => handleDevLogin("minji") : undefined
          }
        />
      )}

      {/* TAB 4: ÉCHANGES & WISHLIST */}
      {activeTab === "trades" && (
        <TradesPanel
          isLoggedIn={Boolean(data.user)}
          myOwnedCards={ownedCards}
          onTradeExecuted={refreshData}
          onLoginPrompt={
            isDevAuthEnabled ? () => handleDevLogin("minji") : undefined
          }
        />
      )}

      {/* TAB 5: FAMILLES (ERAS), MAÎTRISE & RENAISSANCE */}
      {activeTab === "families" && (
        <main className="mt-6 space-y-6">
          {/* Prestige Renaissance Banner (GDD 3.4) */}
          {data.user && (
            <section className="rounded-2xl border border-amber-400/35 bg-gradient-to-r from-amber-500/10 via-pink-500/10 to-violet-500/10 p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="max-w-xl">
                  <p className="text-xs font-semibold tracking-widest text-amber-300 uppercase">
                    Endgame · Renaissance (Encore / Rebirth)
                  </p>
                  <h2 className="mt-1 text-lg font-bold text-white">
                    Niveau actuel : {data.user.renaissanceLevel} · Drop Éveil ×
                    {data.user.eveilMultiplier}
                  </h2>
                  <p className="mt-1 text-xs text-zinc-300">
                    Atteins {data.stats.renaissanceThresholdPercent} % du
                    catalogue standard ({data.stats.completionPercent} %
                    actuellement) pour réinitialiser tes cartes standards,
                    conserver toutes tes cartes <strong>Éveil</strong> et passer
                    à{" "}
                    <strong className="text-pink-200">
                      ×{getEveilMultiplier(data.user.renaissanceLevel + 1)}
                    </strong>
                    .
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      data.stats.completionPercent <
                      data.stats.renaissanceThresholdPercent
                    }
                    onClick={() => {
                      setRenaissanceDevBypass(false);
                      setRenaissanceOpen(true);
                    }}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-gradient-to-r from-amber-400 via-pink-500 to-fuchsia-500 px-4 py-2 text-xs font-bold text-white shadow transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Déclencher Renaissance
                  </button>

                  {isDevAuthEnabled &&
                    data.stats.completionPercent <
                      data.stats.renaissanceThresholdPercent && (
                      <button
                        type="button"
                        onClick={() => {
                          setRenaissanceDevBypass(true);
                          setRenaissanceOpen(true);
                        }}
                        className="cursor-pointer rounded-full bg-white/10 px-3 py-2 text-[11px] font-medium text-amber-200 ring-1 ring-amber-400/35 hover:bg-white/15"
                      >
                        Tester (dev)
                      </button>
                    )}
                </div>
              </div>

              <div className="mt-3 h-2 w-full rounded-full bg-white/10 overflow-clip">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-pink-500 transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (data.stats.completionPercent /
                          data.stats.renaissanceThresholdPercent) *
                          100
                      )
                    )}%`,
                  }}
                />
              </div>

              {renaissanceSuccess && (
                <p
                  role="status"
                  className="mt-3 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200 ring-1 ring-emerald-400/35"
                >
                  {renaissanceSuccess}
                </p>
              )}
            </section>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
          {/* Level 1: Familles = Comebacks */}
          <section className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
            <h2 className="text-base font-bold text-white">
              Niveau 1 · Familles (Comebacks / Eras)
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Objectif court terme : réunis tous les membres actifs d&apos;un
              comeback pour débloquer son badge.
            </p>
            <div className="mt-4 space-y-3">
              {data.families.map((fam) => {
                const pct =
                  fam.totalCount > 0
                    ? Math.round((fam.ownedCount / fam.totalCount) * 100)
                    : 0;
                return (
                  <div
                    key={fam.comebackId}
                    className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                          {fam.groupName}
                        </p>
                        <p className="text-sm font-bold text-white">
                          {fam.comebackTitle}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {fam.completed && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/40">
                            <CheckCircle2 className="h-3 w-3" />
                            Complète
                          </span>
                        )}
                        <span className="font-mono text-xs font-semibold text-zinc-200">
                          {fam.ownedCount}/{fam.totalCount}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2.5 h-2 w-full rounded-full bg-white/10 overflow-clip">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: fam.groupAccent,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Level 2: Maîtrise de Groupe */}
          <section className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
            <h2 className="text-base font-bold text-white">
              Niveau 2 · Maîtrise de Groupe
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Objectif long terme pour les <em>ult stans</em> : paliers à 25 %,
              50 %, 75 % et 100 % du catalogue du groupe.
            </p>
            <div className="mt-4 space-y-3">
              {data.groupMastery.map((gm) => (
                <div
                  key={gm.groupId}
                  className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-white">
                      {gm.groupName}
                    </p>
                    <span className="font-mono text-xs text-zinc-200">
                      {gm.percent}% ({gm.ownedCount}/{gm.totalCount})
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-center gap-1.5">
                    {([25, 50, 75, 100] as const).map((tier) => {
                      const reached = gm.milestone >= tier;
                      return (
                        <span
                          key={tier}
                          className={`flex-1 rounded-md py-1 text-center font-mono text-[11px] font-semibold ${
                            reached
                              ? "bg-pink-500/25 text-pink-200 ring-1 ring-pink-400/50"
                              : "bg-white/5 text-zinc-500 ring-1 ring-white/5"
                          }`}
                        >
                          {tier}%
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
          </div>
        </main>
      )}

      {/* Native <dialog> Card Detail & score_snapshot Modal */}
      <CardDetailDialog
        card={selectedCard}
        onClose={() => setSelectedCard(null)}
        onToggleWishlist={handleToggleWishlist}
        canWishlist={Boolean(data.user)}
      />

      {/* Native <dialog> Renaissance Confirmation Modal */}
      {data.user && (
        <RenaissanceDialog
          open={renaissanceOpen}
          currentLevel={data.user.renaissanceLevel}
          ownedStandardUnique={data.stats.ownedStandardUnique}
          ownedEveilUnique={data.stats.ownedEveilUnique}
          isDevBypass={renaissanceDevBypass}
          submitting={renaissanceSubmitting}
          onClose={() => setRenaissanceOpen(false)}
          onConfirm={handleConfirmRenaissance}
        />
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
      <p className="text-[11px] font-medium text-zinc-400">{label}</p>
      <p className="mt-1 text-lg font-bold text-white">{value}</p>
      <p className="text-[11px] text-zinc-400">{sub}</p>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition ${
        active
          ? "bg-white text-zinc-950 shadow"
          : "bg-white/5 text-zinc-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
        active
          ? "bg-pink-500 text-white"
          : "bg-white/5 text-zinc-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}
