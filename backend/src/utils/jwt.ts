import jwt, { SignOptions } from "jsonwebtoken";

export interface AuthPayload {
    sub: string;
    role: "ADMIN" | "CUSTOMER" | "SERVICE_OWNER" | "WORKER";
    tv?: number;
    pwd_change_only?: boolean;
}

export const getJwtSecret = (): string => {
    const secret = process.env.JWT_SECRET;

    if (!secret || secret.length < 32) {
        throw new Error("JWT_SECRET must be configured with at least 32 characters.");
    }

    return secret;
};

export const generateToken = (payload: AuthPayload): string => {
    const options: SignOptions = {
        expiresIn: payload.pwd_change_only ? "30m" : "7d",
        issuer: "service-workforce-api"
    };

    const cleanPayload: AuthPayload = {
        sub: payload.sub,
        role: payload.role,
        ...(typeof payload.tv === "number" ? { tv: payload.tv } : {}),
        ...(payload.pwd_change_only === true ? { pwd_change_only: true } : {})
    };

    return jwt.sign(cleanPayload, getJwtSecret(), options);
};

export const verifyToken = (token: string): AuthPayload => {
    const decoded = jwt.verify(token, getJwtSecret(), {
        issuer: "service-workforce-api"
    });

    if (
        typeof decoded === "string" ||
        !decoded.sub ||
        !["ADMIN", "CUSTOMER", "SERVICE_OWNER", "WORKER"].includes(decoded.role as string)
    ) {
        throw new Error("Invalid authentication token.");
    }

    return {
        sub: decoded.sub,
        role: decoded.role as AuthPayload["role"],
        ...(typeof (decoded as any).tv === "number" ? { tv: (decoded as any).tv } : {}),
        ...((decoded as any).pwd_change_only === true ? { pwd_change_only: true } : {})
    };
};
