import { headers } from "next/headers";
import { SelkaWorkspace } from "@/components/SelkaWorkspace";
import { auth, isDevAuthEnabled, isDiscordConfigured } from "@/lib/auth";
import { getOrCreateUserBinder } from "@/lib/binder";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const userId = session?.user?.id ?? null;
  const [initialData, initialBinder] = await Promise.all([
    getDashboardData(userId),
    userId ? getOrCreateUserBinder(userId) : Promise.resolve(null),
  ]);

  return (
    <SelkaWorkspace
      initialData={initialData}
      initialBinder={initialBinder}
      isDiscordConfigured={isDiscordConfigured}
      isDevAuthEnabled={isDevAuthEnabled}
    />
  );
}
