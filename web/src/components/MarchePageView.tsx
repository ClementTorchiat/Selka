"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { PlayerDashboardData } from "@/lib/catalog";
import { TradesPanel } from "./TradesPanel";

interface MarchePageViewProps {
  initialData: PlayerDashboardData;
  isDevAuthEnabled: boolean;
}

export function MarchePageView({
  initialData,
  isDevAuthEnabled,
}: MarchePageViewProps) {
  const router = useRouter();
  const [data, setData] = useState<PlayerDashboardData>(initialData);

  const ownedCards = useMemo(
    () => data.cards.filter((c) => c.quantity > 0),
    [data.cards]
  );

  const refreshData = async () => {
    const res = await fetch("/api/collection", { cache: "no-store" });
    if (res.ok) {
      setData((await res.json()) as PlayerDashboardData);
    }
    router.refresh();
  };

  const handleDevLogin = async () => {
    const res = await fetch("/api/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "minji" }),
    });
    if (res.ok) await refreshData();
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
      <header>
        <p className="text-[11px] font-bold tracking-[0.22em] text-[#ff3d8b] uppercase">
          MARCHÉ · 교환 마켓 &amp; 위시리스트
        </p>
        <h1 className="mt-1.5 text-3xl font-black tracking-tight text-white sm:text-4xl">
          Échanges &amp; Wishlist
        </h1>
        <p className="mt-1.5 text-sm text-zinc-400">
          Trouve automatiquement les fans qui possèdent ta wishlist en double et
          échange en transaction PostgreSQL sécurisée.
        </p>
      </header>

      <TradesPanel
        isLoggedIn={Boolean(data.user)}
        myOwnedCards={ownedCards}
        onTradeExecuted={refreshData}
        onLoginPrompt={isDevAuthEnabled ? handleDevLogin : undefined}
      />
    </div>
  );
}
