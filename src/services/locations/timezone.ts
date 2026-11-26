// "all" keeps zones that only differ before 1970 separate, which matters for birth charts.
import { find } from "geo-tz/all";
import { AuthError } from "../../errors/AuthError";

/** IANA timezone for a coordinate (offline lookup, no offsets are hardcoded). */
export function timezoneFor(latitude: number, longitude: number): string {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    throw new AuthError("Invalid coordinates", 400);
  }
  // Real boundary polygons, so places near a border get the right country's zone.
  // Disputed areas can list more than one zone; the first is used.
  return find(latitude, longitude)[0];
}

/** Offset of `timeZone` from UTC, in minutes, at a given instant (historical rules included). */
export function offsetMinutesAt(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wallClock = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return Math.round((wallClock - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

export interface UtcConversion {
  utc: Date;
  offsetMinutes: number;
  /** The wall-clock time happened twice (clocks went back); the earlier instant is returned. */
  ambiguous: boolean;
  /** The wall-clock time never happened (clocks jumped forward). */
  nonexistent: boolean;
}

/**
 * Converts a birth date and local time at the birthplace to UTC, using the timezone
 * rules that applied on that date. For astrology calculations.
 */
export function localBirthTimeToUtc(
  date: string,
  time: string,
  timeZone: string,
): UtcConversion {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!d || !t) throw new AuthError("Use date YYYY-MM-DD and time HH:mm", 400);

  const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  const day = 24 * 60 * 60 * 1000;
  // Offsets in force around that date; at most two differ across a transition.
  const offsets = [
    ...new Set([-day, 0, day].map((shift) => offsetMinutesAt(new Date(wall + shift), timeZone))),
  ];
  const matches = offsets
    .map((offset) => ({ offset, instant: wall - offset * 60_000 }))
    .filter((c) => offsetMinutesAt(new Date(c.instant), timeZone) === c.offset)
    .sort((a, b) => a.instant - b.instant);

  const chosen = matches[0] ?? {
    offset: offsets[0],
    instant: wall - offsets[0] * 60_000,
  };
  return {
    utc: new Date(chosen.instant),
    offsetMinutes: chosen.offset,
    ambiguous: matches.length > 1,
    nonexistent: matches.length === 0,
  };
}
