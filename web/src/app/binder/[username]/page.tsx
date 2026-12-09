import Link from "next/link";
import { Lock } from "lucide-react";
import { PublicBinderView } from "@/components/PublicBinderView";
import { getPublicBinderByUsername } from "@/lib/binder";

export const dynamic = "force-dynamic";

export default async function PublicBinderPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const decoded = decodeURIComponent(username);
  const result = await getPublicBinderByUsername(decoded);

  if (result.status === "not_found") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-6 text-center">
        <h1 className="text-2xl font-bold text-white">Binder introuvable</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Aucun collectionneur ne correspond à <code>@{decoded}</code>.
        </p>
        <Link
          href="/"
          className="mt-6 rounded-full bg-pink-500 px-5 py-2 text-xs font-semibold text-white"
        >
          Retour sur Selka
        </Link>
      </main>
    );
  }

  if (result.status === "private") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/5 ring-1 ring-white/10">
          <Lock className="h-5 w-5 text-zinc-300" />
        </div>
        <h1 className="mt-4 text-2xl font-bold text-white">Binder privé</h1>
        <p className="mt-2 text-sm text-zinc-400">
          {result.ownerName} a choisi de garder son classeur privé pour le
          moment.
        </p>
        <Link
          href="/"
          className="mt-6 rounded-full bg-white/10 px-5 py-2 text-xs font-semibold text-white ring-1 ring-white/15"
        >
          Retour sur Selka
        </Link>
      </main>
    );
  }

  return <PublicBinderView binder={result.binder} />;
}
