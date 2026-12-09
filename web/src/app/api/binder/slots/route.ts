import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { binderSlots, userCards } from "@/db/schema";
import { auth } from "@/lib/auth";
import {
  getOrCreateUserBinder,
  MAX_BINDER_PAGES,
  SLOTS_PER_PAGE,
  VALID_TOPLOADER_IDS,
} from "@/lib/binder";

export async function PUT(request: Request) {
  await ensureSchemaInitialized();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    pageNumber?: number;
    slotIndex?: number;
    cardId?: number | null;
    toploaderStyle?: string;
  };

  const pageNumber = Number(body.pageNumber);
  const slotIndex = Number(body.slotIndex);
  if (
    !Number.isInteger(pageNumber) ||
    pageNumber < 1 ||
    pageNumber > MAX_BINDER_PAGES ||
    !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
    slotIndex >= SLOTS_PER_PAGE
  ) {
    return NextResponse.json(
      { error: "Emplacement de binder invalide (page 1-10, slot 0-8)." },
      { status: 400 }
    );
  }

  const userId = session.user.id;
  await getOrCreateUserBinder(userId);
  const db = getDb();

  // Clear slot if cardId is null
  if (body.cardId === null || body.cardId === undefined) {
    await db
      .delete(binderSlots)
      .where(
        and(
          eq(binderSlots.userId, userId),
          eq(binderSlots.pageNumber, pageNumber),
          eq(binderSlots.slotIndex, slotIndex)
        )
      );
    const binder = await getOrCreateUserBinder(userId);
    return NextResponse.json({ binder });
  }

  const cardId = Number(body.cardId);
  if (!Number.isInteger(cardId) || cardId <= 0) {
    return NextResponse.json({ error: "cardId invalide." }, { status: 400 });
  }

  // Server-side ownership check: only owned cards can be placed in a binder
  const [owned] = await db
    .select({ quantity: userCards.quantity })
    .from(userCards)
    .where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId)))
    .limit(1);

  if (!owned || owned.quantity <= 0) {
    return NextResponse.json(
      { error: "Tu dois posséder cette photocard pour la placer dans ton binder." },
      { status: 403 }
    );
  }

  const style =
    typeof body.toploaderStyle === "string" &&
    VALID_TOPLOADER_IDS.has(body.toploaderStyle)
      ? body.toploaderStyle
      : "clear";

  await db
    .insert(binderSlots)
    .values({
      userId,
      pageNumber,
      slotIndex,
      cardId,
      toploaderStyle: style,
    })
    .onConflictDoUpdate({
      target: [
        binderSlots.userId,
        binderSlots.pageNumber,
        binderSlots.slotIndex,
      ],
      set: {
        cardId,
        toploaderStyle: style,
      },
    });

  const binder = await getOrCreateUserBinder(userId);
  return NextResponse.json({ binder });
}
