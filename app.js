const METERS_PER_MILE = 1609.344;

const RISK = [
  { label: "Low", color: "#4ce1a4" },
  { label: "Moderate", color: "#ffcf56" },
  { label: "High", color: "#ff9347" },
  { label: "Severe", color: "#ff6375" },
  { label: "No travel", color: "#ce91ff" },
];

const ROUTE_COLORS = ["#5cbaff", "#ffab72", "#a999ff"];
const ROUTE_NAMES = ["Route A", "Route B", "Route C"];

const WEATHER_CODES = {
  0: "Clear",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Freezing fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Heavy freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Rain showers",
  81: "Rain showers",
  82: "Heavy showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Severe thunderstorm",
};

function windRisk(mph) {
  if (mph >= 55) return 4;
  if (mph >= 45) return 3;
  if (mph >= 35) return 2;
  if (mph >= 25) return 1;
  return 0;
}

function rainRisk(inPerHour) {
  if (inPerHour > 1.0) return 4;
  if (inPerHour >= 0.5) return 3;
  if (inPerHour >= 0.25) return 2;
  if (inPerHour >= 0.1) return 1;
  return 0;
}

function snowRisk(inPerHour) {
  if (inPerHour > 3.0) return 4;
  if (inPerHour >= 2.0) return 3;
  if (inPerHour >= 1.0) return 2;
  if (inPerHour >= 0.5) return 1;
  return 0;
}

function riskFor(w, loadLb) {
  const wind = windRisk(w.wind);
  const rain = rainRisk(w.rain);
  const snow = snowRisk(w.snow);
  let level = Math.max(wind, rain, snow);

  if (w.wind >= 55) level = 4;
  if (w.wind >= 45 && w.wind < 55 && loadLb > 30000) level = 4;
  if (w.wind >= 35 && w.wind < 45 && loadLb > 40000) level = Math.max(level, 3);

  return level;
}

/* ---------- Geometry helpers ---------- */
function haversineMi(a, b) {
  const R = 3958.8;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function cumulativeMiles(coords) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1] + haversineMi(coords[i - 1], coords[i]));
  }
  return cum;
}

function pointAtMiles(coords, cum, miles) {
  const target = Math.max(0, Math.min(miles, cum[cum.length - 1]));
  let lo = 0,
    hi = cum.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (cum[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.max(1, lo);
  const span = cum[i] - cum[i - 1] || 1;
  const t = (target - cum[i - 1]) / span;
  const a = coords[i - 1] || coords[0];
  const b = coords[i] || coords[0];
  return [b[0] * t + a[0] * (1 - t), b[1] * t + a[1] * (1 - t)];
}

function ymd(d) {
  return d.toISOString().slice(0, 10);
}

async function requestJSON(url, service) {
  const local = ["localhost", "127.0.0.1"].includes(
    globalThis.location?.hostname,
  );
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    }).catch(() => null);
    if (response?.headers.get("content-type")?.includes("application/json")) {
      const data = await response.json().catch(() => null);
      if (data) {
        if (!response.ok)
          throw Error(data.error || service + " unavailable. Please retry.");
        return data;
      }
    }
    if (!attempt) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw Error(
    service +
      " unavailable. " +
      (local
        ? "Check that Django is running and open http://127.0.0.1:8033/."
        : "Please try again shortly."),
  );
}

