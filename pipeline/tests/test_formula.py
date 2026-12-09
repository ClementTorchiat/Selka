from __future__ import annotations

import sys
import unittest
from pathlib import Path

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from selka_pipeline.config import INDICATIVE_THRESHOLDS
from selka_pipeline.formula import (
    annualized_wiki_views,
    assign_rarity,
    compute_adjusted_mv_views,
    compute_percentile_thresholds,
    compute_score_b,
    compute_score_c,
    compute_score_c_youtube,
    compute_score_i,
    estimate_idol_wiki_views,
    normalize_kprofiles_shares,
    score_card,
)


class TestGDDRarityFormula(unittest.TestCase):
    """Validates exact parity with GDD v1.1 Section 4 & Section 6 simulations."""

    def test_case1_blackpink_pink_venom(self) -> None:
        c_yt, adjusted = compute_score_c_youtube(1_050_000_000, 4.3)
        self.assertAlmostEqual(adjusted / 1_000_000, 506.4, delta=0.5)
        self.assertAlmostEqual(c_yt, 92.6, delta=0.1)

        expected = [
            ("Lisa", 6_500_000, 0.32, 93.8, 64.0, 90.4, "mythic"),
            ("Jennie", 5_500_000, 0.26, 91.3, 52.0, 87.8, "mythic"),
            ("Rosé", 4_800_000, 0.22, 89.4, 44.0, 86.0, "mythic"),
            ("Jisoo", 3_200_000, 0.20, 83.5, 40.0, 82.3, "legendary"),
        ]
        for name, wiki, share, exp_i, exp_b, exp_s, exp_rarity in expected:
            res = score_card(
                group_slug="blackpink",
                group_name="BLACKPINK",
                comeback_title="Pink Venom",
                stage_name=name,
                active_member_count=4,
                kprofiles_share=share,
                kprofiles_source="test",
                idol_wiki_views_annual=wiki,
                group_wiki_views_annual=9_500_000,
                wiki_source="test",
                mv_views=1_050_000_000,
                mv_age_years=4.3,
                youtube_source="test",
            )
            self.assertAlmostEqual(res.score_i, exp_i, delta=0.15, msg=name)
            self.assertAlmostEqual(res.score_b, exp_b, delta=0.15, msg=name)
            self.assertAlmostEqual(res.score_total, exp_s, delta=0.15, msg=name)
            self.assertEqual(res.rarity, exp_rarity, msg=name)

    def test_case2_le_sserafim_crazy_and_anti_spam(self) -> None:
        # Includes former member Garam (243,009 votes) which must be ignored
        raw_votes = {
            "Sakura": 392_547,
            "Chaewon": 321_350,
            "Yunjin": 343_963,
            "Kazuha": 291_078,
            "Eunchae": 405_977,
            "Garam": 243_009,
        }
        active = ["Sakura", "Chaewon", "Yunjin", "Kazuha", "Eunchae"]
        shares = normalize_kprofiles_shares(raw_votes, active)
        self.assertNotIn("Garam", shares)
        self.assertAlmostEqual(sum(shares.values()), 1.0, places=6)

        c_yt, adjusted = compute_score_c_youtube(244_000_000, 2.3)
        self.assertAlmostEqual(adjusted / 1_000_000, 160.9, delta=0.5)
        self.assertAlmostEqual(c_yt, 80.2, delta=0.1)

        wiki_by_member = {
            "Sakura": 1_400_000,
            "Chaewon": 1_200_000,
            "Yunjin": 950_000,
            "Kazuha": 650_000,
            "Eunchae": 480_000,
        }
        expected = {
            "Sakura": (71.5, 55.9, 73.0, "legendary"),
            "Chaewon": (69.3, 45.8, 70.8, "legendary"),
            "Yunjin": (65.9, 49.0, 69.2, "epic"),
            "Kazuha": (60.4, 41.5, 65.4, "epic"),
            "Eunchae": (56.0, 57.8, 64.7, "epic"),
        }
        scores = {}
        for name in active:
            res = score_card(
                group_slug="le-sserafim",
                group_name="LE SSERAFIM",
                comeback_title="CRAZY",
                stage_name=name,
                active_member_count=5,
                kprofiles_share=shares[name],
                kprofiles_source="kprofiles_test",
                idol_wiki_views_annual=wiki_by_member[name],
                group_wiki_views_annual=2_400_000,
                wiki_source="test",
                mv_views=244_000_000,
                mv_age_years=2.3,
                youtube_source="test",
            )
            scores[name] = res.score_total
            exp_i, exp_b, exp_s, exp_rarity = expected[name]
            self.assertAlmostEqual(res.score_i, exp_i, delta=0.15, msg=name)
            self.assertAlmostEqual(res.score_b, exp_b, delta=0.15, msg=name)
            self.assertAlmostEqual(res.score_total, exp_s, delta=0.15, msg=name)
            self.assertEqual(res.rarity, exp_rarity, msg=name)

        # Anti-spam check: Eunchae has #1 KProfiles votes but stays below Sakura
        self.assertGreater(scores["Sakura"], scores["Eunchae"])

        # Inter-comeback sensitivity: HOT (~85M in 1.75y -> C=70.2 -> -3.5 pts)
        c_hot, _ = compute_score_c_youtube(85_000_000, 1.75)
        self.assertAlmostEqual(c_hot, 70.2, delta=0.15)
        self.assertAlmostEqual(0.35 * (c_yt - c_hot), 3.5, delta=0.1)

    def test_case3_kiss_of_life_sticky_group_wiki_fallback(self) -> None:
        # Tests fallback formula V_estime = V_groupe * 0.25 * sqrt(N * p_k)
        julie_est = estimate_idol_wiki_views(700_000, 4, 0.26)
        haneul_est = estimate_idol_wiki_views(700_000, 4, 0.18)
        self.assertAlmostEqual(julie_est / 1_000, 178.5, delta=1.0)
        self.assertAlmostEqual(haneul_est / 1_000, 148.5, delta=1.0)

        expected = [
            ("Natty", 450_000, 0.32, False, 55.1, 64.0, 59.8, "epic"),
            ("Belle", 220_000, 0.24, False, 44.7, 48.0, 52.5, "rare"),
            ("Julie", None, 0.26, True, 41.7, 52.0, 51.3, "rare"),
            ("Haneul", None, 0.18, True, 39.1, 36.0, 48.3, "rare"),
        ]
        for name, wiki, share, used_fb, exp_i, exp_b, exp_s, exp_rarity in expected:
            res = score_card(
                group_slug="kiss-of-life",
                group_name="KISS OF LIFE",
                comeback_title="Sticky",
                stage_name=name,
                active_member_count=4,
                kprofiles_share=share,
                kprofiles_source="test",
                idol_wiki_views_annual=wiki,
                group_wiki_views_annual=700_000,
                wiki_source="test",
                mv_views=68_000_000,
                mv_age_years=2.4,
                youtube_source="test",
            )
            self.assertEqual(res.score_snapshot["wiki"]["used_group_fallback"], used_fb)
            self.assertAlmostEqual(res.score_i, exp_i, delta=0.15, msg=name)
            self.assertAlmostEqual(res.score_b, exp_b, delta=0.15, msg=name)
            self.assertAlmostEqual(res.score_total, exp_s, delta=0.15, msg=name)
            self.assertEqual(res.rarity, exp_rarity, msg=name)

    def test_anti_scandal_median_guardrail(self) -> None:
        normal_months = [100_000] * 12
        scandal_months = [100_000] * 11 + [5_000_000]  # 50x spike in 1 month
        self.assertEqual(
            annualized_wiki_views(normal_months),
            annualized_wiki_views(scandal_months),
        )
        self.assertEqual(annualized_wiki_views(scandal_months), 1_200_000.0)

    def test_mv_age_floor_at_half_year(self) -> None:
        # 14-day comeback (~0.038 years) must clamp to 0.5 year floor
        adj_14d = compute_adjusted_mv_views(20_000_000, 14 / 365.25)
        adj_6m = compute_adjusted_mv_views(20_000_000, 0.5)
        self.assertAlmostEqual(adj_14d, adj_6m, places=6)

    def test_lastfm_50_50_blending(self) -> None:
        # YouTube inflated by ads (100M in 0.5y -> high C_yt), low Last.fm (10k listeners -> 33.3)
        c_final, _, c_yt, c_lfm = compute_score_c(
            mv_views=100_000_000,
            age_years=0.5,
            lastfm_listeners=10_000,
        )
        self.assertIsNotNone(c_lfm)
        self.assertAlmostEqual(c_lfm, 33.33, delta=0.05)
        self.assertAlmostEqual(c_final, 0.5 * c_yt + 0.5 * c_lfm, places=6)
        self.assertLess(c_final, c_yt)

    def test_neutral_kprofiles_score_is_50(self) -> None:
        self.assertAlmostEqual(compute_score_b(5, 0.20), 50.0, places=6)
        self.assertAlmostEqual(compute_score_b(24, 1 / 24), 50.0, places=6)

    def test_edge_cases_and_percentiles(self) -> None:
        self.assertEqual(compute_score_i(0), 0.0)
        self.assertEqual(compute_score_i(5_000), 0.0)
        self.assertEqual(compute_score_i(50_000_000), 100.0)

        sample_scores = [float(i) for i in range(1, 101)]
        thresholds = compute_percentile_thresholds(sample_scores)
        self.assertGreater(thresholds.mythic, thresholds.legendary)
        self.assertGreater(thresholds.legendary, thresholds.epic)
        self.assertGreater(thresholds.epic, thresholds.rare)
        self.assertGreater(thresholds.rare, thresholds.uncommon)
        self.assertEqual(assign_rarity(99.5, thresholds), "mythic")
        self.assertEqual(assign_rarity(5.0, thresholds), "common")
        self.assertEqual(assign_rarity(84.0, INDICATIVE_THRESHOLDS), "mythic")
        self.assertEqual(assign_rarity(31.9, INDICATIVE_THRESHOLDS), "common")


if __name__ == "__main__":
    unittest.main()
