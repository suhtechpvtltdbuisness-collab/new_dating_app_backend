import { Router } from "express";
import {
  astroMatchHandler,
  bestAstroMatchesHandler,
  myAstroHandler,
  signCompatibilityHandler,
} from "../controller/astro.controller";
import { authenticateAccessToken } from "../middlewares/authenticate";
import { requirePremium } from "../middlewares/requirePremium";

const astroRouter = Router();

astroRouter.use(authenticateAccessToken);
// Astro Match is a premium feature.
astroRouter.use(requirePremium("Astro Match"));

astroRouter.get("/me", myAstroHandler);
astroRouter.get("/compatibility", signCompatibilityHandler);
astroRouter.get("/match/:userId", astroMatchHandler);
astroRouter.get("/best-matches", bestAstroMatchesHandler);

export default astroRouter;
