import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { cards, comebacks, groups, idols, userCards, users } from "@/db/schema";
import { auth, isDevAuthEnabled } from "@/lib/auth";
import {
  CARDS_PER_BOOSTER,
  MAX_BOOSTER_CHARGES,
  computeBoosterCharges,
  drawWeightedCards,
} from "@/lib/game";
import { filterCardsForPack, getBoosterPack } from "@/lib/packs";

export async function POST(request: Request) {
  await ensureSchemaInitialized();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Connecte-toi pour ouvrir un booster." },
      { status: 401 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    devRefill?: boolean;
    packId?: string;
  };
  const chosenPack = getBoosterPack(body.packId);
  const db = getDb();
  const userId = session.user.id;

  // Optional dev-only refill to test multiple pulls comfortably in local development
  if (body.devRefill && isDevAuthEnabled) {
    await db
      .update(users)
      .set({ boosterCharges: MAX_BOOSTER_CHARGES, lastChargeAt: new Date() })
      .where(eq(users.id, userId));
    return NextResponse.json({
      refilled: true,
      boosterCharges: MAX_BOOSTER_CHARGES,
      nextChargeAt: null,
    });
  }

  const now = new Date();
  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) {
    return NextResponse.json({ error: "Joueur introuvable." }, { status: 404 });
  }

  const chargeInfo = computeBoosterCharges(
    userRow.boosterCharges,
    new Date(userRow.lastChargeAt),
    now
  );

  if (chargeInfo.charges <= 0) {
    return NextResponse.json(
      {
        error: "Plus de charges de booster disponibles. Attends la recharge !",
        boosterCharges: 0,
        nextChargeAt: chargeInfo.nextChargeAt?.toISOString() ?? null,
      },
      { status: 429 }
    );
  }

  const activePool = await db
    .select({
      card: cards,
      idol: idols,
      group: groups,
      comeback: comebacks,
    })
    .from(cards)
    .innerJoin(idols, eq(cards.idolId, idols.id))
    .innerJoin(groups, eq(idols.groupId, groups.id))
    .leftJoin(comebacks, eq(cards.comebackId, comebacks.id))
    .where(eq(cards.isActive, true));

  const flatPool = activePool.map((row) => ({
    id: row.card.id,
    rarity: row.card.rarity,
    groupSlug: row.group.slug,
    row,
  }));
  const packPool = filterCardsForPack(flatPool, chosenPack);

  const drawn = drawWeightedCards(
    packPool,
    CARDS_PER_BOOSTER,
    userRow.renaissanceLevel
  );

  const existingOwned = await db
    .select({ cardId: userCards.cardId, quantity: userCards.quantity })
    .from(userCards)
    .where(eq(userCards.userId, userId));
  const ownedCounts = new Map<number, number>(
    existingOwned.map((r) => [r.cardId, r.quantity])
  );

  const remainingCharges = chargeInfo.charges - 1;
  const newLastChargeAt =
    chargeInfo.charges >= MAX_BOOSTER_CHARGES
      ? now
      : chargeInfo.effectiveLastChargeAt;

  // Persist charge consumption & card grants in a single SQL transaction
  const pulls: Array<{
    card: {
      id: number;
      stageName: string;
      groupName: string;
      groupSlug: string;
      groupAccent: string;
      comebackTitle: string | null;
      releaseDate: string | null;
      rarity: (typeof cards.$inferSelect)["rarity"];
      scoreTotal: number;
      scoreSnapshot: (typeof cards.$inferSelect)["scoreSnapshot"];
      imageKey: string;
      mediaType: (typeof cards.$inferSelect)["mediaType"];
      mediaUrl: string | null;
      posterUrl: string | null;
      iconicTitle: string | null;
      iconicCategory: (typeof cards.$inferSelect)["iconicCategory"];
      iconicDescription: string | null;
      customDesignKey: string | null;
      customDesignConfig: (typeof cards.$inferSelect)["customDesignConfig"];
    };
    isNew: boolean;
    newQuantity: number;
  }> = [];

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        boosterCharges: remainingCharges,
        lastChargeAt: newLastChargeAt,
      })
      .where(eq(users.id, userId));

    for (const pick of drawn) {
      const prevQty = ownedCounts.get(pick.id) ?? 0;
      const nextQty = prevQty + 1;
      ownedCounts.set(pick.id, nextQty);

      if (prevQty === 0) {
        await tx.insert(userCards).values({
          userId,
          cardId: pick.id,
          quantity: 1,
        });
      } else {
        await tx
          .update(userCards)
          .set({ quantity: sql`${userCards.quantity} + 1` })
          .where(
            and(eq(userCards.userId, userId), eq(userCards.cardId, pick.id))
          );
      }

      const { card, idol, group, comeback } = pick.row;
      pulls.push({
        card: {
          id: card.id,
          stageName: idol.stageName,
          groupName: group.name,
          groupSlug: group.slug,
          groupAccent: group.accentColor,
          comebackTitle: comeback?.title ?? null,
          releaseDate: comeback?.releaseDate ?? null,
          rarity: card.rarity,
          scoreTotal: card.scoreTotal,
          scoreSnapshot: card.scoreSnapshot,
          imageKey: card.imageKey,
          mediaType: card.mediaType,
          mediaUrl: card.mediaUrl,
          posterUrl: card.posterUrl,
          iconicTitle: card.iconicTitle,
          iconicCategory: card.iconicCategory,
          iconicDescription: card.iconicDescription,
          customDesignKey: card.customDesignKey,
          customDesignConfig: card.customDesignConfig,
        },
        isNew: prevQty === 0,
        newQuantity: nextQty,
      });
    }
  });

  const updatedChargeInfo = computeBoosterCharges(
    remainingCharges,
    newLastChargeAt,
    now
  );

  return NextResponse.json({
    packId: chosenPack.id,
    pulls,
    boosterCharges: updatedChargeInfo.charges,
    maxBoosterCharges: MAX_BOOSTER_CHARGES,
    nextChargeAt: updatedChargeInfo.nextChargeAt?.toISOString() ?? null,
  });
}
