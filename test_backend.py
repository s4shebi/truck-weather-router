import unittest
from unittest.mock import patch
from datetime import datetime, timezone

import wsgi
import manage
from django.test import Client


class BackendTests(unittest.TestCase):
    def setUp(self):
        manage.cache.clear()
        self.client = Client(HTTP_HOST=manage.hosts[0] if manage.hosts else "localhost")
        today = datetime.now(timezone.utc).date().isoformat()
        self.query = dict(
            latitude="41", longitude="-87", start_date=today, end_date=today
        )

    def get(self, path, params=None):
        return self.client.get(path, params, secure=True)

    def test_health_and_headers(self):
        self.assertIsNotNone(wsgi.application)
        self.assertTrue(self.get("/healthz").json()["ready"])
        for path in ["/", "/dist/main.js", "/dist/main.css"]:
            res = self.get(path)
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res["X-Content-Type-Options"], "nosniff")
            self.assertEqual(res["X-Frame-Options"], "DENY")
            res.close()

    @patch("manage.fetch")
    def test_weather_cache_and_limits(self, fetch):
        fetch.return_value = {"hourly": {"time": []}}
        for _ in range(2):
            response = self.get("/api/weather", self.query)
            self.assertEqual(response.status_code, 200)
            self.assertIn("no-store", response["Cache-Control"])
        for lat in ["90.2", "nan", "1,2", ",".join(["41"] * 41)]:
            self.assertEqual(
                self.get("/api/weather", dict(self.query, latitude=lat)).status_code,
                400,
            )
        fetch.assert_called_once()

    @patch("manage.fetch", side_effect=manage.requests.Timeout())
    def test_provider_failure(self, fetch):
        self.assertEqual(self.get("/api/weather", self.query).status_code, 502)

    @patch("manage.locate", side_effect=[[0, 0], [1, 1]])
    @patch("manage.directions", return_value=[])
    def test_empty_routes(self, directions, locate):
        res = self.get("/api/routes", {"origin": "A", "destination": "B"})
        self.assertEqual(res.status_code, 400)
        self.assertIn("No driving route", res.json()["error"])

    def test_duplicates_and_fallback(self):
        route = {
            "geometry": {"coordinates": [[0, 0], [1, 1]]},
            "duration": 2,
            "distance": 20,
            "legs": [],
        }
        with patch("manage.directions", return_value=[route, route]) as directions:
            self.assertEqual(len(manage.options([0, 0], [1, 1])), 1)
            self.assertEqual(directions.call_count, 5)

    def test_rate_limit(self):
        view = manage.limited(1)(lambda req: None)
        self.assertIsNone(view(None))
        self.assertEqual(view(None).status_code, 429)

    @patch("manage.time.sleep")
    @patch("manage.time.monotonic", return_value=30)
    def test_spacing(self, clock, sleep):
        provider = manage.spaced(lambda: None)
        provider()
        provider()
        self.assertAlmostEqual(sleep.call_args.args[0], 1.05)
