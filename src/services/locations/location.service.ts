import { AuthError } from "../../errors/AuthError";
import {
  nominatimLookup,
  nominatimReverse,
  photonSearch,
  type NominatimPlace,
  type PhotonFeature,
} from "./location.provider";
import type {
  Birthplace,
  BirthplaceDetails,
  LocationCategory,
  ReverseResult,
  SearchParams,
} from "./location.types";
import { formatAddress } from "./birthPlace";
import { timezoneFor } from "./timezone";

const ATTRIBUTION = "© OpenStreetMap contributors (ODbL)";
const OSM_TYPES = { N: "node", W: "way", R: "relation" } as const;
const SETTLEMENTS = new Set(["city", "town", "village", "hamlet", "municipality"]);

/** Maps OSM tags to our category; null = not a birthplace (street, shop, state, country…). */
/** Builds the birthPlace object purely from what the provider returned. */
function withBirthPlace(place: Omit<Birthplace, "birthPlace">): Birthplace {
  // Districts and administrative areas have no city of their own: their name stands in.
  const parts = { city: place.city ?? place.name, state: place.state, country: place.country };
  return {
    ...place,
    birthPlace: place.country
      ? {
          ...parts,
          formattedAddress: formatAddress(parts),
          latitude: place.latitude,
          longitude: place.longitude,
          timezone: place.timezone,
        }
      : null,
  };
}

export function categoryOf(
  key: string | undefined,
  value: string | undefined,
  rank: string | undefined,
  adminLevel?: string,
): LocationCategory | null {
  if (rank === "state" || rank === "country") return null;
  if (key === "place" && value) {
    if (SETTLEMENTS.has(value)) return value as LocationCategory;
    if (value === "district" || value === "county") return "district";
    if (value === "locality" || value === "suburb") return "locality";
    return null;
  }
  if (key === "boundary" && value === "administrative") {
    const level = Number(adminLevel);
    if (level && level <= 4) return null; // countries and states
    if (rank === "county" || level === 5 || level === 6) return "district";
    return "administrative";
  }
  return null;
}

function fromPhoton(feature: PhotonFeature): Birthplace | null {
  const p = feature.properties;
  const [longitude, latitude] = feature.geometry?.coordinates ?? [];
  if (!p?.name || !p.osm_id || !p.osm_type || !(p.osm_type in OSM_TYPES)) return null;
  if (typeof latitude !== "number" || typeof longitude !== "number") return null;
  const category = categoryOf(p.osm_key, p.osm_value, p.type, p.extra?.admin_level);
  if (!category) return null;

  return withBirthPlace({
    id: `${p.osm_type}${p.osm_id}`,
    name: p.name,
    city: SETTLEMENTS.has(category) ? p.name : (p.city ?? null),
    district: category === "district" ? p.name : (p.county ?? p.district ?? null),
    state: p.state ?? null,
    country: p.country ?? null,
    countryCode: p.countrycode?.toUpperCase() ?? null,
    latitude,
    longitude,
    category,
    timezone: timezoneFor(latitude, longitude),
    source: "openstreetmap",
  });
}

export async function searchBirthplaces(params: SearchParams): Promise<Birthplace[]> {
  const query: Array<[string, string]> = [
    ["q", params.q],
    // Ask for extra results: some are filtered out below.
    ["limit", String(Math.min(50, params.limit * (params.state || params.category ? 5 : 2)))],
    ["lang", params.lang],
    ["osm_tag", "place"],
    ["osm_tag", "boundary:administrative"],
  ];
  if (params.countryCode) query.push(["countrycode", params.countryCode]);
  if (params.bias) {
    query.push(["lat", String(params.bias.latitude)], ["lon", String(params.bias.longitude)]);
  }

  const state = params.state?.toLowerCase();
  const seen = new Set<string>();
  const results: Birthplace[] = [];
  for (const feature of await photonSearch(query)) {
    const place = fromPhoton(feature);
    if (!place || seen.has(place.id)) continue;
    if (params.countryCode && place.countryCode !== params.countryCode) continue;
    if (state && place.state?.toLowerCase() !== state) continue;
    if (params.category && place.category !== params.category) continue;
    seen.add(place.id);
    results.push(place);
    if (results.length === params.limit) break;
  }
  return results;
}

function settlementName(address: Record<string, string>): string | null {
  return address.village ?? address.town ?? address.city ?? address.municipality ?? null;
}

function fromNominatim(
  place: NominatimPlace,
  category: LocationCategory,
  name: string,
): Birthplace {
  const latitude = Number(place.lat);
  const longitude = Number(place.lon);
  const address = place.address ?? {};
  return withBirthPlace({
    id: `${String(place.osm_type)[0].toUpperCase()}${place.osm_id}`,
    name,
    city: settlementName(address),
    district: address.state_district ?? address.county ?? null,
    state: address.state ?? null,
    country: address.country ?? null,
    countryCode: address.country_code?.toUpperCase() ?? null,
    latitude,
    longitude,
    category,
    timezone: timezoneFor(latitude, longitude),
    source: "openstreetmap",
  });
}

export async function getBirthplace(id: string, lang: string): Promise<BirthplaceDetails> {
  const found = await nominatimLookup(id, lang);
  if (!found?.osm_type || !found.osm_id || !found.name) {
    throw new AuthError("Location not found", 404);
  }

  const adminLevel = found.extratags?.admin_level;
  // Nominatim calls the OSM key "category" and the value "type".
  const category = categoryOf(found.category, found.type, found.addresstype, adminLevel);
  if (!category) throw new AuthError("Location not found", 404);

  const population = Number(found.extratags?.population);
  const box = found.boundingbox?.map(Number);
  return {
    ...fromNominatim(found, category, found.name),
    displayName: found.display_name ?? found.name,
    county: found.address?.county ?? null,
    postcode: found.address?.postcode ?? null,
    population: Number.isFinite(population) && population > 0 ? population : null,
    boundingBox: box?.length === 4 ? (box as [number, number, number, number]) : null,
    osm: {
      type: found.osm_type,
      id: found.osm_id,
      url: `https://www.openstreetmap.org/${found.osm_type}/${found.osm_id}`,
      key: found.category ?? null,
      value: found.type ?? null,
    },
    attribution: ATTRIBUTION,
  };
}

export async function reverseBirthplace(
  latitude: number,
  longitude: number,
  lang: string,
): Promise<ReverseResult> {
  const found = await nominatimReverse(latitude, longitude, lang);
  const address = found?.address ?? {};
  const name = settlementName(address) ?? address.state_district ?? address.county;
  if (!found?.osm_type || !found.osm_id || !name) {
    throw new AuthError("No city, town or village found at these coordinates", 404);
  }

  const category: LocationCategory = address.village
    ? "village"
    : address.town
      ? "town"
      : address.city
        ? "city"
        : address.municipality
          ? "municipality"
          : "district";

  const place = fromNominatim(found, category, name);
  const timezone = timezoneFor(latitude, longitude);
  return {
    ...place,
    timezone,
    birthPlace: place.birthPlace && { ...place.birthPlace, timezone },
    displayName: found.display_name ?? name,
    requested: { latitude, longitude },
  };
}
