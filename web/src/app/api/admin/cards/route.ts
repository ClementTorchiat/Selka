import fs from "node:fs";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { cards, groups, idols } from "@/db/schema";
import {
  ASSETS_DIR,
  PUBLIC_CARDS_DIR,
  getAdminCardsList,
  requireAdminSession,
  runPillowPublishOne,
} from "@/lib/admin";
import {
  ICONIC_CATEGORIES,
  type CardMediaType,
  type IconicCategory,
  type IconicDesignConfig,
} from "@/lib/iconic-designs";

const VALID_ICONIC_CATEGORIES = new Set<string>(
  ICONIC_CATEGORIES.map((c) => c.key)
);

const MAX_MEDIA_BYTES = 35 * 1024 * 1024; // 35 MB (supports HD MP4/WebM & GIF)

const MEDIA_MIME_MAP: Record<
  string,
  { ext: string; mediaType: CardMediaType }
> = {
  "image/jpeg": { ext: ".jpg", mediaType: "webp" },
  "image/jpg": { ext: ".jpg", mediaType: "webp" },
  "image/png": { ext: ".png", mediaType: "webp" },
  "image/webp": { ext: ".webp", mediaType: "webp" },
  "image/gif": { ext: ".gif", mediaType: "gif" },
  "video/mp4": { ext: ".mp4", mediaType: "video" },
  "video/webm": { ext: ".webm", mediaType: "video" },
};

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function GET(request: Request) {
  const adminId = await requireAdminSession(request);
  if (!adminId) {
    return NextResponse.json(
      { error: "Accès réservé à l'administrateur." },
      { status: 403 }
    );
  }
  await ensureSchemaInitialized();
  const db = getDb();
  const [adminCards, idolRows] = await Promise.all([
    getAdminCardsList(),
    db
      .select({
        id: idols.id,
        stageName: idols.stageName,
        groupId: groups.id,
        groupName: groups.name,
        groupSlug: groups.slug,
      })
      .from(idols)
      .innerJoin(groups, eq(idols.groupId, groups.id))
      .orderBy(asc(groups.name), asc(idols.stageName)),
  ]);

  return NextResponse.json({ cards: adminCards, idols: idolRows });
}

/**
 * POST /api/admin/cards — Crée une nouvelle carte Iconique sur-mesure (image, GIF ou vidéo)
 */
