"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Check,
  Clock,
  ExternalLink,
  HeartHandshake,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import type { CatalogCardDTO } from "@/lib/game";
import type {
  TradeDTO,
  TradesOverviewDTO,
  WishlistMatchPartnerDTO,
} from "@/lib/trades";
import { Photocard } from "./Photocard";

interface TradesPanelProps {
  isLoggedIn: boolean;
  myOwnedCards: CatalogCardDTO[];
  onTradeExecuted: () => Promise<void>;
  onLoginPrompt?: () => void;
}

export function TradesPanel({
  isLoggedIn,
  myOwnedCards,
  onTradeExecuted,
  onLoginPrompt,
}: TradesPanelProps) {
  const [overview, setOverview] = useState<TradesOverviewDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  // Composer state
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>("");
  const [offerIds, setOfferIds] = useState<number[]>([]);
  const [requestIds, setRequestIds] = useState<number[]>([]);

  const loadTrades = async () => {
    if (!isLoggedIn) {
      setOverview(null);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/trades", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as TradesOverviewDTO;
        setOverview(data);
        if (!selectedPartnerId && data.matches.length > 0) {
          setSelectedPartnerId(data.matches[0].partnerId);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTrades();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn]);

  if (!isLoggedIn) {
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-12 text-center">
        <ArrowLeftRight className="mx-auto h-8 w-8 text-pink-400" />
        <h2 className="mt-3 text-lg font-bold text-white">
          Marché d&apos;échanges & Wishlist intelligente
        </h2>
        <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400">
          Connecte-toi pour voir automatiquement les collectionneurs qui
          possèdent ta wishlist en double et réaliser des échanges sécurisés.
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

  const activePartner: WishlistMatchPartnerDTO | null =
    overview?.matches.find((m) => m.partnerId === selectedPartnerId) ??
    overview?.matches[0] ??
    null;

  const toggleIn = (list: number[], id: number) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const prefillFromMatch = (m: WishlistMatchPartnerDTO) => {
    setSelectedPartnerId(m.partnerId);
    const preferredRequest =
      m.theyHaveMyWishlistDoubles.length > 0
        ? m.theyHaveMyWishlistDoubles
        : m.theyHaveMyWishlistAny;
    const preferredOffer =
      m.iHaveTheirWishlistDoubles.length > 0
        ? m.iHaveTheirWishlistDoubles
        : m.iHaveTheirWishlistAny;

    setRequestIds(preferredRequest.slice(0, 3).map((x) => x.card.id));
    setOfferIds(preferredOffer.slice(0, 3).map((x) => x.card.id));
    setFeedback({
      kind: "ok",
      text: `Proposition pré-remplie avec ${m.partnerName} — ajuste les cartes puis envoie !`,
    });
  };

  const handleSubmitTrade = async () => {
    if (!activePartner) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          receiverId: activePartner.partnerId,
          offerCards: offerIds.map((cardId) => ({ cardId, quantity: 1 })),
          requestCards: requestIds.map((cardId) => ({ cardId, quantity: 1 })),
        }),
      });
      const payload = (await res.json()) as {
        error?: string;
        overview?: TradesOverviewDTO;
      };
      if (!res.ok) {
        setFeedback({
          kind: "err",
          text: payload.error || "Impossible d'envoyer l'échange.",
        });
      } else {
        if (payload.overview) setOverview(payload.overview);
        setOfferIds([]);
        setRequestIds([]);
        setFeedback({
          kind: "ok",
          text: `Proposition d'échange envoyée à ${activePartner.partnerName} !`,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespond = async (
    tradeId: number,
    action: "accept" | "reject" | "cancel"
  ) => {
    setFeedback(null);
    setBusyId(tradeId);
    try {
      const res = await fetch(`/api/trades/${tradeId}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const payload = (await res.json()) as {
        error?: string;
        overview?: TradesOverviewDTO;
      };
      if (!res.ok) {
        setFeedback({
          kind: "err",
          text: payload.error || "Action impossible sur cet échange.",
        });
      } else {
        if (payload.overview) setOverview(payload.overview);
        await onTradeExecuted();
        setFeedback({
          kind: "ok",
          text:
            action === "accept"
              ? "Échange exécuté en transaction atomique ! Ton inventaire est à jour."
              : action === "reject"
                ? "Échange refusé."
                : "Échange annulé.",
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <main className="mt-6 space-y-6">
      {feedback && (
        <div
          role={feedback.kind === "err" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.kind === "err"
              ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 1. Smart Wishlist Cross-Matching */}
      <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <HeartHandshake className="h-4 w-4 text-pink-400" />
              Wishlist intelligente (matching croisé)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Ajoute des cartes manquantes en wishlist (♥) dans la Collection
              pour détecter les partenaires compatibles.
            </p>
          </div>
          {loading && (
            <span className="text-xs text-zinc-400">Actualisation…</span>
          )}
        </div>

        {!overview || overview.matches.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-white/15 p-6 text-center text-xs text-zinc-400">
            Aucun autre collectionneur actif pour le moment. Connecte-toi une
            fois avec <strong>Compte 2 (Hanni)</strong> pour ouvrir quelques
            boosters et tester le matching croisé + les échanges !
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {overview.matches.map((m) => (
              <div
                key={m.partnerId}
                className={`rounded-xl border p-4 transition ${
                  m.isMutualDoubleMatch
                    ? "border-pink-400/50 bg-pink-500/10"
                    : "border-white/10 bg-white/[0.02]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-white">
                        {m.partnerName}
                      </p>
                      {m.isMutualDoubleMatch && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-pink-500 px-2 py-0.5 text-[10px] font-bold text-white">
                          <Sparkles className="h-2.5 w-2.5" /> Match parfait
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-zinc-300">
                      {m.theyHaveMyWishlistDoubles.length > 0 ||
                      m.iHaveTheirWishlistDoubles.length > 0 ? (
                        <>
                          Possède{" "}
                          <strong className="text-pink-200">
                            {m.theyHaveMyWishlistDoubles.length}
                          </strong>{" "}
                          carte(s) de ta wishlist en double et cherche{" "}
                          <strong className="text-sky-200">
                            {m.iHaveTheirWishlistDoubles.length}
                          </strong>{" "}
                          de tes doubles.
                        </>
                      ) : m.theyHaveMyWishlistAny.length > 0 ||
                        m.iHaveTheirWishlistAny.length > 0 ? (
                        <>
                          Possède{" "}
                          <strong className="text-pink-200">
                            {m.theyHaveMyWishlistAny.length}
                          </strong>{" "}
                          carte(s) de ta wishlist · cherche{" "}
                          <strong className="text-sky-200">
                            {m.iHaveTheirWishlistAny.length}
                          </strong>{" "}
                          de tes cartes.
                        </>
                      ) : (
                        <>
                          {m.partnerOwnedCards.length} photocard(s) dans son
                          inventaire.
                        </>
                      )}
                    </p>
                  </div>
                  {m.partnerUsername && (
                    <Link
                      href={`/binder/${encodeURIComponent(m.partnerUsername)}`}
                      className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white"
                    >
                      Binder <ExternalLink className="h-2.5 w-2.5" />
                    </Link>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => prefillFromMatch(m)}
                    className="cursor-pointer rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-white/15 transition hover:bg-pink-500 hover:ring-pink-400"
                  >
                    Proposer un échange
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Pending Incoming & Outgoing Trades */}
      {overview &&
        (overview.incoming.length > 0 || overview.outgoing.length > 0) && (
          <section className="grid gap-4 lg:grid-cols-2">
            {/* Incoming */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <h3 className="text-sm font-bold text-white">
                Propositions reçues ({overview.incoming.length})
              </h3>
              <div className="mt-3 space-y-3">
                {overview.incoming.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    Aucune proposition en attente.
                  </p>
                ) : (
                  overview.incoming.map((t) => (
                    <TradeCardRow
                      key={t.id}
                      trade={t}
                      perspective="receiver"
                      busy={busyId === t.id}
                      onRespond={handleRespond}
                    />
                  ))
                )}
              </div>
            </div>

            {/* Outgoing */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <h3 className="text-sm font-bold text-white">
                Propositions envoyées ({overview.outgoing.length})
              </h3>
              <div className="mt-3 space-y-3">
                {overview.outgoing.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    Aucune offre envoyée en cours.
                  </p>
                ) : (
                  overview.outgoing.map((t) => (
                    <TradeCardRow
                      key={t.id}
                      trade={t}
                      perspective="sender"
                      busy={busyId === t.id}
                      onRespond={handleRespond}
                    />
                  ))
                )}
              </div>
            </div>
          </section>
        )}

      {/* 3. Trade Composer */}
      {activePartner && (
        <section className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h3 className="text-base font-bold text-white">
                Composer un échange sécurisé
              </h3>
              <p className="text-xs text-zinc-400">
                Validation atomique PostgreSQL (<code className="text-pink-300">FOR UPDATE</code>) contre toute duplication.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="trade-partner-select"
                className="text-xs text-zinc-400"
              >
                Partenaire :
              </label>
              <select
                id="trade-partner-select"
                value={activePartner.partnerId}
                onChange={(e) => {
                  setSelectedPartnerId(e.target.value);
                  setRequestIds([]);
                }}
                className="rounded-lg border border-white/15 bg-zinc-950/70 px-3 py-1.5 text-xs text-white"
              >
                {overview?.matches.map((m) => (
                  <option key={m.partnerId} value={m.partnerId}>
                    {m.partnerName} ({m.partnerOwnedCards.length} cartes)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            {/* My Offer */}
            <div>
              <p className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                Tu proposes ({offerIds.length} sélectionnée
                {offerIds.length > 1 ? "s" : ""})
              </p>
              {myOwnedCards.length === 0 ? (
                <p className="mt-3 text-xs text-zinc-400">
                  Ouvre un booster pour obtenir tes premières cartes.
                </p>
              ) : (
                <div className="mt-3 grid max-h-72 grid-cols-3 gap-2.5 overflow-y-auto pr-1">
                  {myOwnedCards.map((card) => {
                    const selected = offerIds.includes(card.id);
                    return (
                      <div
                        key={card.id}
                        className={`relative rounded-xl p-0.5 transition ${
                          selected
                            ? "ring-2 ring-pink-400"
                            : "opacity-80 hover:opacity-100"
                        }`}
                      >
                        <Photocard
                          card={card}
                          onSelect={() =>
                            setOfferIds((prev) => toggleIn(prev, card.id))
                          }
                        />
                        {selected && (
                          <span className="pointer-events-none absolute top-2 right-2 z-30 flex h-5 w-5 items-center justify-center rounded-full bg-pink-500 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Requested from Partner */}
            <div>
              <p className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                Tu demandes à {activePartner.partnerName} ({requestIds.length}{" "}
                sélectionnée{requestIds.length > 1 ? "s" : ""})
              </p>
              {activePartner.partnerOwnedCards.length === 0 ? (
                <p className="mt-3 text-xs text-zinc-400">
                  {activePartner.partnerName} n&apos;a pas encore de cartes.
                </p>
              ) : (
                <div className="mt-3 grid max-h-72 grid-cols-3 gap-2.5 overflow-y-auto pr-1">
                  {activePartner.partnerOwnedCards.map(({ card }) => {
                    const selected = requestIds.includes(card.id);
                    return (
                      <div
                        key={card.id}
                        className={`relative rounded-xl p-0.5 transition ${
                          selected
                            ? "ring-2 ring-sky-400"
                            : "opacity-80 hover:opacity-100"
                        }`}
                      >
                        <Photocard
                          card={card}
                          onSelect={() =>
                            setRequestIds((prev) => toggleIn(prev, card.id))
                          }
                        />
                        {selected && (
                          <span className="pointer-events-none absolute top-2 right-2 z-30 flex h-5 w-5 items-center justify-center rounded-full bg-sky-500 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="mt-5 flex justify-end border-t border-white/10 pt-4">
            <button
              type="button"
              disabled={
                submitting || offerIds.length === 0 || requestIds.length === 0
              }
              onClick={handleSubmitTrade}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-gradient-to-r from-pink-500 to-violet-500 px-5 py-2 text-xs font-semibold text-white shadow transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting
                ? "Envoi..."
                : `Envoyer l'offre (${offerIds.length} ↔ ${requestIds.length})`}
            </button>
          </div>
        </section>
      )}

      {/* 4. Trade History */}
      {overview && overview.history.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <Clock className="h-4 w-4 text-zinc-400" />
            Historique récent ({overview.history.length})
          </h3>
          <div className="mt-3 space-y-2">
            {overview.history.slice(0, 8).map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 text-xs"
              >
                <span className="text-zinc-200">
                  <strong>{t.senderName}</strong> (
                  {t.offeredBySender
                    .map((i) => `${i.card.groupName} ${i.card.stageName}`)
                    .join(", ")}
                  ) ↔ <strong>{t.receiverName}</strong> (
                  {t.requestedFromReceiver
                    .map((i) => `${i.card.groupName} ${i.card.stageName}`)
                    .join(", ")}
                  )
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                    t.status === "accepted"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : t.status === "rejected"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-zinc-700 text-zinc-300"
                  }`}
                >
                  {t.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function TradeCardRow({
  trade,
  perspective,
  busy,
  onRespond,
}: {
  trade: TradeDTO;
  perspective: "sender" | "receiver";
  busy: boolean;
  onRespond: (tradeId: number, action: "accept" | "reject" | "cancel") => void;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-white">
          {perspective === "receiver"
            ? `De ${trade.senderName}`
            : `À ${trade.receiverName}`}
        </p>
        <span className="font-mono text-[11px] text-zinc-400">#{trade.id}</span>
      </div>

      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg bg-white/[0.03] p-2">
          <p className="text-[10px] font-semibold tracking-wider text-pink-300 uppercase">
            {perspective === "receiver" ? "Tu reçois" : "Tu donnes"}
          </p>
          <ul className="mt-1 space-y-0.5 text-zinc-200">
            {trade.offeredBySender.map((i) => (
              <li key={i.id}>
                • {i.card.groupName} — <strong>{i.card.stageName}</strong>{" "}
                <span className="text-zinc-400">
                  ({i.card.comebackTitle || i.card.iconicTitle || "Iconique"})
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg bg-white/[0.03] p-2">
          <p className="text-[10px] font-semibold tracking-wider text-sky-300 uppercase">
            {perspective === "receiver" ? "Tu donnes" : "Tu reçois"}
          </p>
          <ul className="mt-1 space-y-0.5 text-zinc-200">
            {trade.requestedFromReceiver.map((i) => (
              <li key={i.id}>
                • {i.card.groupName} — <strong>{i.card.stageName}</strong>{" "}
                <span className="text-zinc-400">
                  ({i.card.comebackTitle || i.card.iconicTitle || "Iconique"})
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-3 flex justify-end gap-2">
        {perspective === "receiver" ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRespond(trade.id, "reject")}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 ring-1 ring-rose-500/35 hover:bg-rose-500/25 disabled:opacity-45"
            >
              <X className="h-3.5 w-3.5" /> Refuser
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRespond(trade.id, "accept")}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-45"
            >
              <Check className="h-3.5 w-3.5" /> Accepter l&apos;échange
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => onRespond(trade.id, "cancel")}
            className="cursor-pointer rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-white/15 hover:bg-white/15 disabled:opacity-45"
          >
            Annuler l&apos;offre
          </button>
        )}
      </div>
    </div>
  );
}
