import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { cards, rarityEnum, type Rarity } from "@/db/schema";
import { requireAdminSession } from "@/lib/admin";

const VALID_RARITIES = new Set<string>(rarityEnum.enumValues);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const adminId = await requireAdminSession(request);
  if (!adminId) {
    return NextResponse.json(
      { error: "Accès réservé à l'administrateur." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const cardId = Number(id);
  if (!Number.isInteger(cardId) || cardId <= 0) {
    return NextResponse.json({ error: "cardId invalide." }, { status: 400 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    isActive?: boolean;
    rarity?: string;
  };

  const updates: Partial<typeof cards.$inferInsert> = {};
  if (typeof body.isActive === "boolean") {
    updates.isActive = body.isActive;
  }
  if (typeof body.rarity === "string" && VALID_RARITIES.has(body.rarity)) {
    updates.rarity = body.rarity as Rarity;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: "Aucun champ valide à mettre à jour." },
      { status: 400 }
    );
  }

  await ensureSchemaInitialized();
  const db = getDb();
  const [updated] = await db
    .update(cards)
    .set(updates)
    .where(eq(cards.id, cardId))
    .returning({
      id: cards.id,
      isActive: cards.isActive,
      rarity: cards.rarity,
    });

  if (!updated) {
    return NextResponse.json({ error: "Carte introuvable." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, card: updated });
}
