import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { cards } from "@/db/schema";
import {
  ASSETS_DIR,
  PUBLIC_CARDS_DIR,
  findRawAssetPath,
  isSafeImageKey,
  requireAdminSession,
  runPillowPublishOne,
} from "@/lib/admin";
import type { CardMediaType } from "@/lib/iconic-designs";

const MAX_UPLOAD_BYTES = 35 * 1024 * 1024; // 35 MB (supports HD MP4/WebM & GIF)
const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};
const ALLOWED_ANIMATED_MIME: Record<
  string,
  { ext: string; mediaType: CardMediaType }
> = {
  "image/gif": { ext: ".gif", mediaType: "gif" },
  "video/mp4": { ext: ".mp4", mediaType: "video" },
  "video/webm": { ext: ".webm", mediaType: "video" },
};

function isAllowedDbkpopUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (
      parsed.hostname === "dbkpop.com" &&
      parsed.pathname.startsWith("/wp-content/uploads/")
    ) {
      return true;
    }
    if (
      /^\d+\.soompi\.io$/.test(parsed.hostname) &&
      parsed.pathname.startsWith("/wp-content/uploads/")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function parseAnchor(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0.16;
  return Math.max(0, Math.min(1, n));
}

function removeOtherRawVariants(imageKey: string, keepPath: string) {
  for (const ext of [".jpg", ".jpeg", ".png", ".webp"]) {
    const candidate = path.join(ASSETS_DIR, `${imageKey}${ext}`);
    if (candidate !== keepPath && fs.existsSync(candidate)) {
      fs.unlinkSync(candidate);
    }
  }
}

export async function POST(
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
  const [cardRow] = await db
    .select({ id: cards.id, imageKey: cards.imageKey })
    .from(cards)
    .where(eq(cards.id, cardId))
    .limit(1);

  if (!cardRow) {
    return NextResponse.json({ error: "Carte introuvable." }, { status: 404 });
  }
  if (!isSafeImageKey(cardRow.imageKey)) {
    return NextResponse.json({ error: "imageKey invalide." }, { status: 400 });
  }

  const contentType = request.headers.get("content-type") || "";
  let buffer: Buffer;
  let ext = ".jpg";
  let topAnchor = 0.16;

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const file = formData.get("file");
    topAnchor = parseAnchor(formData.get("topAnchor"));

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Aucun fichier image reçu." },
        { status: 400 }
      );
    }
    if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Fichier vide ou supérieur à 35 Mo." },
        { status: 400 }
      );
    }
    const mime = file.type.toLowerCase();
    const animatedSpec = ALLOWED_ANIMATED_MIME[mime];
    if (animatedSpec) {
      const animBuf = Buffer.from(await file.arrayBuffer());
      const pubDest = path.join(
        PUBLIC_CARDS_DIR,
        `${cardRow.imageKey}${animatedSpec.ext}`
      );
      fs.mkdirSync(path.dirname(pubDest), { recursive: true });
      fs.writeFileSync(pubDest, animBuf);
      const mediaUrl = `/cards/${cardRow.imageKey}${animatedSpec.ext}`;
      await db
        .update(cards)
        .set({
          isActive: true,
          mediaType: animatedSpec.mediaType,
          mediaUrl,
        })
        .where(eq(cards.id, cardRow.id));

      return NextResponse.json({
        ok: true,
        imageKey: cardRow.imageKey,
        mediaType: animatedSpec.mediaType,
        mediaUrl,
        fullSizeKb: Math.round((animBuf.length / 1024) * 10) / 10,
        version: Date.now(),
      });
    }

    const mappedExt = ALLOWED_MIME_TO_EXT[mime];
    if (!mappedExt) {
      return NextResponse.json(
        {
          error:
            "Format non supporté (JPG, PNG, WebP, GIF animé, MP4 ou WebM uniquement).",
        },
        { status: 400 }
      );
    }
    ext = mappedExt;
    buffer = Buffer.from(await file.arrayBuffer());
  } else {
    const body = (await request.json().catch(() => ({}))) as {
      sourceUrl?: string;
      topAnchor?: number;
    };
    const sourceUrl = (body.sourceUrl || "").trim();
    topAnchor = parseAnchor(body.topAnchor);

    if (!isAllowedDbkpopUrl(sourceUrl)) {
      return NextResponse.json(
        {
          error:
            "URL distante non autorisée (seul https://dbkpop.com/wp-content/uploads/... est accepté).",
        },
        { status: 400 }
      );
    }

    const remoteRes = await fetch(sourceUrl, {
      headers: { "User-Agent": "SelkaTCG/0.1" },
    });
    if (!remoteRes.ok) {
      return NextResponse.json(
        { error: `Téléchargement échoué (HTTP ${remoteRes.status}).` },
        { status: 502 }
      );
    }
    const remoteType = (
      remoteRes.headers.get("content-type") || "image/jpeg"
    )
      .split(";")[0]
      .trim()
      .toLowerCase();
    ext = ALLOWED_MIME_TO_EXT[remoteType] ?? ".jpg";
    buffer = Buffer.from(await remoteRes.arrayBuffer());
  }

  const rawDest = path.join(ASSETS_DIR, `${cardRow.imageKey}${ext}`);
  fs.mkdirSync(path.dirname(rawDest), { recursive: true });
  fs.writeFileSync(rawDest, buffer);
  removeOtherRawVariants(cardRow.imageKey, rawDest);

  const published = await runPillowPublishOne(
    rawDest,
    cardRow.imageKey,
    topAnchor
  );

  // Ensure card is active once a visual is published
  await db
    .update(cards)
    .set({
      isActive: true,
      mediaType: "webp",
      mediaUrl: `/cards/${cardRow.imageKey}.webp`,
    })
    .where(eq(cards.id, cardRow.id));

  return NextResponse.json({
    ok: true,
    imageKey: cardRow.imageKey,
    fullSizeKb: Math.round((published.fullBytes / 1024) * 10) / 10,
    thumbSizeKb: Math.round((published.thumbBytes / 1024) * 10) / 10,
    topAnchor: published.topAnchor,
    version: Date.now(),
  });
}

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
    topAnchor?: number;
  };
  const topAnchor = parseAnchor(body.topAnchor);

  await ensureSchemaInitialized();
  const db = getDb();
  const [cardRow] = await db
    .select({ id: cards.id, imageKey: cards.imageKey })
    .from(cards)
    .where(eq(cards.id, cardId))
    .limit(1);

  if (!cardRow) {
    return NextResponse.json({ error: "Carte introuvable." }, { status: 404 });
  }

  const rawPath = findRawAssetPath(cardRow.imageKey);
  if (!rawPath) {
    return NextResponse.json(
      { error: "Aucun fichier brut trouvé dans assets/ pour recadrer cette carte." },
      { status: 404 }
    );
  }

  const published = await runPillowPublishOne(
    rawPath,
    cardRow.imageKey,
    topAnchor
  );

  return NextResponse.json({
    ok: true,
    imageKey: cardRow.imageKey,
    fullSizeKb: Math.round((published.fullBytes / 1024) * 10) / 10,
    thumbSizeKb: Math.round((published.thumbBytes / 1024) * 10) / 10,
    topAnchor: published.topAnchor,
    version: Date.now(),
  });
}
