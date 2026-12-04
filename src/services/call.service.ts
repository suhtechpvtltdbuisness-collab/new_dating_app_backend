import { Types } from "mongoose";
import { AuthError } from "../errors/AuthError";
import { ACTIVE_CALL_STATUSES, CallModel, type CallDocument } from "../models/Call";
import { ChatModel } from "../models/Chat";
import { ConversationModel } from "../models/Conversation";
import { UserModel } from "../models/User";
import { presentMessage } from "../presenters";
import { validateObjectId } from "../validation/chat.validation";
import { generateToken04 } from "../utils/zegoToken";
import { getCallSettings } from "./callSettings.service";
import { canChat, isUserSubscriptionActive } from "./chatAccess.service";
import { notifyUser, chatCollapseKey } from "./notification.service";
import { pushCallSignal } from "./push.service";
import { publishConversationMessage } from "./realtime.service";
import { emitToUser, isUserConnected } from "./socket.service";

export const RING_SECONDS = 45;
const TOKEN_TTL_SECONDS = 4 * 60 * 60;
// A call older than this is treated as dead even if nobody ended it.
const MAX_CALL_MS = TOKEN_TTL_SECONDS * 1000;
// How long someone may stay offline mid-call before the call is closed.
const OFFLINE_GRACE_MS = 45_000;

type EndStatus = "completed" | "missed" | "declined" | "cancelled";

const ringTimers = new Map<string, NodeJS.Timeout>();

function clearRingTimer(callId: string): void {
  const timer = ringTimers.get(callId);
  if (timer) clearTimeout(timer);
  ringTimers.delete(callId);
}

type Person = { _id: unknown; name?: string | null; photos?: unknown[] | null };

function photoOf(user: Person | null | undefined): string {
  const first = user?.photos?.[0] as string | { url?: string } | undefined;
  return typeof first === "string" ? first : (first?.url ?? "");
}

async function person(userId: string) {
  const user = (await UserModel.findById(userId).select("name photos").lean()) as Person | null;
  return { id: userId, name: user?.name ?? "", photo: photoOf(user) };
}

async function present(call: CallDocument) {
  const [caller, callee] = await Promise.all([
    person(String(call.callerId)),
    person(String(call.calleeId)),
  ]);
  return {
    id: String(call._id),
    conversationId: String(call.conversationId),
    type: call.type,
    status: call.status,
    caller,
    callee,
    answeredAt: call.answeredAt ?? null,
    endedAt: call.endedAt ?? null,
    durationSeconds: call.durationSeconds ?? 0,
    createdAt: (call as { createdAt?: Date }).createdAt ?? null,
    ringSeconds: RING_SECONDS,
  };
}

/** Everything one participant needs to join the media room. */
async function rtcFor(userId: string, callId: string) {
  const settings = await getCallSettings();
  if (!settings.enabled) throw new AuthError("Calls are turned off right now", 503);
  const roomId = `call_${callId}`;
  const payload = JSON.stringify({
    room_id: roomId,
    privilege: { 1: 1, 2: 1 },
    stream_id_list: null,
  });
  return {
    appId: settings.appId,
    userId,
    roomId,
    token: generateToken04(
      settings.appId,
      userId,
      settings.serverSecret,
      TOKEN_TTL_SECONDS,
      payload,
    ),
  };
}

function durationText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The entry both people see in the chat, as in other messengers. */
async function writeCallLog(call: CallDocument): Promise<void> {
  const kind = call.type === "video" ? "Video call" : "Voice call";
  const icon = call.type === "video" ? "📹" : "📞";
  const text =
    call.status === "completed"
      ? `${icon} ${kind} · ${durationText(call.durationSeconds ?? 0)}`
      : call.status === "declined"
        ? `${icon} ${kind} declined`
        : `${icon} Missed ${kind.toLowerCase()}`;

  const callerId = String(call.callerId);
  const calleeId = String(call.calleeId);
  const conversationId = String(call.conversationId);
  const now = new Date();
  const unseen = call.status === "missed" || call.status === "cancelled";

  const created = await ChatModel.create({
    senderId: call.callerId,
    recipientId: call.calleeId,
    conversationId: call.conversationId,
    message: text,
    deliveredAt: isUserConnected(calleeId) ? now : undefined,
    readAt: unseen ? undefined : now,
  });
  await ConversationModel.updateOne(
    { _id: call.conversationId },
    {
      $set: { lastMessage: text, lastMessageAt: now, deletedFor: [] },
      ...(unseen ? { $inc: { [`unread.${calleeId}`]: 1 } } : {}),
    },
  );

  const caller = (await UserModel.findById(callerId).select("name photos").lean()) as Person | null;
  await publishConversationMessage({
    conversationId,
    participantIds: [callerId, calleeId],
    message: presentMessage(created.toObject(), caller as never) as Record<string, unknown>,
    lastMessage: text,
    lastMessageAt: now,
    recipientId: unseen ? calleeId : "",
    senderId: callerId,
    senderName: caller?.name ?? "",
  });

  if (unseen) {
    await notifyUser(calleeId, {
      type: "chat",
      title: caller?.name || "Vellora",
      body: text,
      metadata: { conversationId, userId: callerId },
      collapseKey: chatCollapseKey(conversationId),
    });
  }
}

