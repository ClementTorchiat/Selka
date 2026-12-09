"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Crop,
  Eye,
  EyeOff,
  ImageOff,
  ImagePlus,
  Images,
  Search,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import type { Rarity } from "@/db/schema";
import type { AdminCardDTO } from "@/lib/admin";
import { RARITY_META, RARITY_ORDER } from "@/lib/game";

interface AdminDashboardProps {
  initialCards: AdminCardDTO[];
}

type StatusFilter = "all" | "missing" | "with_alts" | "inactive";

export function AdminDashboard({ initialCards }: AdminDashboardProps) {
  const [cards, setCards] = useState<AdminCardDTO[]>(initialCards);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [versions, setVersions] = useState<Record<number, number>>({});

  // Inspector controls
  const [topAnchorPct, setTopAnchorPct] = useState(16);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  const selectedCard = useMemo(
    () => cards.find((c) => c.id === selectedId) ?? null,
    [cards, selectedId]
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selectedCard && !dialog.open) {
      setTopAnchorPct(16);
      setNotice(null);
      dialog.showModal();
    } else if (!selectedCard && dialog.open) {
      dialog.close();
    }
  }, [selectedCard]);

  // Safari light-dismiss fallback for <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof HTMLDialogElement === "undefined") return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    let downOutside = false;
    const onDown = (e: PointerEvent) => {
      downOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (downOutside && isOutside(e)) dialog.close();
      downOutside = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const refreshCards = async () => {
    const res = await fetch("/api/admin/cards", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { cards: AdminCardDTO[] };
      setCards(json.cards);
    }
  };

  const uniqueGroups = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cards) map.set(c.groupSlug, c.groupName);
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [cards]);

  const stats = useMemo(() => {
    const total = cards.length;
    const published = cards.filter((c) => c.hasPublishedWebp).length;
    const missing = total - published;
    const active = cards.filter((c) => c.isActive).length;
    return { total, published, missing, active, hidden: total - active };
  }, [cards]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards.filter((c) => {
      if (statusFilter === "missing" && c.hasPublishedWebp) return false;
      if (statusFilter === "with_alts" && c.alternatives.length < 2)
        return false;
      if (statusFilter === "inactive" && c.isActive) return false;
      if (groupFilter !== "all" && c.groupSlug !== groupFilter) return false;
      if (q) {
        const hay = `${c.groupName} ${c.stageName} ${c.comebackTitle ?? ""} ${c.eveilTitle ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [cards, statusFilter, groupFilter, query]);

  const handleUploadFile = async (card: AdminCardDTO, file: File) => {
    setBusy(true);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("topAnchor", String(topAnchorPct / 100));
      const res = await fetch(`/api/admin/cards/${card.id}/image`, {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        error?: string;
        fullSizeKb?: number;
        version?: number;
      };
      if (!res.ok) {
        setNotice({ kind: "err", text: json.error || "Upload échoué." });
      } else {
        setVersions((prev) => ({
          ...prev,
          [card.id]: json.version ?? Date.now(),
        }));
        await refreshCards();
        setNotice({
          kind: "ok",
          text: `Image publiée en WebP 2:3 (${json.fullSizeKb} Ko) !`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSelectDbkpopVariant = async (
    card: AdminCardDTO,
    sourceUrl: string
  ) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/cards/${card.id}/image`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceUrl,
          topAnchor: topAnchorPct / 100,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        fullSizeKb?: number;
        version?: number;
      };
      if (!res.ok) {
        setNotice({ kind: "err", text: json.error || "Téléchargement échoué." });
      } else {
        setVersions((prev) => ({
          ...prev,
          [card.id]: json.version ?? Date.now(),
        }));
        await refreshCards();
        setNotice({
          kind: "ok",
          text: `Variante dbkpop convertie en WebP 2:3 (${json.fullSizeKb} Ko) !`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRecropExisting = async (card: AdminCardDTO) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/cards/${card.id}/image`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topAnchor: topAnchorPct / 100 }),
      });
      const json = (await res.json()) as {
        error?: string;
        fullSizeKb?: number;
        version?: number;
      };
      if (!res.ok) {
        setNotice({ kind: "err", text: json.error || "Recadrage impossible." });
      } else {
        setVersions((prev) => ({
          ...prev,
          [card.id]: json.version ?? Date.now(),
        }));
        await refreshCards();
        setNotice({
          kind: "ok",
          text: `Recadrage appliqué (ancrage ${topAnchorPct} %, ${json.fullSizeKb} Ko).`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePatchCardMeta = async (
    card: AdminCardDTO,
    payload: { isActive?: boolean; rarity?: Rarity }
  ) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/cards/${card.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setNotice({ kind: "err", text: json.error || "Mise à jour échouée." });
      } else {
        await refreshCards();
        setNotice({ kind: "ok", text: "Métadonnées carte enregistrées." });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCloseDialog = () => {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = "";
    setSelectedId(null);
  };

  return (
    <div className="mx-auto min-h-dvh max-w-6xl px-4 pb-16 pt-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-pink-500 text-zinc-950">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-black text-white">
              Selka Studio Admin
            </h1>
            <p className="text-xs text-zinc-400">
              Validation visuelle 2:3, variantes dbkpop, upload manuel & raretés
              (GDD §9.3)
            </p>
          </div>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-xs font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/15"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Retour au jeu
        </Link>
      </header>

      {/* KPI Strip */}
      <section className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile label="Total cartes" value={String(stats.total)} />
        <KpiTile
          label="WebP publiés"
          value={`${stats.published} / ${stats.total}`}
          accent="text-emerald-300"
        />
        <KpiTile
          label="Sans visuel"
          value={String(stats.missing)}
          accent={stats.missing > 0 ? "text-amber-300" : "text-zinc-200"}
        />
        <KpiTile
          label="Actives / Masquées"
          value={`${stats.active} / ${stats.hidden}`}
        />
      </section>

      {/* Filter Bar */}
      <section className="mt-5 space-y-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="pill-row">
            {(
              [
                ["all", `Toutes (${stats.total})`],
                ["missing", `Sans visuel (${stats.missing})`],
                ["with_alts", "Avec variantes dbkpop"],
                ["inactive", `Masquées (${stats.hidden})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                  statusFilter === k
                    ? "bg-pink-500 text-white"
                    : "bg-white/5 text-zinc-300 ring-1 ring-white/10 hover:bg-white/10"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              placeholder="Rechercher idol, groupe, era…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-full border border-white/15 bg-zinc-950/70 py-1.5 pr-3 pl-8 text-xs text-white placeholder:text-zinc-500 focus:border-pink-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="pill-row">
          <button
            type="button"
            onClick={() => setGroupFilter("all")}
            className={`cursor-pointer rounded-full px-3 py-1 text-xs ${
              groupFilter === "all"
                ? "bg-white text-zinc-950 font-semibold"
                : "bg-white/5 text-zinc-300 ring-1 ring-white/10 hover:bg-white/10"
            }`}
          >
            Tous les groupes
          </button>
          {uniqueGroups.map(([slug, name]) => (
            <button
              key={slug}
              type="button"
              onClick={() => setGroupFilter(slug)}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs ${
                groupFilter === slug
                  ? "bg-white text-zinc-950 font-semibold"
                  : "bg-white/5 text-zinc-300 ring-1 ring-white/10 hover:bg-white/10"
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      </section>

      {/* Cards Grid */}
      <main className="mt-5 card-catalog-grid">
        {filtered.map((card) => {
          const meta = RARITY_META[card.rarity];
          const v = versions[card.id];
          const thumbSrc = `/cards/${card.imageKey}_thumb.webp${v ? `?v=${v}` : ""}`;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setSelectedId(card.id)}
              className={`group flex cursor-pointer flex-col overflow-clip rounded-2xl border bg-white/[0.03] text-left transition hover:-translate-y-1 hover:border-pink-400/60 ${
                !card.isActive
                  ? "border-white/5 opacity-55"
                  : !card.hasPublishedWebp
                    ? "border-amber-400/45"
                    : "border-white/10"
              }`}
            >
              <div className="relative aspect-[2/3] w-full overflow-clip bg-zinc-950">
                {card.hasPublishedWebp ? (
                  <img
                    src={thumbSrc}
                    alt={`${card.stageName} (${card.groupName})`}
                    loading="lazy"
                    className="block h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-amber-300/80">
                    <ImageOff className="h-7 w-7" />
                    <span className="text-[11px] font-semibold">
                      Cliquer pour ajouter un visuel
                    </span>
                  </div>
                )}

                <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] uppercase ${meta.badgeClass}`}
                  >
                    {meta.shortLabel}
                  </span>
                  {!card.isActive && (
                    <span className="rounded-full bg-zinc-950/85 px-2 py-0.5 text-[9px] font-bold text-zinc-300 ring-1 ring-white/20">
                      MASQUÉE
                    </span>
                  )}
                </div>

                {card.alternatives.length > 1 && (
                  <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-zinc-950/85 px-2 py-0.5 text-[10px] font-medium text-pink-200 ring-1 ring-white/15">
                    <Images className="h-2.5 w-2.5" />
                    {card.alternatives.length}
                  </span>
                )}
              </div>

              <div className="p-2.5">
                <p className="truncate text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                  {card.groupName}
                </p>
                <p className="truncate text-sm font-bold text-white">
                  {card.stageName}
                </p>
                <div className="mt-0.5 flex items-center justify-between text-[11px] text-zinc-400">
                  <span className="truncate">
                    {card.comebackTitle || "Éveil"}
                  </span>
                  <span className="font-mono text-[10px]">
                    {card.publishedSizeKb ? `${card.publishedSizeKb} Ko` : "—"}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </main>

      {/* Native <dialog> Editorial Visual Inspector */}
      <dialog
        ref={dialogRef}
        {...({ closedby: "any" } as Record<string, string>)}
        aria-labelledby={titleId}
        onClose={handleCloseDialog}
        className="selka-dialog"
      >
        {selectedCard && (
          <div className="p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <p className="text-xs font-semibold tracking-widest text-amber-300 uppercase">
                  {selectedCard.groupName} ·{" "}
                  {selectedCard.comebackTitle || "Édition Éveil"}
                </p>
                <h1 id={titleId} className="mt-1 text-xl font-bold text-white">
                  {selectedCard.stageName}{" "}
                  <span className="font-mono text-xs font-normal text-zinc-400">
                    ({selectedCard.imageKey})
                  </span>
                </h1>
              </div>
              <form method="dialog">
                <button
                  type="submit"
                  autoFocus
                  aria-label="Fermer"
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/5 text-zinc-300 ring-1 ring-white/10 hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </form>
            </div>

            {notice && (
              <div
                role={notice.kind === "err" ? "alert" : "status"}
                className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  notice.kind === "err"
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                }`}
              >
                {notice.text}
              </div>
            )}

            <div className="mt-5 grid gap-6 sm:grid-cols-[220px_1fr]">
              {/* Left: Live 2:3 Preview & Crop Anchor */}
              <div className="space-y-3">
                <div className="relative aspect-[2/3] w-full overflow-clip rounded-2xl border border-white/15 bg-zinc-950">
                  {selectedCard.hasPublishedWebp ? (
                    <img
                      src={`/cards/${selectedCard.imageKey}.webp${
                        versions[selectedCard.id]
                          ? `?v=${versions[selectedCard.id]}`
                          : ""
                      }`}
                      alt={selectedCard.stageName}
                      className="block h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-xs text-zinc-400">
                      <ImageOff className="h-8 w-8 text-amber-300/70" />
                      <span>Aucun WebP publié</span>
                    </div>
                  )}
                </div>

                {/* Vertical Crop Anchor Slider */}
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-zinc-200">
                      Ancrage vertical 2:3
                    </span>
                    <span className="font-mono text-pink-300">
                      {topAnchorPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={topAnchorPct}
                    onChange={(e) => setTopAnchorPct(Number(e.target.value))}
                    className="mt-2 w-full accent-pink-500"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-400">
                    <span>Haut (visage)</span>
                    <span>Centre</span>
                    <span>Bas</span>
                  </div>
                  {selectedCard.hasRawAsset && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRecropExisting(selectedCard)}
                      className="mt-2.5 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-white/15 hover:bg-white/15 disabled:opacity-45"
                    >
                      <Crop className="h-3.5 w-3.5" />
                      Recadrer l&apos;image brute
                    </button>
                  )}
                </div>
              </div>

              {/* Right: Upload, dbkpop variants, Publication & Rarity */}
              <div className="space-y-4">
                {/* Drag & Drop Manual Upload */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleUploadFile(selectedCard, file);
                  }}
                  className={`rounded-xl border-2 border-dashed p-4 text-center transition ${
                    dragOver
                      ? "border-pink-400 bg-pink-500/15"
                      : "border-white/15 bg-white/[0.02]"
                  }`}
                >
                  <ImagePlus className="mx-auto h-6 w-6 text-pink-300" />
                  <p className="mt-2 text-xs font-semibold text-white">
                    Glisse-dépose une photo ici (JPG, PNG, WebP)
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Conversion automatique en WebP 500×750 + miniature 250×375
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleUploadFile(selectedCard, file);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-gradient-to-r from-pink-500 to-violet-500 px-4 py-1.5 text-xs font-semibold text-white shadow hover:brightness-110 disabled:opacity-45"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {busy ? "Traitement Pillow..." : "Choisir un fichier"}
                  </button>
                </div>

                {/* 1-Click dbkpop.com Concept Photo Variants */}
                {selectedCard.alternatives.length > 0 && (
                  <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                    <p className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                      Variantes dbkpop.com ({selectedCard.alternatives.length})
                    </p>
                    <div className="mt-2.5 grid grid-cols-1 gap-1.5">
                      {selectedCard.alternatives.map((alt) => (
                        <div
                          key={alt.url}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-3 py-2 text-xs"
                        >
                          <span className="min-w-0 truncate font-mono text-[11px] text-zinc-300">
                            {alt.filename}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleSelectDbkpopVariant(selectedCard, alt.url)
                            }
                            className="shrink-0 cursor-pointer rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-pink-200 ring-1 ring-white/15 hover:bg-pink-500 hover:text-white disabled:opacity-45"
                          >
                            Appliquer
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Publication Status & Rarity Control */}
                <div className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3.5 sm:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                      Visibilité catalogue
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handlePatchCardMeta(selectedCard, {
                          isActive: !selectedCard.isActive,
                        })
                      }
                      className={`mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                        selectedCard.isActive
                          ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40"
                          : "bg-zinc-800 text-zinc-300 ring-1 ring-white/15"
                      }`}
                    >
                      {selectedCard.isActive ? (
                        <>
                          <Eye className="h-3.5 w-3.5" /> Publiée (active)
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3.5 w-3.5" /> Masquée
                        </>
                      )}
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="admin-rarity-select"
                      className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase"
                    >
                      Rareté (S = {selectedCard.scoreTotal.toFixed(1)})
                    </label>
                    <select
                      id="admin-rarity-select"
                      value={selectedCard.rarity}
                      disabled={busy}
                      onChange={(e) =>
                        handlePatchCardMeta(selectedCard, {
                          rarity: e.target.value as Rarity,
                        })
                      }
                      className="mt-2 w-full rounded-lg border border-white/15 bg-zinc-950/80 px-2.5 py-1.5 text-xs text-white"
                    >
                      {RARITY_ORDER.map((r) => (
                        <option key={r} value={r}>
                          {RARITY_META[r].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedCard.hasPublishedWebp && (
                  <p className="flex items-center gap-1.5 text-[11px] text-emerald-300/90">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    WebP actif : <code>/cards/{selectedCard.imageKey}.webp</code>{" "}
                    ({selectedCard.publishedSizeKb} Ko)
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}

function KpiTile({
  label,
  value,
  accent = "text-white",
}: {
  label: string;
  value: string;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
      <p className="text-[11px] text-zinc-400">{label}</p>
      <p className={`mt-1 text-xl font-bold ${accent}`}>{value}</p>
    </div>
  );
}
