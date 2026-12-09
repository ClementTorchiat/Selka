import { asc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { AdminDashboard } from "@/components/AdminDashboard";
import { AppShell } from "@/components/AppShell";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { groups, idols } from "@/db/schema";
import { checkIsAdminUserId, getAdminCardsList } from "@/lib/admin";
import { auth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const isAdmin = await checkIsAdminUserId(session?.user?.id ?? null);

  if (!isAdmin) {
    return (
      <AppShell>
        <main className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center px-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/35">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-white">
            Accès réservé Admin
          </h1>
          <p className="mt-2 text-xs text-zinc-400">
            Connecte-toi d&apos;abord (compte dev en local ou Discord
            correspondant à <code>ADMIN_DISCORD_ID</code>) pour accéder au
            studio de validation visuelle.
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

  await ensureSchemaInitialized();
  const db = getDb();
  const [cards, idolOptions] = await Promise.all([
    getAdminCardsList(),
    db
      .select({
        id: idols.id,
        stageName: idols.stageName,
        groupId: groups.id,
        groupName: groups.name,
        groupSlug: groups.slug,
      })
      .from(idols)
      .innerJoin(groups, eq(idols.groupId, groups.id))
      .orderBy(asc(groups.name), asc(idols.stageName)),
  ]);
  return (
    <AppShell>
      <AdminDashboard initialCards={cards} idolOptions={idolOptions} />
    </AppShell>
  );
}
