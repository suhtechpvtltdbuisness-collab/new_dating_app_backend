import type { NextFunction, Request, Response } from "express";
import {
  getBirthplace,
  reverseBirthplace,
  searchBirthplaces,
} from "../services/locations/location.service";
import { param } from "../utils/context";
import {
  validateLang,
  validateLocationId,
  validateReverseQuery,
  validateSearchQuery,
} from "../validation/location.validation";

export async function searchLocationsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await searchBirthplaces(validateSearchQuery(req.query));
    res.status(200).json({
      success: true,
      message: data.length ? "Birthplaces retrieved successfully" : "No birthplaces found",
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function locationDetailsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const id = validateLocationId(param(req, "locationId"));
    const data = await getBirthplace(id, validateLang(req.query));
    res.status(200).json({ success: true, message: "Birthplace retrieved successfully", data });
  } catch (error) {
    next(error);
  }
}

export async function reverseLocationHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { latitude, longitude, lang } = validateReverseQuery(req.query);
    const data = await reverseBirthplace(latitude, longitude, lang);
    res.status(200).json({ success: true, message: "Location resolved successfully", data });
  } catch (error) {
    next(error);
  }
}
