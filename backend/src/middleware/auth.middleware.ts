import { Request, Response, NextFunction } from "express";
import { verifyToken, AuthPayload } from "../utils/jwt";

export type AuthenticatedRequest = Request & {
    user?: AuthPayload;
};

export const authenticateToken = (
    req: Request,
    res: Response,
    next: NextFunction
): void => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.status(401).json({
            error: "Authentication required. Provide a Bearer token."
        });
        return;
    }

    const token = authHeader.slice(7).trim();

    if (!token) {
        res.status(401).json({
            error: "Authentication token is missing."
        });
        return;
    }

    try {
        const payload = verifyToken(token);
        (req as AuthenticatedRequest).user = payload;
        next();
    } catch {
        res.status(401).json({
            error: "Invalid or expired authentication token."
        });
    }
};

export const requireRole = (...allowedRoles: AuthPayload["role"][]) => {
    return (
        req: Request,
        res: Response,
        next: NextFunction
    ): void => {
        const user = (req as AuthenticatedRequest).user;

        if (!user) {
            res.status(401).json({
                error: "Authentication required."
            });
            return;
        }

        if (!allowedRoles.includes(user.role)) {
            res.status(403).json({
                error: "Access denied. Insufficient permissions."
            });
            return;
        }

        next();
    };
};
