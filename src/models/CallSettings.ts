import { Schema, model } from "mongoose";

/** ZEGOCLOUD credentials and call switches, edited from the admin panel. One document. */
const callSettingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    enabled: { type: Boolean, default: false },
    voiceEnabled: { type: Boolean, default: true },
    videoEnabled: { type: Boolean, default: true },
    appId: { type: Number, default: 0 },
    // Secrets are stored encrypted (utils/secretBox) and never sent to any client.
    serverSecretEnc: { type: String, default: "" },
    appSignEnc: { type: String, default: "" },
    callbackSecretEnc: { type: String, default: "" },
  },
  { timestamps: true },
);

export const CallSettingsModel = model("CallSettings", callSettingsSchema);
