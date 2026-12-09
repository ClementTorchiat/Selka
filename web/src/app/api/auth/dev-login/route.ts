import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { getDb } from "@/db";
import { binders, users } from "@/db/schema";
import { auth, isDevAuthEnabled } from "@/lib/auth";

const DEV_PROFILES = {
  minji: {
    name: "Minji (Collector)",
    username: "minji_ult",
    email: "minji@selka.local",
    password: "selka-dev-password",
  },
  hanni: {
    name: "Hanni (Trader)",
    username: "hanni_trades",
    email: "hanni@selka.local",
    password: "selka-dev-password",
  },
} as const;

type DevProfileKey = keyof typeof DEV_PROFILES;

export async function POST(request: Request) {
  if (!isDevAuthEnabled) {
    return NextResponse.json(
      { error: "Dev auth désactivée en production." },
      { status: 403 }
    );
  }

  await ensureSchemaInitialized();
  const body = (await request.json().catch(() => ({}))) as {
    profile?: string;
  };
  const key: DevProfileKey =
    body.profile === "hanni" ? "hanni" : "minji";
  const profile = DEV_PROFILES[key];

  const db = getDb();
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, profile.email))
    .limit(1);

  if (!existing) {
    await auth.api.signUpEmail({
      body: {
        name: profile.name,
        email: profile.email,
        password: profile.password,
      },
      headers: request.headers,
    });
  }

  const signInRes = await auth.api.signInEmail({
    body: {
      email: profile.email,
      password: profile.password,
    },
    headers: request.headers,
    asResponse: true,
  });

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.email, profile.email))
    .limit(1);

  if (userRow) {
    if (!userRow.username) {
      await db
        .update(users)
        .set({ username: profile.username, boosterCharges: 5 })
        .where(eq(users.id, userRow.id));
    }
    await db
      .insert(binders)
      .values({
        userId: userRow.id,
        title: `Binder de ${profile.name.split(" ")[0]}`,
        themeId: key === "minji" ? "rose-quartz" : "midnight-hologram",
        isPublic: true,
      })
      .onConflictDoNothing();
  }

  const response = NextResponse.json({ ok: true, profile: key });
  const setCookie = signInRes.headers.get("set-cookie");
  if (setCookie) {
    response.headers.set("set-cookie", setCookie);
  }
  return response;
}
