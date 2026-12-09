import { headers } from "next/headers";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { AdminDashboard } from "@/components/AdminDashboard";
import { checkIsAdminUserId, getAdminCardsList } from "@/lib/admin";
import { auth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const isAdmin = await checkIsAdminUserId(session?.user?.id ?? null);

  if (!isAdmin) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/35">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-2xl font-bold text-white">
          Accès réservé Admin
        </h1>
        <p className="mt-2 text-xs text-zinc-400">
          Connecte-toi d&apos;abord sur l&apos;accueil (compte dev en local ou
          Discord correspondant à <code>ADMIN_DISCORD_ID</code>) pour accéder au
          studio de validation visuelle.
        </p>
        <Link
          href="/"
          className="mt-6 rounded-full bg-gradient-to-r from-pink-500 to-violet-500 px-5 py-2 text-xs font-semibold text-white"
        >
          Retour sur Selka
        </Link>
      </main>
    );
  }

  const cards = await getAdminCardsList();
  return <AdminDashboard initialCards={cards} />;
}
