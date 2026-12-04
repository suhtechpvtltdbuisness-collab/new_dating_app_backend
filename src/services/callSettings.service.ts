import { AuthError } from "../errors/AuthError";
import { CallSettingsModel } from "../models/CallSettings";
import { open, seal } from "../utils/secretBox";
import { logAdminActivity } from "./adminAuth.service";

export interface CallSettings {
  enabled: boolean;
  voiceEnabled: boolean;
  videoEnabled: boolean;
  appId: number;
  serverSecret: string;
}

async function load() {
  return CallSettingsModel.findOne({ key: "default" }).lean();
}

/** For server use only: includes the decrypted server secret. */
export async function getCallSettings(): Promise<CallSettings> {
  const doc = await load();
  const serverSecret = open(doc?.serverSecretEnc ?? "");
  const appId = doc?.appId ?? 0;
  const configured = Boolean(appId && serverSecret);
  const enabled = Boolean(doc?.enabled && configured);
  return {
    enabled,
    voiceEnabled: enabled && doc?.voiceEnabled !== false,
    videoEnabled: enabled && doc?.videoEnabled !== false,
    appId,
    serverSecret,
  };
}

function hint(sealed: string | undefined): string {
  const value = open(sealed ?? "");
  return value ? `••••${value.slice(-4)}` : "";
}

/** What the admin panel sees: secrets only as their last four characters. */
export async function getAdminCallSettings() {
  const doc = await load();
  return {
    enabled: Boolean(doc?.enabled),
    voiceEnabled: doc?.voiceEnabled !== false,
    videoEnabled: doc?.videoEnabled !== false,
    appId: doc?.appId ? String(doc.appId) : "",
    serverSecretHint: hint(doc?.serverSecretEnc),
    appSignHint: hint(doc?.appSignEnc),
    callbackSecretHint: hint(doc?.callbackSecretEnc),
    updatedAt: doc?.updatedAt ?? null,
  };
}

const SECRET_FIELDS = [
  ["serverSecret", "serverSecretEnc", /^[0-9a-fA-F]{32}$/, "ServerSecret must be 32 characters (0-9, a-f)"],
  ["appSign", "appSignEnc", /^[0-9a-fA-F]{64}$/, "AppSign must be 64 characters (0-9, a-f)"],
  ["callbackSecret", "callbackSecretEnc", /^[0-9a-fA-F]{32}$/, "CallbackSecret must be 32 characters (0-9, a-f)"],
] as const;

/** A blank secret field keeps the stored value. */
export async function updateCallSettings(
  adminUsername: string,
  body: Record<string, unknown>,
) {
  const current = await load();
  const set: Record<string, unknown> = {};

  for (const field of ["enabled", "voiceEnabled", "videoEnabled"] as const) {
    if (typeof body[field] === "boolean") set[field] = body[field];
  }

  if (body.appId !== undefined) {
    const text = String(body.appId).trim();
    if (text && !/^\d{1,10}$/.test(text)) {
      throw new AuthError("AppID must be a number", 400);
    }
    set.appId = text ? Number(text) : 0;
  }

  for (const [input, stored, pattern, message] of SECRET_FIELDS) {
    const value = typeof body[input] === "string" ? (body[input] as string).trim() : "";
    if (!value) continue;
    if (!pattern.test(value)) throw new AuthError(message, 400);
    set[stored] = seal(value);
  }

  const appId = (set.appId ?? current?.appId) as number | undefined;
  const secret = (set.serverSecretEnc ?? current?.serverSecretEnc) as string | undefined;
  const enabled = (set.enabled ?? current?.enabled) as boolean | undefined;
  if (enabled && (!appId || !open(secret ?? ""))) {
    throw new AuthError("Enter the AppID and ServerSecret before turning calls on", 400);
  }

  await CallSettingsModel.updateOne({ key: "default" }, { $set: set }, { upsert: true });
  await logAdminActivity(adminUsername, "update_call_settings");
  return getAdminCallSettings();
}
