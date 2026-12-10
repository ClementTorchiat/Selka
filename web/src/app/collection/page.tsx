import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { CollectionView } from "@/components/CollectionView";
import { getServerSession } from "@/lib/auth";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function CollectionPage() {
  const hdrs = await headers();
  const session = await getServerSession(hdrs);
  const initialData = await getDashboardData(session?.user?.id ?? null);

  return (
    <AppShell>
      <CollectionView initialData={initialData} />
    </AppShell>
  );
}
