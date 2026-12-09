import { and, desc, eq, inArray, ne, or } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import {
  cards,
  comebacks,
  groups,
  idols,
  tradeItems,
  trades,
  userCards,
  users,
  wishlists,
} from "@/db/schema";
import type { CatalogCardDTO } from "./game";

export interface PartnerCardItem {
  card: CatalogCardDTO;
  quantity: number;
}

export interface WishlistMatchPartnerDTO {
  partnerId: string;
  partnerName: string;
  partnerUsername: string | null;
  renaissanceLevel: number;
  theyHaveMyWishlistDoubles: PartnerCardItem[];
  theyHaveMyWishlistAny: PartnerCardItem[];
  iHaveTheirWishlistDoubles: PartnerCardItem[];
  iHaveTheirWishlistAny: PartnerCardItem[];
  partnerOwnedCards: PartnerCardItem[];
  isMutualDoubleMatch: boolean;
  matchScore: number;
}

export interface TradeItemDTO {
  id: number;
  ownerId: string;
  cardId: number;
  quantity: number;
  card: CatalogCardDTO;
}

export interface TradeDTO {
  id: number;
  senderId: string;
  senderName: string;
  receiverId: string;
  receiverName: string;
  status: "pending" | "accepted" | "rejected" | "cancelled";
  createdAt: string;
  resolvedAt: string | null;
  offeredBySender: TradeItemDTO[];
  requestedFromReceiver: TradeItemDTO[];
}

export interface TradesOverviewDTO {
  matches: WishlistMatchPartnerDTO[];
  incoming: TradeDTO[];
  outgoing: TradeDTO[];
  history: TradeDTO[];
}

async function loadActiveCardsMap(): Promise<Map<number, CatalogCardDTO>> {
  const db = getDb();
  const rows = await db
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

  const map = new Map<number, CatalogCardDTO>();
  for (const { card, idol, group, comeback } of rows) {
    map.set(card.id, {
      id: card.id,
      idolId: idol.id,
      stageName: idol.stageName,
      groupId: group.id,
      groupSlug: group.slug,
      groupName: group.name,
      groupAccent: group.accentColor,
      comebackId: comeback?.id ?? null,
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
      quantity: 0,
      wishlisted: false,
    });
  }
  return map;
}

