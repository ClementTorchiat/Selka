import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { MarchePageView } from "@/components/MarchePageView";
import { auth, isDevAuthEnabled } from "@/lib/auth";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function MarchePage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const initialData = await getDashboardData(session?.user?.id ?? null);

  return (
    <AppShell>
      <MarchePageView
        initialData={initialData}
        isDevAuthEnabled={isDevAuthEnabled}
      />
    </AppShell>
  );
}
