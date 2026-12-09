import { headers } from "next/headers";
import { PackOpeningArena } from "@/components/PackOpeningArena";
import { auth, isDevAuthEnabled } from "@/lib/auth";
import { getDashboardData } from "@/lib/catalog";
import type { CatalogCardDTO } from "@/lib/game";
import { filterCardsForPack, getBoosterPack } from "@/lib/packs";

export const dynamic = "force-dynamic";

interface OpenPackPageProps {
  params: Promise<{ packId: string }>;
}

function pickDemoWalkoutCards(
  packCards: CatalogCardDTO[],
  allCards: CatalogCardDTO[]
): CatalogCardDTO[] {
  const findFirst = (
    predicate: (c: CatalogCardDTO) => boolean
  ): CatalogCardDTO | undefined =>
    packCards.find(predicate) ?? allCards.find(predicate);

  const picks: CatalogCardDTO[] = [];
  const usedIds = new Set<number>();

  const pushIfFound = (card: CatalogCardDTO | undefined) => {
    if (card && !usedIds.has(card.id)) {
      usedIds.add(card.id);
      picks.push(card);
    }
  };

  // 1) Normal flip (Rare/Epic) -> 2) Legendary walkout -> 3) Mythic / Iconique grand finale
  pushIfFound(
    findFirst((c) => c.rarity === "epic" || c.rarity === "rare")
  );
  pushIfFound(findFirst((c) => c.rarity === "legendary"));
  pushIfFound(
    findFirst((c) => c.rarity === "mythic") ??
      findFirst((c) => c.rarity === "iconic")
  );

  // Fill up to 3 if any tier was absent
  for (const fallback of allCards) {
    if (picks.length >= 3) break;
    if (
      !usedIds.has(fallback.id) &&
      (fallback.rarity === "iconic" ||
        fallback.rarity === "mythic" ||
        fallback.rarity === "legendary")
    ) {
      usedIds.add(fallback.id);
      picks.push(fallback);
    }
  }

  return picks;
}

export default async function OpenPackPage({ params }: OpenPackPageProps) {
  const { packId } = await params;
  const pack = getBoosterPack(packId);

  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  const dashboard = await getDashboardData(session?.user?.id ?? null);

  const packCards = filterCardsForPack(dashboard.cards, pack);
  const demoWalkoutCards = pickDemoWalkoutCards(packCards, dashboard.cards);

  return (
    <PackOpeningArena
      pack={pack}
      packPoolSize={packCards.length}
      totalCatalogCount={dashboard.cards.length}
      user={
        dashboard.user
          ? {
              id: dashboard.user.id,
              name: dashboard.user.name,
              renaissanceLevel: dashboard.user.renaissanceLevel,
              iconicMultiplier: dashboard.user.iconicMultiplier,
              boosterCharges: dashboard.user.boosterCharges,
              maxBoosterCharges: dashboard.user.maxBoosterCharges,
              nextChargeAt: dashboard.user.nextChargeAt,
            }
          : null
      }
      isDevAuthEnabled={isDevAuthEnabled}
      demoWalkoutCards={demoWalkoutCards}
    />
  );
}
