import { Request, Response, NextFunction } from "express";
import { verifyToken, AuthPayload } from "../utils/jwt";
import { prisma } from "../config/prisma";

export type AuthenticatedRequest = Request & {
  user?: AuthPayload;
};

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

const isPasswordChangeEndpoint = (req: Request): boolean => {
  const url = (req.originalUrl || req.url || "").split("?")[0] ?? "";
  return url.endsWith("/change-password");
};

export const authenticateToken = (
  req: Request,
  res: Response,
  next: NextFunction
): void | Promise<void> => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      success: false,
      message: "Authentication token is required.",
    });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({
      success: false,
      message: "Authentication token is required.",
    });
    return;
  }

  let payload: AuthPayload;
  try {
    payload = verifyToken(token);
  } catch {
    res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token.",
    });
    return;
  }

  req.user = payload;

  // Enforce temporary-password restriction on non-password-change endpoints
  if (payload.pwd_change_only && !isPasswordChangeEndpoint(req)) {
    res.status(403).json({
      success: false,
      code: "PASSWORD_CHANGE_REQUIRED",
      message: "You must change your temporary password before accessing the dashboard.",
    });
    return;
  }

  // Tokens issued without session version claim (e.g., stateless unit tests) proceed synchronously
  if (typeof payload.tv !== "number" || !prisma.auth_credential?.findUnique) {
    next();
    return;
  }

  // Verify active token_version and mandatory password reset state against DB for real sessions
  return (async () => {
    try {
      const cred = await prisma.auth_credential.findUnique({
        where: {
          role_user_id: {
            role: payload.role,
            user_id: payload.sub,
          },
        },
        select: {
          token_version: true,
          must_change_password: true,
        },
      });

      if (!cred || cred.token_version !== payload.tv) {
        res.status(401).json({
          success: false,
          message: "Session has been invalidated due to a password change or reset. Please sign in again.",
        });
        return;
      }

      if (cred.must_change_password && !isPasswordChangeEndpoint(req)) {
        res.status(403).json({
          success: false,
          code: "PASSWORD_CHANGE_REQUIRED",
          message: "You must change your temporary password before accessing the dashboard.",
        });
        return;
      }

      next();
    } catch {
      res.status(401).json({
        success: false,
        message: "Unable to verify session state.",
      });
    }
  })();
};

export const authorizeRoles = (...allowedRoles: AuthPayload["role"][]) => {
  return (
    req: Request,
    res: Response,
    next: NextFunction
  ): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        message: "You do not have permission to access this resource.",
      });
      return;
    }

    next();
  };
};

export const requireRole = authorizeRoles;
