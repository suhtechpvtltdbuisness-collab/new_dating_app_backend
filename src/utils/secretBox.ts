import crypto from "crypto";
import { env } from "../config/env";

/** AES-256-GCM for third-party secrets kept in the database. */
function key(): Buffer {
  // Changing this env value means the secrets have to be entered again.
  const source = process.env.SETTINGS_ENCRYPTION_KEY || env.accessSecret;
  return crypto.createHash("sha256").update(`${source}:settings`).digest();
}

export function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

/** Empty string when nothing is stored or it can't be read with the current key. */
export function open(sealed: string): string {
  if (!sealed) return "";
  try {
    const raw = Buffer.from(sealed, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}