async function fetchWeather(points, departure) {
  const unique = new Map();
  points.forEach((p) => {
    unique.set(`${p.lat.toFixed(3)},${p.lng.toFixed(3)}`, p);
  });
  const keys = [...unique.keys()];
  const start = ymd(new Date(departure.getTime()));
  const end = ymd(
    new Date(
      Math.max(
        departure.getTime() + 48 * 3600000,
        ...points.map((p) => p.etaMs),
      ) + 3600000,
    ),
  );
  const series = new Map();
  const chunkSize = 40;

  for (let i = 0; i < keys.length; i += chunkSize) {
    const chunk = keys.slice(i, i + chunkSize);
    const lats = chunk.map((k) => k.split(",")[0]).join(",");
    const lngs = chunk.map((k) => k.split(",")[1]).join(",");
    const url =
      `/api/weather?latitude=${lats}&longitude=${lngs}` +
      `&start_date=${start}&end_date=${end}`;

    const data = await requestJSON(url, "Weather forecast");
    const list = Array.isArray(data) ? data : [data];

    list.forEach((loc, j) => {
      const h = loc.hourly;
      if (
        !Array.isArray(h?.time) ||
        !Array.isArray(h.rain) ||
        !Array.isArray(h.showers)
      )
        return;
      series.set(chunk[j], {
        times: h.time.map((t) => new Date(`${t}Z`).getTime()),
        wind: h.wind_speed_10m || [],
        rain: h.rain.map((v, i) =>
          Number.isFinite(v) && Number.isFinite(h.showers[i])
            ? v + h.showers[i]
            : null,
        ),
        snow: h.snowfall || [],

        temp: h.temperature_2m || [],
        code: h.weather_code || [],
      });
    });
  }

  return series;
}

function weatherAt(series, targetMs) {
  if (!series || !series.times.length) return null;
  if (targetMs < series.times[0] || targetMs > series.times.at(-1)) return null;
  let lo = 0,
    hi = series.times.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (series.times[mid] < targetMs) lo = mid + 1;
    else hi = mid;
  }
  const idx = lo;
  if (
    ![series.wind, series.rain, series.snow].every((a) =>
      Number.isFinite(a?.[idx]),
    )
  )
    return null;
  const at = (arr) => (Number.isFinite(arr?.[idx]) ? arr[idx] : null);
  return {
    wind: at(series.wind),
    rain: at(series.rain),
    snow: at(series.snow),

    temp: at(series.temp),
    code: at(series.code),
    time: series.times[idx],
  };
}

/* ---------- Assessment ---------- */
function buildCheckpoints(route, intervalMi, departure) {
  const points = [];
  const total = route.distanceMi;
  for (let d = 0; d < total; d += intervalMi) {
    const [lat, lng] = pointAtMiles(route.coords, route.cum, d);
    points.push({ lat, lng, distMi: d });
  }
  const [lat, lng] = route.coords.at(-1);
  points.push({ lat, lng, distMi: total });
  return points.map((p) => ({
    ...p,
    key: `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`,
    etaMs:
      departure.getTime() +
      pointAtMiles(route.timeline, route.cum, p.distMi)[0] * 1000,
  }));
}

function summarizeRoute(route, departure, loadLb, seriesMap) {
  const milesByRisk = [0, 0, 0, 0, 0];
  let weighted = 0;
  let total = 0;

  for (let i = 0; i < route.checkpoints.length; i++) {
    const cp = route.checkpoints[i];
    const series = seriesMap.get(cp.key);
    const weather = weatherAt(series, cp.etaMs);
    cp.weather = weather;
    if (!weather)
      throw Error(
        "Incomplete forecast at a checkpoint. Try an earlier departure.",
      );
    cp.level = riskFor(weather, loadLb);
  }

  for (let i = 0; i < route.checkpoints.length - 1; i++) {
    const a = route.checkpoints[i];
    const b = route.checkpoints[i + 1];
    const len = Math.max(0, b.distMi - a.distMi);
    const level = Math.max(a.level, b.level);
    milesByRisk[level] += len;
    weighted += level * len;
    total += len;
  }

  route.milesByRisk = milesByRisk.map((m) => Math.round(m));
  route.avgRisk = total ? weighted / total : 0;
  route.severeMiles = milesByRisk[3] + milesByRisk[4];
  route.highMiles = milesByRisk[2];
  route.noTravel = route.checkpoints.some((c) => c.level === 4);
  route.arrival = new Date(departure.getTime() + route.durationH * 3600 * 1000);
}

