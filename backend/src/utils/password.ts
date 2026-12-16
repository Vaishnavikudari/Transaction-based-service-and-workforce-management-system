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
  return (
    typeof hash === "string" &&
    (hash.startsWith("$2a$") || hash.startsWith("$2b$") || hash.startsWith("$2y$"))
  );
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

/**
 * Generates an unpredictable per-account temporary password satisfying all character classes
 * without using ambiguous characters (0/O/1/I/l). Never falls back to a shared default.
 */
export const generateSecureTemporaryPassword = (length: number = 14): string => {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const special = "!@#$%^&*_-+=";
  const all = upper + lower + digits + special;

  const required = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    special[crypto.randomInt(special.length)]
  ];

  while (required.length < Math.max(12, length)) {
    required.push(all[crypto.randomInt(all.length)]);
  }

  // Fisher-Yates shuffle using CSPRNG
  for (let i = required.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = required[i];
    required[i] = required[j];
    required[j] = tmp;
  }

  return required.join("");
};

export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
}

export const validateStrongPassword = (
  newPassword: unknown,
  confirmPassword?: unknown,
  currentPassword?: unknown
): PasswordValidationResult => {
  const errors: string[] = [];

  if (typeof newPassword !== "string") {
    return { valid: false, errors: ["New password is required."] };
  }

  if (newPassword.length < 12) {
    errors.push("Password must be at least 12 characters long.");
  }
  if (!/[A-Z]/.test(newPassword)) {
    errors.push("Password must contain at least one uppercase letter.");
  }
  if (!/[a-z]/.test(newPassword)) {
    errors.push("Password must contain at least one lowercase letter.");
  }
  if (!/[0-9]/.test(newPassword)) {
    errors.push("Password must contain at least one number.");
  }
  if (!/[^A-Za-z0-9]/.test(newPassword)) {
    errors.push("Password must contain at least one special character.");
  }

  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    errors.push("New password and confirmation do not match.");
  }

  if (typeof currentPassword === "string" && currentPassword === newPassword) {
    errors.push("New password must not be the same as your current or temporary password.");
  }

  return { valid: errors.length === 0, errors };
};
