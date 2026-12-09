import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { ProgressionView } from "@/components/ProgressionView";
import { auth, isDevAuthEnabled } from "@/lib/auth";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function ProgressionPage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const initialData = await getDashboardData(session?.user?.id ?? null);

  return (
    <AppShell>
      <ProgressionView
        initialData={initialData}
        isDevAuthEnabled={isDevAuthEnabled}
      />
    </AppShell>
  );
}
