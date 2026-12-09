import { headers } from "next/headers";
import { SelkaWorkspace } from "@/components/SelkaWorkspace";
import { auth, isDevAuthEnabled, isDiscordConfigured } from "@/lib/auth";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const initialData = await getDashboardData(session?.user?.id ?? null);

  return (
    <SelkaWorkspace
      initialData={initialData}
      isDiscordConfigured={isDiscordConfigured}
      isDevAuthEnabled={isDevAuthEnabled}
    />
  );
}
