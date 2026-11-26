/**
 * The `birthPlace` model, plus the mapping for records saved in the old
 * `{ name, latitude, longitude, timezone }` shape. Pure functions only.
 */
export interface BirthPlace {
  city: string | null;
  state: string | null;
  country: string | null;
  formattedAddress: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

type AddressParts = Pick<BirthPlace, "city" | "state" | "country">;

let countryNames: Set<string> | undefined;

/** English country names from the runtime's own locale data (no hand-written list). */
function isCountryName(value: string): boolean {
  if (!countryNames) {
    const display = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
    countryNames = new Set();
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (const a of letters) {
      for (const b of letters) {
        const name = display.of(a + b);
        if (name) countryNames.add(name.toLowerCase());
      }
    }
  }
  return countryNames.has(value.toLowerCase());
}

/** "Mumbai, Maharashtra, India" from its parts, skipping blanks and repeats ("Delhi, Delhi"). */
export function formatAddress(parts: AddressParts): string {
  const unique: string[] = [];
  for (const part of [parts.city, parts.state, parts.country]) {
    if (part && !unique.some((p) => p.toLowerCase() === part.toLowerCase())) unique.push(part);
  }
  return unique.join(", ");
}

/**
 * Best-effort split of an old free-text name. Anything it cannot tell apart stays
 * null; the original text is always kept as `formattedAddress`.
 */
export function partsFromLegacyName(name: string): AddressParts {
  const parts = name.split(",").map((p) => p.trim()).filter(Boolean);
  const city = parts.shift() ?? null;
  const last = parts[parts.length - 1];
  const country = last && isCountryName(last) ? (parts.pop() as string) : null;
  const state = parts.pop() ?? null;
  return { city, state, country };
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Any stored birthPlace (old or new shape) -> the structure the API returns. */
export function presentBirthPlace(stored: any): BirthPlace | null {
  if (!stored || typeof stored.latitude !== "number" || typeof stored.longitude !== "number") {
    return null;
  }
  const legacy = text(stored.name);
  let parts: AddressParts = {
    city: text(stored.city),
    state: text(stored.state),
    country: text(stored.country),
  };
  if (!parts.city && !parts.state && !parts.country && legacy) {
    parts = partsFromLegacyName(legacy);
  }
  return {
    ...parts,
    formattedAddress: text(stored.formattedAddress) ?? legacy ?? formatAddress(parts),
    latitude: stored.latitude,
    longitude: stored.longitude,
    timezone: stored.timezone,
  };
}
