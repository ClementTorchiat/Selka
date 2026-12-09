import type { ReactNode } from "react";
import { headers } from "next/headers";
import { checkIsAdminUserId } from "@/lib/admin";
import { auth, isDevAuthEnabled, isDiscordConfigured } from "@/lib/auth";
import { getDashboardData } from "@/lib/catalog";
import { AppNavbar } from "./AppNavbar";

export async function AppShell({ children }: { children: ReactNode }) {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const userId = session?.user?.id ?? null;

  const [dashboard, isAdmin] = await Promise.all([
    getDashboardData(userId),
    checkIsAdminUserId(userId),
  ]);

  const navUser = dashboard.user
    ? {
        id: dashboard.user.id,
        name: dashboard.user.name,
        username: dashboard.user.username,
        renaissanceLevel: dashboard.user.renaissanceLevel,
        iconicMultiplier: dashboard.user.iconicMultiplier,
        boosterCharges: dashboard.user.boosterCharges,
        maxBoosterCharges: dashboard.user.maxBoosterCharges,
      }
    : null;

  return (
    <div className="flex min-h-dvh flex-col">
      <AppNavbar
        user={navUser}
        isAdmin={isAdmin}
        isDiscordConfigured={isDiscordConfigured}
        isDevAuthEnabled={isDevAuthEnabled}
      />
      <div className="flex-1">{children}</div>
    </div>
  );
}
