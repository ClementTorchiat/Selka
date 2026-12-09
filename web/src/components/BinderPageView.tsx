"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { BinderDataDTO } from "@/lib/binder-config";
import type { PlayerDashboardData } from "@/lib/catalog";
import { BinderEditor } from "./BinderEditor";

interface BinderPageViewProps {
  initialData: PlayerDashboardData;
  initialBinder: BinderDataDTO | null;
  isDevAuthEnabled: boolean;
}

export function BinderPageView({
  initialData,
  initialBinder,
  isDevAuthEnabled,
}: BinderPageViewProps) {
  const router = useRouter();
  const [binder, setBinder] = useState<BinderDataDTO | null>(initialBinder);

  const ownedCards = useMemo(
    () => initialData.cards.filter((c) => c.quantity > 0),
    [initialData.cards]
  );

  const uniqueGroups = useMemo(() => {
    const map = new Map<string, { id: number; slug: string; name: string }>();
    for (const c of initialData.cards) {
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
  }, [initialData.cards]);

  const handleDevLogin = async () => {
    const res = await fetch("/api/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "minji" }),
    });
    if (res.ok) router.refresh();
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
      <header>
        <p className="text-[11px] font-bold tracking-[0.22em] text-[#ff3d8b] uppercase">
          BINDER · 포토카드 바인더 3×3
        </p>
        <h1 className="mt-1.5 text-3xl font-black tracking-tight text-white sm:text-4xl">
          Mon classeur &amp; vitrine
        </h1>
        <p className="mt-1.5 text-sm text-zinc-400">
          Organise jusqu&apos;à 10 pages de 9 photocards, habille chaque
          pochette d&apos;un toploader pur CSS et partage ta vitrine publique.
        </p>
      </header>

      <BinderEditor
        binder={binder}
        ownedCards={ownedCards}
        groups={uniqueGroups}
        onBinderChange={setBinder}
        onLoginPrompt={isDevAuthEnabled ? handleDevLogin : undefined}
      />
    </div>
  );
}
