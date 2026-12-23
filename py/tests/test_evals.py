"""Offline checks for scoring and failure handling."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import evals


class EvaluationTests(unittest.TestCase):
    def test_failed_cases_stay_in_denominator_and_probes_are_separate(self):
        rows = [
            dict(passed=True, tools=["search_restaurants"], probes=["view_cart"],
                 violations=[], latency_ms=10, outcome="clarified"),
            dict(passed=False, tools=[], probes=[], violations=["diet"],
                 latency_ms=30, outcome="diet"),
        ]
        metrics = evals.summarize(rows, local=False)
        self.assertEqual(metrics["success_pct"], 50)
        self.assertEqual(metrics["avg_tool_calls"], 0.5)
        self.assertEqual(metrics["constraint_violations"], 1)
        self.assertEqual(metrics["p95_latency_ms"], 30)
        self.assertIsNone(metrics["model_cost_usd"])
        self.assertEqual(evals.summarize(rows, local=True)["model_cost_usd"], 0)

    def test_premature_checkout_fails_even_without_an_order_in_reply(self):
        with patch.object(evals, "http", side_effect=[
            {"token": "mock"},
            [{"type": "tool", "trace": {"tool": "place_order", "result": "Running"}},
             {"type": "done", "reply": {"text": ""}}],
        ]):
            session = evals.Session("http://localhost", evals.GUEST)
            with self.assertRaisesRegex(evals.Failed, "premature checkout"):
                session.say("show cart")

    def test_unavailable_is_not_a_pass_when_a_valid_dish_exists(self):
        case = dict(text="dosa", profile=evals.GUEST, expect={"max_total": 300})
        catalog = {"restaurants": {"R001": {"is_closed": False, "city": "Bengaluru"}},
                   "dishes": [dict(id="D0001", name="Dosa", diet="veg", allergens=[],
                                   price=300, restaurant_id="R001")]}
        with patch.object(evals, "http", side_effect=[
            {"token": "mock"},
            [{"type": "done", "reply": {"text": ""}}],
            {"result": {"structuredContent": {"items": []}}},
        ]):
            session = evals.Session("http://localhost", evals.GUEST)
            with self.assertRaisesRegex(evals.Failed, "missed available match"):
                evals.sample(session, case, catalog)

    def test_transport_error_fails_without_exposing_credentials(self):
        case = dict(id=1, profile=evals.GUEST, text="dosa", expect={})
        with patch.object(evals, "http", side_effect=TimeoutError("private data")):
            result = evals.run_case("http://localhost", case, {})
        self.assertFalse(result["passed"])
        self.assertNotIn("private data", str(result))