export async function getTradesOverview(
  userId: string
): Promise<TradesOverviewDTO> {
  await ensureSchemaInitialized();
  const db = getDb();
  const cardMap = await loadActiveCardsMap();

  const [myOwnedRows, myWishRows, otherUsers, allOtherOwned, allOtherWish] =
    await Promise.all([
      db
        .select({ cardId: userCards.cardId, quantity: userCards.quantity })
        .from(userCards)
        .where(eq(userCards.userId, userId)),
      db
        .select({ cardId: wishlists.cardId })
        .from(wishlists)
        .where(eq(wishlists.userId, userId)),
      db
        .select({
          id: users.id,
          name: users.name,
          username: users.username,
          renaissanceLevel: users.renaissanceLevel,
        })
        .from(users)
        .where(ne(users.id, userId)),
      db
        .select({
          userId: userCards.userId,
          cardId: userCards.cardId,
          quantity: userCards.quantity,
        })
        .from(userCards)
        .where(ne(userCards.userId, userId)),
      db
        .select({ userId: wishlists.userId, cardId: wishlists.cardId })
        .from(wishlists)
        .where(ne(wishlists.userId, userId)),
    ]);

  const myOwnedMap = new Map<number, number>(
    myOwnedRows.map((r) => [r.cardId, r.quantity])
  );
  const myWishSet = new Set<number>(myWishRows.map((r) => r.cardId));

  const ownedByPartner = new Map<string, Array<{ cardId: number; quantity: number }>>();
  for (const r of allOtherOwned) {
    if (r.quantity <= 0) continue;
    const arr = ownedByPartner.get(r.userId) ?? [];
    arr.push({ cardId: r.cardId, quantity: r.quantity });
    ownedByPartner.set(r.userId, arr);
  }

  const wishByPartner = new Map<string, Set<number>>();
  for (const w of allOtherWish) {
    const set = wishByPartner.get(w.userId) ?? new Set<number>();
    set.add(w.cardId);
    wishByPartner.set(w.userId, set);
  }

  const matches: WishlistMatchPartnerDTO[] = otherUsers
    .map((partner) => {
      const pOwned = ownedByPartner.get(partner.id) ?? [];
      const pWish = wishByPartner.get(partner.id) ?? new Set<number>();

      const partnerOwnedCards: PartnerCardItem[] = [];
      const theyHaveMyWishlistDoubles: PartnerCardItem[] = [];
      const theyHaveMyWishlistAny: PartnerCardItem[] = [];

      for (const item of pOwned) {
        const card = cardMap.get(item.cardId);
        if (!card) continue;
        const entry: PartnerCardItem = {
          card: { ...card, quantity: item.quantity },
          quantity: item.quantity,
        };
        partnerOwnedCards.push(entry);
        if (myWishSet.has(item.cardId)) {
          theyHaveMyWishlistAny.push(entry);
          if (item.quantity >= 2) {
            theyHaveMyWishlistDoubles.push(entry);
          }
        }
      }

      const iHaveTheirWishlistDoubles: PartnerCardItem[] = [];
      const iHaveTheirWishlistAny: PartnerCardItem[] = [];
      for (const wishedCardId of pWish) {
        const myQty = myOwnedMap.get(wishedCardId) ?? 0;
        const card = cardMap.get(wishedCardId);
        if (myQty > 0 && card) {
          const entry: PartnerCardItem = {
            card: { ...card, quantity: myQty },
            quantity: myQty,
          };
          iHaveTheirWishlistAny.push(entry);
          if (myQty >= 2) {
            iHaveTheirWishlistDoubles.push(entry);
          }
        }
      }

      const isMutualDoubleMatch =
        theyHaveMyWishlistDoubles.length > 0 &&
        iHaveTheirWishlistDoubles.length > 0;
      const matchScore =
        (isMutualDoubleMatch ? 100 : 0) +
        theyHaveMyWishlistDoubles.length * 20 +
        iHaveTheirWishlistDoubles.length * 20 +
        theyHaveMyWishlistAny.length * 6 +
        iHaveTheirWishlistAny.length * 6 +
        (partnerOwnedCards.length > 0 ? 1 : 0);

      return {
        partnerId: partner.id,
        partnerName: partner.name,
        partnerUsername: partner.username,
        renaissanceLevel: partner.renaissanceLevel,
        theyHaveMyWishlistDoubles,
        theyHaveMyWishlistAny,
        iHaveTheirWishlistDoubles,
        iHaveTheirWishlistAny,
        partnerOwnedCards: partnerOwnedCards.sort(
          (a, b) => b.quantity - a.quantity || b.card.scoreTotal - a.card.scoreTotal
        ),
        isMutualDoubleMatch,
        matchScore,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);

  // Load all trades involving userId
  const tradeRows = await db
    .select()
    .from(trades)
    .where(or(eq(trades.senderId, userId), eq(trades.receiverId, userId)))
    .orderBy(desc(trades.createdAt))
    .limit(30);

  const userNameMap = new Map<string, string>();
  const involvedUserIds = Array.from(
    new Set(tradeRows.flatMap((t) => [t.senderId, t.receiverId]))
  );
  if (involvedUserIds.length > 0) {
    const uRows = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, involvedUserIds));
    for (const u of uRows) userNameMap.set(u.id, u.name);
  }

  const tradeIds = tradeRows.map((t) => t.id);
  const itemsByTrade = new Map<number, TradeItemDTO[]>();
  if (tradeIds.length > 0) {
    const rawItems = await db
      .select()
      .from(tradeItems)
      .where(inArray(tradeItems.tradeId, tradeIds));
    for (const row of rawItems) {
      const card = cardMap.get(row.cardId);
      if (!card) continue;
      const arr = itemsByTrade.get(row.tradeId) ?? [];
      arr.push({
        id: row.id,
        ownerId: row.ownerId,
        cardId: row.cardId,
        quantity: row.quantity,
        card: { ...card, quantity: row.quantity },
      });
      itemsByTrade.set(row.tradeId, arr);
    }
  }

  const incoming: TradeDTO[] = [];
  const outgoing: TradeDTO[] = [];
  const history: TradeDTO[] = [];

  for (const t of tradeRows) {
    const allItems = itemsByTrade.get(t.id) ?? [];
    const dto: TradeDTO = {
      id: t.id,
      senderId: t.senderId,
      senderName: userNameMap.get(t.senderId) ?? "Collectionneur",
      receiverId: t.receiverId,
      receiverName: userNameMap.get(t.receiverId) ?? "Collectionneur",
      status: t.status,
      createdAt: new Date(t.createdAt).toISOString(),
      resolvedAt: t.resolvedAt ? new Date(t.resolvedAt).toISOString() : null,
      offeredBySender: allItems.filter((i) => i.ownerId === t.senderId),
      requestedFromReceiver: allItems.filter((i) => i.ownerId === t.receiverId),
    };

    if (t.status === "pending") {
      if (t.receiverId === userId) incoming.push(dto);
      else outgoing.push(dto);
    } else {
      history.push(dto);
    }
  }

  return { matches, incoming, outgoing, history };
}
