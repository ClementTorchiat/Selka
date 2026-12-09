import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import {
  binderSlots,
  cards,
  trades,
  userCards,
  users,
} from "@/db/schema";
import { auth, isDevAuthEnabled } from "@/lib/auth";
import {
  getIconicMultiplier,
  MAX_BOOSTER_CHARGES,
  RENAISSANCE_THRESHOLD_PCT,
} from "@/lib/game";

export async function POST(request: Request) {
  await ensureSchemaInitialized();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Connecte-toi pour déclencher une Renaissance." },
      { status: 401 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    devForce?: boolean;
  };
  const allowDevBypass = Boolean(body.devForce && isDevAuthEnabled);
  const userId = session.user.id;
  const db = getDb();

  // Compute standard catalog completion %
  const standardCards = await db
    .select({ id: cards.id })
    .from(cards)
    .where(and(eq(cards.isActive, true), ne(cards.rarity, "iconic")));
  const standardIds = standardCards.map((c) => c.id);

  const ownedStandard =
    standardIds.length > 0
      ? await db
          .select({ cardId: userCards.cardId })
          .from(userCards)
          .where(
            and(
              eq(userCards.userId, userId),
              inArray(userCards.cardId, standardIds)
            )
          )
      : [];

  const completionPct =
    standardIds.length > 0
      ? Math.round((ownedStandard.length / standardIds.length) * 100)
      : 0;

  if (completionPct < RENAISSANCE_THRESHOLD_PCT && !allowDevBypass) {
    return NextResponse.json(
      {
        error: `Il faut atteindre ${RENAISSANCE_THRESHOLD_PCT} % du catalogue standard pour la Renaissance (actuellement ${completionPct} %).`,
        completionPercent: completionPct,
        requiredPercent: RENAISSANCE_THRESHOLD_PCT,
      },
      { status: 400 }
    );
  }

  // Exact GDD Section 8.2 Transaction Renaissance:
  // 1. Delete all user_cards where cards.rarity != 'iconic'
  // 2. Clean associated binder_slots for non-iconic cards (keep Iconique slots intact!)
  // 3. Cancel any pending trades involving this user
  // 4. Increment renaissance_level & refill starter booster charges
  const result = await db.transaction(async (tx) => {
    const nonIconicCardRows = await tx
      .select({ id: cards.id })
      .from(cards)
      .where(ne(cards.rarity, "iconic"));
    const nonIconicIds = nonIconicCardRows.map((r) => r.id);

    let removedCardsCount = 0;
    if (nonIconicIds.length > 0) {
      const deletedCards = await tx
        .delete(userCards)
        .where(
          and(
            eq(userCards.userId, userId),
            inArray(userCards.cardId, nonIconicIds)
          )
        )
        .returning({ cardId: userCards.cardId });
      removedCardsCount = deletedCards.length;

      await tx
        .delete(binderSlots)
        .where(
          and(
            eq(binderSlots.userId, userId),
            inArray(binderSlots.cardId, nonIconicIds)
          )
        );
    }

    // Cancel pending trades so no stale trade references deleted cards
    await tx
      .update(trades)
      .set({ status: "cancelled", resolvedAt: new Date() })
      .where(
        and(
          eq(trades.status, "pending"),
          or(eq(trades.senderId, userId), eq(trades.receiverId, userId))
        )
      );

    const [updatedUser] = await tx
      .update(users)
      .set({
        renaissanceLevel: sql`${users.renaissanceLevel} + 1`,
        boosterCharges: MAX_BOOSTER_CHARGES,
        lastChargeAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning({ renaissanceLevel: users.renaissanceLevel });

    const preservedIconic = await tx
      .select({ cardId: userCards.cardId })
      .from(userCards)
      .innerJoin(cards, eq(userCards.cardId, cards.id))
      .where(and(eq(userCards.userId, userId), eq(cards.rarity, "iconic")));

    return {
      renaissanceLevel: updatedUser.renaissanceLevel,
      iconicMultiplier: getIconicMultiplier(updatedUser.renaissanceLevel),
      removedStandardUnique: removedCardsCount,
      preservedIconicUnique: preservedIconic.length,
    };
  });

  return NextResponse.json({ ok: true, ...result });
}
