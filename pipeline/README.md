# Selka — Pipeline Python (Étape 1 & 2)

Le pipeline tourne hors du serveur web et implémente la formule mathématique du GDD v1.1 :

$$S = 0.55 \times I + 0.35 \times C + 0.10 \times B$$

- **Aucune dépendance externe** requise pour `compute_scores.py` (Python 3.9+ stdlib).
- **Wikimedia Pageviews API** fonctionne immédiatement sans clé API (`en.wikipedia` + `ko.wikipedia`, 12 mois glissants, médiane × 12).
- **YouTube Data API v3** et **Last.fm API** s'activent automatiquement dès que `YOUTUBE_API_KEY` et `LASTFM_API_KEY` sont renseignées dans `.env` à la racine du projet.

## Commandes utiles

```bash
# 1. Tests unitaires (valide les 3 cas de calibration du GDD + garde-fous)
python3 -m unittest discover -s pipeline/tests -v

# 2. Exécution hors-ligne déterministe sur l'échantillon de 8 groupes (40 cartes)
python3 pipeline/compute_scores.py --offline

# 3. Exécution live (Wikimedia Pageviews réel + YouTube/Last.fm si clés présentes)
python3 pipeline/compute_scores.py

# 4. Exporter les résultats + score_snapshot JSONB + CSV
python3 pipeline/compute_scores.py --offline \
  --export-json pipeline/data/output/sample_scores.json \
  --export-csv pipeline/data/output/sample_scores.csv
```
