import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { tradeItems, trades, userCards, users } from "@/db/schema";
import { auth } from "@/lib/auth";
import { getTradesOverview } from "@/lib/trades";

interface TradeProposalItemInput {
  cardId: number;
  quantity?: number;
}

export async function GET(request: Request) {
  await ensureSchemaInitialized();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Authentification requise." },
      { status: 401 }
    );
  }
  const overview = await getTradesOverview(session.user.id);
  return NextResponse.json(overview);
}

export async function POST(request: Request) {
  await ensureSchemaInitialized();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Connecte-toi pour proposer un échange." },
      { status: 401 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    receiverId?: string;
    offerCards?: TradeProposalItemInput[];
    requestCards?: TradeProposalItemInput[];
  };

  const senderId = session.user.id;
  const receiverId = (body.receiverId || "").trim();
  if (!receiverId || receiverId === senderId) {
    return NextResponse.json(
      { error: "Choisis un partenaire d'échange valide." },
      { status: 400 }
    );
  }

  const normalizeItems = (
    list: TradeProposalItemInput[] | undefined
  ): Array<{ cardId: number; quantity: number }> => {
    const merged = new Map<number, number>();
    for (const item of list ?? []) {
      const cid = Number(item.cardId);
      const qty = Math.max(1, Math.min(10, Math.floor(Number(item.quantity ?? 1))));
      if (Number.isInteger(cid) && cid > 0) {
        merged.set(cid, (merged.get(cid) ?? 0) + qty);
      }
    }
    return Array.from(merged.entries()).map(([cardId, quantity]) => ({
      cardId,
      quantity,
    }));
  };

  const offer = normalizeItems(body.offerCards);
  const reqCards = normalizeItems(body.requestCards);

  if (offer.length === 0 || reqCards.length === 0) {
    return NextResponse.json(
      { error: "Propose au moins 1 carte et demande au moins 1 carte." },
      { status: 400 }
    );
  }

  const db = getDb();

  const [partner] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, receiverId))
    .limit(1);
  if (!partner) {
    return NextResponse.json(
      { error: "Partenaire introuvable." },
      { status: 404 }
    );
  }

  // Verify sender owns offered cards and receiver owns requested cards
  const senderOwned = await db
    .select({ cardId: userCards.cardId, quantity: userCards.quantity })
    .from(userCards)
    .where(
      and(
        eq(userCards.userId, senderId),
        inArray(
          userCards.cardId,
          offer.map((o) => o.cardId)
        )
      )
    );
  const senderMap = new Map(senderOwned.map((r) => [r.cardId, r.quantity]));
  for (const o of offer) {
    if ((senderMap.get(o.cardId) ?? 0) < o.quantity) {
      return NextResponse.json(
        { error: "Tu ne possèdes pas assez d'exemplaires d'une carte proposée." },
        { status: 400 }
      );
    }
  }

  const receiverOwned = await db
    .select({ cardId: userCards.cardId, quantity: userCards.quantity })
    .from(userCards)
    .where(
      and(
        eq(userCards.userId, receiverId),
        inArray(
          userCards.cardId,
          reqCards.map((r) => r.cardId)
        )
      )
    );
  const receiverMap = new Map(receiverOwned.map((r) => [r.cardId, r.quantity]));
  for (const r of reqCards) {
    if ((receiverMap.get(r.cardId) ?? 0) < r.quantity) {
      return NextResponse.json(
        { error: "Le partenaire ne possède pas assez d'exemplaires d'une carte demandée." },
        { status: 400 }
      );
    }
  }

  const createdId = await db.transaction(async (tx) => {
    const [tradeRow] = await tx
      .insert(trades)
      .values({
        senderId,
        receiverId,
        status: "pending",
      })
      .returning({ id: trades.id });

    await tx.insert(tradeItems).values([
      ...offer.map((o) => ({
        tradeId: tradeRow.id,
        ownerId: senderId,
        cardId: o.cardId,
        quantity: o.quantity,
      })),
      ...reqCards.map((r) => ({
        tradeId: tradeRow.id,
        ownerId: receiverId,
        cardId: r.cardId,
        quantity: r.quantity,
      })),
    ]);

    return tradeRow.id;
  });

  const overview = await getTradesOverview(senderId);
  return NextResponse.json({ tradeId: createdId, overview }, { status: 201 });
}
