"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, ShieldCheck, Sparkles, User } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export interface NavbarUserSummary {
  id: string;
  name: string;
  username: string | null;
  renaissanceLevel: number;
  iconicMultiplier: number;
  boosterCharges: number;
  maxBoosterCharges: number;
}

interface AppNavbarProps {
  user: NavbarUserSummary | null;
  isAdmin: boolean;
  isDiscordConfigured: boolean;
  isDevAuthEnabled: boolean;
}

const NAV_ITEMS = [
  { href: "/", label: "Boosters" },
  { href: "/collection", label: "Collection" },
  { href: "/wiki", label: "Wiki" },
  { href: "/binder", label: "Binder" },
  { href: "/marche", label: "Marché" },
  { href: "/progression", label: "Progression" },
];

export function AppNavbar({
  user,
  isAdmin,
  isDiscordConfigured,
  isDevAuthEnabled,
}: AppNavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [authBusy, setAuthBusy] = useState(false);

  const handleDiscordLogin = async () => {
    setAuthBusy(true);
    try {
      await authClient.signIn.social({
        provider: "discord",
        callbackURL: pathname || "/",
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDevLogin = async (profile: "minji" | "hanni") => {
    setAuthBusy(true);
    try {
      const res = await fetch("/api/auth/dev-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await authClient.signOut();
      router.refresh();
    } finally {
      setAuthBusy(false);
    }
  };

  const chargePct = user
    ? Math.round((user.boosterCharges / Math.max(1, user.maxBoosterCharges)) * 100)
    : 0;
  const ringCircumference = 2 * Math.PI * 13;
  const ringOffset = ringCircumference * (1 - chargePct / 100);
  const profileHref = user?.username
    ? `/binder/${encodeURIComponent(user.username)}`
    : "/binder";

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0b0a10]/88 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Left: Brand + Real Multi-Page Navigation */}
        <div className="flex items-center gap-6">
          <Link href="/" className="group flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#ff3d8b] via-fuchsia-500 to-violet-500 text-sm font-black text-white shadow-md shadow-[#ff3d8b]/30">
              ✦
            </span>
            <span className="flex items-baseline gap-1.5">
              <span className="text-base font-black tracking-[0.14em] text-white">
                SELKA
              </span>
              <span className="hidden text-[10px] font-semibold text-pink-300/80 sm:inline">
                셀카
              </span>
            </span>
          </Link>

          <nav
            aria-label="Navigation principale"
            className="hidden items-center gap-1 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname === item.href ||
                    pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative px-3.5 py-5 text-[13px] font-semibold transition ${
                    isActive
                      ? "text-white"
                      : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-full bg-[#ff3d8b]"
                    />
                  )}
                </Link>
              );
            })}

            {(isAdmin || (user && isDevAuthEnabled)) && (
              <Link
                href="/admin"
                className={`relative ml-1 inline-flex items-center gap-1.5 px-3 py-5 text-[13px] font-semibold transition ${
                  pathname.startsWith("/admin")
                    ? "text-amber-300"
                    : "text-amber-300/75 hover:text-amber-200"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Studio
                {pathname.startsWith("/admin") && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-full bg-amber-400"
                  />
                )}
              </Link>
            )}
          </nav>
        </div>

        {/* Right: Sleek HUD (Charge Ring + Renaissance + Profile/Auth) */}
        <div className="flex items-center gap-2.5">
          {user ? (
            <>
              {/* Booster Charge Ring + Renaissance Pill */}
              <div className="flex items-center gap-2.5 rounded-full border border-white/10 bg-[#151320] py-1 pr-3 pl-1.5">
                <Link
                  href="/"
                  title={`${user.boosterCharges}/${user.maxBoosterCharges} boosters gratuits`}
                  className="relative flex h-8 w-8 items-center justify-center"
                >
                  <svg className="h-8 w-8 -rotate-90" viewBox="0 0 32 32">
                    <circle
                      cx="16"
                      cy="16"
                      r="13"
                      fill="none"
                      stroke="rgba(255,255,255,0.1)"
                      strokeWidth="2.5"
                    />
                    <circle
                      cx="16"
                      cy="16"
                      r="13"
                      fill="none"
                      stroke="#ff3d8b"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <span className="absolute font-mono text-[11px] font-bold text-white">
                    {user.boosterCharges}
                  </span>
                </Link>

                <span className="flex items-center gap-1 text-xs font-semibold text-zinc-200">
                  <Sparkles className="h-3.5 w-3.5 text-pink-400" />
                  <span className="hidden sm:inline">Iconique</span> ×
                  {user.iconicMultiplier}
                </span>
              </div>

              {/* Profile Vitrine Pill + Sign Out */}
              <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-[#151320] py-1 pr-2.5 pl-1.5">
                <Link
                  href={profileHref}
                  className="flex items-center gap-2 text-xs font-semibold text-white transition hover:text-pink-200"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#ff3d8b] to-violet-500 text-[11px] font-black text-white ring-2 ring-pink-400/40">
                    {user.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden max-w-28 truncate sm:inline">
                    {user.name}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={authBusy}
                  aria-label="Se déconnecter"
                  className="ml-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              {isDiscordConfigured && (
                <button
                  type="button"
                  onClick={handleDiscordLogin}
                  disabled={authBusy}
                  className="cursor-pointer rounded-full bg-[#5865F2] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#4752C4]"
                >
                  Discord
                </button>
              )}
              {isDevAuthEnabled && (
                <>
                  <button
                    type="button"
                    onClick={() => handleDevLogin("minji")}
                    disabled={authBusy}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#ff3d8b] px-3.5 py-1.5 text-xs font-bold text-white shadow shadow-[#ff3d8b]/30 transition hover:brightness-110"
                  >
                    <User className="h-3.5 w-3.5" />
                    Minji (Dev)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDevLogin("hanni")}
                    disabled={authBusy}
                    className="cursor-pointer rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
                  >
                    Hanni
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Compact mobile nav bar */}
      <nav
        aria-label="Navigation mobile"
        className="flex items-center justify-around border-t border-white/[0.06] px-2 py-1.5 md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                isActive ? "bg-[#ff3d8b] text-white" : "text-zinc-400"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
