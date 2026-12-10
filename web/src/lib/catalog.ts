import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import {
  cards,
  comebacks,
  groups,
  idols,
  userCards,
  users,
  wishlists,
} from "@/db/schema";
import {
  type CatalogCardDTO,
  type FamilyProgressDTO,
  type GroupMasteryDTO,
  MAX_BOOSTER_CHARGES,
  RARITY_META,
  RENAISSANCE_THRESHOLD_PCT,
  computeBoosterCharges,
  computeMasteryMilestone,
  getIconicMultiplier,
} from "./game";

export interface PlayerDashboardData {
  user: {
    id: string;
    name: string;
    username: string | null;
    image: string | null;
    renaissanceLevel: number;
    iconicMultiplier: number;
    ultGroupId: number | null;
    boosterCharges: number;
    maxBoosterCharges: number;
    nextChargeAt: string | null;
  } | null;
  stats: {
    totalStandardCards: number;
    ownedStandardUnique: number;
    ownedIconicUnique: number;
    totalIconicCards: number;
    totalOwnedCopies: number;
    completionPercent: number;
    renaissanceThresholdPercent: number;
    completedFamilies: number;
    totalFamilies: number;
  };
  cards: CatalogCardDTO[];
  families: FamilyProgressDTO[];
  groupMastery: GroupMasteryDTO[];
}

export async function getDashboardData(
  userId: string | null
): Promise<PlayerDashboardData> {
  await ensureSchemaInitialized();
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

  const ownedMap = new Map<number, number>();
  const wishlistSet = new Set<number>();
  let userSummary: PlayerDashboardData["user"] = null;

  if (userId) {
    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (userRow) {
      const chargeInfo = computeBoosterCharges(
        userRow.boosterCharges,
        new Date(userRow.lastChargeAt)
      );
      userSummary = {
        id: userRow.id,
        name: userRow.name,
        username: userRow.username,
        image: userRow.avatarUrl || userRow.image,
        renaissanceLevel: userRow.renaissanceLevel,
        iconicMultiplier: getIconicMultiplier(userRow.renaissanceLevel),
        ultGroupId: userRow.ultGroupId,
        boosterCharges: chargeInfo.charges,
        maxBoosterCharges: MAX_BOOSTER_CHARGES,
        nextChargeAt: chargeInfo.nextChargeAt
          ? chargeInfo.nextChargeAt.toISOString()
          : null,
      };
    }

    const ownedRows = await db
      .select({ cardId: userCards.cardId, quantity: userCards.quantity })
      .from(userCards)
      .where(eq(userCards.userId, userId));
    for (const r of ownedRows) {
      ownedMap.set(r.cardId, r.quantity);
    }

    const wishRows = await db
      .select({ cardId: wishlists.cardId })
      .from(wishlists)
      .where(eq(wishlists.userId, userId));
    for (const w of wishRows) {
      wishlistSet.add(w.cardId);
    }
  }

  const catalogCards: CatalogCardDTO[] = rows
    .map(({ card, idol, group, comeback }) => ({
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
      quantity: ownedMap.get(card.id) ?? 0,
      wishlisted: wishlistSet.has(card.id),
    }))
    .sort((a, b) => {
      const rarityDiff =
        RARITY_META[b.rarity].order - RARITY_META[a.rarity].order;
      if (rarityDiff !== 0) return rarityDiff;
      if (b.scoreTotal !== a.scoreTotal) return b.scoreTotal - a.scoreTotal;
      return a.id - b.id;
    })
    .map((card, index) => ({
      ...card,
      catalogNumber: index + 1,
    }));

  // Compute Familles (Comebacks / Eras) and Group Mastery (standard cards)
  const familyMap = new Map<number, FamilyProgressDTO>();
  const groupMap = new Map<
    number,
    {
      groupId: number;
      groupSlug: string;
      groupName: string;
      groupAccent: string;
      ownedCount: number;
      totalCount: number;
    }
  >();

  let totalStandardCards = 0;
  let ownedStandardUnique = 0;
  let totalIconicCards = 0;
  let ownedIconicUnique = 0;
  let totalOwnedCopies = 0;

  for (const c of catalogCards) {
    totalOwnedCopies += c.quantity;
    if (c.rarity === "iconic") {
      totalIconicCards += 1;
      if (c.quantity > 0) ownedIconicUnique += 1;
      continue;
    }

    totalStandardCards += 1;
    if (c.quantity > 0) ownedStandardUnique += 1;

    if (c.comebackId !== null && c.comebackTitle !== null) {
      const fam = familyMap.get(c.comebackId) ?? {
        comebackId: c.comebackId,
        groupId: c.groupId,
        groupSlug: c.groupSlug,
        groupName: c.groupName,
        groupAccent: c.groupAccent,
        comebackTitle: c.comebackTitle,
        releaseDate: c.releaseDate ?? "",
        ownedCount: 0,
        totalCount: 0,
        completed: false,
      };
      fam.totalCount += 1;
      if (c.quantity > 0) fam.ownedCount += 1;
      fam.completed = fam.totalCount > 0 && fam.ownedCount >= fam.totalCount;
      familyMap.set(c.comebackId, fam);
    }

    const gm = groupMap.get(c.groupId) ?? {
      groupId: c.groupId,
      groupSlug: c.groupSlug,
      groupName: c.groupName,
      groupAccent: c.groupAccent,
      ownedCount: 0,
      totalCount: 0,
    };
    gm.totalCount += 1;
    if (c.quantity > 0) gm.ownedCount += 1;
    groupMap.set(c.groupId, gm);
  }

  const families = Array.from(familyMap.values()).sort((a, b) =>
    a.groupName.localeCompare(b.groupName)
  );
  const groupMastery: GroupMasteryDTO[] = Array.from(groupMap.values())
    .map((g) => {
      const percent =
        g.totalCount > 0 ? Math.round((g.ownedCount / g.totalCount) * 100) : 0;
      return {
        ...g,
        percent,
        milestone: computeMasteryMilestone(percent),
      };
    })
    .sort((a, b) => b.percent - a.percent || a.groupName.localeCompare(b.groupName));

  const completionPercent =
    totalStandardCards > 0
      ? Math.round((ownedStandardUnique / totalStandardCards) * 100)
      : 0;

  return {
    user: userSummary,
    stats: {
      totalStandardCards,
      ownedStandardUnique,
      ownedIconicUnique,
      totalIconicCards,
      totalOwnedCopies,
      completionPercent,
      renaissanceThresholdPercent: RENAISSANCE_THRESHOLD_PCT,
      completedFamilies: families.filter((f) => f.completed).length,
      totalFamilies: families.length,
    },
    cards: catalogCards,
    families,
    groupMastery,
  };
}
