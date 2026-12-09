"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  RefreshCw,
  Scissors,
  Sparkles,
  Zap,
} from "lucide-react";
import type { Rarity } from "@/db/schema";
import {
  CARDS_PER_BOOSTER,
  RARITY_META,
  type CatalogCardDTO,
} from "@/lib/game";
import type { BoosterPackMeta } from "@/lib/packs";
import {
  getIconicCategoryMeta,
  resolveCardMedia,
} from "@/lib/iconic-designs";
import { CardDetailDialog } from "./CardDetailDialog";
import { Photocard } from "./Photocard";

interface PullEntry {
  card: CatalogCardDTO;
  isNew: boolean;
  newQuantity: number;
}

interface PackOpeningArenaProps {
  pack: BoosterPackMeta;
  packPoolSize: number;
  totalCatalogCount: number;
  user: {
    id: string;
    name: string;
    renaissanceLevel: number;
    iconicMultiplier: number;
    boosterCharges: number;
    maxBoosterCharges: number;
    nextChargeAt: string | null;
  } | null;
  isDevAuthEnabled: boolean;
  demoWalkoutCards: CatalogCardDTO[];
}

type ArenaPhase = "sealed" | "tearing" | "deck" | "walkout" | "summary";

function isWalkoutRarity(rarity: Rarity): boolean {
  return rarity === "legendary" || rarity === "mythic" || rarity === "iconic";
}

const WALKOUT_SPARKS = [
  { tx: "-220px", ty: "-170px", delay: "0ms" },
  { tx: "-120px", ty: "-235px", delay: "40ms" },
  { tx: "25px", ty: "-245px", delay: "20ms" },
  { tx: "155px", ty: "-205px", delay: "60ms" },
  { tx: "240px", ty: "-120px", delay: "30ms" },
  { tx: "265px", ty: "10px", delay: "75ms" },
  { tx: "225px", ty: "145px", delay: "25ms" },
  { tx: "125px", ty: "220px", delay: "55ms" },
  { tx: "-15px", ty: "235px", delay: "35ms" },
  { tx: "-145px", ty: "210px", delay: "65ms" },
  { tx: "-235px", ty: "130px", delay: "15ms" },
  { tx: "-260px", ty: "-15px", delay: "50ms" },
  { tx: "-180px", ty: "-95px", delay: "85ms" },
  { tx: "190px", ty: "-60px", delay: "90ms" },
] as const;

function getWalkoutPalette(rarity: Rarity) {
  if (rarity === "iconic") {
    return {
      ring: "#67e8f9",
      spark: "#fde047",
      flash:
        "radial-gradient(circle at 50% 45%, rgba(255,255,255,0.95), rgba(253,224,71,0.55) 35%, rgba(255,61,139,0.45) 65%, rgba(103,232,249,0.25) 100%)",
      sunburst:
        "conic-gradient(from 0deg, rgba(253,224,71,0.65), transparent 15%, rgba(255,61,139,0.65) 30%, transparent 45%, rgba(103,232,249,0.7) 65%, transparent 80%, rgba(253,224,71,0.65))",
    };
  }
  if (rarity === "mythic") {
    return {
      ring: "#ff3d8b",
      spark: "#ff6aa9",
      flash:
        "radial-gradient(circle at 50% 45%, rgba(255,255,255,0.95), rgba(255,61,139,0.62) 40%, rgba(251,146,60,0.3) 75%, transparent 100%)",
      sunburst:
        "conic-gradient(from 0deg, rgba(255,61,139,0.75), transparent 18%, rgba(251,146,60,0.55) 36%, transparent 54%, rgba(255,61,139,0.7) 75%, transparent 92%)",
    };
  }
  return {
    ring: "#fbbf24",
    spark: "#fde68a",
    flash:
      "radial-gradient(circle at 50% 45%, rgba(255,255,255,0.92), rgba(251,191,36,0.58) 42%, rgba(245,158,11,0.25) 75%, transparent 100%)",
    sunburst:
      "conic-gradient(from 0deg, rgba(251,191,36,0.75), transparent 18%, rgba(253,224,71,0.55) 36%, transparent 56%, rgba(245,158,11,0.68) 76%, transparent 92%)",
  };
}

