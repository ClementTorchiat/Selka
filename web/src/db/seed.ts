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

interface CatalogGroupFile {
  groups: Array<{
    slug: string;
    name: string;
    accent_color?: string;
    wiki_en_slug: string | null;
    wiki_ko_slug: string | null;
    comebacks: Array<{
      title: string;
      release_date: string;
      youtube_mv_id: string | null;
    }>;
    idols: Array<{
      stage_name: string;
      wikidata_id?: string | null;
      wiki_en_slug: string | null;
      wiki_ko_slug: string | null;
    }>;
  }>;
}

interface ScoresFile {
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
  twice: "#fb7185",
  seventeen: "#93c5fd",
  "red-velvet": "#f43f5e",
  exo: "#cbd5e1",
  mamamoo: "#facc15",
  "stray-kids": "#ef4444",
  aespa: "#818cf8",
  "le-sserafim": "#38bdf8",
  newjeans: "#60a5fa",
  ive: "#e879f9",
  itzy: "#ec4899",
  "gi-dle": "#c026d3",
  txt: "#38bdf8",
  enhypen: "#fb923c",
  ateez: "#f97316",
  nmixx: "#2dd4bf",
  "kiss-of-life": "#fb7185",
  stayc: "#fbbf24",
  kep1er: "#c084fc",
  zerobaseone: "#60a5fa",
  dreamcatcher: "#b91c1c",
  "fromis-9": "#f472b6",
  "oh-my-girl": "#fda4af",
  everglow: "#a855f7",
  viviz: "#818cf8",
  "purple-kiss": "#9333ea",
  billlie: "#6366f1",
  "h1-key": "#fb7185",
  kard: "#f59e0b",
  "monsta-x": "#dc2626",
  shinee: "#2dd4bf",
  wooah: "#34d399",
  rescene: "#c084fc",
};

const EVEIL_SEED_CARDS = [
  { groupSlug: "blackpink", stageName: "Lisa", eveilTitle: "Lalisa Encore — Signed Polaroid", imageKey: "eveil/blackpink-lisa-encore" },
  { groupSlug: "blackpink", stageName: "Jennie", eveilTitle: "Hall of Fame — Editorial Edition", imageKey: "eveil/blackpink-jennie-solo" },
  { groupSlug: "bts", stageName: "Jungkook", eveilTitle: "MAMA Daesang — Seven Encore", imageKey: "eveil/bts-jungkook-daesang" },
  { groupSlug: "bts", stageName: "V", eveilTitle: "Layover — Signed Polaroid", imageKey: "eveil/bts-v-encore" },
  { groupSlug: "twice", stageName: "Nayeon", eveilTitle: "Ready To Be — Stadium Encore", imageKey: "eveil/twice-nayeon-encore" },
  { groupSlug: "twice", stageName: "Sana", eveilTitle: "Hall of Fame — Masterpiece", imageKey: "eveil/twice-sana-daesang" },
  { groupSlug: "stray-kids", stageName: "Felix", eveilTitle: "Dome Tour — Encore Edition", imageKey: "eveil/stray-kids-felix-encore" },
  { groupSlug: "stray-kids", stageName: "Hyunjin", eveilTitle: "MAMA Stage — Hall of Fame", imageKey: "eveil/stray-kids-hyunjin-daesang" },
  { groupSlug: "aespa", stageName: "Karina", eveilTitle: "MMA Daesang — Supernova Encore", imageKey: "eveil/aespa-karina-daesang" },
  { groupSlug: "le-sserafim", stageName: "Chaewon", eveilTitle: "Coachella — Signed Polaroid", imageKey: "eveil/le-sserafim-chaewon-encore" },
  { groupSlug: "newjeans", stageName: "Hanni", eveilTitle: "MMA Daesang — Hall of Fame", imageKey: "eveil/newjeans-hanni-daesang" },
  { groupSlug: "ive", stageName: "Wonyoung", eveilTitle: "MAMA Daesang — Encore Edition", imageKey: "eveil/ive-wonyoung-daesang" },
  { groupSlug: "itzy", stageName: "Yeji", eveilTitle: "World Tour — Encore Polaroid", imageKey: "eveil/itzy-yeji-encore" },
  { groupSlug: "gi-dle", stageName: "Soyeon", eveilTitle: "MMA Daesang — Producer Hall of Fame", imageKey: "eveil/gi-dle-soyeon-daesang" },
  { groupSlug: "red-velvet", stageName: "Seulgi", eveilTitle: "28 Reasons — Encore Edition", imageKey: "eveil/red-velvet-seulgi-encore" },
  { groupSlug: "shinee", stageName: "Taemin", eveilTitle: "Legend — Hall of Fame", imageKey: "eveil/shinee-taemin-hall-of-fame" },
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
  const v1GroupsPath = path.join(repoRoot, "pipeline/data/catalog_v1.json");
  const v1ScoresPath = path.join(
    repoRoot,
    "pipeline/data/output/catalog_v1_scores.json"
  );
  const sampleGroupsPath = path.join(
    repoRoot,
    "pipeline/data/sample_groups.json"
  );
  const sampleScoresPath = path.join(
    repoRoot,
    "pipeline/data/output/sample_scores.json"
  );

  const useV1 = fs.existsSync(v1GroupsPath) && fs.existsSync(v1ScoresPath);
  const groupsPath = useV1 ? v1GroupsPath : sampleGroupsPath;
  const scoresPath = useV1 ? v1ScoresPath : sampleScoresPath;

  if (!fs.existsSync(groupsPath) || !fs.existsSync(scoresPath)) {
    throw new Error(
      "Fichiers catalogue/scores introuvables. Exécutez d'abord compute_scores.py."
    );
  }

  console.log(
    `[Selka Seed] Source : ${useV1 ? "Catalogue V1 complet" : "Sample prototype"}`
  );

  const catalogData = JSON.parse(
    fs.readFileSync(groupsPath, "utf-8")
  ) as CatalogGroupFile;
  const scoresData = JSON.parse(
    fs.readFileSync(scoresPath, "utf-8")
  ) as ScoresFile;

  const groupIdBySlug = new Map<string, number>();
  const idolIdByKey = new Map<string, number>();
  const comebackIdByKey = new Map<string, number>();

  for (const g of catalogData.groups) {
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
          accentColor: g.accent_color ?? GROUP_ACCENTS[g.slug] ?? "#f43f5e",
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
            wikidataId: idol.wikidata_id ?? null,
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
  for (const c of scoresData.cards) {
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

    if (existing) {
      await db
        .update(cards)
        .set({
          imageKey: ev.imageKey,
          eveilTitle: ev.eveilTitle,
          isActive: true,
        })
        .where(eq(cards.id, existing.id));
    } else {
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
    `[Selka Seed] OK — ${catalogData.groups.length} groupes, ${seededStandard} cartes standards + ${seededEveil} cartes Éveil.`
  );
}

seed()
  .then(() => closeDb())
  .catch(async (err) => {
    console.error("[Selka Seed] Erreur:", err);
    await closeDb();
    process.exit(1);
  });
