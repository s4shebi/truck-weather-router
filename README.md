# Truck Weather Router

Compare up to three driving routes by the weather a truck is expected to encounter at each checkpoint. Enter the departure time and load, then see where risk increases and why a route was recommended.

[Source](https://github.com/s4shebi/truck-weather-router) · [Walkthrough script](docs/walkthrough.md) · [Release steps](#owner-actions-required)

**Public app** — Awaiting Render deployment and HTTPS verification.<br>
**Loom** — Awaiting the owner's recording.

![Simulated Chicago to Denver route comparison on desktop](docs/overview.png)

<details>
<summary>Mobile view with all checkpoints and the 48-hour forecast</summary>

<img src="docs/mobile.png" width="320" alt="Mobile route planner displaying all three routes at forecast hour 48">
</details>

## Using the planner

1. The initial Chicago–Denver example uses saved OSRM geometries and simulated weather. Its ETAs are proportional to distance. The base map still needs internet access.
2. Choose **Plan a live trip**. Enter the two locations, local departure, load in pounds and an interval of 10, 25 or 50 miles. All times use the browser's displayed time zone.
3. Select a route or its letter on the map. Open the route details for mileage by risk and peak conditions. Select a checkpoint for its ETA, temperature, wind and precipitation. **Show all checkpoints** also displays the other routes' markers.
4. Play or scrub the heatmap from departure through +48 hours. The colored corridor represents one hour along the selected route. The dots always represent weather at each checkpoint's own ETA. Changing the slider does not change the departure or ranking.

## Architecture

| Component | Responsibility |
|---|---|
| React 19, Manrope, Lucide and CSS | Trip inputs, warnings, comparison and risk guide in main.jsx |
| Leaflet 1.9 | Map layers, checkpoint popups and forecast animation in Map.jsx |
| JavaScript | Geometry, checkpoint interpolation, hourly weather lookup and ranking in app.js |
| Django 5.2 and Requests | Same-origin routes and weather endpoints, validation, provider throttles, cache and asset responses in manage.py |
| esbuild and Gunicorn | Bundle the frontend, then serve HTML, JS, CSS and APIs from one Python service through wsgi.py |

The browser requests `/api/routes` with origin and destination. Django geocodes the places and requests full route geometry and segment annotations. If necessary it tries offset waypoints. The client interpolates cumulative segment travel times at the sampling distances, including the destination, and batches up to 40 distinct coordinates per `/api/weather` request. Weather uses the hour ending at or immediately after each ETA, in UTC. Missing ETA data stops comparison. Gray heatmap areas indicate unavailable forecasts for the selected hour.

No database, migrations, account system or external cache are needed. GitHub Pages cannot run the Django endpoints.

## Local setup

Use Python 3.12, Node 22 and npm. The development commands also passed locally with Node 20.20.0. On macOS or Linux run:

```sh
git clone https://github.com/s4shebi/truck-weather-router.git
cd truck-weather-router
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
npm ci --include=dev
npm run build
python manage.py runserver 127.0.0.1:8033
```

Open [the local planner](http://127.0.0.1:8033/). Rebuild after editing frontend files. Open the Django URL rather than index.html directly.

## Risk and recommendation

| Condition | Low | Moderate | High | Severe | No travel |
|---|---|---|---|---|---|
| Wind, mph | <25 | 25–<35 | 35–<45 | 45–<55 | ≥55 |
| Rain including showers, in/h | <0.10 | 0.10–<0.25 | 0.25–<0.50 | 0.50–1.00 | >1 |
| Snow, in/h | <0.5 | 0.5–<1 | 1–<2 | 2–3 | >3 |

Where internal thresholds overlap in the brief, the higher category wins. Wind of at least 55 mph blocks every load. At 45 to under 55 mph, loads **over** 30,000 lb cannot travel. At 35 to under 45 mph, loads **over** 40,000 lb face at least severe risk.

Each point takes its worst condition. Each segment takes the worse endpoint. Routes with any no-travel point are excluded. If none remain, no recommendation is made. Compare eligible routes in order of fewest severe miles, fewest high miles, lowest mileage-weighted mean risk (0–4), then shortest driving time. Displayed mileages are rounded.

## External APIs and usage

The public demonstration requires no provider keys. These services have usage restrictions and no guaranteed availability.

- [Nominatim search policy](https://operations.osmfoundation.org/policies/nominatim/) — user-submitted searches only. The server identifies the app, spaces lookups at least 1.05 seconds apart and caches 256 successful queries. No autocomplete or bulk geocoding.
- [OSRM demo policy](https://routing.openstreetmap.de/about.html) — general driving routes from router.project-osrm.org. Separate 1.05-second request spacing. Light demonstration use only. [Fix the map](https://www.openstreetmap.org/fixthemap).
- [Open-Meteo forecast](https://open-meteo.com/en/docs) — wind, rain, showers, snowfall, temperature and condition codes. Data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The app combines rain and showers and computes risk. The [free terms](https://open-meteo.com/en/terms) allow qualifying noncommercial use below 600 calls/minute, 5,000/hour and 10,000/day. Location batches may count as multiple calls. Confirm usage rights and capacity before broader use.
- Map tiles and road data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Observe the [tile policy](https://operations.osmfoundation.org/policies/tiles/). Use normal browser caching, visible attribution and no bulk or offline downloads.

Each process allows 12 route and 60 forecast HTTP requests per rolling minute across all users. Up to 48 forecast batches are cached for ten minutes. These safeguards do not guarantee provider quota compliance. Use one instance and one worker. Review provider arrangements before scaling.

Trip locations and coordinates are passed in GET requests and may appear in provider or platform logs. Use public demonstration locations. Django development access logging is disabled and the Gunicorn command omits access logs. The application does not persist a trip database.

## Validation

After the frontend build run:

```sh
npm test
python -m unittest -v
python manage.py check
python -m pip check
```

With the local service running and Google Chrome installed, run the Playwright checks from another terminal:

```sh
node smoke.mjs
LIVE=1 node smoke.mjs
```

The first command exercises the sample and mocked error and single-route responses. The second also contacts the live providers at all three intervals. Both load map tiles. Use a single run to respect public quotas. The tests check desktop and mobile widths, controls and forecast playback. Run production checks with the production environment below.

## Production deployment

[render.yaml](render.yaml) defines one free Python web service on main, automatic deployment on commit, a generated secret and a health check at `/healthz`. [Render native runtimes](https://render.com/docs/native-runtimes) include Node and npm. [Free services](https://render.com/docs/free) may sleep after 15 minutes of inactivity. Allow time for a cold start.

Render runs these commands from the repository root:

```sh
bash build.sh
gunicorn --bind "0.0.0.0:$PORT" --workers 1 --threads 4 --timeout 120 wsgi:application
```

The build installs pinned Python packages and the npm lockfile, runs tests, bundles the frontend and checks Django deployment settings. Django serves only the explicit entry and bundled asset paths. Gzip and revalidation are enabled. The health check requires all three files.

Production requires `PRODUCTION=1`, a random `SECRET_KEY` of at least 32 characters, and an exact `RENDER_EXTERNAL_HOSTNAME` supplied by Render or comma-separated `ALLOWED_HOSTS` for custom domains. Set `PORT` through the host. Never commit secrets. DEBUG is false. Only expose production behind a trusted HTTPS proxy that replaces X-Forwarded-Proto. HSTS includes subdomains, so use a dedicated HTTPS hostname.

To reproduce deployment checks locally in an activated virtual environment without changing local startup settings:

```sh
PRODUCTION=1 ALLOWED_HOSTS=localhost SECRET_KEY="$(python -c 'import secrets;print(secrets.token_urlsafe(48))')" bash build.sh
```

## Troubleshooting and limitations

- **Missing assets or HTML instead of JSON** — rebuild and use Django at the site root. Verify both bundles and the API routes share one origin.
- **Busy or provider unavailable** — wait at least a minute. Avoid rapid retries. Check provider limits and try a 50-mile interval.
- **Incomplete forecast** — choose an earlier departure or shorter trip. The form permits 13 days ahead, but the full trip must fit the forecast window.
- **Fewer than three options** — OSRM may return limited alternatives. The app removes identical geometry, but nearby routes can overlap and intermediate waypoints can introduce detours.
- **Incorrect location** — supply a more precise city, state and country. Geocoding uses the first result.
- **Safety** — OSRM driving routes omit truck clearance, load restrictions, mandatory rest and live closures. Check official road and weather information before driving.

## Assessment compliance

The React and Django app covers trip inputs, three requested alternatives where available, ETA-based weather at all three intervals, load-adjusted risk, ranked alternatives, route summaries, optional simultaneous checkpoints and a 0–48-hour forecast corridor. Unit tests cover boundaries, missing data, ranking, rate limits, caching and provider failures. Public hosting and the owner's recorded walkthrough are separate delivery steps.

## Owner Actions Required

Render sign-in and GitHub publication are complete. The Blueprint wizard requested a payment card. The alternative below uses the Free plan. Do not create a duplicate service.

1. Check [Render](https://dashboard.render.com/) for an existing truck-weather-router service. If absent, use [New Web Service](https://dashboard.render.com/web/new) → **Public Git Repository** and paste https://github.com/s4shebi/truck-weather-router.
2. Choose Python 3, main, Free ($0), the build and start commands above and /healthz. Add PRODUCTION=1, PYTHON_VERSION=3.12.16, NODE_VERSION=22.22.0 and use Generate for SECRET_KEY. Leave the secret private. Select **Deploy web service**. Stop if a paid plan is required.
3. If Render requires identity or card verification, review that prompt personally. Never send credentials or card details through chat. For GitHub-connected deploys, restrict the Render app to this repository only and check **Settings → Auto-Deploy → On Commit**.
4. When the service becomes Live, share its public HTTPS URL for verification. The release check is `BASE_URL=https://YOUR-HOST LIVE=1 node smoke.mjs` using the exact origin without a trailing slash.

5. Open [Loom](https://www.loom.com/), sign in, check your available recording duration and follow the [7½-minute script](docs/walkthrough.md). Record the hosted app and code without exposing account settings. Set the video to a reviewer-accessible sharing mode, verify it in a private window and share the URL.
6. Add the verified links above and in the [submission draft](docs/submission.md). Check the three links in a signed-out browser before sending the submission.
