
import jwt, { SignOptions } from "jsonwebtoken";

export interface AuthPayload {
    sub: string;
    role: "ADMIN" | "CUSTOMER" | "SERVICE_OWNER" | "WORKER";
}

const getJwtSecret = (): string => {
    const secret = process.env.JWT_SECRET;

    if (!secret || secret.length < 32) {
        throw new Error("JWT_SECRET must be configured with at least 32 characters.");
    }

    return secret;
};

export const generateToken = (payload: AuthPayload): string => {
    const options: SignOptions = {
        expiresIn: "1h",
        issuer: "service-workforce-api"
    };

    return jwt.sign(payload, getJwtSecret(), options);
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
        role: decoded.role as AuthPayload["role"]
    };
};
