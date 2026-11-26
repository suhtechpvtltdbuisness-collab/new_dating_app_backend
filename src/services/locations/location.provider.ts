/**
 * The only file that talks to the outside world: Photon (search) and Nominatim
 * (lookup by id, reverse geocoding). Both base URLs are configurable so either can
 * be self-hosted. Handles timeouts, caching, outbound pacing and provider errors.
 */
import { env } from "../../config/env";
import { AuthError } from "../../errors/AuthError";

const CACHE_MAX_ENTRIES = 1000;
/** Longest a request waits for an outbound slot before we answer "busy". */
const MAX_QUEUE_WAIT_MS = 5000;
const DEFAULT_COOLDOWN_SECONDS = 30;

type Provider = "photon" | "nominatim";

const cache = new Map<string, { expires: number; value: unknown }>();
const inFlight = new Map<string, Promise<unknown>>();
const nextSlot: Record<Provider, number> = { photon: 0, nominatim: 0 };
const cooldownUntil: Record<Provider, number> = { photon: 0, nominatim: 0 };

export function resetProviderState(): void {
  cache.clear();
  inFlight.clear();
  nextSlot.photon = nextSlot.nominatim = 0;
  cooldownUntil.photon = cooldownUntil.nominatim = 0;
}

function busy(): AuthError {
  return new AuthError("Location service is busy. Please try again shortly", 503);
}

async function waitForSlot(provider: Provider): Promise<void> {
  const now = Date.now();
  if (cooldownUntil[provider] > now) throw busy();

  const interval =
    provider === "photon" ? env.location.photonMinIntervalMs : env.location.nominatimMinIntervalMs;
  const slot = Math.max(now, nextSlot[provider]);
  if (slot - now > MAX_QUEUE_WAIT_MS) throw busy();
  nextSlot[provider] = slot + interval;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

async function request(provider: Provider, url: URL): Promise<unknown> {
  await waitForSlot(provider);

  let response: Response;
  let body: unknown;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": env.location.userAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(env.location.timeoutMs),
    });
    body = response.ok ? await response.json() : null;
  } catch (error) {
    const name = (error as Error).name;
    // The URL is not logged: it contains the user's search text or coordinates.
    console.warn(`[locations] ${provider} request failed: ${name}`);
    if (name === "TimeoutError" || name === "AbortError") {
      throw new AuthError("Location service timed out. Please try again", 504);
    }
    throw new AuthError("Location service is unavailable", 502);
  }

  if (response.status === 429) {
    const retryAfter = Number(response.headers.get("retry-after")) || DEFAULT_COOLDOWN_SECONDS;
    cooldownUntil[provider] = Date.now() + retryAfter * 1000;
    console.warn(`[locations] ${provider} rate limited us for ${retryAfter}s`);
    throw busy();
  }
  if (!response.ok) {
    console.warn(`[locations] ${provider} answered HTTP ${response.status}`);
    throw new AuthError("Location service is unavailable", 502);
  }
  return body;
}

/** Cached GET; identical concurrent calls share one outbound request. */
async function cachedGet<T>(
  provider: Provider,
  path: string,
  params: Array<[string, string]>,
): Promise<T> {
  const base = provider === "photon" ? env.location.photonUrl : env.location.nominatimUrl;
  const url = new URL(`${base}${path}`);
  for (const [key, value] of params) url.searchParams.append(key, value);
  const key = url.toString();

  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;

  let pending = inFlight.get(key);
  if (!pending) {
    pending = request(provider, url)
      .then((value) => {
        if (cache.size >= CACHE_MAX_ENTRIES) {
          cache.delete(cache.keys().next().value as string);
        }
        cache.set(key, { expires: Date.now() + env.location.cacheTtlSeconds * 1000, value });
        return value;
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return (await pending) as T;
}

export interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    type?: string;
    name?: string;
    city?: string;
    county?: string;
    district?: string;
    state?: string;
    country?: string;
    countrycode?: string;
    extra?: { admin_level?: string };
  };
}

export interface NominatimPlace {
  osm_type?: "node" | "way" | "relation";
  osm_id?: number;
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  addresstype?: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string> | null;
  boundingbox?: string[];
  error?: string;
}

export async function photonSearch(
  params: Array<[string, string]>,
): Promise<PhotonFeature[]> {
  const body = await cachedGet<{ features?: PhotonFeature[] }>("photon", "/api/", params);
  if (!Array.isArray(body?.features)) {
    throw new AuthError("Location service returned an unexpected response", 502);
  }
  return body.features;
}

export async function nominatimLookup(osmId: string, lang: string): Promise<NominatimPlace | null> {
  const body = await cachedGet<NominatimPlace[]>("nominatim", "/lookup", [
    ["osm_ids", osmId],
    ["format", "jsonv2"],
    ["addressdetails", "1"],
    ["extratags", "1"],
    ["accept-language", lang],
  ]);
  if (!Array.isArray(body)) {
    throw new AuthError("Location service returned an unexpected response", 502);
  }
  return body[0] ?? null;
}

export async function nominatimReverse(
  latitude: number,
  longitude: number,
  lang: string,
): Promise<NominatimPlace | null> {
  const body = await cachedGet<NominatimPlace>("nominatim", "/reverse", [
    // ~1 m precision is plenty and makes the cache useful.
    ["lat", latitude.toFixed(5)],
    ["lon", longitude.toFixed(5)],
    ["format", "jsonv2"],
    ["addressdetails", "1"],
    ["zoom", "13"], // village / suburb level
    ["accept-language", lang],
  ]);
  return !body || body.error ? null : body;
}
