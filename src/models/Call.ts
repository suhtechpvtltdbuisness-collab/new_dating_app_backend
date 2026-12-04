import { Schema, model, type InferSchemaType, Types } from "mongoose";

export const ACTIVE_CALL_STATUSES = ["ringing", "ongoing"] as const;

const callSchema = new Schema(
  {
    callerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    calleeId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    type: { type: String, enum: ["voice", "video"], required: true },
    status: {
      type: String,
      enum: ["ringing", "ongoing", "completed", "missed", "declined", "cancelled"],
      default: "ringing",
      index: true,
    },
    answeredAt: { type: Date },
    endedAt: { type: Date },
    durationSeconds: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export type CallDocument = InferSchemaType<typeof callSchema> & {
  _id: Types.ObjectId;
};

export const CallModel = model("Call", callSchema);
