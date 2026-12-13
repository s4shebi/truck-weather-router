// Explicit smoke run only. LIVE=1 contacts the public routing and forecast providers.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.BASE_URL || "http://127.0.0.1:8033";
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    timezoneId: "America/Chicago",
  });
  if (process.env.LOCAL_PROXY === "1" && new URL(base).hostname === "127.0.0.1")
    await page.route(base + "/**", (r) =>
      r.continue({
        headers: { ...r.request().headers(), "x-forwarded-proto": "https" },
      }),
    );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (u.origin === base) console.log(u.pathname, r.status());
  });
  await page.goto(base);
  await page.locator(".route").first().waitFor();
  assert.equal(await page.locator(".route").count(), 3);
  assert.match(await page.locator(".mode").innerText(), /Simulated/);
  await page.waitForFunction(
    () => document.querySelectorAll(".leaflet-tile-loaded").length > 3,
  );
  await page.waitForTimeout(800);
  if (process.env.SCREENSHOTS)
    await page.screenshot({ path: "docs/overview.png" });
  await page.locator(".all-points").click();
  assert.equal(
    await page.locator(".all-points").getAttribute("aria-pressed"),
    "true",
  );
  await page.locator(".route").last().click();
  await page.locator("summary").click();
  assert.match(await page.locator("details").innerText(), /checkpoints/);
  const slider = page.locator("[type=range]");
  const heat = page.locator(".leaflet-heat-pane canvas");
  const first = await heat.screenshot();
  await page.locator(".play").click();
  await page.waitForFunction(
    () => Number(document.querySelector("input[type=range]").value) > 0,
  );
  await slider.fill("48");
  await page.waitForTimeout(350);
  assert.match(await page.locator(".timestamp").innerText(), /48h/);
  assert(!first.equals(await heat.screenshot()));
  await page.locator("[type=checkbox]").click();
  assert.equal(await slider.count(), 0);
  await page.locator("[type=checkbox]").click();
  for (const width of [360, 390, 810, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(450);
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width);
    if (width === 390 && process.env.SCREENSHOTS)
      await page.screenshot({ path: "docs/mobile.png" });
  }
  await page.reload();
  await page.locator(".primary").click();
  await page.route(
    "**/api/routes?*",
    (r) =>
      r.fulfill({ json: { error: "No driving route found." }, status: 400 }),
    { times: 1 },
  );
  await page.locator(".primary").click();
  await page.getByText("No driving route found.").waitFor();
  // Supply one short alternative to verify the availability warning without API calls.
  const shortRoute = {
    geometry: {
      coordinates: [
        [-87.63, 41.88],
        [-87.62, 41.89],
      ],
    },
    distance: 1500,
    duration: 300,
  };
  await page.route(
    "**/api/routes?*",
    (r) => r.fulfill({ json: { routes: [shortRoute] } }),
    { times: 1 },
  );
  await page.route(
    "**/api/weather?*",
    (r) => {
      const time = Array.from(
        { length: 60 },
        (_, i) =>
          new Date(Date.now() + i * 3600000).toISOString().slice(0, 13) + ":00",
      );
      const zeros = time.map(() => 0);
      const hourly = {
        time,
        rain: zeros,
        showers: zeros,
        snowfall: zeros,
        wind_speed_10m: zeros,
      };
      return r.fulfill({ json: [{ hourly }, { hourly }] });
    },
    { times: 1 },
  );
  await page.locator(".primary").click();
  await page.getByText(/Only 1 distinct route was available/).waitFor();
  assert.equal(await page.locator(".all-points").count(), 0);
  await page.locator(".primary").click();
  if (process.env.LIVE === "1") {
    for (const interval of [50, 25, 10]) {
      if (interval !== 50) await page.locator(".primary").click();
      await page
        .locator(".choices label")
        .filter({ hasText: interval + " miles" })
        .click();
      await page.locator(".primary").click();
      await page
        .locator(".route,form [role=alert]")
        .first()
        .waitFor({ timeout: 120000 });
      if (await page.locator("form [role=alert]").count())
        throw Error(await page.locator("form [role=alert]").innerText());
      assert.match(await page.locator(".mode").innerText(), /Live/);
      assert.equal(await page.locator(".route").count(), 3);
      assert.match(await page.locator(".route").first().innerText(), /ETA/);
      assert(await page.locator("small,[role=alert]").count());
      await page.locator("summary").click();
      console.log(
        interval,
        await page.locator(".route[aria-pressed=true]").innerText(),
        await page.locator("details").innerText(),
      );
      await slider.fill("48");
      assert.match(await page.locator(".timestamp").innerText(), /48h/);
    }
  }
  assert.deepEqual(errors, []);
  console.log("Browser smoke passed");
} finally {
  await browser.close();
}
