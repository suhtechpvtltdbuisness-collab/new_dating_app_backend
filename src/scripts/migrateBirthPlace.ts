/**
 * Adds city / state / country / formattedAddress to birthPlace records saved in the
 * old { name, latitude, longitude, timezone } shape.
 *
 *   npm run migrate:birthplace                    # dry run: shows what would change
 *   npm run migrate:birthplace -- --apply         # write
 *   npm run migrate:birthplace -- --apply --geocode
 *       # take city/state/country from OpenStreetMap using the stored coordinates
 *
 * Nothing is deleted: the old `name`, coordinates and timezone are left untouched.
 * Safe to run more than once. The API already maps old records on read, so this is
 * not required for the app to work.
 *
 * --geocode makes one Nominatim request per record (paced to its 1/second limit);
 * its usage policy does not allow large bulk jobs.
 */
import mongoose from "mongoose";
import { connectDatabase } from "../config/db";
import { env } from "../config/env";
import { UserModel } from "../models/User";
import { presentBirthPlace } from "../services/locations/birthPlace";
import { reverseBirthplace } from "../services/locations/location.service";

async function main() {
  const apply = process.argv.includes("--apply");
  const geocode = process.argv.includes("--geocode");

  await connectDatabase(env.mongoUri);

  const cursor = UserModel.find({
    "birthPlace.name": { $exists: true, $ne: null },
    "birthPlace.formattedAddress": { $exists: false },
  })
    .select("birthPlace")
    .lean()
    .cursor();

  const summary = { apply, geocode, found: 0, written: 0, geocoded: 0, incomplete: 0, skipped: 0 };

  for await (const user of cursor as AsyncIterable<any>) {
    summary.found++;
    const next = presentBirthPlace(user.birthPlace);
    if (!next) {
      summary.skipped++;
      continue;
    }

    if (geocode) {
      try {
        const found = await reverseBirthplace(next.latitude, next.longitude, "en");
        if (found.birthPlace) {
          next.city = found.birthPlace.city;
          next.state = found.birthPlace.state;
          next.country = found.birthPlace.country;
          summary.geocoded++;
        }
      } catch (error) {
        console.warn(`Geocoding failed for user ${user._id}: ${(error as Error).message}`);
      }
    }

    if (!next.city || !next.country) summary.incomplete++;

    if (apply) {
      await UserModel.updateOne(
        { _id: user._id },
        {
          $set: {
            "birthPlace.city": next.city,
            "birthPlace.state": next.state,
            "birthPlace.country": next.country,
            "birthPlace.formattedAddress": next.formattedAddress,
          },
        },
      );
      summary.written++;
    }
  }

  console.log(JSON.stringify(summary, null, 2));
  if (!apply) console.log("Dry run: nothing was written. Add --apply to migrate.");
}

main()
  .catch((error) => {
    console.error("Migration failed", error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
