import hashlib
import math
from collections import deque
from datetime import date, timedelta, datetime, timezone
from functools import wraps
import os
import secrets
import sys
import threading
import time
from functools import lru_cache
from pathlib import Path

import requests
from django.conf import settings
from django.core.cache import cache
from django.views.decorators.cache import never_cache
from django.core.management import execute_from_command_line
from django.http import FileResponse, JsonResponse
from django.urls import path
from django.views.decorators.http import require_GET

ROOT = Path(__file__).parent
PRODUCTION = os.getenv("PRODUCTION") == "1" or os.getenv("RENDER") == "true"
hosts = [h.strip() for h in os.getenv("ALLOWED_HOSTS", "").split(",") if h.strip()]
if os.getenv("RENDER_EXTERNAL_HOSTNAME"):
    hosts.append(os.environ["RENDER_EXTERNAL_HOSTNAME"])
secret = os.getenv("SECRET_KEY")
if PRODUCTION and (not secret or len(secret) < 32 or not hosts or "*" in hosts):
    raise RuntimeError(
        "Production requires a strong SECRET_KEY and an explicit hostname."
    )

settings.configure(
    # Render offers different random secret formats. Normalize to a fixed-length Django key.
    SECRET_KEY=hashlib.sha512((secret or secrets.token_hex(32)).encode()).hexdigest(),
    ROOT_URLCONF=__name__,
    DEBUG=False,
    ALLOWED_HOSTS=hosts or ["localhost", "127.0.0.1", "testserver"],
    CACHES={
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "OPTIONS": {"MAX_ENTRIES": 48},
        }
    },
    MIDDLEWARE=[
        "django.middleware.security.SecurityMiddleware",
        "django.middleware.gzip.GZipMiddleware",
        "django.middleware.common.CommonMiddleware",
        "django.middleware.csrf.CsrfViewMiddleware",
        "django.middleware.clickjacking.XFrameOptionsMiddleware",
    ],
    SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https") if PRODUCTION else None,
    SECURE_SSL_REDIRECT=PRODUCTION,
    SECURE_REDIRECT_EXEMPT=[r"^healthz$"],
    SECURE_HSTS_SECONDS=31536000 if PRODUCTION else 0,
    SECURE_HSTS_INCLUDE_SUBDOMAINS=PRODUCTION,
    SECURE_HSTS_PRELOAD=PRODUCTION,
    SECURE_REFERRER_POLICY="strict-origin-when-cross-origin",
    SESSION_COOKIE_SECURE=PRODUCTION,
    CSRF_COOKIE_SECURE=PRODUCTION,
    LOGGING={
        "version": 1,
        "disable_existing_loggers": False,
        "loggers": {"django.server": {"handlers": [], "propagate": False}},
    },
)


# One shared budget per endpoint for this single-worker demo.
def limited(count):
    def decorate(view):
        times = deque()
        lock = threading.Lock()

        @wraps(view)
        def wrapper(request):
            with lock:
                now = time.monotonic()
                while times and times[0] <= now - 60:
                    times.popleft()
                if len(times) >= count:
                    return JsonResponse(
                        {"error": "Busy. Retry in one minute."},
                        status=429,
                        headers={"Retry-After": "60"},
                    )
                times.append(now)
            return view(request)

        return wrapper

    return decorate


def spaced(view):
    lock = threading.Lock()
    last = -2.0

    @wraps(view)
    def wrapper(*args):
        nonlocal last
        with lock:
            time.sleep(max(0, last + 1.05 - time.monotonic()))
            last = time.monotonic()
            return view(*args)

    return wrapper


def fetch(url, **params):
    response = requests.get(
        url,
        params=params,
        timeout=(4, 12),
        headers={
            "User-Agent": "TruckWeatherRouter/1.0 (+https://github.com/s4shebi/truck-weather-router)"
        },
    )
    response.raise_for_status()
    return response.json()


@lru_cache(maxsize=256)
@spaced
def locate(place):
    matches = fetch(
        "https://nominatim.openstreetmap.org/search", q=place, format="jsonv2", limit=1
    )
    if not matches:
        raise ValueError("Location not found. Include the city and state.")
    return [float(matches[0][k]) for k in ("lon", "lat")]


@spaced
def directions(points):
    coords = ";".join(f"{x},{y}" for x, y in points)
    data = fetch(
        "https://router.project-osrm.org/route/v1/driving/" + coords,
        overview="full",
        geometries="geojson",
        annotations="distance,duration",
        alternatives="3" if len(points) == 2 else "false",
    )
    return data.get("routes", [])


