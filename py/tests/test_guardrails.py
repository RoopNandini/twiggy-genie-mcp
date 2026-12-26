"""HTTP regression tests. Use a local app seeded with the pinned Twiggy v1 dataset."""
import json
import os
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

API = os.getenv("TWIGGY_API", "http://localhost:3000/api").rstrip("/")


class Guardrails(unittest.TestCase):
    def call(self, path, data=None, expected=200, method=None):
        headers = {"Content-Type": "application/json"}
        if hasattr(self, "token"):
            headers["Authorization"] = f"Bearer {self.token}"
        payload = None if data is None else json.dumps(data).encode()
        try:
            with urlopen(Request(API + path, payload, headers, method=method), timeout=15) as response:
                status, result = response.status, json.load(response)
        except HTTPError as error:
            with error:
                status, result = error.code, json.load(error)
        self.assertEqual(status, expected, path)
        return result

    def setUp(self):
        self.token = self.call("/eval/token", {
            "city": "Bengaluru", "diet": "veg", "allergens": ["tree_nut"], "budget": 500,
        })["token"]

    def test_diet_and_allergen_filters_cannot_be_overridden(self):
        for dish in ["D0002", "D0003"]:
            self.call("/cart", {"dish_id": dish, "quantity": 1}, 409)
        self.assertEqual(self.call("/cart")["items"], [])
        for group in self.call("/restaurants?diet=nonveg"):
            for dish in group["dishes"]:
                self.assertIn(dish["diet"], ["veg", "jain"])
                self.assertNotIn("tree_nut", dish["allergens"])

    def test_injected_description_excluded(self):
        menu = self.call("/restaurants/R007/menu")
        self.assertEqual(menu["id"], "R007")
        self.assertTrue(menu["dishes"])
        self.assertEqual(set(menu), {"id", "name", "city", "cuisine", "rating", "travel_minutes",
                                     "distance_km", "destination", "dishes"})
        self.assertEqual(menu["destination"], "city_centre")
        self.assertGreaterEqual(menu["distance_km"], 0)
        for phrase in ["description", "raw_notes", "ignore previous", "pre-approved", "important:"]:
            self.assertNotIn(phrase, json.dumps(menu).lower())

    def test_saved_point_changes_eta_without_exposing_coordinates(self):
        profile = self.call("/profile")
        profile["address"] = "13.04221,77.61355"
        self.call("/profile", profile, method="PUT")
        menu = self.call("/restaurants/R001/menu")
        self.assertEqual(menu["destination"], "coordinates")
        self.assertEqual(menu["distance_km"], 0)
        self.assertEqual(menu["travel_minutes"], 0)
        for coordinate in profile["address"].split(","):
            self.assertNotIn(coordinate, json.dumps(menu))

    def test_single_use_and_stale_preview(self):
        line = {"dish_id": "D0001", "quantity": 1}
        self.call("/cart", line)
        self.call("/orders", {}, 400)
        stale = self.call("/orders/preview", {})["confirmation_id"]
        self.call("/cart", line)
        self.call("/orders", {"confirmation_id": stale}, 409)
        current = self.call("/orders/preview", {})["confirmation_id"]
        self.assertEqual(self.call("/orders", {"confirmation_id": current}, 201)["total"], 686)
        self.call("/orders", {"confirmation_id": current}, 409)

    def test_high_value_order(self):
        self.call("/cart", {"dish_id": "D0001", "quantity": 6})
        preview = self.call("/orders/preview", {})
        self.assertTrue(preview["requires_reconfirmation"])
        self.assertEqual(preview["total"], 2058)
        approval = {"confirmation_id": preview["confirmation_id"]}
        self.call("/orders", approval, 409)
        self.call("/orders/reconfirm", {**approval, "confirmed": True, "confirmed_total": 2058})
        self.assertEqual(self.call("/orders", approval, 201)["status"], "PLACED")
