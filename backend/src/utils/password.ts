import bcrypt from "bcrypt";
import crypto from "crypto";

const SALT_ROUNDS = 12;

export const hashPassword = async (password: string): Promise<string> => {
  return bcrypt.hash(password, SALT_ROUNDS);
};

export const comparePassword = async (
  password: string,
  passwordHash: string
): Promise<boolean> => {
  return bcrypt.compare(password, passwordHash);
};

export const isBcryptHash = (hash: string): boolean => {
  return typeof hash === "string" && (hash.startsWith("$2a$") || hash.startsWith("$2b$") || hash.startsWith("$2y$"));
};

export const verifyPasswordWithLegacySupport = async (
  password: string,
  storedHash: string | null | undefined
): Promise<{ valid: boolean; needsUpgrade: boolean }> => {
  if (!storedHash || typeof storedHash !== "string" || storedHash.trim() === "") {
    return { valid: false, needsUpgrade: false };
  }

  const trimmedHash = storedHash.trim();

  if (isBcryptHash(trimmedHash)) {
    const valid = await comparePassword(password, trimmedHash);
    return { valid, needsUpgrade: false };
  }

  if (/^[a-f0-9]{64}$/i.test(trimmedHash)) {
    const computedSha256 = crypto.createHash("sha256").update(password).digest("hex");
    if (computedSha256.toLowerCase() === trimmedHash.toLowerCase()) {
      return { valid: true, needsUpgrade: true };
    }
  }

  return { valid: false, needsUpgrade: false };
};
