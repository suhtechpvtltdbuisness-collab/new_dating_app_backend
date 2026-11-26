import { AuthError } from "../errors/AuthError";
import type { LocationCategory, SearchParams } from "../services/locations/location.types";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;
const LANGUAGES = ["en", "de", "fr"];
const CATEGORIES: LocationCategory[] = [
  "city", "town", "village", "hamlet", "district", "municipality", "locality", "administrative",
];

type Query = Record<string, unknown>;

function single(query: Query, name: string): string | undefined {
  const value = query[name];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new AuthError(`${name} must be given once`, 400);
  return value.trim();
}

function coordinate(value: string | undefined, name: string, max: number): number {
  if (!value) throw new AuthError(`${name} is required`, 400);
  if (!/^-?\d+(\.\d+)?$/.test(value)) throw new AuthError(`${name} must be a number`, 400);
  const number = Number(value);
  if (Math.abs(number) > max) {
    throw new AuthError(`${name} must be between -${max} and ${max}`, 400);
  }
  return number;
}

export function validateLang(query: Query): string {
  const lang = (single(query, "lang") || "en").toLowerCase();
  if (!LANGUAGES.includes(lang)) {
    throw new AuthError(`lang must be one of: ${LANGUAGES.join(", ")}`, 400);
  }
  return lang;
}

export function validateSearchQuery(query: Query): SearchParams {
  const q = (single(query, "q") ?? "").replace(/\s+/g, " ");
  if (!q) throw new AuthError("q is required", 400);
  if (q.length < 2 || q.length > 100) {
    throw new AuthError("q must be 2-100 characters", 400);
  }

  const rawLimit = single(query, "limit");
  const limit = rawLimit === undefined ? DEFAULT_LIMIT : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new AuthError(`limit must be a whole number from 1 to ${MAX_LIMIT}`, 400);
  }

  const countryCode = single(query, "country")?.toUpperCase() || undefined;
  if (countryCode && !/^[A-Z]{2}$/.test(countryCode)) {
    throw new AuthError("country must be a 2-letter ISO code, e.g. IN", 400);
  }

  const state = single(query, "state") || undefined;
  if (state && state.length > 100) throw new AuthError("state is too long", 400);

  const category = (single(query, "category")?.toLowerCase() || undefined) as
    | LocationCategory
    | undefined;
  if (category && !CATEGORIES.includes(category)) {
    throw new AuthError(`category must be one of: ${CATEGORIES.join(", ")}`, 400);
  }

  const lat = single(query, "lat");
  const lon = single(query, "lon");
  const bias =
    lat === undefined && lon === undefined
      ? undefined
      : { latitude: coordinate(lat, "lat", 90), longitude: coordinate(lon, "lon", 180) };

  return { q, limit, lang: validateLang(query), countryCode, state, category, bias };
}

export function validateReverseQuery(query: Query) {
  return {
    latitude: coordinate(single(query, "lat"), "lat", 90),
    longitude: coordinate(single(query, "lon"), "lon", 180),
    lang: validateLang(query),
  };
}

export function validateLocationId(value: string): string {
  if (!/^[NWR][1-9]\d{0,14}$/.test(value)) {
    throw new AuthError("Invalid locationId. Use an id returned by search, e.g. N315734346", 400);
  }
  return value;
}
