import { Router } from "express";
import {
  acceptCallHandler,
  callConfigHandler,
  endCallHandler,
  getCallHandler,
  incomingCallHandler,
  listCallsHandler,
  startCallHandler,
} from "../controller/call.controller";
import { authenticateAccessToken } from "../middlewares/authenticate";

const callRouter = Router();

callRouter.use(authenticateAccessToken);

callRouter.get("/", listCallsHandler);
callRouter.post("/", startCallHandler);
callRouter.get("/config", callConfigHandler);
callRouter.get("/incoming", incomingCallHandler);
callRouter.get("/:callId", getCallHandler);
callRouter.post("/:callId/accept", acceptCallHandler);
callRouter.post("/:callId/end", endCallHandler);

export default callRouter;
