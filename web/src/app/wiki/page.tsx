import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { WikiView } from "@/components/WikiView";
import { auth } from "@/lib/auth";
import { getDashboardData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function WikiPage() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const initialData = await getDashboardData(session?.user?.id ?? null);

  return (
    <AppShell>
      <WikiView initialData={initialData} />
    </AppShell>
  );
}
