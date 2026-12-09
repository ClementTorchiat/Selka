# Selka — K-pop Browser TCG

Jeu de cartes à collectionner (TCG) K-pop asynchrone sur navigateur, structuré autour du modèle **1 Idol × 1 Comeback**, d'un système de raretés factuelles transparentes, de binders virtuels 3×3 et d'une wishlist à matching croisé.

## Architecture du dépôt

```text
Selka/
├── docker-compose.yml       # PostgreSQL 16 local pour le développement
├── .env.example             # Variables d'environnement (DB, APIs, Auth, R2)
├── pipeline/                # Pipeline Python hors serveur (catalogue, scoring, publication)
└── (à venir) web/           # Application Next.js + Drizzle + Better Auth (Étape 3)
```

## Feuille de route V1

1. **Étape 1 — Prototype du pipeline Python** : `pipeline/compute_scores.py` sur un échantillon réel de 8 groupes (têtes d'affiche, mid-tier, rookies) pour valider la formule $S$ et les APIs.
2. **Étape 2 — Lot V1 & calibrage économique** : import de 30–50 groupes (800–1 200 cartes), figement des 5 seuils de raretés et calibrage des boosters.
3. **Étape 3 — Socle Web** : Next.js (App Router) + Drizzle ORM + PostgreSQL + Better Auth (Discord) + stockage local / Cloudflare R2.
4. **Étape 4 — Boucle de jeu & touches K-pop** : boosters, familles/maîtrise, échanges atomiques (`FOR UPDATE`), binders 3×3 CSS, wishlist matching et Renaissance.

## Démarrage rapide (Étape 1)

```bash
# Lancer les tests unitaires de la formule
python3 -m unittest discover -s pipeline/tests -v

# Exécuter le scoring en mode hors-ligne (données d'échantillon)
python3 pipeline/compute_scores.py --offline

# Exécuter avec appels live Wikimedia Pageviews (+ YouTube / Last.fm si clés configurées dans .env)
python3 pipeline/compute_scores.py
```

Pour démarrer PostgreSQL en local (prêt pour l'Étape 3) :

```bash
docker compose up -d
```
