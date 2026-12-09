import { headers } from "next/headers";
import { SelkaWorkspace } from "@/components/SelkaWorkspace";
import { checkIsAdminUserId } from "@/lib/admin";
import { auth, isDevAuthEnabled, isDiscordConfigured } from "@/lib/auth";
import { getOrCreateUserBinder } from "@/lib/binder";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const userId = session?.user?.id ?? null;
  const [initialData, initialBinder, isAdmin] = await Promise.all([
    getDashboardData(userId),
    userId ? getOrCreateUserBinder(userId) : Promise.resolve(null),
    checkIsAdminUserId(userId),
  ]);

  return (
    <SelkaWorkspace
      initialData={initialData}
      initialBinder={initialBinder}
      isAdmin={isAdmin}
      isDiscordConfigured={isDiscordConfigured}
      isDevAuthEnabled={isDevAuthEnabled}
    />
  );
}