function formatCompact(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)} M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)} k`;
  return String(n);
}

function TypewriterText({
  text,
  speedMs = 68,
  delayMs = 0,
  className = "",
  caretClassName = "text-white",
}: {
  text: string;
  speedMs?: number;
  delayMs?: number;
  className?: string;
  caretClassName?: string;
}) {
  const [visibleCount, setVisibleCount] = useState(0);
  const [started, setStarted] = useState(delayMs === 0);

  useEffect(() => {
    setVisibleCount(0);
    setStarted(delayMs === 0);

    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setStarted(true);
      setVisibleCount(text.length);
      return;
    }

    let intervalId: number | undefined;
    const startTimer = window.setTimeout(() => {
      setStarted(true);
      let count = 0;
      intervalId = window.setInterval(() => {
        count += 1;
        setVisibleCount(count);
        if (count >= text.length && intervalId !== undefined) {
          window.clearInterval(intervalId);
        }
      }, speedMs);
    }, delayMs);

    return () => {
      window.clearTimeout(startTimer);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, [text, speedMs, delayMs]);

  const isTyping = started && visibleCount < text.length;

  return (
    <span className={className}>
      {text.slice(0, visibleCount)}
      {isTyping && (
        <span
          aria-hidden="true"
          className={`walkout-caret ${caretClassName}`}
        />
      )}
    </span>
  );
}

export function PackOpeningArena({
  pack,
  packPoolSize,
  totalCatalogCount,
  user: initialUser,
  isDevAuthEnabled,
  demoWalkoutCards,
}: PackOpeningArenaProps) {
  const router = useRouter();
  const [user, setUser] = useState(initialUser);
  const [phase, setPhase] = useState<ArenaPhase>("sealed");
  const [pulls, setPulls] = useState<PullEntry[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [cardRevealed, setCardRevealed] = useState(false);
  const [justWalkedOut, setJustWalkedOut] = useState(false);
  const [revealedSet, setRevealedSet] = useState<Set<number>>(new Set());
  const [walkoutStep, setWalkoutStep] = useState<1 | 2 | 3>(1);
  const [isDemoMode, setIsDemoMode] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [inspectCard, setInspectCard] = useState<CatalogCardDTO | null>(null);

  // Swipe-to-tear gesture tracking on top strip
  const swipeStartX = useRef<number | null>(null);
  const [swipeProgress, setSwipeProgress] = useState(0);
  const walkoutTimers = useRef<number[]>([]);

  const clearWalkoutTimers = useCallback(() => {
    for (const t of walkoutTimers.current) window.clearTimeout(t);
    walkoutTimers.current = [];
  }, []);

  useEffect(() => {
    return () => clearWalkoutTimers();
  }, [clearWalkoutTimers]);

  const currentPull = pulls[cardIndex] ?? null;

  const finishWalkoutToCard = useCallback(
    (idx: number) => {
      clearWalkoutTimers();
      setPhase("deck");
      setCardRevealed(true);
      setJustWalkedOut(true);
      setRevealedSet((prev) => new Set(prev).add(idx));
    },
    [clearWalkoutTimers]
  );

  const triggerWalkoutSequence = useCallback(
    (idx: number) => {
      clearWalkoutTimers();
      setPhase("walkout");
      setWalkoutStep(1);
      // Deliberate, suspenseful left-to-right FIFA-style walkout pacing (~6.6s total)
      const t1 = window.setTimeout(() => setWalkoutStep(2), 2050);
      const t2 = window.setTimeout(() => setWalkoutStep(3), 4300);
      const t3 = window.setTimeout(() => finishWalkoutToCard(idx), 6700);
      walkoutTimers.current = [t1, t2, t3];
    },
    [clearWalkoutTimers, finishWalkoutToCard]
  );

  const handleOpenPack = useCallback(async () => {
    if (busy || phase !== "sealed") return;

    if (!user) {
      if (isDevAuthEnabled) {
        setBusy(true);
        const res = await fetch("/api/auth/dev-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile: "minji" }),
        });
        setBusy(false);
        if (res.ok) {
          router.refresh();
          window.location.reload();
        }
      }
      return;
    }

    if (user.boosterCharges <= 0) {
      setErrorMsg("Plus de charges gratuites disponibles.");
      return;
    }

    setErrorMsg(null);
    setBusy(true);
    setIsDemoMode(false);
    setPhase("tearing");

    try {
      const [apiRes] = await Promise.all([
        fetch("/api/boosters/open", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ packId: pack.id }),
        }),
        new Promise((resolve) => setTimeout(resolve, 760)),
      ]);

      const payload = (await apiRes.json()) as {
        pulls?: Array<{
          card: Omit<
            CatalogCardDTO,
            "idolId" | "groupId" | "comebackId" | "quantity" | "wishlisted"
          >;
          isNew: boolean;
          newQuantity: number;
        }>;
        boosterCharges?: number;
        maxBoosterCharges?: number;
        nextChargeAt?: string | null;
        error?: string;
      };

      if (!apiRes.ok || !payload.pulls || payload.pulls.length === 0) {
        setPhase("sealed");
        setErrorMsg(payload.error || "Impossible d'ouvrir ce booster.");
        return;
      }

      const normalized: PullEntry[] = payload.pulls.map((p) => ({
        card: {
          ...p.card,
          idolId: 0,
          groupId: 0,
          comebackId: null,
          quantity: p.newQuantity,
          wishlisted: false,
        },
        isNew: p.isNew,
        newQuantity: p.newQuantity,
      }));

      setUser((prev) =>
        prev
          ? {
              ...prev,
              boosterCharges: payload.boosterCharges ?? prev.boosterCharges - 1,
              nextChargeAt: payload.nextChargeAt ?? prev.nextChargeAt,
            }
          : prev
      );
      setPulls(normalized);
      setCardIndex(0);
      setCardRevealed(false);
      setJustWalkedOut(false);
      setRevealedSet(new Set());
      setPhase("deck");
      router.refresh();
    } catch {
      setPhase("sealed");
      setErrorMsg("Erreur réseau pendant l'ouverture du booster.");
    } finally {
      setBusy(false);
      setSwipeProgress(0);
    }
  }, [busy, phase, user, isDevAuthEnabled, pack.id, router]);

  // Dev-only zero-cost visual demo so the creator can test the FIFA walkout immediately
  const handleDemoWalkout = () => {
    if (!demoWalkoutCards.length || busy) return;
    setErrorMsg(null);
    setIsDemoMode(true);
    setPhase("tearing");
    window.setTimeout(() => {
      const samplePulls: PullEntry[] = demoWalkoutCards
        .slice(0, 3)
        .map((c) => ({
          card: { ...c, quantity: Math.max(1, c.quantity) },
          isNew: true,
          newQuantity: 1,
        }));
      setPulls(samplePulls);
      setCardIndex(0);
      setCardRevealed(false);
      setJustWalkedOut(false);
      setRevealedSet(new Set());
      setPhase("deck");
    }, 740);
  };

  const handleCardStageClick = useCallback(() => {
    if (phase === "walkout") {
      finishWalkoutToCard(cardIndex);
      return;
    }
    if (phase !== "deck" || !currentPull) return;

    if (!cardRevealed) {
      if (isWalkoutRarity(currentPull.card.rarity)) {
        triggerWalkoutSequence(cardIndex);
      } else {
        setJustWalkedOut(false);
        setCardRevealed(true);
        setRevealedSet((prev) => new Set(prev).add(cardIndex));
      }
      return;
    }

    // Already revealed -> advance to next card face-down or final summary
    if (cardIndex + 1 < pulls.length) {
      setCardRevealed(false);
      setJustWalkedOut(false);
      setCardIndex((i) => i + 1);
    } else {
      setPhase("summary");
    }
  }, [
    phase,
    currentPull,
    cardRevealed,
    cardIndex,
    pulls.length,
    finishWalkoutToCard,
    triggerWalkoutSequence,
  ]);

  const handleRevealAll = () => {
    clearWalkoutTimers();
    setRevealedSet(new Set(pulls.map((_, idx) => idx)));
    setPhase("summary");
  };

  const handleResetToSealed = () => {
    clearWalkoutTimers();
    setPulls([]);
    setCardIndex(0);
    setCardRevealed(false);
    setJustWalkedOut(false);
    setRevealedSet(new Set());
    setIsDemoMode(false);
    setPhase("sealed");
  };

  const handleDevRefill = async () => {
    const res = await fetch("/api/boosters/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ devRefill: true }),
    });
    if (res.ok) {
      const data = (await res.json()) as { boosterCharges: number };
      setUser((prev) =>
        prev
          ? { ...prev, boosterCharges: data.boosterCharges, nextChargeAt: null }
          : prev
      );
      router.refresh();
    }
  };

  const handleToggleWishlist = async (cardId: number) => {
    if (!user || isDemoMode) return;
    const res = await fetch("/api/wishlist/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cardId }),
    });
    if (!res.ok) return;
    const { wishlisted } = (await res.json()) as { wishlisted: boolean };
    setPulls((prev) =>
      prev.map((p) =>
        p.card.id === cardId ? { ...p, card: { ...p.card, wishlisted } } : p
      )
    );
    setInspectCard((prev) =>
      prev && prev.id === cardId ? { ...prev, wishlisted } : prev
    );
  };

  // Keyboard shortcut: Space advances the opening seamlessly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (inspectCard) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (phase === "sealed") {
          void handleOpenPack();
        } else if (phase === "deck" || phase === "walkout") {
          handleCardStageClick();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inspectCard, phase, handleOpenPack, handleCardStageClick]);

  // Dynamic arena glow matching pack or walkout rarity
  const arenaGlow =
    phase === "walkout" && currentPull
      ? currentPull.card.rarity === "iconic"
        ? "rgba(103, 232, 249, 0.34)"
        : currentPull.card.rarity === "mythic"
          ? "rgba(255, 61, 139, 0.38)"
          : "rgba(251, 191, 36, 0.34)"
      : `${pack.accentHex}2e`;

  const chargePct = user
    ? Math.round(
        (user.boosterCharges / Math.max(1, user.maxBoosterCharges)) * 100
      )
    : 0;
  const ringCirc = 2 * Math.PI * 13;
  const ringOffset = ringCirc * (1 - chargePct / 100);

  return (
    <div
      className="opening-arena flex flex-col justify-between"
      style={{ ["--arena-glow" as string]: arenaGlow }}
    >
      {/* Subtle Giant Hangul Background Watermark (Selka K-pop signature) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-6 bottom-6 select-none text-[13rem] leading-none font-black tracking-tighter text-white/[0.025] sm:text-[18rem]"
      >
        {pack.hangul}
      </div>

      {/* Minimalist Full-Screen Top HUD */}
      <header className="relative z-30 flex items-center justify-between gap-4 px-4 py-4 sm:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-zinc-300 transition hover:bg-white/10 hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" />
          Boosters
        </Link>

        <div className="flex items-center gap-2 text-sm font-black text-white">
          <span
            className="rounded-md px-1.5 py-0.5 text-xs font-black"
            style={{
              color: pack.accentHex,
              backgroundColor: `${pack.accentHex}22`,
            }}
          >
            {pack.hangul}
          </span>
          <span>{pack.name}</span>
          {isDemoMode && (
            <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-200 ring-1 ring-amber-400/40">
              APERÇU WALKOUT
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-[#141220]/90 py-1 pr-3 pl-1.5">
          <div className="relative flex h-8 w-8 items-center justify-center">
            <svg className="h-8 w-8 -rotate-90" viewBox="0 0 32 32">
              <circle
                cx="16"
                cy="16"
                r="13"
                fill="none"
                stroke="rgba(255,255,255,0.1)"
                strokeWidth="2.5"
              />
              <circle
                cx="16"
                cy="16"
                r="13"
                fill="none"
                stroke={pack.accentHex}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <span className="absolute font-mono text-[11px] font-bold text-white">
              {user ? user.boosterCharges : 0}
            </span>
          </div>
          <span className="text-xs font-semibold text-zinc-200">
            Iconique ×{user?.iconicMultiplier ?? 1}
          </span>
        </div>
      </header>

      {/* Card Counter Top-Left during Deck / Walkout */}
      {(phase === "deck" || phase === "walkout") && pulls.length > 0 && (
        <div className="pointer-events-none fixed top-20 left-5 z-30 sm:left-10">
          <p className="font-mono text-2xl font-black text-white">
            {cardIndex + 1}
            <span className="text-base font-medium text-zinc-500">
              /{pulls.length}
            </span>
          </p>
        </div>
      )}

      {/* ===================================================================
          CENTER STAGE
          =================================================================== */}
      <main className="relative z-20 flex flex-1 flex-col items-center justify-center px-4 py-6">
        {errorMsg && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        {/* PHASE 1 & 2: SEALED PACK + FOIL TEAR ANIMATION */}
        {(phase === "sealed" || phase === "tearing") && (
          <div className="flex flex-col items-center">
            <div className="pack-tear-wrapper select-none">
              {/* Tear Light Flash */}
              <div
                aria-hidden="true"
                className={`pack-tear-flash ${
                  phase === "tearing" ? "pack-tear-flash-active" : ""
                }`}
              />

              {/* Top Tearable Foil Strip (supports swipe-to-tear!) */}
              <div
                onPointerDown={(e) => {
                  if (phase !== "sealed") return;
                  swipeStartX.current = e.clientX;
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (swipeStartX.current === null || phase !== "sealed")
                    return;
                  const dx = Math.abs(e.clientX - swipeStartX.current);
                  setSwipeProgress(Math.min(100, Math.round((dx / 90) * 100)));
                  if (dx >= 75) {
                    swipeStartX.current = null;
                    void handleOpenPack();
                  }
                }}
                onPointerUp={() => {
                  swipeStartX.current = null;
                  setSwipeProgress(0);
                }}
                className={`pack-tear-top cursor-grab active:cursor-grabbing ${
                  phase === "tearing" ? "pack-tear-top-active" : ""
                }`}
              >
                <div
                  className={`selka-foil-pack h-[590%] w-full ${pack.foilClass}`}
                >
                  <div className="flex items-center justify-center pt-5 text-[11px] font-black tracking-[0.26em] text-white/85 uppercase">
                    ✦ SELKA
                  </div>
                </div>
                {/* Dotted Tear Perforation Line */}
                <div className="absolute inset-x-2 bottom-0.5 flex items-center justify-between border-b border-dashed border-white/45 pb-0.5 text-[9px] text-white/70">
                  <Scissors className="h-3 w-3" />
                  {swipeProgress > 5 && (
                    <span className="font-mono text-[9px] font-bold text-pink-200">
                      {swipeProgress}%
                    </span>
                  )}
                </div>
              </div>

              {/* Main Sealed Foil Body */}
              <div
                onClick={() => phase === "sealed" && void handleOpenPack()}
                className={`pack-tear-body cursor-pointer ${
                  phase === "tearing" ? "pack-tear-body-active" : ""
                }`}
              >
                <div
                  className={`selka-foil-pack flex h-full w-full flex-col items-center justify-between px-6 py-8 text-center ${pack.foilClass}`}
                >
                  <span className="h-4" />
                  <div className="flex flex-col items-center">
                    <span
                      className="flex h-28 w-28 items-center justify-center rounded-full border-2 border-white/35 bg-black/50 text-3xl font-black text-white shadow-inner backdrop-blur-xs"
                      style={{
                        boxShadow: `0 0 36px -6px ${pack.accentHex}`,
                      }}
                    >
                      {pack.hangul}
                    </span>
                    <h1 className="mt-5 text-2xl font-black tracking-tight text-white">
                      {pack.name}
                    </h1>
                    <p className="mt-1 text-xs text-white/75">{pack.tagline}</p>
                  </div>
                  <span className="rounded-full bg-black/50 px-3.5 py-1 text-xs font-bold text-white/90 ring-1 ring-white/20">
                    {CARDS_PER_BOOSTER} cartes · {packPoolSize} pool
                  </span>
                </div>
              </div>
            </div>

            {phase === "sealed" && (
              <div className="mt-7 flex flex-col items-center gap-3 text-center">
                <p className="text-xs text-zinc-400">
                  Glisse le doigt le long du haut pour déchirer · ou appuie sur{" "}
                  <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">
                    Espace
                  </kbd>
                </p>

                <button
                  type="button"
                  disabled={
                    busy || (Boolean(user) && user!.boosterCharges <= 0)
                  }
                  onClick={() => void handleOpenPack()}
                  className="inline-flex cursor-pointer items-center gap-2.5 rounded-full bg-[#ff3d8b] px-8 py-3.5 text-sm font-black text-white shadow-xl shadow-[#ff3d8b]/35 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Zap className="h-4 w-4 fill-current" />
                  {user ? (
                    <>
                      Ouvrir{" "}
                      <span className="font-normal opacity-80">|</span>{" "}
                      Gratuit · {user.boosterCharges} restant
                      {user.boosterCharges > 1 ? "s" : ""}
                    </>
                  ) : (
                    "Se connecter (Minji Dev)"
                  )}
                </button>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  {isDevAuthEnabled && user && user.boosterCharges < 5 && (
                    <button
                      type="button"
                      onClick={handleDevRefill}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-white/10"
                    >
                      <RefreshCw className="h-3 w-3" /> Recharger 5/5 (dev)
                    </button>
                  )}

                  {isDevAuthEnabled && demoWalkoutCards.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDemoWalkout}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-400/10 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/20"
                    >
                      <Sparkles className="h-3 w-3" /> Aperçu Walkout ★ (dev)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* PHASE 3B: SPECIAL FIFA-STYLE WALKOUT REVEAL (Left-to-Right Typewriter) */}
        {phase === "walkout" && currentPull && (
          <button
            type="button"
            onClick={handleCardStageClick}
            aria-label="Passer l'animation de révélation"
            className="relative flex min-h-[430px] w-full max-w-5xl cursor-pointer flex-col items-center justify-center px-2 text-left focus:outline-none"
          >
            {/* Stage Spotlight Radial Beams */}
            <div
              aria-hidden="true"
              className="walkout-beam pointer-events-none absolute h-96 w-96 rounded-full blur-3xl"
              style={{
                background:
                  currentPull.card.rarity === "iconic"
                    ? "conic-gradient(from 0deg, rgba(253,224,71,0.55), rgba(255,61,139,0.55), rgba(103,232,249,0.6), rgba(253,224,71,0.55))"
                    : currentPull.card.rarity === "mythic"
                      ? "radial-gradient(circle, rgba(255,61,139,0.65), rgba(251,146,60,0.35), transparent 70%)"
                      : "radial-gradient(circle, rgba(251,191,36,0.65), rgba(245,158,11,0.25), transparent 70%)",
              }}
            />

            <div className="relative z-10 w-full">
              {/* Top Broadcast Eyebrow + Left-to-Right Laser Bar */}
              <div className="mb-8 flex flex-col items-center gap-3 text-center">
                <p className="font-mono text-xs font-bold tracking-[0.35em] text-white/80 uppercase">
                  ✦ WALKOUT SELKA · RÉVÉLATION ✦
                </p>
                <div className="h-1 w-full max-w-md overflow-clip rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full transition-all duration-[1800ms] ease-out ${
                      currentPull.card.rarity === "iconic"
                        ? "bg-gradient-to-r from-amber-300 via-pink-400 to-cyan-300"
                        : currentPull.card.rarity === "mythic"
                          ? "bg-gradient-to-r from-[#ff3d8b] to-amber-300"
                          : "bg-gradient-to-r from-amber-300 to-yellow-500"
                    }`}
                    style={{
                      width:
                        walkoutStep === 1
                          ? "33%"
                          : walkoutStep === 2
                            ? "67%"
                            : "100%",
                    }}
                  />
                </div>
              </div>

              {/* Left -> Center -> Right Progressive Clue Panels */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-5">
                {/* SLOT 1 (LEFT): RARITY — Cinematic Metallic Stamp + Diagonal Light Sweep */}
                <div className="walkout-step-in walkout-shimmer-sweep flex min-h-[175px] flex-col justify-between rounded-2xl border border-white/20 bg-black/55 p-6 backdrop-blur-md">
                  <p className="font-mono text-[10px] font-bold tracking-[0.26em] text-zinc-400 uppercase">
                    01 · RARETÉ
                  </p>
                  <div>
                    <p
                      key={`w1-${cardIndex}`}
                      className={`walkout-rarity-stamp text-3xl font-black uppercase sm:text-4xl ${
                        currentPull.card.rarity === "iconic"
                          ? "bg-gradient-to-r from-amber-200 via-pink-300 to-cyan-200 bg-clip-text text-transparent"
                          : currentPull.card.rarity === "mythic"
                            ? "bg-gradient-to-r from-[#ff3d8b] via-rose-300 to-amber-300 bg-clip-text text-transparent"
                            : "bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-200 bg-clip-text text-transparent"
                      }`}
                    >
                      {RARITY_META[currentPull.card.rarity].label}
                    </p>
                    <p className="walkout-subtitle-fade mt-2 min-h-[1.25rem] text-xs font-medium text-zinc-300">
                      {currentPull.card.rarity === "iconic"
                        ? getIconicCategoryMeta(currentPull.card.iconicCategory)
                            ?.label || "Édition sur-mesure · Moment culte"
                        : currentPull.card.rarity === "mythic"
                          ? "Top 3 % du catalogue V1"
                          : "Palier d'élite · Top 15 %"}
                    </p>
                  </div>
                </div>

                {/* SLOT 2 (CENTER): GROUP & COMEBACK ERA — K-pop Stage Curtain Wipe */}
                <div
                  className={`flex min-h-[175px] flex-col justify-between rounded-2xl border p-6 backdrop-blur-md transition-colors duration-500 ${
                    walkoutStep >= 2
                      ? "walkout-step-in border-white/20 bg-black/55"
                      : "border-dashed border-white/10 bg-white/[0.02]"
                  }`}
                >
                  <p className="font-mono text-[10px] font-bold tracking-[0.26em] text-zinc-400 uppercase">
                    02 · GROUPE & ERA
                  </p>
                  {walkoutStep >= 2 ? (
                    <div className="space-y-3">
                      <div
                        key={`w2g-${cardIndex}`}
                        className="walkout-curtain-wipe flex items-center gap-2.5"
                      >
                        <span
                          aria-hidden="true"
                          className="h-7 w-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: currentPull.card.groupAccent,
                            boxShadow: `0 0 14px ${currentPull.card.groupAccent}`,
                          }}
                        />
                        <span
                          className="inline-block rounded-full border border-white/25 px-4 py-1 text-sm font-black tracking-[0.18em] text-white uppercase shadow-lg"
                          style={{
                            backgroundColor: `${currentPull.card.groupAccent}45`,
                          }}
                        >
                          {currentPull.card.groupName}
                        </span>
                      </div>
                      <p
                        key={`w2e-${cardIndex}`}
                        className="walkout-curtain-wipe-delayed min-h-[1.75rem] text-lg font-bold text-zinc-100"
                      >
                        {currentPull.card.rarity === "iconic"
                          ? currentPull.card.iconicTitle ||
                            "Moment Iconique sur-mesure"
                          : `Era · ${currentPull.card.comebackTitle}`}
                      </p>
                    </div>
                  ) : (
                    <p className="font-mono text-sm tracking-[0.35em] text-zinc-600">
                      · · ·
                    </p>
                  )}
                </div>

                {/* SLOT 3 (RIGHT): FACTUAL SCORE & WIKI SIGNAL */}
                <div
                  className={`flex min-h-[175px] flex-col justify-between rounded-2xl border p-6 backdrop-blur-md transition-colors duration-500 ${
                    walkoutStep >= 3
                      ? "walkout-step-in border-white/15 bg-black/55"
                      : "border-dashed border-white/10 bg-white/[0.02]"
                  }`}
                >
                  <p className="font-mono text-[10px] font-bold tracking-[0.26em] text-zinc-400 uppercase">
                    03 · INDICE PUBLIC
                  </p>
                  {walkoutStep >= 3 ? (
                    currentPull.card.rarity === "iconic" ? (
                      <div>
                        <p className="font-mono text-xl font-black tracking-wider text-cyan-200">
                          <TypewriterText
                            key={`w3e-${cardIndex}`}
                            text="★ ÉDITION ICONIQUE"
                            speedMs={72}
                            caretClassName="text-cyan-200"
                          />
                        </p>
                        <p className="mt-2 min-h-[1.25rem] text-xs text-zinc-300">
                          <TypewriterText
                            key={`w3esub-${cardIndex}`}
                            text={
                              currentPull.card.mediaType &&
                              currentPull.card.mediaType !== "webp"
                                ? `Format ${currentPull.card.mediaType.toUpperCase()} · Design unique`
                                : "Design unique · Conservée après Renaissance"
                            }
                            delayMs={1050}
                            speedMs={40}
                            caretClassName="text-zinc-300"
                          />
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="font-mono text-3xl font-black text-white sm:text-4xl">
                          <TypewriterText
                            key={`w3s-${cardIndex}`}
                            text={`S ${currentPull.card.scoreTotal.toFixed(1)}`}
                            speedMs={115}
                            caretClassName="text-[#ff3d8b]"
                          />
                        </p>
                        {currentPull.card.scoreSnapshot && (
                          <p className="mt-2 min-h-[1.25rem] font-mono text-xs text-zinc-300">
                            <TypewriterText
                              key={`w3v-${cardIndex}`}
                              text={`${formatCompact(currentPull.card.scoreSnapshot.wiki.views_annual)} vues Wikipédia / an`}
                              delayMs={850}
                              speedMs={42}
                              caretClassName="text-pink-300"
                            />
                          </p>
                        )}
                      </div>
                    )
                  ) : (
                    <p className="font-mono text-sm tracking-[0.35em] text-zinc-600">
                      · · ·
                    </p>
                  )}
                </div>
              </div>

              <p className="mt-8 text-center text-[11px] text-zinc-400">
                Clique ou appuie sur Espace pour révéler immédiatement
              </p>
            </div>
          </button>
        )}

        {/* PHASE 3A: DECK STACK FACE-DOWN -> 3D CARD FLIP / GRAND WALKOUT SLAM */}
        {phase === "deck" && currentPull && (() => {
          const walkoutFx =
            cardRevealed && justWalkedOut
              ? getWalkoutPalette(currentPull.card.rarity)
              : null;
          return (
          <div
            key={`deck-stage-${cardIndex}-${justWalkedOut ? "impact" : "normal"}`}
            className={`relative flex flex-col items-center ${
              walkoutFx ? "walkout-camera-shake" : ""
            }`}
          >
            {/* Full-Screen Rarity Flash Bang on Walkout Grand Reveal */}
            {walkoutFx && (
              <div
                aria-hidden="true"
                className="walkout-impact-flash"
                style={{ background: walkoutFx.flash }}
              />
            )}

            {/* Floating "Nouveau" Pill above revealed card */}
            <div className="relative z-20 mb-3 h-7">
              {cardRevealed && currentPull.isNew && (
                <span className="inline-flex items-center rounded-full bg-white px-4 py-1 text-xs font-black tracking-wide text-zinc-950 shadow-lg">
                  Nouveau
                </span>
              )}
              {cardRevealed && !currentPull.isNew && (
                <span className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-bold text-zinc-200">
                  Doublon (×{currentPull.newQuantity})
                </span>
              )}
            </div>

            {/* Stacked Remaining Cards Behind Current Card */}
            <div className="relative h-[375px] w-[250px] sm:h-[405px] sm:w-[270px]">
              {/* Grand Reveal Impact Aura: Rotating Sunburst + Double Shockwave Rings + 14 Sparks */}
              {walkoutFx && (
                <>
                  <div
                    aria-hidden="true"
                    className="walkout-sunburst-aura"
                    style={{ background: walkoutFx.sunburst }}
                  />
                  <div
                    aria-hidden="true"
                    className="walkout-shockwave-ring"
                    style={
                      {
                        "--walkout-ring-color": walkoutFx.ring,
                      } as React.CSSProperties
                    }
                  />
                  <div
                    aria-hidden="true"
                    className="walkout-shockwave-ring walkout-shockwave-ring-delayed"
                    style={
                      {
                        "--walkout-ring-color": walkoutFx.spark,
                      } as React.CSSProperties
                    }
                  />
                  {WALKOUT_SPARKS.map((sp, i) => (
                    <span
                      key={i}
                      aria-hidden="true"
                      className="walkout-spark"
                      style={
                        {
                          "--tx": sp.tx,
                          "--ty": sp.ty,
                          "--spark-delay": sp.delay,
                          "--spark-color":
                            i % 2 === 0 ? walkoutFx.spark : walkoutFx.ring,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                </>
              )}

              {pulls.slice(cardIndex + 1).map((_, offsetIdx) => (
                <div
                  key={offsetIdx}
                  aria-hidden="true"
                  className="selka-card-back stack-ghost-card opacity-70"
                  style={{
                    transform: `translate(${(offsetIdx + 1) * 7}px, -${(offsetIdx + 1) * 6}px) scale(${1 - (offsetIdx + 1) * 0.025})`,
                    zIndex: 5 - offsetIdx,
                  }}
                />
              ))}

              {/* Active Interactive Card (3D Flip or Walkout Slam) */}
              <div
                key={cardIndex}
                onClick={handleCardStageClick}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleCardStageClick();
                }}
                aria-label={
                  cardRevealed
                    ? "Passer à la carte suivante"
                    : "Retourner la carte"
                }
                className={`flip-scene relative z-20 h-full w-full cursor-pointer select-none ${
                  justWalkedOut ? "walkout-slam" : ""
                }`}
              >
                <div
                  className={`flip-card-inner ${
                    cardRevealed ? "is-flipped" : ""
                  }`}
                >
                  {/* Face-Down Signature Selka Card Back */}
                  <div className="flip-card-face selka-card-back flex flex-col items-center justify-center p-6 text-center">
                    <span className="absolute top-3 left-3 text-xs text-pink-300/60">
                      ◆
                    </span>
                    <span className="absolute top-3 right-3 text-xs text-pink-300/60">
                      ◆
                    </span>
                    <span className="absolute bottom-3 left-3 text-xs text-pink-300/60">
                      ◆
                    </span>
                    <span className="absolute right-3 bottom-3 text-xs text-pink-300/60">
                      ◆
                    </span>

                    <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#ff3d8b]/70 bg-gradient-to-br from-[#ff3d8b] via-fuchsia-500 to-violet-500 text-3xl font-black text-white shadow-xl shadow-[#ff3d8b]/35">
                      ✦
                    </div>
                    <p className="mt-6 text-lg font-black tracking-[0.28em] text-white">
                      SELKA
                    </p>
                    <p className="mt-1 text-[11px] font-semibold tracking-[0.2em] text-pink-200/75">
                      포토카드 · PHOTOCARD
                    </p>
                  </div>

                  {/* Face-Up Revealed HD Photocard */}
                  <div className="flip-card-face flip-card-front">
                    <Photocard
                      card={currentPull.card}
                      totalCatalogCount={totalCatalogCount}
                      size="full"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Revealed Card Caption */}
            <div className="mt-5 min-h-[68px] text-center">
              {cardRevealed && (
                <>
                  <p className="text-xs font-bold tracking-wider text-pink-300 uppercase">
                    {RARITY_META[currentPull.card.rarity].label}
                    {currentPull.card.rarity !== "iconic"
                      ? ` · S ${currentPull.card.scoreTotal.toFixed(1)}`
                      : ""}
                  </p>
                  <p className="mt-0.5 text-2xl font-black text-white">
                    {currentPull.card.stageName}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {currentPull.card.groupName}
                    {currentPull.card.comebackTitle
                      ? ` · ${currentPull.card.comebackTitle}`
                      : ""}
                  </p>
                </>
              )}
            </div>

            {/* Bottom Mini-Strip & Controls (Kyara-style) */}
            <div className="mt-4 flex flex-col items-center gap-3">
              <div className="flex items-center gap-2">
                {pulls.map((p, idx) => {
                  const isRevealed = revealedSet.has(idx);
                  const isCurrent = idx === cardIndex;
                  const thumbMedia = resolveCardMedia(p.card, "thumb");
                  return (
                    <div
                      key={idx}
                      className={`h-11 w-8 overflow-clip rounded-md border transition ${
                        isCurrent
                          ? "scale-110 border-[#ff3d8b]"
                          : "border-white/15"
                      } bg-[#171524]`}
                    >
                      {isRevealed &&
                        (thumbMedia.mediaType === "video" ? (
                          <video
                            src={thumbMedia.src}
                            poster={thumbMedia.posterSrc ?? undefined}
                            autoPlay
                            loop
                            muted
                            playsInline
                            className="block h-full w-full object-cover object-top"
                          />
                        ) : (
                          <img
                            src={thumbMedia.src}
                            alt={p.card.stageName}
                            className="block h-full w-full object-cover object-top"
                          />
                        ))}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 text-xs text-zinc-400">
                <span>
                  {cardRevealed
                    ? cardIndex + 1 < pulls.length
                      ? "Clique ou Espace pour la suivante"
                      : "Clique ou Espace pour le récapitulatif"
                    : "Touche la carte pour la retourner"}
                </span>
                <button
                  type="button"
                  onClick={handleRevealAll}
                  className="cursor-pointer rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/15"
                >
                  Tout révéler
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {/* PHASE 4: FINAL BOOSTER SUMMARY */}
        {phase === "summary" && (
          <div className="w-full max-w-4xl">
            <div className="text-center">
              <p className="text-[11px] font-bold tracking-[0.24em] text-[#ff3d8b] uppercase">
                RÉCAPITULATIF · {pack.name}
              </p>
              <h1 className="mt-1.5 text-3xl font-black text-white">
                {pulls.filter((p) => p.isNew).length} nouvelle
                {pulls.filter((p) => p.isNew).length > 1 ? "s" : ""} photocard
                {pulls.filter((p) => p.isNew).length > 1 ? "s" : ""} !
              </h1>
              <p className="mt-1 text-xs text-zinc-400">
                Clique sur une carte pour inspecter son{" "}
                <code className="text-pink-300">score_snapshot</code> public.
              </p>
            </div>

            <div className="mx-auto mt-7 grid max-w-3xl grid-cols-1 gap-6 sm:grid-cols-3">
              {pulls.map((p, idx) => (
                <div
                  key={`${p.card.id}-${idx}`}
                  className="card-reveal-enter"
                  style={{ animationDelay: `${idx * 90}ms` }}
                >
                  <Photocard
                    card={p.card}
                    totalCatalogCount={totalCatalogCount}
                    isNew={p.isNew}
                    size="full"
                    onSelect={setInspectCard}
                    onToggleWishlist={handleToggleWishlist}
                    canWishlist={Boolean(user) && !isDemoMode}
                  />
                </div>
              ))}
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {user && user.boosterCharges > 0 && (
                <button
                  type="button"
                  onClick={handleResetToSealed}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#ff3d8b] px-6 py-3 text-sm font-black text-white shadow-lg shadow-[#ff3d8b]/30 transition hover:brightness-110"
                >
                  <Zap className="h-4 w-4 fill-current" />
                  Ouvrir un autre booster ({user.boosterCharges})
                </button>
              )}

              {isDemoMode && (
                <button
                  type="button"
                  onClick={handleResetToSealed}
                  className="cursor-pointer rounded-full bg-[#ff3d8b] px-6 py-3 text-sm font-black text-white shadow"
                >
                  Revenir au booster
                </button>
              )}

              <Link
                href="/"
                className="rounded-full border border-white/15 bg-white/[0.05] px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                Changer de booster
              </Link>

              <Link
                href="/collection"
                className="rounded-full border border-white/15 bg-white/[0.05] px-5 py-3 text-sm font-semibold text-zinc-200 transition hover:bg-white/10"
              >
                Voir ma collection
              </Link>
            </div>
          </div>
        )}
      </main>

      {/* Subtle footer spacer */}
      <footer className="relative z-20 pb-4 text-center font-mono text-[10px] text-zinc-500">
        SELKA · {pack.name} ({packPoolSize} cartes)
      </footer>

      <CardDetailDialog
        card={inspectCard}
        onClose={() => setInspectCard(null)}
        onToggleWishlist={handleToggleWishlist}
        canWishlist={Boolean(user) && !isDemoMode}
      />
    </div>
  );
}