/** Moves an active call to its final state. Safe to call twice. */
async function finish(
  callId: string,
  from: ReadonlyArray<string>,
  status: EndStatus,
): Promise<CallDocument | null> {
  const existing = await CallModel.findById(callId).lean();
  if (!existing) return null;

  const endedAt = new Date();
  const durationSeconds =
    status === "completed" && existing.answeredAt
      ? Math.max(0, Math.round((endedAt.getTime() - existing.answeredAt.getTime()) / 1000))
      : 0;

  const call = (await CallModel.findOneAndUpdate(
    { _id: callId, status: { $in: from } },
    { $set: { status, endedAt, durationSeconds } },
    { new: true },
  ).lean()) as CallDocument | null;
  if (!call) return null;

  clearRingTimer(callId);
  const ids = [String(call.callerId), String(call.calleeId)];
  for (const id of ids) {
    emitToUser(id, "call_ended", { callId, status, durationSeconds });
  }
  // Stops the ringing on a phone that only got the push.
  await pushCallSignal(String(call.calleeId), { event: "call_ended", callId });
  await writeCallLog(call).catch((error) => console.error("Call log failed", error));
  return call;
}

/** Closes ringing calls that timed out and calls that were never ended. */
async function expireStale(userIds: string[]): Promise<void> {
  const stale = await CallModel.find({
    status: { $in: ACTIVE_CALL_STATUSES },
    $or: [{ callerId: { $in: userIds } }, { calleeId: { $in: userIds } }],
  }).lean();
  const now = Date.now();
  for (const call of stale) {
    const age = now - new Date((call as { createdAt: Date }).createdAt).getTime();
    if (call.status === "ringing" && age > RING_SECONDS * 1000) {
      await finish(String(call._id), ["ringing"], "missed");
    } else if (call.status === "ongoing" && age > MAX_CALL_MS) {
      await finish(String(call._id), ["ongoing"], "completed");
    }
  }
}

async function requireCall(userId: string, callId: string) {
  const call = (await CallModel.findOne({
    _id: validateObjectId(callId, "callId"),
    $or: [{ callerId: userId }, { calleeId: userId }],
  }).lean()) as CallDocument | null;
  if (!call) throw new AuthError("Call not found", 404);
  return call;
}

export async function callConfig() {
  const { enabled, voiceEnabled, videoEnabled } = await getCallSettings();
  return { enabled, voiceEnabled, videoEnabled };
}

export async function startCall(userId: string, body: Record<string, unknown>) {
  const type = body.type === "video" ? "video" : body.type === "voice" ? "voice" : null;
  if (!type) throw new AuthError("type must be voice or video", 400);

  const settings = await getCallSettings();
  if (!(type === "video" ? settings.videoEnabled : settings.voiceEnabled)) {
    throw new AuthError(`${type === "video" ? "Video" : "Voice"} calls are turned off right now`, 503);
  }

  const conversation = await ConversationModel.findOne({
    _id: validateObjectId(String(body.conversationId ?? ""), "conversationId"),
    participants: userId,
  }).lean();
  if (!conversation) throw new AuthError("Chat not found", 404);
  const calleeId = String(conversation.participants.find((id) => String(id) !== userId) ?? "");

  const me = await UserModel.findById(userId).select("isPremium premiumExpiresAt name").lean();
  if (!me || !isUserSubscriptionActive(me)) {
    throw new AuthError("A subscription is required to call your matches. Please upgrade to Premium.", 403);
  }
  if (!(await canChat(userId, calleeId))) {
    throw new AuthError("You can't call this person anymore", 403);
  }
  // Answering needs the same access as chatting.
  if (!(await canChat(calleeId, userId))) {
    throw new AuthError("This person can't receive calls right now", 403);
  }

  await expireStale([userId, calleeId]);
  const busy = await CallModel.findOne({
    status: { $in: ACTIVE_CALL_STATUSES },
    $or: [
      { callerId: { $in: [userId, calleeId] } },
      { calleeId: { $in: [userId, calleeId] } },
    ],
  }).lean();
  if (busy) {
    const mine = [String(busy.callerId), String(busy.calleeId)].includes(userId);
    throw new AuthError(mine ? "You're already on a call" : "They're on another call", 409);
  }

  const created = await CallModel.create({
    callerId: new Types.ObjectId(userId),
    calleeId: new Types.ObjectId(calleeId),
    conversationId: conversation._id,
    type,
  });
  const callId = String(created._id);
  const call = await present(created.toObject() as unknown as CallDocument);
  const rtc = await rtcFor(userId, callId);

  const timer = setTimeout(() => {
    finish(callId, ["ringing"], "missed").catch((error) =>
      console.error("Call timeout failed", error),
    );
  }, RING_SECONDS * 1000);
  timer.unref();
  ringTimers.set(callId, timer);

  emitToUser(calleeId, "call_incoming", call);
  await pushCallSignal(calleeId, {
    event: "call_incoming",
    callId,
    callType: type,
    callerName: call.caller.name,
    expiresAt: String(Date.now() + RING_SECONDS * 1000),
  });

  return { call, rtc };
}

