import { headers } from "next/headers";
import Link from "next/link";
import { Lock } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PublicBinderView } from "@/components/PublicBinderView";
import { auth } from "@/lib/auth";
import { getPublicBinderByUsername } from "@/lib/binder";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function PublicBinderPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const decoded = decodeURIComponent(username);
  const [result, hdrs] = await Promise.all([
    getPublicBinderByUsername(decoded),
    headers(),
  ]);
  const session = await auth.api.getSession({ headers: hdrs });

  if (result.status === "not_found") {
    return (
      <AppShell>
        <main className="mx-auto flex min-h-[70dvh] max-w-lg flex-col items-center justify-center px-6 text-center">
          <h1 className="text-2xl font-black text-white">Binder introuvable</h1>
          <p className="mt-2 text-sm text-zinc-400">
            Aucun collectionneur ne correspond à <code>@{decoded}</code>.
          </p>
          <Link
            href="/"
            className="mt-6 rounded-full bg-[#ff3d8b] px-5 py-2 text-xs font-bold text-white"
          >
            Retour sur Selka
          </Link>
        </main>
      </AppShell>
    );
  }

  if (result.status === "private") {
    return (
      <AppShell>
        <main className="mx-auto flex min-h-[70dvh] max-w-lg flex-col items-center justify-center px-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/5 ring-1 ring-white/10">
            <Lock className="h-5 w-5 text-zinc-300" />
          </div>
          <h1 className="mt-4 text-2xl font-black text-white">Binder privé</h1>
          <p className="mt-2 text-sm text-zinc-400">
            {result.ownerName} a choisi de garder son classeur privé pour le
            moment.
          </p>
          <Link
            href="/"
            className="mt-6 rounded-full border border-white/15 bg-white/5 px-5 py-2 text-xs font-semibold text-white"
          >
            Retour sur Selka
          </Link>
        </main>
      </AppShell>
    );
  }

  const ownerDashboard = await getDashboardData(result.binder.owner.id);
  const ownedMythicCount = ownerDashboard.cards.filter(
    (c) => c.rarity === "mythic" && c.quantity > 0
  ).length;

  return (
    <AppShell>
      <PublicBinderView
        binder={result.binder}
        isOwnProfile={session?.user?.id === result.binder.owner.id}
        ownerStats={{
          ownedStandardUnique: ownerDashboard.stats.ownedStandardUnique,
          totalStandardCards: ownerDashboard.stats.totalStandardCards,
          completionPercent: ownerDashboard.stats.completionPercent,
          ownedMythicCount,
          ownedIconicCount: ownerDashboard.stats.ownedIconicUnique,
          totalOwnedCopies: ownerDashboard.stats.totalOwnedCopies,
        }}
      />
    </AppShell>
  );
}
