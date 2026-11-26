import type { BirthPlace } from "./birthPlace";

export type LocationCategory =
  | "city"
  | "town"
  | "village"
  | "hamlet"
  | "district"
  | "municipality"
  | "locality"
  | "administrative";

export interface Birthplace {
  /** OSM type letter + OSM id, e.g. `N315734346`. Pass it to the details endpoint. */
  id: string;
  name: string;
  city: string | null;
  district: string | null;
  state: string | null;
  country: string | null;
  countryCode: string | null;
  latitude: number;
  longitude: number;
  category: LocationCategory;
  /** IANA timezone, e.g. `Asia/Kolkata`. */
  timezone: string;
  source: "openstreetmap";
  /** Ready to send as `birthPlace` to registration or `PUT /profile`. Null if the provider gave no country. */
  birthPlace: BirthPlace | null;
}

export interface OsmReference {
  type: "node" | "way" | "relation";
  id: number;
  url: string;
  key: string | null;
  value: string | null;
}

export interface BirthplaceDetails extends Birthplace {
  displayName: string;
  county: string | null;
  postcode: string | null;
  population: number | null;
  /** [south, north, west, east] */
  boundingBox: [number, number, number, number] | null;
  osm: OsmReference;
  attribution: string;
}

export interface ReverseResult extends Birthplace {
  displayName: string;
  /** The coordinates that were asked about; `timezone` is computed from these. */
  requested: { latitude: number; longitude: number };
}

export interface SearchParams {
  q: string;
  limit: number;
  lang: string;
  countryCode?: string;
  state?: string;
  category?: LocationCategory;
  bias?: { latitude: number; longitude: number };
}
