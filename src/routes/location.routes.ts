import { Router, type NextFunction, type Request, type Response } from "express";
import {
  locationDetailsHandler,
  reverseLocationHandler,
  searchLocationsHandler,
} from "../controller/location.controller";
import { env } from "../config/env";
import { AuthError } from "../errors/AuthError";
import { authenticateAccessToken } from "../middlewares/authenticate";
import { rateLimit } from "../middlewares/rateLimit";

/** Birthplace search for Astro Match. Mounted at /api/v1/locations. */
const locationRouter = Router();

// Our own log line: the global logger would record search text and coordinates.
locationRouter.use((req, res, next) => {
  const started = Date.now();
  res.on("finish", () => {
    const route = req.route?.path ?? "(unmatched)";
    console.log(
      `[locations] ${req.method} ${route} ${res.statusCode} ${Date.now() - started}ms`,
    );
  });
  next();
});
locationRouter.use(authenticateAccessToken);
locationRouter.use(rateLimit(() => env.location.rateLimitPerMinute));

locationRouter.get("/search", searchLocationsHandler);
locationRouter.get("/details/:locationId", locationDetailsHandler);
locationRouter.get("/reverse", reverseLocationHandler);

// Errors in this module use the same { success, message } envelope as its results.
locationRouter.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
  const status = error instanceof AuthError ? error.status : 500;
  if (status === 500) console.error("[locations] unexpected error", error.name);
  res.status(status).json({
    success: false,
    message: error instanceof AuthError ? error.message : "Internal server error",
  });
});

export default locationRouter;
