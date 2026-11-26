import type { NextFunction, Request, Response } from "express";
import { AuthError } from "../errors/AuthError";
import { UserModel } from "../models/User";
import { isUserSubscriptionActive } from "../services/chatAccess.service";
import { requireUserId } from "../utils/context";

/** 403 unless the signed-in member has an active subscription. Use after authentication. */
export function requirePremium(feature: string) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await UserModel.findById(requireUserId(res))
        .select("isPremium premiumExpiresAt")
        .lean();
      if (!user || !isUserSubscriptionActive(user)) {
        throw new AuthError(
          `A subscription is required to use ${feature}. Please upgrade to Premium.`,
          403,
        );
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
