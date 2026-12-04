import type { NextFunction, Request, Response } from "express";
import {
  acceptCall,
  callConfig,
  endCall,
  getCall,
  getIncomingCall,
  listCalls,
  startCall,
} from "../services/call.service";
import { getAdminCallSettings, updateCallSettings } from "../services/callSettings.service";
import { param, requireAdmin, requireUserId } from "../utils/context";

function handler(work: (req: Request, res: Response) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await work(req, res);
      res.status(status).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };
}

export const callConfigHandler = handler(() => callConfig());
export const startCallHandler = handler(
  (req, res) => startCall(requireUserId(res), req.body ?? {}),
  201,
);
export const incomingCallHandler = handler((_req, res) => getIncomingCall(requireUserId(res)));
export const listCallsHandler = handler((req, res) =>
  listCalls(requireUserId(res), Number(req.query.page), Number(req.query.limit)),
);
export const getCallHandler = handler((req, res) =>
  getCall(requireUserId(res), param(req, "callId")),
);
export const acceptCallHandler = handler((req, res) =>
  acceptCall(requireUserId(res), param(req, "callId")),
);
export const endCallHandler = handler((req, res) =>
  endCall(requireUserId(res), param(req, "callId")),
);

export const adminGetCallSettingsHandler = handler(() => getAdminCallSettings());
export const adminUpdateCallSettingsHandler = handler((req, res) =>
  updateCallSettings(requireAdmin(res).username, req.body ?? {}),
);