function rankRoutes(routes) {
  return routes
    .filter((r) => !r.noTravel)
    .sort((a, b) => {
      if (a.severeMiles !== b.severeMiles) return a.severeMiles - b.severeMiles;
      if (a.highMiles !== b.highMiles) return a.highMiles - b.highMiles;
      if (Math.abs(a.avgRisk - b.avgRisk) > 1e-9) return a.avgRisk - b.avgRisk;
      return a.durationH - b.durationH;
    });
}

function fmtDuration(hours) {
  if (!Number.isFinite(hours)) return "—";
  const h = Math.floor(Math.round(hours * 60) / 60);
  const m = Math.round(hours * 60) % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${m} min`;
}

function fmtMiles(mi) {
  return `${Math.round(mi).toLocaleString()} mi`;
}

function fmtTemp(f) {
  return Number.isFinite(f) ? `${Math.round(f)}°F` : "—";
}

function fmtClock(d) {
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export {
  RISK,
  WEATHER_CODES,
  riskFor,
  rankRoutes,
  weatherAt,
  fmtClock,
  fmtTemp,
  fmtMiles,
  fmtDuration,
};

export function prepare(raw, index, trip) {
  const coords = raw.geometry.coordinates.map(([x, y]) => [y, x]);
  const distances = raw.legs?.flatMap((l) => l.annotation.distance);
  const durations = raw.legs?.flatMap((l) => l.annotation.duration);
  const cumulative = (values) => {
    const sums = [0];
    for (const value of values) sums.push(sums.at(-1) + value);
    return sums;
  };
  const lengths = distances ? cumulative(distances) : cumulativeMiles(coords);
  const times = durations ? cumulative(durations) : lengths;
  const distanceMi = raw.distance / METERS_PER_MILE;
  const route = {
    index,
    coords,
    distanceMi,
    durationH: raw.duration / 3600,
    name: ROUTE_NAMES[index],
    color: ROUTE_COLORS[index],
    cum: lengths.map((d) => (d / lengths.at(-1)) * distanceMi),
    timeline: times.map((t) => [(t / times.at(-1)) * raw.duration, 0]),
  };
  route.checkpoints = buildCheckpoints(route, trip.interval, trip.departure);
  return route;
}

function exampleSeries(cp, departure) {
  const hours = Array.from({ length: 51 }, (_, i) => i);
  const wind = hours.map((i) =>
    Math.round(
      14 +
        7 * Math.sin(i / 4 + cp.lng) +
        37 *
          Math.exp(
            -((cp.lng + 97 - i * 0.22) ** 2 / 9 + (cp.lat - 39.3) ** 2 / 2),
          ),
    ),
  );
  return {
    times: hours.map((i) => +departure + i * 3600000),
    wind,
    rain: wind.map((w) => (w > 32 ? 0.18 : 0)),
    snow: hours.map(() => 0),
    temp: hours.map((i) => 52 + 8 * Math.sin(i / 4)),
    code: wind.map((w) => (w > 32 ? 61 : 2)),
  };
}

export async function compare(trip, sample) {
  let data = sample;
  if (!sample) {
    const body = await requestJSON(
      "/api/routes?" +
        new URLSearchParams({
          origin: trip.origin,
          destination: trip.destination,
        }),
      "Route comparison",
    );
    data = body.routes;
    if (!Array.isArray(data) || !data.length)
      throw Error("No routes available. Try different locations.");
  }
  const routes = data.map((r, i) => prepare(r, i, trip));
  const points = routes.flatMap((r) => r.checkpoints);
  const series = sample
    ? new Map(points.map((p) => [p.key, exampleSeries(p, trip.departure)]))
    : await fetchWeather(points, trip.departure);
  routes.forEach((r) => summarizeRoute(r, trip.departure, trip.load, series));
  return {
    routes,
    series,
    trip,
    best: rankRoutes(routes)[0],
    sample: !!sample,
  };
}
