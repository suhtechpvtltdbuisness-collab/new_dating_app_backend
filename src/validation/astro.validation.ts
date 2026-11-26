import { AuthError } from "../errors/AuthError";
import { formatAddress, partsFromLegacyName } from "../services/locations/birthPlace";
import { displaySign, parseCalendarDate, sunSignFromDate } from "../services/astro/zodiac";

const MIN_AGE = 18;
const MIN_YEAR = 1900;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const BIRTH_PLACE_SHAPE =
  "{ city, state, country, formattedAddress, latitude, longitude, timezone }";

function isValidTimeZone(zone: string): boolean {
  // Intl also accepts raw offsets such as "+05:30"; birth charts need a named zone.
  if (/^[+-]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * B1 + B10: parses and checks a date of birth.
 * Returns UTC midnight of the birth calendar date.
 */
export function validateDob(value: unknown, now: Date = new Date()): Date {
  const dob = parseCalendarDate(value);
  if (!dob) {
    throw new AuthError("Invalid date of birth. Use YYYY-MM-DD", 400);
  }
  if (dob.getUTCFullYear() < MIN_YEAR) {
    throw new AuthError(`Date of birth must be after ${MIN_YEAR}`, 400);
  }
  if (dob.getTime() > now.getTime()) {
    throw new AuthError("Date of birth cannot be in the future", 400);
  }
  const eighteenth = new Date(
    Date.UTC(dob.getUTCFullYear() + MIN_AGE, dob.getUTCMonth(), dob.getUTCDate()),
  );
  if (eighteenth.getTime() > now.getTime()) {
    throw new AuthError(`You must be at least ${MIN_AGE} years old`, 400);
  }
  return dob;
}

/** Fields that should always be written together with a new DOB. */
export function dobDerivedFields(dob: Date): Record<string, unknown> {
  const sign = sunSignFromDate(dob);
  return {
    dob,
    "astro.sunSign": sign,
    // Keep the existing free-text starSign (used by discovery filters) consistent with DOB.
    starSign: displaySign(sign),
  };
}

/**
 * B2 + B3 + B10: validates optional birth time / birth place fields on a profile update.
 * Returns a Mongo update fragment (dotted paths), or {} when no birth fields were sent.
 *
 * Accepted payload:
 *   birthTime: "HH:mm" | null            (null clears it)
 *   birthTimeKnown: boolean              (false clears birthTime)
 *   birthPlace: { city, state?, country, formattedAddress?, latitude, longitude, timezone } | null
 *     (the old { name, latitude, longitude, timezone } is still accepted and converted)
 */
export function validateBirthDetails(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const updates: Record<string, unknown> = {};

  if (payload.birthTime !== undefined) {
    if (payload.birthTime === null || payload.birthTime === "") {
      updates.birthTime = null;
      updates.birthTimeKnown = false;
    } else {
      if (typeof payload.birthTime !== "string" || !TIME_REGEX.test(payload.birthTime.trim())) {
        throw new AuthError("birthTime must be in 24h HH:mm format, e.g. 14:30", 400);
      }
      updates.birthTime = payload.birthTime.trim();
      updates.birthTimeKnown = true;
    }
  }

  if (payload.birthTimeKnown !== undefined) {
    if (typeof payload.birthTimeKnown !== "boolean") {
      throw new AuthError("birthTimeKnown must be a boolean", 400);
    }
    if (payload.birthTimeKnown === false) {
      if (typeof updates.birthTime === "string") {
        throw new AuthError("birthTime was sent but birthTimeKnown is false", 400);
      }
      updates.birthTime = null;
      updates.birthTimeKnown = false;
    } else if (updates.birthTime === undefined) {
      throw new AuthError("birthTime is required when birthTimeKnown is true", 400);
    }
  }

  if (payload.birthPlace !== undefined) {
    if (payload.birthPlace === null) {
      updates.birthPlace = null;
    } else {
      if (typeof payload.birthPlace !== "object" || Array.isArray(payload.birthPlace)) {
        throw new AuthError(`birthPlace must be an object: ${BIRTH_PLACE_SHAPE}`, 400);
      }
      const place = payload.birthPlace as Record<string, unknown>;
      const blank = (key: string) =>
        place[key] === undefined || place[key] === null || String(place[key]).trim() === "";
      // Older app builds send a single `name` and none of the structured fields.
      const legacy = !blank("name") && ["city", "state", "country", "formattedAddress"].every(blank);

      const required = legacy
        ? ["latitude", "longitude", "timezone"]
        : ["city", "country", "latitude", "longitude", "timezone"];
      const missing = required.filter(blank);
      if (missing.length > 0) {
        throw new AuthError(`birthPlace is missing: ${missing.join(", ")}`, 400);
      }

      const field = (key: string): string | null => {
        if (blank(key)) return null;
        if (typeof place[key] !== "string") {
          throw new AuthError(`birthPlace.${key} must be a string`, 400);
        }
        const value = (place[key] as string).trim();
        const max = key === "formattedAddress" || key === "name" ? 300 : 120;
        if (value.length > max) {
          throw new AuthError(`birthPlace.${key} must be at most ${max} characters`, 400);
        }
        return value;
      };

      const legacyName = legacy ? (field("name") as string) : null;
      const parts = legacyName
        ? partsFromLegacyName(legacyName)
        : { city: field("city"), state: field("state"), country: field("country") };
      const formattedAddress = legacyName ?? field("formattedAddress") ?? formatAddress(parts);

      const latitude = Number(place.latitude);
      const longitude = Number(place.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        throw new AuthError("birthPlace latitude/longitude must be numbers", 400);
      }
      if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        throw new AuthError("birthPlace latitude/longitude out of range", 400);
      }

      const timezone = String(place.timezone).trim();
      if (!isValidTimeZone(timezone)) {
        throw new AuthError(
          "birthPlace.timezone must be an IANA timezone, e.g. Asia/Kolkata",
          400,
        );
      }

      updates.birthPlace = { ...parts, formattedAddress, latitude, longitude, timezone };
    }
  }

  return updates;
}
