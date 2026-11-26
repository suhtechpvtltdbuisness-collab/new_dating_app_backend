import { Schema, model, type InferSchemaType } from "mongoose";

const E164_PHONE_REGEX = /^\+[1-9]\d{7,14}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const userSchema = new Schema(
  {
    phoneNumber: {
      type: String,
      required: true,
      unique: true,
      index: true,
      validate: {
        validator: (value: string) => E164_PHONE_REGEX.test(value),
        message:
          "Invalid phoneNumber format. Use E.164 format, e.g. +919999999999",
      },
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      validate: {
        validator: (value: string) => EMAIL_REGEX.test(value),
        message: "Invalid email format",
      },
    },
    // Human-readable support id shown in the app (e.g. USR-00123).
    publicUserId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
      trim: true,
    },
    password: { type: String, select: false },
    googleId: { type: String, unique: true, sparse: true },
    authProvider: {
      type: String,
      enum: ["email", "google"],
      default: "email",
    },
    name: { type: String, required: true, trim: true },
    dob: { type: Date, required: true },
    // Astro Match birth details (B2, B3). Private: never shown to other users.
    birthTime: { type: String, default: null }, // "HH:mm", 24h, local time at birthPlace
    birthTimeKnown: { type: Boolean, default: false },
    birthPlace: {
      type: new Schema(
        {
          // Not marked required: records saved in the old shape must still pass
          // validation on save. The API enforces the required fields.
          city: { type: String, trim: true },
          state: { type: String, trim: true, default: null },
          country: { type: String, trim: true },
          formattedAddress: { type: String, trim: true },
          /** Legacy single-line place name. Read-only; replaced by the fields above. */
          name: { type: String, trim: true },
          latitude: { type: Number, required: true, min: -90, max: 90 },
          longitude: { type: Number, required: true, min: -180, max: 180 },
          timezone: { type: String, trim: true, required: true }, // IANA, e.g. Asia/Kolkata
        },
        { _id: false },
      ),
      default: null,
    },
    // Derived from dob by the server (B5). Indexed for "Best Astro Matches" (B8).
    astro: {
      sunSign: { type: String, index: true },
    },
    gender: { type: String, required: true, trim: true },
    interestedIn: { type: String, required: true, trim: true },
    profile: { type: String, required: true, trim: true },
    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: (value: number[]) => value.length === 2,
          message: "Location coordinates must be [longitude, latitude]",
        },
      },
    },
    photos: { type: [String], default: [] },
    bio: { type: String, trim: true, maxlength: 500 },
    interests: { type: [String], default: [] },
    city: { type: String, trim: true },
    country: { type: String, trim: true },
    hometown: { type: String, trim: true },
    work: { type: String, trim: true },
    education: { type: String, trim: true },
    educationLevel: { type: String, trim: true },
    height: { type: String, trim: true },
    exercise: { type: String, trim: true },
    starSign: { type: String, trim: true },
    drinking: { type: String, trim: true },
    smoking: { type: String, trim: true },
    lookingFor: { type: String, trim: true },
    kids: { type: String, trim: true },
    haveKids: { type: String, trim: true },
    religion: { type: String, trim: true },
    politics: { type: String, trim: true },
    pronouns: { type: String, trim: true },
    languages: { type: [String], default: [] },
    courses: { type: [String], default: [] },
    qualities: { type: [String], default: [] },
    openingMoves: { type: [String], default: [] },
    relationshipStatus: { type: String, trim: true, default: "single" },
    blockedUsers: [{ type: Schema.Types.ObjectId, ref: "User" }],
    isVerified: { type: Boolean, default: false },
    selfieVerification: {
      status: {
        type: String,
        enum: ["not_started", "verified", "failed", "service_unavailable"],
        default: "not_started",
      },
      score: { type: Number },
      threshold: { type: Number },
      matchedPhotoUrl: { type: String },
      provider: { type: String },
      reason: { type: String },
      verifiedAt: { type: Date },
      lastAttemptAt: { type: Date },
    },
    isOnline: { type: Boolean, default: false },
    lastActive: { type: Date, default: Date.now },
    preferences: {
      minAge: { type: Number, default: 18 },
      maxAge: { type: Number, default: 70 },
      maxDistance: { type: Number, default: 50 },
      lookingFor: { type: [String], default: ["dating"] },
      interests: { type: [String], default: [] },
      preferredGenders: { type: [String], default: [] },
      locationEnabled: { type: Boolean, default: true },
      showOnline: { type: Boolean, default: true },
      notificationsEnabled: { type: Boolean, default: true },
      lastUpdated: { type: Date, default: Date.now },
      courses: { type: [String], default: [] },
      qualities: { type: [String], default: [] },
      languages: { type: [String], default: [] },
      starSign: { type: [String], default: [] },
      educationLevel: { type: [String], default: [] },
      exercise: { type: [String], default: [] },
      drinking: { type: [String], default: [] },
      smoking: { type: [String], default: [] },
      kids: { type: [String], default: [] },
      haveKids: { type: [String], default: [] },
      religion: { type: [String], default: [] },
      politics: { type: [String], default: [] },
      relationshipGoals: { type: [String], default: [] },
      verifiedOnly: { type: Boolean, default: false },
    },
    active: { type: Boolean, default: true },
    isHidden: { type: Boolean, default: false },
    // Hibernates the profile: hidden from discovery. Matches and existing chats can still see it.
    isIncognito: { type: Boolean, default: false, index: true },
    // Premium / VIP subscription status
    isPremium: { type: Boolean, default: false, index: true },
    premiumPlanId: { type: Schema.Types.ObjectId, ref: "Plan" },
    premiumExpiresAt: { type: Date },
    // Set by an admin from the admin panel; unlike `active`/`isHidden` the user cannot change it.
    isBanned: { type: Boolean, default: false, index: true },
    bannedAt: { type: Date },
    ipAddress: { type: String, required: true },
  },
  { timestamps: true },
);

userSchema.index({ location: "2dsphere" });
userSchema.index({ createdAt: -1 });
userSchema.index({ isVerified: 1, createdAt: -1 });
userSchema.index({ isBanned: 1, createdAt: -1 });

export type UserDocument = InferSchemaType<typeof userSchema> & { _id: string };

export const UserModel = model("User", userSchema);
