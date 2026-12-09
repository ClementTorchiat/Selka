"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, RotateCcw, Search, Sparkles } from "lucide-react";
import type { PlayerDashboardData } from "@/lib/catalog";
import { getIconicMultiplier } from "@/lib/game";
import { RenaissanceDialog } from "./RenaissanceDialog";

interface ProgressionViewProps {
  initialData: PlayerDashboardData;
  isDevAuthEnabled: boolean;
}

export function ProgressionView({
  initialData,
  isDevAuthEnabled,
}: ProgressionViewProps) {
  const router = useRouter();
  const [data, setData] = useState<PlayerDashboardData>(initialData);
  const [search, setSearch] = useState("");
  const [onlyStarted, setOnlyStarted] = useState(false);

  const [renaissanceOpen, setRenaissanceOpen] = useState(false);
  const [renaissanceDevBypass, setRenaissanceDevBypass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredMastery = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.groupMastery.filter((gm) => {
      if (onlyStarted && gm.ownedCount === 0) return false;
      if (q && !gm.groupName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data.groupMastery, search, onlyStarted]);

  const filteredFamilies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.families
      .filter((f) => {
        if (onlyStarted && f.ownedCount === 0) return false;
        if (
          q &&
          !`${f.groupName} ${f.comebackTitle}`.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.ownedCount / Math.max(1, b.totalCount) -
            a.ownedCount / Math.max(1, a.totalCount) ||
          a.groupName.localeCompare(b.groupName)
      );
  }, [data.families, search, onlyStarted]);

  const handleConfirmRenaissance = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/renaissance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ devForce: renaissanceDevBypass }),
      });
      const payload = (await res.json()) as {
        error?: string;
        renaissanceLevel?: number;
        iconicMultiplier?: number;
        preservedIconicUnique?: number;
      };
      if (!res.ok) {
        setErrorMsg(payload.error || "Renaissance impossible.");
      } else {
        setRenaissanceOpen(false);
        setStatusMsg(
          `Renaissance niveau ${payload.renaissanceLevel} débloquée ! Multiplicateur Iconique ×${payload.iconicMultiplier} (${payload.preservedIconicUnique ?? 0} carte(s) Iconique(s) conservée(s)) + 5 boosters offerts.`
        );
        const colRes = await fetch("/api/collection", { cache: "no-store" });
        if (colRes.ok) setData((await colRes.json()) as PlayerDashboardData);
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
      <header>
        <p className="text-[11px] font-bold tracking-[0.22em] text-[#ff3d8b] uppercase">
          PROGRESSION · 컴백 &amp; 르네상스
        </p>
        <h1 className="mt-1.5 text-3xl font-black tracking-tight text-white sm:text-4xl">
          Familles, Maîtrise{" "}
          <span className="text-[#ff3d8b]">&amp; Renaissance</span>
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
          Complète des <strong>Familles (Comebacks)</strong> à court terme,
          monte ta <strong>Maîtrise de Groupe</strong> (25 / 50 / 75 / 100 %) et
          déclenche la <strong>Renaissance</strong> à 60 % du catalogue pour
          booster tes chances de cartes Iconiques.
        </p>
      </header>

      {/* Top Row: Renaissance Card + Overall Progress Card (Kyara Missions-style split) */}
      <section className="mt-6 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-2xl border border-[#ff3d8b]/30 bg-gradient-to-br from-[#1d1226] via-[#14111e] to-[#1a1324] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold tracking-[0.2em] text-amber-300 uppercase">
                ENCORE / REBIRTH · 르네상스
              </p>
              <h2 className="mt-1 text-2xl font-black text-white">
                Renaissance niveau {data.user?.renaissanceLevel ?? 0}
              </h2>
              <p className="mt-1 text-xs text-zinc-300">
                Multiplicateur Iconique actuel :{" "}
                <strong className="text-[#ff3d8b]">
                  ×{data.user?.iconicMultiplier ?? 1}
                </strong>{" "}
                → Prochain palier :{" "}
                <strong className="text-amber-300">
                  ×{getIconicMultiplier((data.user?.renaissanceLevel ?? 0) + 1)}
                </strong>
              </p>
            </div>

            {data.user && (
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
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#ff3d8b] px-4 py-2 text-xs font-bold text-white shadow transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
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
                      className="cursor-pointer rounded-full border border-amber-400/35 bg-amber-400/10 px-3 py-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/20"
                    >
                      Tester (dev)
                    </button>
                  )}
              </div>
            )}
          </div>

          <div className="mt-5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">
                Objectif 1re Renaissance ({data.stats.renaissanceThresholdPercent}{" "}
                % du catalogue standard)
              </span>
              <span className="font-mono font-bold text-white">
                {data.stats.completionPercent} % /{" "}
                {data.stats.renaissanceThresholdPercent} %
              </span>
            </div>
            <div className="mt-2 h-2.5 w-full rounded-full bg-white/10 overflow-clip">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#ff3d8b] via-fuchsia-400 to-amber-300 transition-all"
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
          </div>

          {statusMsg && (
            <p
              role="status"
              className="mt-4 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-medium text-emerald-200"
            >
              {statusMsg}
            </p>
          )}
          {errorMsg && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-200"
            >
              {errorMsg}
            </p>
          )}
        </div>

        {/* Right: Ta Progression summary (Kyara-style bar breakdown) */}
        <div className="rounded-2xl border border-white/10 bg-[#13111c] p-6">
          <h2 className="text-base font-bold text-white">Ta progression</h2>
          <div className="mt-4 space-y-4">
            <ProgressRow
              label="Catalogue standard"
              value={`${data.stats.ownedStandardUnique}/${data.stats.totalStandardCards}`}
              pct={data.stats.completionPercent}
              colorClass="bg-[#ff3d8b]"
            />
            <ProgressRow
              label="Cartes Iconiques"
              value={`${data.stats.ownedIconicUnique}/${data.stats.totalIconicCards}`}
              pct={
                data.stats.totalIconicCards > 0
                  ? Math.round(
                      (data.stats.ownedIconicUnique /
                        data.stats.totalIconicCards) *
                        100
                    )
                  : 0
              }
              colorClass="bg-gradient-to-r from-amber-300 via-pink-400 to-cyan-300"
            />
            <ProgressRow
              label="Familles complètes"
              value={`${data.stats.completedFamilies}/${data.stats.totalFamilies}`}
              pct={
                data.stats.totalFamilies > 0
                  ? Math.round(
                      (data.stats.completedFamilies /
                        data.stats.totalFamilies) *
                        100
                    )
                  : 0
              }
              colorClass="bg-emerald-400"
            />
            <ProgressRow
              label="Groupes entamés"
              value={`${
                data.groupMastery.filter((g) => g.ownedCount > 0).length
              }/${data.groupMastery.length}`}
              pct={
                data.groupMastery.length > 0
                  ? Math.round(
                      (data.groupMastery.filter((g) => g.ownedCount > 0)
                        .length /
                        data.groupMastery.length) *
                        100
                    )
                  : 0
              }
              colorClass="bg-violet-400"
            />
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      <section className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer un groupe ou un comeback…"
            className="w-full rounded-xl border border-white/10 bg-[#13111c] py-2 pr-4 pl-10 text-xs text-white placeholder:text-zinc-500 focus:border-[#ff3d8b] focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => setOnlyStarted((v) => !v)}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition ${
            onlyStarted
              ? "bg-[#ff3d8b] text-white"
              : "border border-white/10 bg-[#13111c] text-zinc-300 hover:bg-white/10"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          {onlyStarted ? "Entamés uniquement" : "Afficher uniquement les entamés"}
        </button>
      </section>

      {/* 2-Column Progression Lists: Group Mastery & Comeback Families */}
      <section className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Maîtrise de Groupe */}
        <div className="rounded-2xl border border-white/10 bg-[#13111c] p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold tracking-[0.18em] text-zinc-400 uppercase">
                NIVEAU 2 · 마스터리
              </p>
              <h2 className="mt-0.5 text-lg font-bold text-white">
                Maîtrise de Groupe ({filteredMastery.length})
              </h2>
            </div>
          </div>

          <div className="mt-4 max-h-[600px] space-y-2.5 overflow-y-auto pr-1">
            {filteredMastery.map((gm) => (
              <div
                key={gm.groupId}
                className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: gm.groupAccent }}
                    />
                    <p className="text-sm font-bold text-white">
                      {gm.groupName}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-zinc-300">
                    {gm.percent} % ({gm.ownedCount}/{gm.totalCount})
                  </span>
                </div>
                <div className="mt-2.5 flex items-center gap-1.5">
                  {([25, 50, 75, 100] as const).map((tier) => {
                    const reached = gm.milestone >= tier;
                    return (
                      <span
                        key={tier}
                        className={`flex-1 rounded-md py-1 text-center font-mono text-[11px] font-bold ${
                          reached
                            ? "bg-[#ff3d8b]/25 text-pink-200 ring-1 ring-[#ff3d8b]/50"
                            : "bg-white/[0.04] text-zinc-500"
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
        </div>

        {/* Familles (Comebacks / Eras) */}
        <div className="rounded-2xl border border-white/10 bg-[#13111c] p-5">
          <div>
            <p className="text-[10px] font-bold tracking-[0.18em] text-zinc-400 uppercase">
              NIVEAU 1 · 컴백 패밀리
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-white">
              Familles / Comebacks ({filteredFamilies.length})
            </h2>
          </div>

          <div className="mt-4 max-h-[600px] space-y-2.5 overflow-y-auto pr-1">
            {filteredFamilies.map((fam) => {
              const pct =
                fam.totalCount > 0
                  ? Math.round((fam.ownedCount / fam.totalCount) * 100)
                  : 0;
              return (
                <div
                  key={fam.comebackId}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase">
                        {fam.groupName}
                      </p>
                      <p className="truncate text-sm font-bold text-white">
                        {fam.comebackTitle}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {fam.completed && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-emerald-400/40">
                          <CheckCircle2 className="h-3 w-3" /> Complète
                        </span>
                      )}
                      <span className="font-mono text-xs font-semibold text-zinc-200">
                        {fam.ownedCount}/{fam.totalCount}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 w-full rounded-full bg-white/10 overflow-clip">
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
        </div>
      </section>

      {data.user && (
        <RenaissanceDialog
          open={renaissanceOpen}
          currentLevel={data.user.renaissanceLevel}
          ownedStandardUnique={data.stats.ownedStandardUnique}
          ownedIconicUnique={data.stats.ownedIconicUnique}
          isDevBypass={renaissanceDevBypass}
          submitting={submitting}
          onClose={() => setRenaissanceOpen(false)}
          onConfirm={handleConfirmRenaissance}
        />
      )}
    </main>
  );
}

function ProgressRow({
  label,
  value,
  pct,
  colorClass,
}: {
  label: string;
  value: string;
  pct: number;
  colorClass: string;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-zinc-300">{label}</span>
        <span className="font-mono font-bold text-white">{value}</span>
      </div>
      <div className="mt-1.5 h-1.5 w-full rounded-full bg-white/10 overflow-clip">
        <div
          className={`h-full rounded-full ${colorClass}`}
          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
        />
      </div>
    </div>
  );
}
