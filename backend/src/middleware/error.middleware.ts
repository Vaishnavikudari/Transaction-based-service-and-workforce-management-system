import { Request, Response, NextFunction } from "express";
import { sendDatabaseError } from "../services/transaction.service";

export const errorHandler = (
  err: any,
  _req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (res.headersSent) {
    next(err);
    return;
  }

  console.error("[EXPRESS_ERROR]", err?.code || "", err?.message || err);
  sendDatabaseError(res, err, "An unexpected server error occurred.");
};
