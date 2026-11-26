/** birthPlace structure and legacy mapping. Run: npm run test:birthplace */
import assert from "assert";
import { presentBirthPlace, formatAddress, partsFromLegacyName } from "../services/locations/birthPlace";
import { validateBirthDetails } from "../validation/astro.validation";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok   ${name}`);
}

const coords = { latitude: 19.076, longitude: 72.8777, timezone: "Asia/Kolkata" };

test("legacy name with city, state, country", () => {
  assert.deepStrictEqual(partsFromLegacyName("Mumbai, Maharashtra, India"), { city: "Mumbai", state: "Maharashtra", country: "India" });
});
test("legacy name with city and country", () => {
  assert.deepStrictEqual(partsFromLegacyName("Mumbai, India"), { city: "Mumbai", state: null, country: "India" });
});
test("legacy name with city and state does not invent a country", () => {
  assert.deepStrictEqual(partsFromLegacyName("Jaipur, Rajasthan"), { city: "Jaipur", state: "Rajasthan", country: null });
});
test("legacy single word", () => {
  assert.deepStrictEqual(partsFromLegacyName("Mumbai"), { city: "Mumbai", state: null, country: null });
});
test("repeated parts are not duplicated", () => {
  assert.strictEqual(formatAddress({ city: "Delhi", state: "Delhi", country: "India" }), "Delhi, India");
});
test("old record is presented in the new shape, without name", () => {
  const out = presentBirthPlace({ name: "Mumbai, Maharashtra, India", ...coords });
  assert.deepStrictEqual(out, { city: "Mumbai", state: "Maharashtra", country: "India", formattedAddress: "Mumbai, Maharashtra, India", ...coords });
});
test("empty values present as null", () => {
  assert.strictEqual(presentBirthPlace(null), null);
  assert.strictEqual(presentBirthPlace(undefined), null);
});
test("formattedAddress is built when omitted", () => {
  const out = validateBirthDetails({ birthPlace: { city: "Pune", state: "Maharashtra", country: "India", ...coords } });
  assert.strictEqual((out.birthPlace as any).formattedAddress, "Pune, Maharashtra, India");
});
test("state is optional", () => {
  const out = validateBirthDetails({ birthPlace: { city: "Singapore", country: "Singapore", ...coords } });
  assert.strictEqual((out.birthPlace as any).state, null);
});
for (const [label, birthPlace, message] of [
  ["city required", { country: "India", ...coords }, /missing: city/],
  ["country required", { city: "Mumbai", ...coords }, /missing: country/],
  ["non-string city", { city: 5, country: "India", ...coords }, /must be a string/],
  ["latitude range", { city: "a", country: "b", ...coords, latitude: 91 }, /range/],
  ["latitude not a number", { city: "a", country: "b", ...coords, latitude: "x" }, /numbers/],
  ["offset instead of IANA zone", { city: "a", country: "b", ...coords, timezone: "+05:30" }, /IANA/],
  ["unknown zone", { city: "a", country: "b", ...coords, timezone: "Mars/Base" }, /IANA/],
] as const) {
  test(`rejects: ${label}`, () => {
    assert.throws(() => validateBirthDetails({ birthPlace }), message);
  });
}
console.log(`\n${passed} passed`);
