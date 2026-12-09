import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { cards, comebacks, groups, idols, users, type Rarity } from "@/db/schema";
import { auth, isDevAuthEnabled } from "@/lib/auth";
import type { CatalogCardDTO } from "@/lib/game";

const execFileAsync = promisify(execFile);

export const REPO_ROOT = path.resolve(process.cwd(), "..");
export const ASSETS_DIR = path.join(REPO_ROOT, "assets");
export const PUBLIC_CARDS_DIR = path.join(process.cwd(), "public", "cards");
export const MANIFEST_PATH = path.join(
  REPO_ROOT,
  "pipeline",
  "data",
  "output",
  "image_manifest.json"
);

const SAFE_IMAGE_KEY_RE = /^[a-z0-9-]+(?:\/[a-z0-9-]+){1,2}$/;

export function isSafeImageKey(key: string): boolean {
  return SAFE_IMAGE_KEY_RE.test(key);
}

export async function checkIsAdminUserId(userId: string | null): Promise<boolean> {
  if (!userId) return false;
  const adminDiscordId = process.env.ADMIN_DISCORD_ID?.trim();
  if (!adminDiscordId) {
    // In local dev without ADMIN_DISCORD_ID configured, allow dev accounts
    return isDevAuthEnabled;
  }

  await ensureSchemaInitialized();
  const db = getDb();
  const [row] = await db
    .select({ discordId: users.discordId, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!row) return false;
  if (row.discordId && row.discordId === adminDiscordId) return true;
  if (isDevAuthEnabled && row.email.endsWith("@selka.local")) return true;
  return false;
}

export async function requireAdminSession(request: Request): Promise<string | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  const userId = session?.user?.id ?? null;
  if (!(await checkIsAdminUserId(userId))) return null;
  return userId;
}

export interface AdminAlternativeImage {
  url: string;
  filename: string;
  postId?: number;
}

export interface AdminCardDTO extends CatalogCardDTO {
  isActive: boolean;
  hasPublishedWebp: boolean;
  hasRawAsset: boolean;
  publishedSizeKb: number | null;
  manifestSource: string | null;
  selectedFilename: string | null;
  alternatives: AdminAlternativeImage[];
}

interface ManifestFile {
  entries?: Array<{
    image_key?: string;
    source?: string;
    selected?: { url?: string; filename?: string; post_id?: number };
    alternatives?: Array<{ url?: string; filename?: string; post_id?: number }>;
  }>;
}

function loadManifestByKey(): Map<
  string,
  {
    source: string | null;
    selectedFilename: string | null;
    alternatives: AdminAlternativeImage[];
  }
> {
  const map = new Map<
    string,
    {
      source: string | null;
      selectedFilename: string | null;
      alternatives: AdminAlternativeImage[];
    }
  >();

  if (!fs.existsSync(MANIFEST_PATH)) return map;
  try {
    const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf-8")) as ManifestFile;
    for (const entry of raw.entries ?? []) {
      if (!entry.image_key) continue;
      const alts: AdminAlternativeImage[] = [];
      if (entry.selected?.url && entry.selected?.filename) {
        alts.push({
          url: entry.selected.url,
          filename: entry.selected.filename,
          postId: entry.selected.post_id,
        });
      }
      for (const a of entry.alternatives ?? []) {
        if (a.url && a.filename) {
          alts.push({
            url: a.url,
            filename: a.filename,
            postId: a.post_id,
          });
        }
      }
      map.set(entry.image_key, {
        source: entry.source ?? null,
        selectedFilename: entry.selected?.filename ?? null,
        alternatives: alts,
      });
    }
  } catch {
    // ignore malformed manifest
  }
  return map;
}

export function findRawAssetPath(imageKey: string): string | null {
  if (!isSafeImageKey(imageKey)) return null;
  for (const ext of [".jpg", ".jpeg", ".png", ".webp"]) {
    const p = path.join(ASSETS_DIR, `${imageKey}${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export async function runPillowPublishOne(
  srcPath: string,
  imageKey: string,
  topAnchor: number
): Promise<{ fullBytes: number; thumbBytes: number; topAnchor: number }> {
  if (!isSafeImageKey(imageKey)) {
    throw new Error("imageKey invalide");
  }
  const venvPython = path.join(REPO_ROOT, "pipeline", ".venv", "bin", "python3");
  const pythonBin = fs.existsSync(venvPython) ? venvPython : "python3";
  const scriptPath = path.join(REPO_ROOT, "pipeline", "publish_one.py");
  const outFull = path.join(PUBLIC_CARDS_DIR, `${imageKey}.webp`);
  const outThumb = path.join(PUBLIC_CARDS_DIR, `${imageKey}_thumb.webp`);

  const { stdout } = await execFileAsync(
    pythonBin,
    [
      scriptPath,
      "--src",
      srcPath,
      "--out-full",
      outFull,
      "--out-thumb",
      outThumb,
      "--top-anchor",
      String(topAnchor),
    ],
    { timeout: 30_000 }
  );

  const parsed = JSON.parse(stdout.trim()) as {
    fullBytes: number;
    thumbBytes: number;
    topAnchor: number;
  };
  return parsed;
}

export async function getAdminCardsList(): Promise<AdminCardDTO[]> {
  await ensureSchemaInitialized();
  const db = getDb();
  const manifestMap = loadManifestByKey();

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
    .leftJoin(comebacks, eq(cards.comebackId, comebacks.id));

  return rows
    .map(({ card, idol, group, comeback }) => {
      const customMediaRel =
        card.mediaUrl && card.mediaUrl.startsWith("/cards/")
          ? card.mediaUrl.replace(/^\/cards\//, "")
          : null;
      const fullPath = customMediaRel
        ? path.join(PUBLIC_CARDS_DIR, customMediaRel)
        : path.join(PUBLIC_CARDS_DIR, `${card.imageKey}.webp`);
      const hasPublishedWebp = fs.existsSync(fullPath);
      const publishedSizeKb = hasPublishedWebp
        ? Math.round((fs.statSync(fullPath).size / 1024) * 10) / 10
        : null;
      const hasRawAsset = findRawAssetPath(card.imageKey) !== null;
      const mInfo = manifestMap.get(card.imageKey);

      return {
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
        rarity: card.rarity as Rarity,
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
        quantity: 1,
        wishlisted: false,
        isActive: card.isActive,
        hasPublishedWebp,
        hasRawAsset,
        publishedSizeKb,
        manifestSource: mInfo?.source ?? null,
        selectedFilename: mInfo?.selectedFilename ?? null,
        alternatives: mInfo?.alternatives ?? [],
      };
    })
    .sort((a, b) => {
      // Surface missing-visual cards first for quick curation, then by group & comeback
      if (a.hasPublishedWebp !== b.hasPublishedWebp) {
        return a.hasPublishedWebp ? 1 : -1;
      }
      return (
        a.groupName.localeCompare(b.groupName) ||
        (a.comebackTitle ?? "").localeCompare(b.comebackTitle ?? "") ||
        b.scoreTotal - a.scoreTotal
      );
    });
}