def options(start, end):
    routes = []
    seen = set()

    def add(candidates):
        for route in candidates:
            if len(routes) == 3:
                break
            coords = route["geometry"]["coordinates"]
            signature = tuple(map(tuple, coords))
            if signature in seen or route["distance"] <= 0:
                continue
            seen.add(signature)
            routes.append(
                {
                    key: route[key]
                    for key in ("geometry", "distance", "duration", "legs")
                }
            )

    add(directions([start, end]))
    if not routes:
        raise ValueError("No driving route found. Check both locations.")
    base = routes[0]
    coords = base["geometry"]["coordinates"]
    miles = base["distance"] / 1609.344
    for factor in (1, -1, 1.6, -1.6):
        if len(routes) == 3:
            break
        x, y = coords[len(coords) // 2]
        scale = max(0.1, math.cos(math.radians(y)))
        dx, dy = (end[0] - start[0]) * scale, end[1] - start[1]
        offset = (
            factor * min(90, miles * 0.08) / (69 * max(0.000001, math.hypot(dx, dy)))
        )
        try:
            add(directions([start, [x - dy * offset / scale, y + dx * offset], end]))
        except requests.RequestException:
            continue
    return routes


@never_cache
@require_GET
@limited(12)
def routes(request):
    try:
        places = [request.GET.get(k, "").strip() for k in ("origin", "destination")]
        if not all(0 < len(p) <= 200 for p in places):
            raise ValueError("Enter two locations.")
        start, end = map(locate, places)
        if start == end:
            raise ValueError("Choose different locations.")
        return JsonResponse({"routes": options(start, end)})
    except requests.RequestException:
        return JsonResponse(
            {"error": "Location or routing service unavailable. Retry shortly."},
            status=502,
        )
    except (KeyError, IndexError, TypeError):
        return JsonResponse(
            {"error": "Incomplete route data. Please retry."}, status=502
        )
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)


@never_cache
@require_GET
@limited(60)
def weather(request):
    params = request.GET.dict()
    try:
        if set(params) != {"latitude", "longitude", "start_date", "end_date"}:
            raise ValueError
        lat, lon = (params[k].split(",") for k in ("latitude", "longitude"))
        if not 1 <= len(lat) == len(lon) <= 40:
            raise ValueError
        for values, bound in ((lat, 90), (lon, 180)):
            if any(len(v) > 12 or not -bound <= float(v) <= bound for v in values):
                raise ValueError
        start, end = (date.fromisoformat(params[k]) for k in ("start_date", "end_date"))
        today = datetime.now(timezone.utc).date()
        if not today - timedelta(days=1) <= start <= end <= today + timedelta(days=15):
            return JsonResponse(
                {"error": "Forecast out of range. Choose an earlier departure."},
                status=400,
            )
    except ValueError:
        return JsonResponse({"error": "Invalid forecast request."}, status=400)

    key = hashlib.sha256(repr(sorted(params.items())).encode()).hexdigest()
    cached = cache.get(key)
    if cached is not None:
        return JsonResponse(cached, safe=False)
    try:
        data = fetch(
            "https://api.open-meteo.com/v1/forecast",
            **params,
            hourly="wind_speed_10m,rain,showers,snowfall,temperature_2m,weather_code",
            wind_speed_unit="mph",
            temperature_unit="fahrenheit",
            precipitation_unit="inch",
            timezone="UTC",
        )
        locations = data if isinstance(data, list) else [data]
        if len(locations) != len(lat) or any(
            not isinstance(loc, dict) or not isinstance(loc.get("hourly"), dict)
            for loc in locations
        ):
            return JsonResponse(
                {"error": "Incomplete forecast. Please retry."}, status=502
            )
        cache.set(key, data, timeout=600)
        return JsonResponse(data, safe=False)
    except requests.RequestException:
        return JsonResponse(
            {"error": "Forecast unavailable. Try an earlier departure or retry later."},
            status=502,
        )


ASSETS = ("dist/main.js", "dist/main.css")


def asset(request, filename="index.html"):
    # Only literal URL patterns below can select a file.
    response = FileResponse(open(ROOT / filename, "rb"))
    response["Cache-Control"] = "no-cache"
    return response


def health(request):
    ready = all((ROOT / f).is_file() for f in (*ASSETS, "index.html"))
    return JsonResponse({"ready": ready}, status=200 if ready else 503)


urlpatterns = [
    path("", asset),
    path("healthz", health),
    path("api/routes", routes),
    path("api/weather", weather),
    *[path(name, asset, {"filename": name}) for name in ASSETS],
]

if __name__ == "__main__":
    execute_from_command_line(sys.argv)
