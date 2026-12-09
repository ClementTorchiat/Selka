import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import {
  binders,
  binderSlots,
  cards,
  comebacks,
  groups,
  idols,
  userCards,
  users,
} from "@/db/schema";
import type { BinderDataDTO, BinderSlotDTO } from "./binder-config";

export * from "./binder-config";

export async function getOrCreateUserBinder(
  userId: string
): Promise<BinderDataDTO | null> {
  await ensureSchemaInitialized();
  const db = getDb();

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!userRow) return null;

  let username = userRow.username;
  if (!username) {
    const base = userRow.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 20);
    username = `${base || "collector"}_${userRow.id.slice(0, 4)}`;
    await db.update(users).set({ username }).where(eq(users.id, userId));
  }

  let [binderRow] = await db
    .select()
    .from(binders)
    .where(eq(binders.userId, userId))
    .limit(1);

  if (!binderRow) {
    [binderRow] = await db
      .insert(binders)
      .values({
        userId,
        title: `Binder de ${userRow.name.split(" ")[0]}`,
        themeId: "rose-quartz",
        isPublic: true,
      })
      .returning();
  }

  return hydrateBinder(userRow, username, binderRow);
}

export async function getPublicBinderByUsername(
  username: string
): Promise<
  | { status: "not_found" }
  | { status: "private"; ownerName: string }
  | { status: "ok"; binder: BinderDataDTO }
> {
  await ensureSchemaInitialized();
  const db = getDb();

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  if (!userRow) return { status: "not_found" };

  const [binderRow] = await db
    .select()
    .from(binders)
    .where(eq(binders.userId, userRow.id))
    .limit(1);

  if (!binderRow) {
    return {
      status: "ok",
      binder: await hydrateBinder(userRow, username, {
        userId: userRow.id,
        themeId: "rose-quartz",
        title: `Binder de ${userRow.name.split(" ")[0]}`,
        isPublic: true,
        updatedAt: new Date(),
      }),
    };
  }

  if (!binderRow.isPublic) {
    return { status: "private", ownerName: userRow.name };
  }

  return {
    status: "ok",
    binder: await hydrateBinder(userRow, username, binderRow),
  };
}

async function hydrateBinder(
  userRow: typeof users.$inferSelect,
  username: string,
  binderRow: typeof binders.$inferSelect
): Promise<BinderDataDTO> {
  const db = getDb();

  let ultGroup: BinderDataDTO["owner"]["ultGroup"] = null;
  if (userRow.ultGroupId) {
    const [g] = await db
      .select()
      .from(groups)
      .where(eq(groups.id, userRow.ultGroupId))
      .limit(1);
    if (g) {
      ultGroup = {
        id: g.id,
        slug: g.slug,
        name: g.name,
        accentColor: g.accentColor,
      };
    }
  }

  const slotRows = await db
    .select({
      slot: binderSlots,
      card: cards,
      idol: idols,
      group: groups,
      comeback: comebacks,
      owned: userCards,
    })
    .from(binderSlots)
    .innerJoin(cards, eq(binderSlots.cardId, cards.id))
    .innerJoin(idols, eq(cards.idolId, idols.id))
    .innerJoin(groups, eq(idols.groupId, groups.id))
    .leftJoin(comebacks, eq(cards.comebackId, comebacks.id))
    .leftJoin(
      userCards,
      and(eq(userCards.userId, userRow.id), eq(userCards.cardId, cards.id))
    )
    .where(eq(binderSlots.userId, userRow.id))
    .orderBy(asc(binderSlots.pageNumber), asc(binderSlots.slotIndex));

  const slots: BinderSlotDTO[] = slotRows
    .filter((r) => r.slot.cardId !== null && (r.owned?.quantity ?? 0) > 0)
    .map(({ slot, card, idol, group, comeback, owned }) => ({
      pageNumber: slot.pageNumber,
      slotIndex: slot.slotIndex,
      cardId: card.id,
      toploaderStyle: slot.toploaderStyle,
      card: {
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
        quantity: owned?.quantity ?? 1,
        wishlisted: false,
      },
    }));

  return {
    owner: {
      id: userRow.id,
      name: userRow.name,
      username,
      renaissanceLevel: userRow.renaissanceLevel,
      ultGroup,
    },
    title: binderRow.title,
    themeId: binderRow.themeId,
    isPublic: binderRow.isPublic,
    slots,
  };
}
