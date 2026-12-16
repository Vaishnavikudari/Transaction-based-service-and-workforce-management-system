import { Request } from "express";

/**
 * Resolves the target `owner_id` solely from the verified JWT context (or an explicit admin override).
 */
export function resolveOwnerId(req: Request): string {
  if (!req.user) {
    const error: any = new Error("Authentication required.");
    error.statusCode = 401;
    throw error;
  }

  if (req.user.role === "SERVICE_OWNER") {
    if (!req.user.sub) {
      const error: any = new Error("Invalid service owner token.");
      error.statusCode = 401;
      throw error;
    }
    return req.user.sub;
  }

  if (req.user.role === "ADMIN") {
    const specifiedOwnerId = (req.query.owner_id as string) || (req.body && req.body.owner_id);
    if (specifiedOwnerId && typeof specifiedOwnerId === "string" && specifiedOwnerId.trim()) {
      return specifiedOwnerId.trim();
    }
    const error: any = new Error("Owner ID must be specified for admin operations.");
    error.statusCode = 400;
    throw error;
  }

  const error: any = new Error("You do not have permission to access service owner resources.");
  error.statusCode = 403;
  throw error;
}
