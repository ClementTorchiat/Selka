import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import {
  binderSlots,
  tradeItems,
  trades,
  userCards,
  wishlists,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { getTradesOverview } from "@/lib/trades";

class TradeValidationError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSchemaInitialized();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Authentification requise." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  const tradeId = Number(id);
  if (!Number.isInteger(tradeId) || tradeId <= 0) {
    return NextResponse.json({ error: "tradeId invalide." }, { status: 400 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: "accept" | "reject" | "cancel";
  };
  const action = body.action;
  if (action !== "accept" && action !== "reject" && action !== "cancel") {
    return NextResponse.json(
      { error: "Action invalide (accept, reject, cancel)." },
      { status: 400 }
    );
  }

  const userId = session.user.id;
  const db = getDb();

  try {
    await db.transaction(async (tx) => {
      // 1. Lock the trade row with FOR UPDATE to prevent double-accept races
      const lockedTradeRes = await tx.execute(sql`
        SELECT id, sender_id, receiver_id, status
        FROM trades
        WHERE id = ${tradeId}
        FOR UPDATE
      `);
      const tradeRow = lockedTradeRes.rows[0] as
        | {
            id: number;
            sender_id: string;
            receiver_id: string;
            status: string;
          }
        | undefined;

      if (!tradeRow) {
        throw new TradeValidationError("Échange introuvable.", 404);
      }
      if (tradeRow.status !== "pending") {
        throw new TradeValidationError(
          "Cet échange a déjà été traité ou annulé.",
          409
        );
      }

      if (action === "cancel") {
        if (tradeRow.sender_id !== userId) {
          throw new TradeValidationError(
            "Seul l'expéditeur peut annuler cet échange.",
            403
          );
        }
        await tx
          .update(trades)
          .set({ status: "cancelled", resolvedAt: new Date() })
          .where(eq(trades.id, tradeId));
        return;
      }

      if (tradeRow.receiver_id !== userId) {
        throw new TradeValidationError(
          "Seul le destinataire peut accepter ou refuser cet échange.",
          403
        );
      }

      if (action === "reject") {
        await tx
          .update(trades)
          .set({ status: "rejected", resolvedAt: new Date() })
          .where(eq(trades.id, tradeId));
        return;
      }

      // 2. ACCEPT: Load all trade_items and lock every involved user_cards row FOR UPDATE
      const items = await tx
        .select()
        .from(tradeItems)
        .where(eq(tradeItems.tradeId, tradeId));

      if (items.length === 0) {
        throw new TradeValidationError("Échange vide.", 400);
      }

      // Deterministic lock ordering (user_id, card_id) prevents deadlocks
      const sortedItems = [...items].sort(
        (a, b) =>
          a.ownerId.localeCompare(b.ownerId) || a.cardId - b.cardId
      );

      for (const item of sortedItems) {
        const lockedCardRes = await tx.execute(sql`
          SELECT quantity
          FROM user_cards
          WHERE user_id = ${item.ownerId} AND card_id = ${item.cardId}
          FOR UPDATE
        `);
        const ownedRow = lockedCardRes.rows[0] as
          | { quantity: number }
          | undefined;
        const currentQty = Number(ownedRow?.quantity ?? 0);
        if (currentQty < item.quantity) {
          throw new TradeValidationError(
            "Échange impossible : un des joueurs ne possède plus la quantité requise.",
            409
          );
        }
      }

      // 3. Execute atomic bidirectional transfers
      for (const item of sortedItems) {
        const recipientId =
          item.ownerId === tradeRow.sender_id
            ? tradeRow.receiver_id
            : tradeRow.sender_id;

        // Decrement owner
        const updatedOwnerRes = await tx.execute(sql`
          UPDATE user_cards
          SET quantity = quantity - ${item.quantity}
          WHERE user_id = ${item.ownerId} AND card_id = ${item.cardId}
          RETURNING quantity
        `);
        const remaining = Number(
          (updatedOwnerRes.rows[0] as { quantity: number } | undefined)
            ?.quantity ?? 0
        );
        if (remaining <= 0) {
          await tx
            .delete(userCards)
            .where(
              and(
                eq(userCards.userId, item.ownerId),
                eq(userCards.cardId, item.cardId)
              )
            );
          // Clean any binder slots of the former owner pointing to this card
          await tx
            .delete(binderSlots)
            .where(
              and(
                eq(binderSlots.userId, item.ownerId),
                eq(binderSlots.cardId, item.cardId)
              )
            );
        }

        // Increment recipient (upsert)
        await tx
          .insert(userCards)
          .values({
            userId: recipientId,
            cardId: item.cardId,
            quantity: item.quantity,
          })
          .onConflictDoUpdate({
            target: [userCards.userId, userCards.cardId],
            set: { quantity: sql`${userCards.quantity} + ${item.quantity}` },
          });

        // Remove newly obtained card from recipient's wishlist if present
        await tx
          .delete(wishlists)
          .where(
            and(
              eq(wishlists.userId, recipientId),
              eq(wishlists.cardId, item.cardId)
            )
          );
      }

      // 4. Mark trade accepted
      await tx
        .update(trades)
        .set({ status: "accepted", resolvedAt: new Date() })
        .where(eq(trades.id, tradeId));
    });
  } catch (err) {
    if (err instanceof TradeValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const overview = await getTradesOverview(userId);
  return NextResponse.json({ ok: true, action, overview });
}