export async function POST(request: Request) {
  const adminId = await requireAdminSession(request);
  if (!adminId) {
    return NextResponse.json(
      { error: "Accès réservé à l'administrateur." },
      { status: 403 }
    );
  }

  await ensureSchemaInitialized();
  const db = getDb();

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return NextResponse.json(
      { error: "Utilise multipart/form-data pour créer une carte Iconique." },
      { status: 400 }
    );
  }

  const formData = await request.formData();
  const idolId = Number(formData.get("idolId"));
  const iconicTitle = String(formData.get("iconicTitle") || "").trim();
  const iconicCategoryRaw = String(formData.get("iconicCategory") || "").trim();
  const iconicDescription = String(
    formData.get("iconicDescription") || ""
  ).trim();
  const customDesignKeyRaw = String(
    formData.get("customDesignKey") || ""
  ).trim();
  const accentPrimary = String(formData.get("accentPrimary") || "").trim();
  const accentSecondary = String(formData.get("accentSecondary") || "").trim();
  const designNotes = String(formData.get("designNotes") || "").trim();
  const file = formData.get("file");
  const posterFile = formData.get("poster");

  if (!Number.isInteger(idolId) || idolId <= 0) {
    return NextResponse.json({ error: "Idol invalide." }, { status: 400 });
  }
  if (!iconicTitle || iconicTitle.length > 120) {
    return NextResponse.json(
      { error: "Un titre Iconique (1–120 caractères) est requis." },
      { status: 400 }
    );
  }
  if (!VALID_ICONIC_CATEGORIES.has(iconicCategoryRaw)) {
    return NextResponse.json(
      { error: "Catégorie Iconique invalide." },
      { status: 400 }
    );
  }

  const [idolRow] = await db
    .select({
      id: idols.id,
      stageName: idols.stageName,
      groupSlug: groups.slug,
    })
    .from(idols)
    .innerJoin(groups, eq(idols.groupId, groups.id))
    .where(eq(idols.id, idolId))
    .limit(1);

  if (!idolRow) {
    return NextResponse.json({ error: "Idol introuvable." }, { status: 404 });
  }

  const baseSlug = `${idolRow.groupSlug}-${slugify(idolRow.stageName)}-${slugify(iconicTitle).slice(0, 32)}-${Date.now().toString(36).slice(-4)}`;
  const imageKey = `iconic/${baseSlug}`;
  const customDesignKey =
    slugify(customDesignKeyRaw) || `iconic-${slugify(iconicTitle).slice(0, 28) || "custom"}`;

  let mediaType: CardMediaType = "webp";
  let mediaUrl: string | null = null;
  let posterUrl: string | null = null;

  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_MEDIA_BYTES) {
      return NextResponse.json(
        { error: "Fichier trop volumineux (max 35 Mo)." },
        { status: 400 }
      );
    }
    const spec = MEDIA_MIME_MAP[file.type.toLowerCase()];
    if (!spec) {
      return NextResponse.json(
        {
          error:
            "Format non supporté (JPG, PNG, WebP, GIF animé, MP4 ou WebM uniquement).",
        },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    mediaType = spec.mediaType;

    if (spec.mediaType === "webp") {
      const rawDest = path.join(ASSETS_DIR, `${imageKey}${spec.ext}`);
      fs.mkdirSync(path.dirname(rawDest), { recursive: true });
      fs.writeFileSync(rawDest, buffer);
      await runPillowPublishOne(rawDest, imageKey, 0.16);
      mediaUrl = `/cards/${imageKey}.webp`;
    } else {
      // Preserve animated GIF / MP4 / WebM directly in public/cards/iconic/
      const pubDest = path.join(PUBLIC_CARDS_DIR, `${imageKey}${spec.ext}`);
      fs.mkdirSync(path.dirname(pubDest), { recursive: true });
      fs.writeFileSync(pubDest, buffer);
      mediaUrl = `/cards/${imageKey}${spec.ext}`;
    }
  }

  if (posterFile instanceof File && posterFile.size > 0) {
    const posterSpec = MEDIA_MIME_MAP[posterFile.type.toLowerCase()];
    if (posterSpec && posterSpec.mediaType === "webp") {
      const posterBuf = Buffer.from(await posterFile.arrayBuffer());
      const posterKey = `${imageKey}-poster`;
      const rawPosterDest = path.join(
        ASSETS_DIR,
        `${posterKey}${posterSpec.ext}`
      );
      fs.mkdirSync(path.dirname(rawPosterDest), { recursive: true });
      fs.writeFileSync(rawPosterDest, posterBuf);
      await runPillowPublishOne(rawPosterDest, posterKey, 0.16);
      posterUrl = `/cards/${posterKey}.webp`;
    }
  }

  const customDesignConfig: IconicDesignConfig | null =
    accentPrimary || accentSecondary || designNotes
      ? {
          accentPrimary: accentPrimary || undefined,
          accentSecondary: accentSecondary || undefined,
          designNotes: designNotes || undefined,
        }
      : null;

  const [created] = await db
    .insert(cards)
    .values({
      idolId: idolRow.id,
      comebackId: null,
      rarity: "iconic",
      scoreTotal: 100,
      scoreSnapshot: null,
      imageKey,
      mediaType,
      mediaUrl,
      posterUrl,
      isActive: true,
      iconicTitle,
      iconicCategory: iconicCategoryRaw as IconicCategory,
      iconicDescription: iconicDescription || null,
      customDesignKey,
      customDesignConfig,
    })
    .returning();

  return NextResponse.json({ ok: true, card: created }, { status: 201 });
}