export async function getCall(userId: string, callId: string) {
  await expireStale([userId]);
  return present(await requireCall(userId, callId));
}

/** The call ringing for this user, if any: used when the app opens from a push. */
export async function getIncomingCall(userId: string) {
  await expireStale([userId]);
  const call = (await CallModel.findOne({ calleeId: userId, status: "ringing" })
    .sort({ createdAt: -1 })
    .lean()) as CallDocument | null;
  return call ? present(call) : null;
}

export async function acceptCall(userId: string, callId: string) {
  await expireStale([userId]);
  const existing = await requireCall(userId, callId);
  if (String(existing.calleeId) !== userId) {
    throw new AuthError("Only the person being called can answer", 403);
  }
  const rtc = await rtcFor(userId, callId);
  const call = (await CallModel.findOneAndUpdate(
    { _id: existing._id, status: "ringing" },
    { $set: { status: "ongoing", answeredAt: new Date() } },
    { new: true },
  ).lean()) as CallDocument | null;
  if (!call) throw new AuthError("This call has already ended", 409);

  clearRingTimer(callId);
  const presented = await present(call);
  // The callee's other devices stop ringing on this too.
  emitToUser(String(call.callerId), "call_accepted", presented);
  emitToUser(userId, "call_accepted", presented);
  await pushCallSignal(userId, { event: "call_ended", callId });
  return { call: presented, rtc };
}

/** Decline, cancel or hang up, depending on who asks and when. */
export async function endCall(userId: string, callId: string) {
  const existing = await requireCall(userId, callId);
  const isCallee = String(existing.calleeId) === userId;
  const ended =
    (await finish(callId, ["ringing"], isCallee ? "declined" : "cancelled")) ??
    (await finish(callId, ["ongoing"], "completed"));
  return present(ended ?? (await requireCall(userId, callId)));
}

export async function listCalls(userId: string, page = 1, limit = 30) {
  await expireStale([userId]);
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 100) : 30;
  const filter = { $or: [{ callerId: userId }, { calleeId: userId }] };
  const [calls, total] = await Promise.all([
    CallModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    CallModel.countDocuments(filter),
  ]);
  return {
    calls: await Promise.all(calls.map((call) => present(call as unknown as CallDocument))),
    page: safePage,
    limit: safeLimit,
    total,
  };
}

/** Unmatch or block: any call between the two stops at once. */
export async function endCallsBetween(userA: string, userB: string): Promise<void> {
  const calls = await CallModel.find({
    status: { $in: ACTIVE_CALL_STATUSES },
    $or: [
      { callerId: userA, calleeId: userB },
      { callerId: userB, calleeId: userA },
    ],
  }).lean();
  for (const call of calls) {
    await finish(
      String(call._id),
      [call.status],
      call.status === "ongoing" ? "completed" : "cancelled",
    );
  }
}

/** Closes an answered call whose participant dropped off and did not come back. */
export function endCallsIfStillOffline(userId: string): void {
  setTimeout(() => {
    if (isUserConnected(userId)) return;
    CallModel.find({
      status: "ongoing",
      $or: [{ callerId: userId }, { calleeId: userId }],
    })
      .lean()
      .then(async (calls) => {
        for (const call of calls) await finish(String(call._id), ["ongoing"], "completed");
      })
      .catch((error) => console.error("Ending calls of offline user failed", error));
  }, OFFLINE_GRACE_MS).unref();
}
