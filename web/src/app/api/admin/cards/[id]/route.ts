import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { cards, rarityEnum, type Rarity } from "@/db/schema";
import { requireAdminSession } from "@/lib/admin";
import {
  ICONIC_CATEGORIES,
  type IconicCategory,
  type IconicDesignConfig,
} from "@/lib/iconic-designs";

const VALID_RARITIES = new Set<string>(rarityEnum.enumValues);
const VALID_ICONIC_CATEGORIES = new Set<string>(
  ICONIC_CATEGORIES.map((c) => c.key)
);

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
    iconicTitle?: string | null;
    iconicCategory?: string | null;
    iconicDescription?: string | null;
    customDesignKey?: string | null;
    customDesignConfig?: IconicDesignConfig | null;
  };

  const updates: Partial<typeof cards.$inferInsert> = {};
  if (typeof body.isActive === "boolean") {
    updates.isActive = body.isActive;
  }
  if (typeof body.rarity === "string" && VALID_RARITIES.has(body.rarity)) {
    updates.rarity = body.rarity as Rarity;
  }
  if (body.iconicTitle !== undefined) {
    updates.iconicTitle = body.iconicTitle ? body.iconicTitle.trim() : null;
  }
  if (body.iconicCategory !== undefined) {
    updates.iconicCategory =
      body.iconicCategory && VALID_ICONIC_CATEGORIES.has(body.iconicCategory)
        ? (body.iconicCategory as IconicCategory)
        : null;
  }
  if (body.iconicDescription !== undefined) {
    updates.iconicDescription = body.iconicDescription
      ? body.iconicDescription.trim()
      : null;
  }
  if (body.customDesignKey !== undefined) {
    updates.customDesignKey = body.customDesignKey
      ? body.customDesignKey.trim()
      : null;
  }
  if (body.customDesignConfig !== undefined) {
    updates.customDesignConfig = body.customDesignConfig;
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

export async function DELETE(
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

  await ensureSchemaInitialized();
  const db = getDb();
  const [deleted] = await db
    .delete(cards)
    .where(eq(cards.id, cardId))
    .returning({ id: cards.id });

  if (!deleted) {
    return NextResponse.json({ error: "Carte introuvable." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, deletedId: deleted.id });
}
