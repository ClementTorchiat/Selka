import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { BoostersView } from "@/components/BoostersView";
import { auth, isDevAuthEnabled } from "@/lib/auth";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const initialData = await getDashboardData(session?.user?.id ?? null);

  return (
    <AppShell>
      <BoostersView
        initialData={initialData}
        isDevAuthEnabled={isDevAuthEnabled}
      />
    </AppShell>
  );
}
