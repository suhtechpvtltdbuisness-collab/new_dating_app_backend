import crypto from "crypto";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";

function loadDotenv(): void {
  const candidatePaths = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(__dirname, "../../.env"),
  ];

  const envPath = candidatePaths.find((candidate) => fs.existsSync(candidate));
  if (envPath) {
    dotenv.config({ path: envPath, override: true });
    return;
  }

  dotenv.config({ override: true });
}

loadDotenv();

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

const accessSecret = required("JWT_ACCESS_SECRET");

export const env = {
  port: Number(process.env.PORT ?? 5000),
  mongoUri: process.env.MONGODB_URI ?? required("MONGO_URI"),
  accessSecret,
  refreshSecret: required("JWT_REFRESH_SECRET"),
  accessTtl: process.env.ACCESS_TOKEN_TTL ?? "15m",
  refreshTtl: process.env.REFRESH_TOKEN_TTL ?? "30d",
  otpTtlMinutes: Number(process.env.OTP_TTL_MINUTES ?? 5),
  clientOrigin: process.env.CLIENT_ORIGIN ?? "http://localhost:3000",
  /** Inbox that receives Contact support / Report a problem requests.
   *  Empty = the address OTP emails are sent from (SMTP_FROM / RESEND_FROM). */
  supportEmail: (process.env.SUPPORT_EMAIL ?? "").trim(),
  publicBaseUrl: (
    process.env.PUBLIC_BASE_URL ??
    (process.env.RAILWAY_PUBLIC_DOMAIN
      ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : "")
  ).replace(/\/$/, ""),
  /** Railway volume mount path for persistent uploads. Empty = blob/mongo fallback. */
  uploadDir: (process.env.UPLOAD_DIR ?? "").replace(/\/$/, ""),
  blobReadWriteToken: process.env.BLOB_READ_WRITE_TOKEN ?? "",
  /** Birthplace search (Photon + Nominatim). All optional; override to self-host. */
  location: {
    photonUrl: (process.env.PHOTON_BASE_URL || "https://photon.komoot.io").replace(/\/$/, ""),
    nominatimUrl: (
      process.env.NOMINATIM_BASE_URL || "https://nominatim.openstreetmap.org"
    ).replace(/\/$/, ""),
    /** Nominatim's usage policy requires a User-Agent that identifies the application. */
    userAgent: process.env.LOCATION_USER_AGENT || "birthplace-search-service/1.0",
    timeoutMs: Number(process.env.LOCATION_TIMEOUT_MS || 6000),
    cacheTtlSeconds: Number(process.env.LOCATION_CACHE_TTL_SECONDS || 86400),
    rateLimitPerMinute: Number(process.env.LOCATION_RATE_LIMIT_PER_MINUTE || 30),
    photonMinIntervalMs: Number(process.env.PHOTON_MIN_INTERVAL_MS || 250),
    nominatimMinIntervalMs: Number(process.env.NOMINATIM_MIN_INTERVAL_MS || 1100),
  },
  /** ImageKit image storage. Used only for blog cover images; when all three are set covers go here before the volume / Blob / MongoDB. */
  imagekit: {
    publicKey: (process.env.IMAGEKIT_PUBLIC_KEY ?? "").trim(),
    privateKey: (process.env.IMAGEKIT_PRIVATE_KEY ?? "").trim(),
    urlEndpoint: (process.env.IMAGEKIT_URL_ENDPOINT ?? "").trim().replace(/\/$/, ""),
  },
  faceRecognitionServiceUrl: (
    process.env.FACE_RECOGNITION_SERVICE_URL ?? ""
  ).replace(/\/$/, ""),
  faceRecognitionServiceKey: process.env.FACE_RECOGNITION_SERVICE_KEY ?? "",
  faceMatchThreshold: Number(process.env.FACE_MATCH_THRESHOLD ?? 0.6),
  /** Firebase service account JSON (raw or base64). Empty = no push notifications. */
  firebaseServiceAccount: process.env.FIREBASE_SERVICE_ACCOUNT ?? "",
  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  googleClientIds: (process.env.GOOGLE_CLIENT_ID ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean),
  admin: {
    /** Admin tokens use their own key so they are never valid as app-user tokens (or the reverse). */
    jwtSecret:
      process.env.ADMIN_JWT_SECRET ??
      crypto.createHash("sha256").update(`${accessSecret}:admin`).digest("hex"),
    tokenTtl: process.env.ADMIN_TOKEN_TTL ?? "12h",
    /** First admin login, created only while no admin exists. No password = no admin is created. */
    initialUsername: (process.env.ADMIN_INITIAL_USERNAME ?? "admin")
      .trim()
      .toLowerCase(),
    initialPassword: process.env.ADMIN_INITIAL_PASSWORD ?? "",
  },
  payu: {
    key: (process.env.PAYU_KEY?.trim() ?? "BAbIL9"),
    salt: (process.env.PAYU_SALT?.trim() ?? "kKSA6fHcbdzKVrWw1I8xMVzwcVAfykVE"),
    baseUrl: (process.env.PAYU_BASE_URL?.trim() || "https://test.payu.in").replace(/\/$/, ""),
    mcpSecret: (process.env.PAYU_MCP_SECRET?.trim() ?? ""),
    environment: (
      (process.env.PAYU_ENV?.trim().toLowerCase() === "production") ||
      (process.env.PAYU_BASE_URL?.includes("secure.payu.in") ?? false)
    ) ? 0 : 1,
    isProduction:
      (process.env.PAYU_ENV?.trim().toLowerCase() === "production") ||
      (process.env.PAYU_BASE_URL?.includes("secure.payu.in") ?? false),
  },
  mail: buildMailConfig(),
};

function buildMailConfig():
  | {
      provider: "resend";
      from: string;
      resendApiKey: string;
    }
  | {
      provider: "smtp";
      from: string;
      host: string;
      port: number;
      user: string;
      pass: string;
      forceIpv4: boolean;
    } {
  const from =
    process.env.SMTP_FROM ??
    process.env.RESEND_FROM ??
    "Dating App <no-reply@dating-app.local>";
  const resendApiKey = process.env.RESEND_API_KEY?.trim() ?? "";

  if (resendApiKey) {
    return { provider: "resend", from, resendApiKey };
  }

  return {
    provider: "smtp",
    from,
    host: required("SMTP_HOST"),
    port: Number(process.env.SMTP_PORT ?? 587),
    user: required("SMTP_USER"),
    pass: required("SMTP_PASS"),
    forceIpv4: process.env.SMTP_FORCE_IPV4 !== "false",
  };
}
