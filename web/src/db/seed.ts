import fs from "node:fs";
import path from "node:path";
import { and, eq, isNull, ne, notInArray } from "drizzle-orm";
import { ensureSchemaInitialized } from "./bootstrap";
import { closeDb, getDb } from "./index";
import {
  cards,
  comebacks,
  groups,
  idols,
  type Rarity,
  type ScoreSnapshot,
} from "./schema";

interface SampleGroupFile {
  groups: Array<{
    slug: string;
    name: string;
    wiki_en_slug: string | null;
    wiki_ko_slug: string | null;
    comebacks: Array<{
      title: string;
      release_date: string;
      youtube_mv_id: string | null;
    }>;
    idols: Array<{
      stage_name: string;
      wiki_en_slug: string | null;
      wiki_ko_slug: string | null;
    }>;
  }>;
}

interface SampleScoresFile {
  cards: Array<{
    group_slug: string;
    group_name: string;
    comeback_title: string;
    stage_name: string;
    score_total: number;
    rarity: Rarity;
    score_snapshot: ScoreSnapshot;
  }>;
}

const GROUP_ACCENTS: Record<string, string> = {
  blackpink: "#f472b6",
  bts: "#a78bfa",
  "le-sserafim": "#38bdf8",
  aespa: "#818cf8",
  "kiss-of-life": "#fb7185",
  stayc: "#fbbf24",
  wooah: "#34d399",
  rescene: "#c084fc",
};

