import test from "node:test";
import assert from "node:assert/strict";
import { riskFor, prepare, rankRoutes, weatherAt, compare } from "./app.js";
import { readFileSync } from "node:fs";

test("wind, rain and snowfall boundaries including upper inclusive limits", () => {
  for (const [field, values] of Object.entries({
    wind: [24.9, 25, 35, 45, 55],
    rain: [0.09, 0.1, 0.25, 0.5, 1.01],
    snow: [0.49, 0.5, 1, 2, 3.01],
  })) {
    values.forEach((value, i) =>
      assert.equal(riskFor({ [field]: value }, 0), i),
    );
  }
  assert.equal(riskFor({ rain: 1, snow: 3 }, 0), 3);
});
test("strict load limits never reduce precipitation risk", () => {
  for (const [wind, load, level] of [
    [35, 40000, 2],
    [44.9, 40001, 3],
    [45, 30000, 3],
    [45, 30001, 4],
    [55, 0, 4],
  ])
    assert.equal(riskFor({ wind }, load), level);
  assert.equal(riskFor({ wind: 40, rain: 2 }, 50000), 4);
});
test("no travel is ineligible, then severe, high, average and time", () => {
  const first = { severeMiles: 1, highMiles: 2, avgRisk: 1, durationH: 3 };
  const others = [
    { severeMiles: 2, highMiles: 0 },
    { highMiles: 3, avgRisk: 0 },
    { avgRisk: 1.001, durationH: 1 },
    { durationH: 4 },
  ].map((r) => ({ ...first, ...r }));
  const blocked = { noTravel: true, severeMiles: 0 };
  assert.deepEqual(rankRoutes([blocked, ...others, first]), [
    first,
    ...others.reverse(),
  ]);
  assert.deepEqual(rankRoutes([blocked]), []);
});
test("missing and out-of-window observations are unavailable", () => {
  const s = { times: [1, 2], wind: [0, null], rain: [0, 0], snow: [0, 0] };
  assert.equal(weatherAt(s, 1).wind, 0);
  for (const t of [0, 2, 3]) assert.equal(weatherAt(s, t), null);
});
test("segment ETAs, exact intervals and final partial segment", () => {
  const raw = {
    geometry: {
      coordinates: [
        [0, 0],
        [1, 0],
        [2, 0],
      ],
    },
    distance: 55 * 1609.344,
    duration: 600,
    legs: [{ annotation: { distance: [25, 30], duration: [500, 100] } }],
  };
  const r = prepare(raw, 0, { departure: new Date(0), interval: 25 });
  assert.deepEqual(
    r.checkpoints.map((p) => p.distMi),
    [0, 25, 50, 55],
  );
  assert.equal(r.checkpoints[1].etaMs, 500000);
  assert.equal(r.checkpoints.at(-1).etaMs, 600000);
});
test("example includes full forecast for all intervals", async () => {
  const sample = JSON.parse(readFileSync("example.json"));
  for (const interval of [10, 25, 50]) {
    const result = await compare(
      { interval, load: 36000, departure: new Date(0) },
      sample,
    );
    assert.equal(result.routes.length, 3);
    for (const series of result.series.values())
      assert.ok(weatherAt(series, 48 * 3600000));
  }
});

test("HTML fallback is retried and never exposed as a JSON parsing error", async (t) => {
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("<!doctype html>", {
        headers: { "Content-Type": "text/html" },
      }),
  );
  await assert.rejects(
    compare({ origin: "Chicago", destination: "Denver" }),
    /Route comparison unavailable/,
  );
  assert.equal(mock.mock.callCount(), 2);
});

test("an empty routing response gives an actionable error", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ routes: [] }));
  await assert.rejects(
    compare({ origin: "A", destination: "B" }),
    /No routes available/,
  );
});
test("unavailable checkpoint weather prevents recommendation", async (t) => {
  const sample = JSON.parse(readFileSync("example.json"));
  t.mock.method(globalThis, "fetch", async (url) =>
    Response.json(
      url.startsWith("/api/routes")
        ? { routes: [sample[0]] }
        : [{ hourly: {} }],
    ),
  );
  await assert.rejects(
    compare({
      origin: "A",
      destination: "B",
      interval: 50,
      load: 30000,
      departure: new Date(),
    }),
    /Incomplete forecast/,
  );
});
