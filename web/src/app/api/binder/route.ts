import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { binders, groups, users } from "@/db/schema";
import { auth } from "@/lib/auth";
import { getOrCreateUserBinder, VALID_THEME_IDS } from "@/lib/binder";

export async function GET(request: Request) {
  await ensureSchemaInitialized();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }
  const binder = await getOrCreateUserBinder(session.user.id);
  return NextResponse.json({ binder });
}

export async function PATCH(request: Request) {
  await ensureSchemaInitialized();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    title?: string;
    themeId?: string;
    isPublic?: boolean;
    ultGroupId?: number | null;
  };

  const userId = session.user.id;
  await getOrCreateUserBinder(userId);
  const db = getDb();

  const binderUpdates: Partial<typeof binders.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (typeof body.title === "string") {
    const trimmed = body.title.trim().slice(0, 48);
    if (trimmed.length > 0) {
      binderUpdates.title = trimmed;
    }
  }
  if (typeof body.themeId === "string" && VALID_THEME_IDS.has(body.themeId)) {
    binderUpdates.themeId = body.themeId;
  }
  if (typeof body.isPublic === "boolean") {
    binderUpdates.isPublic = body.isPublic;
  }

  await db
    .update(binders)
    .set(binderUpdates)
    .where(eq(binders.userId, userId));

  if (body.ultGroupId !== undefined) {
    if (body.ultGroupId === null) {
      await db
        .update(users)
        .set({ ultGroupId: null })
        .where(eq(users.id, userId));
    } else {
      const gid = Number(body.ultGroupId);
      if (Number.isInteger(gid) && gid > 0) {
        const [g] = await db
          .select({ id: groups.id })
          .from(groups)
          .where(eq(groups.id, gid))
          .limit(1);
        if (g) {
          await db
            .update(users)
            .set({ ultGroupId: g.id })
            .where(eq(users.id, userId));
        }
      }
    }
  }

  const updated = await getOrCreateUserBinder(userId);
  return NextResponse.json({ binder: updated });
}