const EVEIL_SEED_CARDS = [
  {
    groupSlug: "blackpink",
    stageName: "Lisa",
    eveilTitle: "Coachella Encore — Signed Polaroid",
    imageKey: "eveil/blackpink-lisa-encore",
  },
  {
    groupSlug: "bts",
    stageName: "Jungkook",
    eveilTitle: "MAMA Daesang — Hall of Fame",
    imageKey: "eveil/bts-jungkook-daesang",
  },
  {
    groupSlug: "aespa",
    stageName: "Karina",
    eveilTitle: "MMA Daesang — Supernova Encore",
    imageKey: "eveil/aespa-karina-daesang",
  },
];

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function seed() {
  await ensureSchemaInitialized();
  const db = getDb();

  const repoRoot = path.resolve(process.cwd(), "..");
  const groupsPath = path.join(repoRoot, "pipeline/data/sample_groups.json");
  const scoresPath = path.join(
    repoRoot,
    "pipeline/data/output/sample_scores.json"
  );

  if (!fs.existsSync(groupsPath) || !fs.existsSync(scoresPath)) {
    throw new Error(
      `Fichiers pipeline introuvables. Exécutez d'abord compute_scores.py (--export-json pipeline/data/output/sample_scores.json).`
    );
  }

  const sampleGroups = JSON.parse(
    fs.readFileSync(groupsPath, "utf-8")
  ) as SampleGroupFile;
  const sampleScores = JSON.parse(
    fs.readFileSync(scoresPath, "utf-8")
  ) as SampleScoresFile;

  const groupIdBySlug = new Map<string, number>();
  const idolIdByKey = new Map<string, number>();
  const comebackIdByKey = new Map<string, number>();

  for (const g of sampleGroups.groups) {
    const [existingGroup] = await db
      .select()
      .from(groups)
      .where(eq(groups.slug, g.slug))
      .limit(1);

    let groupId: number;
    if (existingGroup) {
      groupId = existingGroup.id;
    } else {
      const [inserted] = await db
        .insert(groups)
        .values({
          slug: g.slug,
          name: g.name,
          wikiEnSlug: g.wiki_en_slug,
          wikiKoSlug: g.wiki_ko_slug,
          accentColor: GROUP_ACCENTS[g.slug] ?? "#f43f5e",
        })
        .returning({ id: groups.id });
      groupId = inserted.id;
    }
    groupIdBySlug.set(g.slug, groupId);

    for (const idol of g.idols) {
      const [existingIdol] = await db
        .select()
        .from(idols)
        .where(
          and(eq(idols.groupId, groupId), eq(idols.stageName, idol.stage_name))
        )
        .limit(1);

      let idolId: number;
      if (existingIdol) {
        idolId = existingIdol.id;
      } else {
        const [inserted] = await db
          .insert(idols)
          .values({
            groupId,
            stageName: idol.stage_name,
            wikiEnSlug: idol.wiki_en_slug,
            wikiKoSlug: idol.wiki_ko_slug,
          })
          .returning({ id: idols.id });
        idolId = inserted.id;
      }
      idolIdByKey.set(`${g.slug}::${idol.stage_name}`, idolId);
    }

    for (const cb of g.comebacks) {
      const [existingCb] = await db
        .select()
        .from(comebacks)
        .where(
          and(eq(comebacks.groupId, groupId), eq(comebacks.title, cb.title))
        )
        .limit(1);

      let comebackId: number;
      if (existingCb) {
        comebackId = existingCb.id;
      } else {
        const [inserted] = await db
          .insert(comebacks)
          .values({
            groupId,
            title: cb.title,
            releaseDate: cb.release_date,
            youtubeMvId: cb.youtube_mv_id,
            lockedAt: new Date(),
          })
          .returning({ id: comebacks.id });
        comebackId = inserted.id;
      }
      comebackIdByKey.set(`${g.slug}::${cb.title}`, comebackId);
    }
  }

  let seededStandard = 0;
  const activeStandardCardIds: number[] = [];
  for (const c of sampleScores.cards) {
    const idolId = idolIdByKey.get(`${c.group_slug}::${c.stage_name}`);
    const comebackId = comebackIdByKey.get(
      `${c.group_slug}::${c.comeback_title}`
    );
    if (!idolId || !comebackId) continue;

    const slugifiedIdol = slugify(c.stage_name);
    const slugifiedCb = slugify(c.comeback_title);
    const imageKey = `${c.group_slug}/${slugifiedCb}/${slugifiedIdol}`;

    const [existingCard] = await db
      .select()
      .from(cards)
      .where(and(eq(cards.idolId, idolId), eq(cards.comebackId, comebackId)))
      .limit(1);

    if (existingCard) {
      await db
        .update(cards)
        .set({
          rarity: c.rarity,
          scoreTotal: c.score_total,
          scoreSnapshot: c.score_snapshot,
          imageKey,
          isActive: true,
        })
        .where(eq(cards.id, existingCard.id));
      activeStandardCardIds.push(existingCard.id);
    } else {
      const [inserted] = await db
        .insert(cards)
        .values({
          idolId,
          comebackId,
          rarity: c.rarity,
          scoreTotal: c.score_total,
          scoreSnapshot: c.score_snapshot,
          imageKey,
          isActive: true,
        })
        .returning({ id: cards.id });
      activeStandardCardIds.push(inserted.id);
    }
    seededStandard += 1;
  }

  // Deactivate stale standard cards removed from sample_scores.json
  if (activeStandardCardIds.length > 0) {
    await db
      .update(cards)
      .set({ isActive: false })
      .where(
        and(
          ne(cards.rarity, "eveil"),
          notInArray(cards.id, activeStandardCardIds)
        )
      );
  }

  let seededEveil = 0;
  for (const ev of EVEIL_SEED_CARDS) {
    const idolId = idolIdByKey.get(`${ev.groupSlug}::${ev.stageName}`);
    if (!idolId) continue;

    const [existing] = await db
      .select()
      .from(cards)
      .where(
        and(
          eq(cards.idolId, idolId),
          isNull(cards.comebackId),
          eq(cards.rarity, "eveil")
        )
      )
      .limit(1);

    if (!existing) {
      await db.insert(cards).values({
        idolId,
        comebackId: null,
        rarity: "eveil",
        scoreTotal: 100,
        scoreSnapshot: null,
        imageKey: ev.imageKey,
        eveilTitle: ev.eveilTitle,
        isActive: true,
      });
    }
    seededEveil += 1;
  }

  console.log(
    `[Selka Seed] OK — ${sampleGroups.groups.length} groupes, ${seededStandard} cartes standards + ${seededEveil} cartes Éveil.`
  );
}

seed()
  .then(() => closeDb())
  .catch(async (err) => {
    console.error("[Selka Seed] Erreur:", err);
    await closeDb();
    process.exit(1);
  });
