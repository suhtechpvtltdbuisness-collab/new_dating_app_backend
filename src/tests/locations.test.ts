/**
 * Birthplace search tests. No database or internet needed: a local fake provider
 * stands in for Photon / Nominatim so timeouts, rate limits and bad responses can
 * be forced. Run: npm run test:locations
 */
import http from "http";
import type { AddressInfo } from "net";

let passed = 0;
let failed = 0;
function assert(condition: boolean, name: string, detail?: unknown) {
  if (condition) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name} ${detail === undefined ? "" : JSON.stringify(detail)}`);
  }
}

let mode: "ok" | "empty" | "timeout" | "ratelimit" | "error" = "ok";
let providerCalls = 0;

const provider = http.createServer((_req, res) => {
  providerCalls++;
  if (mode === "timeout") return; // never answer
  if (mode === "ratelimit") {
    res.writeHead(429, { "Retry-After": "20" }).end();
    return;
  }
  if (mode === "error") {
    res.writeHead(500).end();
    return;
  }
  const feature = (id: number, value: string, rank: string) => ({
    geometry: { coordinates: [75.8, 26.9] },
    properties: {
      osm_type: "N", osm_id: id, osm_key: "place", osm_value: value, type: rank,
      name: `Place ${id}`, state: "S", country: "India", countrycode: "IN",
    },
  });
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify({
      features:
        mode === "empty"
          ? []
          : [feature(1, "city", "city"), feature(2, "state", "state"), feature(3, "village", "city")],
    }),
  );
});

async function main() {
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  const providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  Object.assign(process.env, {
    PHOTON_BASE_URL: providerUrl,
    NOMINATIM_BASE_URL: providerUrl,
    LOCATION_TIMEOUT_MS: "400",
    PHOTON_MIN_INTERVAL_MS: "1",
    NOMINATIM_MIN_INTERVAL_MS: "1",
    LOCATION_RATE_LIMIT_PER_MINUTE: "1000",
    // Never touch a real database from tests.
    MONGO_URI: "mongodb://127.0.0.1:1/none",
  });

  // `require` so the modules load only after the environment above is set.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const app = require("../app").default;
  const { env } = require("../config/env");
  const { signAccessToken } = require("../utils/jwt");
  const { resetProviderState } = require("../services/locations/location.provider");
  const { localBirthTimeToUtc, timezoneFor } = require("../services/locations/timezone");

  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/locations`;
  const token = signAccessToken({ sub: "000000000000000000000001", phoneNumber: "+910000000000" });
  const get = async (path: string, auth = true) => {
    const response = await fetch(`${base}${path}`, {
      headers: auth ? { Authorization: `Bearer ${token}` } : {},
    });
    return { status: response.status, body: (await response.json()) as any, headers: response.headers };
  };

  console.log("auth and validation");
  let r = await get("/search?q=jaipur", false);
  assert(r.status === 401 && r.body.success === false, "401 without token", r.body);
  for (const [path, label] of [
    ["/search", "missing q"],
    ["/search?q=", "empty q"],
    ["/search?q=a", "q too short"],
    ["/search?q=a&q=b", "repeated q"],
    ["/search?q=jaipur&limit=500", "limit over maximum"],
    ["/search?q=jaipur&country=INDIA", "bad country"],
    ["/search?q=jaipur&category=planet", "bad category"],
    ["/reverse?lat=91&lon=0", "latitude out of range"],
    ["/reverse?lat=0&lon=181", "longitude out of range"],
    ["/reverse?lat=abc&lon=0", "latitude not a number"],
    ["/reverse?lat=26.9", "missing lon"],
    ["/details/abc", "bad location id"],
    ["/details/X123", "bad id prefix"],
  ]) {
    r = await get(path);
    assert(r.status === 400 && r.body.success === false && !!r.body.message, `400 ${label}`, r.body);
  }
  assert(providerCalls === 0, "invalid input never reaches the provider", providerCalls);

  console.log("results, filtering, caching");
  r = await get("/search?q=place");
  assert(r.status === 200 && r.body.data.length === 2, "states are filtered out", r.body);
  assert(r.body.data[0].timezone === "Asia/Kolkata", "timezone attached", r.body.data[0]);
  const before = providerCalls;
  await get("/search?q=place");
  assert(providerCalls === before, "repeat search served from cache");
  r = await get("/search?q=place&category=village");
  assert(r.body.data.length === 1 && r.body.data[0].category === "village", "category filter", r.body);

  console.log("provider failures");
  mode = "empty";
  r = await get("/search?q=nothinghere");
  assert(r.status === 200 && r.body.success && r.body.data.length === 0, "no results is an empty list", r.body);
  mode = "timeout";
  r = await get("/search?q=slow");
  assert(r.status === 504 && r.body.success === false, "provider timeout gives 504", r.body);
  mode = "error";
  r = await get("/search?q=broken");
  assert(r.status === 502, "provider 500 gives 502", r.body);
  mode = "ratelimit";
  r = await get("/search?q=limited");
  assert(r.status === 503, "provider 429 gives 503", r.body);
  const afterLimit = providerCalls;
  mode = "ok";
  r = await get("/search?q=another");
  assert(r.status === 503 && providerCalls === afterLimit, "cooldown: provider not called again", r.body);
  resetProviderState();

  console.log("our rate limit");
  env.location.rateLimitPerMinute = 1;
  r = await get("/search?q=place");
  assert(r.status === 429 && !!r.headers.get("retry-after"), "429 with Retry-After", r.body);

  console.log("timezones");
  assert(timezoneFor(28.6139, 77.209) === "Asia/Kolkata", "Delhi zone");
  assert(timezoneFor(40.7128, -74.006) === "America/New_York", "New York zone");
  assert(timezoneFor(35.6596, 75.5006) === "Asia/Karachi", "near-border village uses the right zone");
  let threw = false;
  try { timezoneFor(100, 0); } catch { threw = true; }
  assert(threw, "invalid coordinates rejected");
  let t = localBirthTimeToUtc("1998-04-05", "09:30", "Asia/Kolkata");
  assert(t.offsetMinutes === 330 && t.utc.toISOString() === "1998-04-05T04:00:00.000Z", "IST 1998", t);
  t = localBirthTimeToUtc("1943-06-15", "12:00", "Asia/Kolkata");
  assert(t.offsetMinutes === 390, "India wartime +06:30 in 1943", t);
  t = localBirthTimeToUtc("2021-11-07", "01:30", "America/New_York");
  assert(t.ambiguous && t.offsetMinutes === -240, "repeated hour flagged", t);
  t = localBirthTimeToUtc("2021-03-14", "02:30", "America/New_York");
  assert(t.nonexistent, "skipped hour flagged", t);

  console.log(`\n${passed} passed, ${failed} failed`);
  server.close();
  provider.closeAllConnections();
  provider.close();
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
