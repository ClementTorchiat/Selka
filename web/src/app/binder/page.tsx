import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { BinderPageView } from "@/components/BinderPageView";
import { auth, isDevAuthEnabled } from "@/lib/auth";
import { getOrCreateUserBinder } from "@/lib/binder";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function BinderPage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const userId = session?.user?.id ?? null;

  const [initialData, initialBinder] = await Promise.all([
    getDashboardData(userId),
    userId ? getOrCreateUserBinder(userId) : Promise.resolve(null),
  ]);

  return (
    <AppShell>
      <BinderPageView
        initialData={initialData}
        initialBinder={initialBinder}
        isDevAuthEnabled={isDevAuthEnabled}
      />
    </AppShell>
  );
}
