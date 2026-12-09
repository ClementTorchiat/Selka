import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { wishlists } from "@/db/schema";
import { auth } from "@/lib/auth";

export async function POST(request: Request) {
  await ensureSchemaInitialized();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { cardId?: number };
  const cardId = Number(body.cardId);
  if (!Number.isInteger(cardId) || cardId <= 0) {
    return NextResponse.json({ error: "cardId invalide." }, { status: 400 });
  }

  const db = getDb();
  const userId = session.user.id;

  const [existing] = await db
    .select()
    .from(wishlists)
    .where(and(eq(wishlists.userId, userId), eq(wishlists.cardId, cardId)))
    .limit(1);

  if (existing) {
    await db
      .delete(wishlists)
      .where(and(eq(wishlists.userId, userId), eq(wishlists.cardId, cardId)));
    return NextResponse.json({ cardId, wishlisted: false });
  }

  await db.insert(wishlists).values({ userId, cardId, priority: 1 });
  return NextResponse.json({ cardId, wishlisted: true });
}
