import express, { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { pool, prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import {
  authenticateToken,
  authorizeRoles,
  AuthenticatedRequest
} from "../middleware/auth.middleware";
import { generateToken } from "../utils/jwt";
import { hashPassword, verifyPasswordWithLegacySupport, validateStrongPassword } from "../utils/password";
import { withTransactionRetry } from "../utils/db_errors";
import { runPrismaTransaction, formatDatabaseErrorResponse } from "../services/transaction.service";
import { authRateLimiter } from "../middleware/rateLimit.middleware";
import {
  searchCandidatesController,
  getBookingCandidatesController
} from "../controllers/owner.controller";

const router = Router();

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
const DOCUMENT_STORAGE_DIR = path.resolve(__dirname, "../../storage/worker-documents");

const RETRYABLE_PG_CODES = new Set(["40001", "40P01", "55P03", "57014"]);
const PERMANENT_PG_CODES = new Set(["23505", "23P01"]);
const E4_LOCK_TIMEOUT_MS = Number(process.env.E4_LOCK_TIMEOUT_MS) || 3000;
const E4_MAX_RETRIES = Number(process.env.E4_MAX_RETRIES) || 3;

interface ParsedMultipartFile {
  fieldName: string;
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}

interface ParsedMultipartResult {
  fields: Record<string, string>;
  file: ParsedMultipartFile | null;
}

function parseMultipartFormData(body: Buffer, contentType: string): ParsedMultipartResult | null {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) return null;

  const boundary = boundaryMatch[1] || boundaryMatch[2];
  if (!boundary) return null;

  const delimiter = Buffer.from(`--${boundary}`);
  const fields: Record<string, string> = {};
  let file: ParsedMultipartFile | null = null;

  let start = body.indexOf(delimiter);
  if (start === -1) return null;

  while (start !== -1) {
    start += delimiter.length;
    if (body.subarray(start, start + 2).equals(Buffer.from("--"))) break;
    if (body.subarray(start, start + 2).equals(Buffer.from("\r\n"))) start += 2;

    const nextBoundary = body.indexOf(delimiter, start);
    if (nextBoundary === -1) break;

    let part = body.subarray(start, nextBoundary);
    if (part.length >= 2 && part.subarray(part.length - 2).equals(Buffer.from("\r\n"))) {
      part = part.subarray(0, part.length - 2);
    }

    const headerEnd = part.indexOf(Buffer.from("\r\n\r\n"));
    if (headerEnd === -1) {
      start = nextBoundary;
      continue;
    }

    const headerText = part.subarray(0, headerEnd).toString("utf8");
    const content = part.subarray(headerEnd + 4);
    const nameMatch = headerText.match(/name="([^"]+)"/i);
    const filenameMatch = headerText.match(/filename="([^"]*)"/i);
    const typeMatch = headerText.match(/content-type:\s*([^\r\n;]+)/i);

    if (nameMatch && nameMatch[1]) {
      const fieldName = nameMatch[1];
      if (filenameMatch && filenameMatch[1] !== undefined) {
        if (!file && content.length > 0) {
          file = {
            fieldName,
            originalName: filenameMatch[1],
            mimeType: (typeMatch?.[1] || "application/octet-stream").trim().toLowerCase(),
            buffer: content
          };
        }
      } else {
        fields[fieldName] = content.toString("utf8");
      }
    }

    start = nextBoundary;
  }

  return { fields, file };
}

function detectDocumentFormat(buffer: Buffer): { ext: "pdf" | "jpg" | "png"; mime: string } | null {
  if (buffer.length < 5) return null;
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46 && buffer[4] === 0x2d) {
    return { ext: "pdf", mime: "application/pdf" };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: "png", mime: "image/png" };
  }
  return null;
}

function sanitizeDisplayFilename(rawName: string, fallbackExt: string): string {
  const base = path.basename(rawName || `document.${fallbackExt}`);
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  return (cleaned || `document.${fallbackExt}`).slice(0, 255);
}

function resolveOwnerId(req: Request): string {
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

function parseTimeToMinutes(timeVal: unknown): number | null {
  if (timeVal === null || timeVal === undefined) return null;

  if (timeVal instanceof Date) {
    if (Number.isNaN(timeVal.getTime())) return null;
    return timeVal.getUTCHours() * 60 + timeVal.getUTCMinutes() + timeVal.getUTCSeconds() / 60;
  }

  const str = String(timeVal).trim();
  if (!str) return null;

  if (str.includes("T") || str.includes("Z")) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) {
      return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
    }
  }

  const ampmMatch = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (ampmMatch) {
    let hours = Number(ampmMatch[1]);
    const minutes = Number(ampmMatch[2]);
    const seconds = Number(ampmMatch[3] || 0);
    const period = ampmMatch[4]!.toUpperCase();
    if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;
    if (period === "PM" && hours < 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;
    return hours * 60 + minutes + seconds / 60;
  }

  const h24Match = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (h24Match) {
    const hours = Number(h24Match[1]);
    const minutes = Number(h24Match[2]);
    const seconds = Number(h24Match[3] || 0);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;
    return hours * 60 + minutes + seconds / 60;
  }

  return null;
}

function parseTimeSlotRange(slotStr: string): { startMin: number; endMin: number } | null {
  const parts = slotStr.split(/\s*[-–—]\s*/);
  if (parts.length !== 2) return null;
  const startMin = parseTimeToMinutes(parts[0]);
  const endMin = parseTimeToMinutes(parts[1]);
  if (startMin === null || endMin === null || startMin >= endMin) return null;
  return { startMin, endMin };
}

function calculateScheduleHours(
  schedules: Array<{ slot_start: Date; slot_end: Date; break_duration_minutes?: number | null }>
): number {
  let totalMinutes = 0;
  for (const sch of schedules) {
    const startMin = parseTimeToMinutes(sch.slot_start);
    const endMin = parseTimeToMinutes(sch.slot_end);
    if (startMin === null || endMin === null) continue;
    let diff = endMin - startMin;
    if (diff < 0) diff += 24 * 60;
    const breakMin = Math.max(0, Number(sch.break_duration_minutes ?? 0));
    totalMinutes += Math.max(0, diff - breakMin);
  }
  return Number((totalMinutes / 60).toFixed(2));
}

function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

function formatTimeStr(timeVal: any): string {
  if (!timeVal) return "09:00 AM";

  if (timeVal instanceof Date) {
    if (Number.isNaN(timeVal.getTime())) return "-";
    const hours = timeVal.getUTCHours();
    const minutes = timeVal.getUTCMinutes();
    const ampm = hours >= 12 ? "PM" : "AM";
    const h12 = hours % 12 || 12;
    return `${String(h12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
  }

  const str = String(timeVal);
  if (str.includes("T") || str.includes("Z")) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const hours = d.getUTCHours();
      const minutes = d.getUTCMinutes();
      const ampm = hours >= 12 ? "PM" : "AM";
      const h12 = hours % 12 || 12;
      return `${String(h12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
    }
  }

  const parts = str.split(":");
  if (parts.length >= 2) {
    let hours = parseInt(parts[0] ?? "9", 10);
    const minutes = (parts[1] ?? "00").slice(0, 2);
    if (Number.isNaN(hours)) return str;
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${String(hours).padStart(2, "0")}:${minutes} ${ampm}`;
  }

  return str;
}

function extractPgErrorCode(error: any): string {
  const candidates = [
    error?.meta?.driverAdapterError?.cause?.code,
    error?.meta?.driverAdapterError?.code,
    error?.meta?.code,
    error?.cause?.code,
    error?.code
  ];
  for (const c of candidates) {
    if (typeof c === "string" && /^[0-9A-Z]{5}$/.test(c) && !c.startsWith("P")) {
      return c;
    }
  }
  const msg = String(error?.message || "").toLowerCase();
  if (msg.includes("lock timeout") || msg.includes("lock_not_available") || msg.includes("could not obtain lock")) {
    return "55P03";
  }
  if (msg.includes("deadlock detected")) return "40P01";
  if (msg.includes("could not serialize access")) return "40001";
  return "";
}

router.get("/list", async (_req: Request, res: Response) => {
  try {
    const owners = await prisma.service_owner.findMany({
      where: { is_verified: true },
      select: {
        owner_id: true,
        business_name: true,
        email: true,
        operating_area: true,
        is_verified: true
      },
      orderBy: { owner_id: "asc" }
    });
    res.json({ success: true, data: owners });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/register", authRateLimiter, async (req: Request, res: Response) => {
  try {
    const { business_name, email, phone, operating_area } = req.body ?? {};
    const cleanBusinessName = typeof business_name === "string" ? business_name.trim() : "";
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const cleanPhone = typeof phone === "string" ? phone.trim() : "";
    const cleanArea = typeof operating_area === "string" ? operating_area.trim() : "";

    if (cleanBusinessName.length < 3 || cleanBusinessName.length > 150) {
      return res.status(400).json({ success: false, message: "Registered business name must be between 3 and 150 characters." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 100) {
      return res.status(400).json({ success: false, message: "A valid contact email address is required." });
    }
    const cleanDigits = cleanPhone.replace(/\D/g, "");
    if (cleanDigits.length < 10 || cleanDigits.length > 15) {
      return res.status(400).json({ success: false, message: "A valid 10-15 digit business contact number is required." });
    }
    if (cleanArea.length < 3 || cleanArea.length > 150) {
      return res.status(400).json({ success: false, message: "Operating area must be between 3 and 150 characters." });
    }

    const existingEmail = await prisma.service_owner.findFirst({
      where: { email: { equals: cleanEmail, mode: "insensitive" } }
    });
    if (existingEmail) {
      return res.status(409).json({ success: false, message: "An enterprise account is already registered with this email address." });
    }

    const existingName = await prisma.service_owner.findFirst({
      where: { business_name: { equals: cleanBusinessName, mode: "insensitive" } }
    });
    if (existingName) {
      return res.status(409).json({ success: false, message: "An enterprise with this registered name already exists." });
    }

    const adminRecord = await prisma.admin.findFirst({ select: { admin_id: true } });
    if (!adminRecord) {
      return res.status(500).json({ success: false, message: "No active system administrator available for onboarding." });
    }

    const ownerId = `OWN-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;

    await runPrismaTransaction(async (tx: any) => {
      await tx.service_owner.create({
        data: {
          owner_id: ownerId,
          admin_id: adminRecord.admin_id,
          business_name: cleanBusinessName,
          email: cleanEmail,
          phone: cleanPhone,
          operating_area: cleanArea,
          is_verified: false,
          password_hash: null
        }
      });

      if (tx.audit_log?.create) {
        await tx.audit_log.create({
          data: {
            actor_id: ownerId,
            actor_role: "SERVICE_OWNER",
            action: "OWNER_REGISTRATION_SUBMITTED",
            target_role: "SERVICE_OWNER",
            target_id: ownerId,
            details: `Submitted enterprise application for '${cleanBusinessName}' pending Admin verification.`
          }
        });
      }
    });

    return res.status(201).json({
      success: true,
      message: "Enterprise application submitted. An administrator will verify your account and issue initial login credentials.",
      data: {
        owner_id: ownerId,
        business_name: cleanBusinessName,
        email: cleanEmail,
        operating_area: cleanArea,
        is_verified: false
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to submit enterprise registration.");
    return res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.post("/login", authRateLimiter, async (req: Request, res: Response) => {
  try {
    const { identifier, name, business_name, email, password, owner_id } = req.body ?? {};
    const rawIdentifier =
      (typeof identifier === "string" && identifier.trim()) ||
      (typeof name === "string" && name.trim()) ||
      (typeof business_name === "string" && business_name.trim()) ||
      (typeof email === "string" && email.trim()) ||
      "";
    const hasOwnerId = typeof owner_id === "string" && owner_id.trim().length > 0;

    if (!rawIdentifier && !hasOwnerId) {
      return res.status(400).json({
        success: false,
        message: "Registered name or email is required."
      });
    }

    if (typeof password !== "string" || !password) {
      return res.status(400).json({
        success: false,
        message: "Password is required."
      });
    }

    const ownerSelect = {
      owner_id: true,
      business_name: true,
      email: true,
      phone: true,
      operating_area: true,
      is_verified: true,
      password_hash: true
    };

    let owner: any = null;
    if (hasOwnerId) {
      owner = await prisma.service_owner.findUnique({
        where: { owner_id: String(owner_id).trim() },
        select: ownerSelect
      });
    } else if (prisma.service_owner.findMany) {
      const matches = await prisma.service_owner.findMany({
        where: {
          OR: [
            { email: { equals: rawIdentifier, mode: "insensitive" } },
            { business_name: { equals: rawIdentifier, mode: "insensitive" } }
          ]
        },
        select: ownerSelect
      });

      if (matches.length === 1) {
        owner = matches[0];
      } else if (matches.length > 1) {
        const exactEmail = matches.filter(
          (m: any) => String(m.email || "").toLowerCase() === rawIdentifier.toLowerCase()
        );
        if (exactEmail.length === 1) {
          owner = exactEmail[0];
        } else {
          return res.status(409).json({
            success: false,
            message: "Multiple enterprises share this registered name. Please sign in with your unique registered email address."
          });
        }
      }
    } else {
      owner = await prisma.service_owner.findFirst({
        where: { email: { equals: rawIdentifier, mode: "insensitive" } },
        select: ownerSelect
      });
    }

    if (!owner) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
    }

    const credential = await prisma.auth_credential?.findUnique?.({
      where: {
        role_user_id: {
          role: "SERVICE_OWNER",
          user_id: owner.owner_id
        }
      }
    });

    const storedHash = credential?.password_hash || owner.password_hash;
    if (!storedHash) {
      if (owner.is_verified !== true) {
        return res.status(403).json({
          success: false,
          message: "Service owner account is pending administrator verification."
        });
      }
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
    }

    const verification = await verifyPasswordWithLegacySupport(password, storedHash);
    if (!verification.valid) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
    }

    if (verification.needsUpgrade) {
      try {
        const newBcryptHash = await hashPassword(password);
        await runPrismaTransaction(async (tx: any) => {
          if (tx.auth_credential?.upsert) {
            await tx.auth_credential.upsert({
              where: {
                role_user_id: {
                  role: "SERVICE_OWNER",
                  user_id: owner.owner_id
                }
              },
              update: { password_hash: newBcryptHash },
              create: {
                role: "SERVICE_OWNER",
                user_id: owner.owner_id,
                password_hash: newBcryptHash
              }
            });
          }
          await tx.service_owner.update({
            where: { owner_id: owner.owner_id },
            data: { password_hash: newBcryptHash }
          });
        });
      } catch {}
    }

    if (owner.is_verified !== true) {
      return res.status(403).json({
        success: false,
        message: "Service owner account is pending administrator verification."
      });
    }

    const mustChangePassword = Boolean(credential?.must_change_password);
    const tokenVersion = typeof credential?.token_version === "number" ? credential.token_version : undefined;

    const token = generateToken({
      sub: owner.owner_id,
      role: "SERVICE_OWNER",
      ...(tokenVersion !== undefined ? { tv: tokenVersion } : {}),
      ...(mustChangePassword ? { pwd_change_only: true } : {})
    });

    return res.json({
      success: true,
      message: mustChangePassword
        ? "Temporary password verified. You must create a new password to continue."
        : `Welcome, ${owner.business_name}`,
      data: {
        owner_id: owner.owner_id,
        business_name: owner.business_name,
        email: owner.email,
        phone: owner.phone,
        operating_area: owner.operating_area,
        is_verified: true,
        role: "SERVICE_OWNER",
        must_change_password: mustChangePassword,
        token
      }
    });
  } catch (error: any) {
    const status = error.statusCode || 500;
    return res.status(status).json({
      success: false,
      message: error.message || "Authentication service error."
    });
  }
});

router.use(authenticateToken);
router.use(authorizeRoles("SERVICE_OWNER"));

router.post("/change-password", authRateLimiter, async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const { current_password, new_password, confirm_password } = req.body ?? {};

    if (typeof current_password !== "string" || !current_password) {
      return res.status(400).json({ success: false, message: "Current or temporary password is required." });
    }

    const strength = validateStrongPassword(new_password, confirm_password, current_password);
    if (!strength.valid) {
      return res.status(400).json({ success: false, message: strength.errors[0], errors: strength.errors });
    }

    const owner = await prisma.service_owner.findUnique({
      where: { owner_id: ownerId },
      select: { owner_id: true, business_name: true, email: true, phone: true, operating_area: true, is_verified: true, password_hash: true }
    });
    if (!owner) {
      return res.status(404).json({ success: false, message: "Service Owner not found." });
    }

    const cred = await prisma.auth_credential.findUnique({
      where: { role_user_id: { role: "SERVICE_OWNER", user_id: ownerId } }
    });

    const activeHash = cred?.password_hash || owner.password_hash;
    const verification = await verifyPasswordWithLegacySupport(current_password, activeHash);
    if (!verification.valid) {
      return res.status(401).json({ success: false, message: "Current or temporary password is incorrect." });
    }

    const newHash = await hashPassword(new_password);
    const nextVersion = ((cred?.token_version as number) || 1) + 1;

    await runPrismaTransaction(async (tx: any) => {
      await tx.auth_credential.upsert({
        where: { role_user_id: { role: "SERVICE_OWNER", user_id: ownerId } },
        update: {
          password_hash: newHash,
          login_identifier: owner.email.toLowerCase(),
          must_change_password: false,
          password_updated_at: new Date(),
          token_version: nextVersion
        },
        create: {
          role: "SERVICE_OWNER",
          user_id: ownerId,
          password_hash: newHash,
          login_identifier: owner.email.toLowerCase(),
          must_change_password: false,
          password_updated_at: new Date(),
          token_version: nextVersion
        }
      });

      await tx.service_owner.update({
        where: { owner_id: ownerId },
        data: { password_hash: newHash }
      });

      if (tx.audit_log?.create) {
        await tx.audit_log.create({
          data: {
            actor_id: ownerId,
            actor_role: "SERVICE_OWNER",
            action: "OWNER_PASSWORD_CHANGED",
            target_role: "SERVICE_OWNER",
            target_id: ownerId,
            details: `Owner changed password (${cred?.must_change_password ? "temporary password replaced" : "self-service change"}).`
          }
        });
      }
    });

    const freshToken = generateToken({
      sub: owner.owner_id,
      role: "SERVICE_OWNER",
      tv: nextVersion
    });

    return res.json({
      success: true,
      message: "Password updated successfully.",
      data: {
        owner_id: owner.owner_id,
        business_name: owner.business_name,
        email: owner.email,
        phone: owner.phone,
        operating_area: owner.operating_area,
        is_verified: true,
        role: "SERVICE_OWNER",
        must_change_password: false,
        token: freshToken
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to update password.");
    return res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.post("/candidates/search", searchCandidatesController);
router.get("/requests/:booking_id/candidates", getBookingCandidatesController);

router.get("/me", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const owner = await prisma.service_owner.findUnique({
      where: { owner_id: ownerId },
      include: {
        worker: { where: { is_active: true } },
        service: true
      }
    });

    if (!owner) {
      return res.status(404).json({ success: false, message: "Service Owner not found." });
    }

    const { password_hash: _passwordHash, ...safeOwner } = owner as any;

    res.json({
      success: true,
      data: {
        ...safeOwner,
        worker_count: owner.worker.length,
        service_count: owner.service.length
      }
    });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

router.get("/workers", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const workers = await prisma.worker.findMany({
      where: {
        owner_id: ownerId,
        is_active: true
      },
      include: {
        worker_skill: true,
        worker_schedule: true,
        worker_registration_request: {
          select: { address: true }
        },
        assignment: {
          include: {
            booking: true
          }
        }
      },
      orderBy: { worker_id: "asc" }
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const startOfToday = new Date(`${todayStr}T00:00:00.000Z`);
    const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);

    const formattedWorkers = workers.map((w) => {
      const skills = w.worker_skill.map(s => s.skill_name);
      let dailyWorkingTime = "Not scheduled";
      let totalWorkingHours = 0;
      let assignedTimeSlot = "Not scheduled";

      if (w.worker_schedule && w.worker_schedule.length > 0) {
        const first = w.worker_schedule[0];
        const last = w.worker_schedule[w.worker_schedule.length - 1];
        if (first && last) {
          dailyWorkingTime = `${formatTimeStr(first.slot_start)} – ${formatTimeStr(last.slot_end)}`;
          assignedTimeSlot = `${formatTimeStr(first.slot_start)} – ${formatTimeStr(first.slot_end)}`;
          totalWorkingHours = calculateScheduleHours(w.worker_schedule);
        }
      }

      const assignments = w.assignment || [];
      const completedJobs = assignments.filter(
        a => a.work_status === "Completed" || a.booking?.status === "Completed"
      ).length;
      const pendingOrOngoing = assignments.filter(
        a =>
          a.booking?.status !== "Cancelled" &&
          a.booking?.status !== "Completed" &&
          (a.work_status === "In_Progress" || a.work_status === "Scheduled")
      ).length;

      const bookingsToday = assignments.filter(a => {
        if (!a.booking?.slot_start || a.booking.status === "Cancelled") return false;
        const bookingDate = new Date(a.booking.slot_start);
        return bookingDate >= startOfToday && bookingDate < endOfToday;
      }).length;

      const maxDailyCapacity = 5;
      const remainingSlots = Math.max(0, maxDailyCapacity - bookingsToday);

      let remainingAvailability = `Available (${remainingSlots} slots remaining)`;
      if (w.worker_schedule.length === 0) {
        remainingAvailability = "No Schedule Configured";
      } else if (remainingSlots === 0) {
        remainingAvailability = "Fully Occupied";
      } else if (pendingOrOngoing > 0) {
        remainingAvailability = `On Job (${remainingSlots} slots remaining)`;
      }

      const workloadScore = (bookingsToday * 2) + pendingOrOngoing;

      return {
        worker_id: w.worker_id,
        name: w.name,
        phone: w.phone,
        address: w.worker_registration_request?.address || "Not on file",
        verification_status: w.is_verified ? "Verified" : "Pending",
        is_verified: Boolean(w.is_verified),
        is_active: Boolean(w.is_active),
        skills,
        daily_working_time: dailyWorkingTime,
        total_working_hours: totalWorkingHours,
        assigned_time_slot: assignedTimeSlot,
        bookings_today: bookingsToday,
        completed_jobs: completedJobs,
        pending_jobs: pendingOrOngoing,
        remaining_availability: remainingAvailability,
        total_workload: `${workloadScore} Work Units (${bookingsToday} bookings, ${pendingOrOngoing} ongoing)`,
        workload_score: workloadScore
      };
    });

    res.json({ success: true, data: formattedWorkers });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

router.get("/workers/eligible", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const serviceType = typeof req.query.service_type === "string" ? req.query.service_type.trim().toLowerCase() : "";
    const timeSlotRaw = typeof req.query.time_slot === "string" ? req.query.time_slot.trim() : "";
    const dateQuery = typeof req.query.date === "string" ? req.query.date.trim() : "";
    const bookingIdQuery = typeof req.query.booking_id === "string" ? req.query.booking_id.trim() : "";

    if (dateQuery && !isValidIsoDate(dateQuery)) {
      return res.status(400).json({ success: false, message: "Invalid date format. Use YYYY-MM-DD." });
    }

    let requestedRange = timeSlotRaw ? parseTimeSlotRange(timeSlotRaw) : null;
    if (timeSlotRaw && !requestedRange) {
      return res.status(400).json({
        success: false,
        message: "Invalid time_slot format. Expected e.g. '09:00 AM – 11:00 AM'."
      });
    }

    let windowStart: Date | null = null;
    let windowEnd: Date | null = null;
    let targetDayName: string | null = null;
    let targetServiceCategory: string | null = null;

    if (bookingIdQuery) {
      const targetBooking = await prisma.booking.findFirst({
        where: { booking_id: bookingIdQuery, owner_id: ownerId },
        select: {
          slot_start: true,
          slot_end: true,
          service: { select: { service_category: true } }
        }
      });

      if (!targetBooking) {
        return res.status(404).json({ success: false, message: "Booking not found." });
      }

      targetServiceCategory = targetBooking.service?.service_category?.toLowerCase() ?? null;
      windowStart = new Date(targetBooking.slot_start);
      windowEnd = new Date(targetBooking.slot_end);
      const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      targetDayName = dayNames[windowStart.getUTCDay()] ?? null;

      if (!requestedRange) {
        const sMin = parseTimeToMinutes(windowStart);
        const eMin = parseTimeToMinutes(windowEnd);
        if (sMin !== null && eMin !== null && sMin < eMin) {
          requestedRange = { startMin: sMin, endMin: eMin };
        }
      }
    } else if (requestedRange) {
      const effectiveDate = dateQuery || new Date().toISOString().slice(0, 10);
      const baseMs = new Date(`${effectiveDate}T00:00:00.000Z`).getTime();
      windowStart = new Date(baseMs + requestedRange.startMin * 60 * 1000);
      windowEnd = new Date(baseMs + requestedRange.endMin * 60 * 1000);
      const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      targetDayName = dayNames[new Date(`${effectiveDate}T00:00:00.000Z`).getUTCDay()] ?? null;
    }

    const workers = await prisma.worker.findMany({
      where: {
        owner_id: ownerId,
        is_active: true,
        is_verified: true
      },
      include: {
        worker_skill: true,
        worker_schedule: true,
        assignment: {
          include: { booking: true }
        }
      },
      orderBy: { worker_id: "asc" }
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const startOfToday = new Date(`${todayStr}T00:00:00.000Z`);
    const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);

    const eligibleWorkers = [];

    for (const w of workers) {
      const skills = w.worker_skill.map(s => s.skill_name.toLowerCase());
      const workerTypeLower = w.worker_type.toLowerCase();

      let matchesService = true;
      if (serviceType || targetServiceCategory) {
        const serviceTokens = serviceType.split(/[^a-z0-9]+/).filter(t => t.length >= 3);
        const hasTokenMatch = skills.some(skill => {
          if (serviceType && (serviceType.includes(skill) || skill.includes(serviceType))) return true;
          const skillTokens = skill.split(/[^a-z0-9]+/).filter(t => t.length >= 3);
          return skillTokens.some(st => serviceTokens.includes(st));
        });
        const matchesCategory = Boolean(targetServiceCategory && workerTypeLower === targetServiceCategory);
        const matchesDomainKeyword =
          (workerTypeLower === "electrician" && /(electric|switch|fan|wire|wiring|mcb|light|inverter|panel)/.test(serviceType)) ||
          (workerTypeLower === "plumber" && /(plumb|pipe|valve|tap|tank|leak|drain|sanitary)/.test(serviceType)) ||
          (workerTypeLower === "technician" && /(ac|hvac|cool|fridge|refrigerator|wash|microwave|appliance|ups|tech)/.test(serviceType));

        matchesService = hasTokenMatch || matchesCategory || matchesDomainKeyword;
      }

      const schedules = w.worker_schedule || [];
      let slotDisplay = "Not scheduled";
      if (schedules.length > 0 && schedules[0]) {
        slotDisplay = `${formatTimeStr(schedules[0].slot_start)} – ${formatTimeStr(schedules[0].slot_end)}`;
      }

      let matchesTimeSlot = !requestedRange;
      if (requestedRange) {
        matchesTimeSlot = schedules.some(sch => {
          if (sch.availability && sch.availability.toLowerCase() !== "available") return false;
          if (targetDayName && sch.working_days) {
            const days = sch.working_days.split(",").map(d => d.trim().toLowerCase());
            if (days.length > 0 && !days.includes(targetDayName.toLowerCase())) return false;
          }
          const schStart = parseTimeToMinutes(sch.slot_start);
          const schEnd = parseTimeToMinutes(sch.slot_end);
          if (schStart === null || schEnd === null) return false;
          return schStart <= requestedRange.startMin && schEnd >= requestedRange.endMin;
        });
      }

      const assignments = w.assignment || [];
      let hasOverlap = false;
      if (windowStart && windowEnd) {
        hasOverlap = assignments.some(a => {
          if (!a.booking || a.booking_id === bookingIdQuery) return false;
          if (a.booking.status === "Cancelled") return false;
          const workStatus = a.work_status ?? "Scheduled";
          if (workStatus !== "Scheduled" && workStatus !== "In_Progress") return false;
          const bStart = new Date(a.booking.slot_start);
          const bEnd = new Date(a.booking.slot_end);
          return bStart < windowEnd! && bEnd > windowStart!;
        });
      }

      if (matchesService && matchesTimeSlot && !hasOverlap) {
        const completedJobs = assignments.filter(
          a => a.work_status === "Completed" || a.booking?.status === "Completed"
        ).length;
        const pendingJobs = assignments.filter(
          a =>
            a.booking?.status !== "Cancelled" &&
            a.booking?.status !== "Completed" &&
            (a.work_status === "In_Progress" || a.work_status === "Scheduled")
        ).length;
        const bookingsToday = assignments.filter(a => {
          if (!a.booking?.slot_start || a.booking.status === "Cancelled") return false;
          const bookingDate = new Date(a.booking.slot_start);
          return bookingDate >= startOfToday && bookingDate < endOfToday;
        }).length;

        const workloadScore = (bookingsToday * 3) + (pendingJobs * 2);
        eligibleWorkers.push({
          worker_id: w.worker_id,
          name: w.name,
          phone: w.phone,
          is_verified: Boolean(w.is_verified),
          skills: w.worker_skill.map(s => s.skill_name),
          assigned_time_slot: slotDisplay,
          bookings_today: bookingsToday,
          completed_jobs: completedJobs,
          pending_jobs: pendingJobs,
          workload_score: workloadScore,
          workload_label: `${workloadScore} Work Units (${bookingsToday} jobs today, ${pendingJobs} active)`
        });
      }
    }

    eligibleWorkers.sort((a, b) =>
      b.workload_score - a.workload_score ||
      b.bookings_today - a.bookings_today ||
      b.pending_jobs - a.pending_jobs ||
      a.worker_id.localeCompare(b.worker_id)
    );

    const rankedWithRank = eligibleWorkers.map((w, idx) => ({
      ...w,
      rank: idx + 1,
      is_recommended_for_distribution: idx === eligibleWorkers.length - 1
    }));

    res.json({
      success: true,
      filters_applied: { service_type: serviceType, time_slot: timeSlotRaw.toLowerCase() },
      total_eligible: rankedWithRank.length,
      data: rankedWithRank
    });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

router.get("/attendance", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const dateQuery: string =
      typeof req.query.date === "string" && req.query.date.length > 0
        ? req.query.date
        : new Date().toISOString().slice(0, 10);

    if (!isValidIsoDate(dateQuery)) {
      return res.status(400).json({
        success: false,
        message: "Invalid date format. Use YYYY-MM-DD."
      });
    }

    const workers = await prisma.worker.findMany({
      where: { owner_id: ownerId, is_active: true },
      include: { worker_schedule: true },
      orderBy: { worker_id: "asc" }
    });

    const workerIds = workers.map(w => w.worker_id);
    const attRes = await pool.query(
      `SELECT * FROM worker_attendance WHERE worker_id = ANY($1) AND attendance_date = $2`,
      [workerIds, dateQuery]
    );

    const attMap = new Map<string, any>();
    attRes.rows.forEach(r => attMap.set(r.worker_id, r));

    const groups: Record<string, any[]> = {};
    let presentWorkers = 0;
    let absentWorkers = 0;
    let notMarkedWorkers = 0;
    let currentlyWorking = 0;
    let onLeaveWorkers = 0;
    let inactiveWorkers = 0;

    workers.forEach(w => {
      let timeSlot = "Not Scheduled";
      if (w.worker_schedule && w.worker_schedule.length > 0 && w.worker_schedule[0]) {
        timeSlot = `${formatTimeStr(w.worker_schedule[0].slot_start)} – ${formatTimeStr(w.worker_schedule[0].slot_end)}`;
      }

      const record = attMap.get(w.worker_id);
      let status = "Not Marked";
      let checkIn = "-";
      let checkOut = "-";
      let hoursWorked = "-";

      if (record) {
        const rawCheckIn = record.check_in ?? record.check_in_time ?? null;
        const rawCheckOut = record.check_out ?? record.check_out_time ?? null;
        checkIn = rawCheckIn ? formatTimeStr(rawCheckIn) : "-";
        checkOut = rawCheckOut ? formatTimeStr(rawCheckOut) : "-";

        const dbStatus = String(record.status);
        if (dbStatus === "Present") {
          if (rawCheckIn && !rawCheckOut) {
            status = "In Progress";
            currentlyWorking++;
          } else {
            status = "Present";
            presentWorkers++;
          }
        } else if (dbStatus === "Absent") {
          status = "Absent";
          absentWorkers++;
        } else if (dbStatus === "On_Leave") {
          status = "On Leave";
          onLeaveWorkers++;
        } else if (dbStatus === "Inactive") {
          status = "Inactive";
          inactiveWorkers++;
        } else {
          status = "Not Marked";
          notMarkedWorkers++;
        }

        if (rawCheckIn && rawCheckOut) {
          const startMinutes = parseTimeToMinutes(rawCheckIn);
          const endMinutes = parseTimeToMinutes(rawCheckOut);
          if (startMinutes !== null && endMinutes !== null) {
            let durationMinutes = endMinutes - startMinutes;
            if (durationMinutes < 0) durationMinutes += 24 * 60;
            hoursWorked = `${(durationMinutes / 60).toFixed(2)} Hours`;
          }
        } else if (rawCheckIn && !rawCheckOut) {
          hoursWorked = "In Progress";
        }
      } else {
        status = "Not Marked";
        notMarkedWorkers++;
      }

      const timeSlotGroup = groups[timeSlot] ?? (groups[timeSlot] = []);
      timeSlotGroup.push({
        worker_id: w.worker_id,
        name: w.name,
        assigned_time_slot: timeSlot,
        attendance_status: status,
        check_in_time: checkIn,
        check_out_time: checkOut,
        actual_hours_worked: hoursWorked,
        attendance_date: dateQuery
      });
    });

    res.json({
      success: true,
      date: dateQuery,
      summary: {
        total_workers: workers.length,
        present_workers: presentWorkers,
        absent_workers: absentWorkers,
        not_marked: notMarkedWorkers,
        currently_working: currentlyWorking,
        on_leave_workers: onLeaveWorkers,
        inactive_workers: inactiveWorkers
      },
      grouped_attendance: groups
    });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

router.get("/requests", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);

    const bookings = await prisma.booking.findMany({
      where: { owner_id: ownerId },
      include: {
        customer: true,
        service: true,
        review: {
          select: { review_id: true, rating: true, comment: true, created_at: true }
        },
        assignment: {
          include: { worker: true }
        }
      },
      orderBy: { created_at: "desc" }
    });

    const requests = bookings.map((b: any) => {
      const preferredDate = b.slot_start ? new Date(b.slot_start).toISOString().split("T")[0] : null;
      const timeSlot = b.slot_start && b.slot_end
        ? `${formatTimeStr(b.slot_start)} – ${formatTimeStr(b.slot_end)}`
        : "Not scheduled";

      return {
        booking_id: b.booking_id,
        request_id: b.booking_id,
        customer_name: b.customer?.name || "Unknown Customer",
        customer_phone: b.customer?.phone || "-",
        customer_address: b.customer?.address || "-",
        service_name: b.service?.service_name || "Service",
        service_id: b.service_id,
        price: b.service?.price !== undefined && b.service?.price !== null ? Number(b.service.price) : 0,
        preferred_date: preferredDate,
        preferred_time_slot: timeSlot,
        slot_start: b.slot_start ? new Date(b.slot_start).toISOString() : null,
        slot_end: b.slot_end ? new Date(b.slot_end).toISOString() : null,
        description: b.custom_description || b.service?.description || "",
        status: b.status || "Pending",
        created_at: b.created_at ? new Date(b.created_at).toLocaleString("en-GB") : null,
        assigned_worker: b.assignment ? {
          worker_id: b.assignment.worker_id,
          name: b.assignment.worker?.name,
          phone: b.assignment.worker?.phone,
          work_status: b.assignment.work_status
        } : null,
        review: b.review ? {
          review_id: b.review.review_id,
          rating: Number(b.review.rating),
          comment: b.review.comment || "",
          created_at: b.review.created_at
        } : null
      };
    });

    res.json({ success: true, data: requests });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

async function executeAssignmentTransaction(
  bookingId: string,
  worker_id: string,
  authenticatedOwnerId: string
): Promise<{ status: number; message: string; data: any }> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${E4_LOCK_TIMEOUT_MS}ms'`);

      // Lock booking and worker rows in deterministic lexicographical order to prevent deadlocks
      const ids = [
        { type: "booking", id: bookingId },
        { type: "worker", id: worker_id }
      ].sort((a, b) => a.id.localeCompare(b.id));

      for (const lock of ids) {
        if (lock.type === "booking") {
          await tx.$queryRaw`
            SELECT booking_id FROM booking
            WHERE booking_id = ${bookingId}
            FOR UPDATE
          `;
        } else {
          await tx.$queryRaw`
            SELECT worker_id FROM worker
            WHERE worker_id = ${worker_id}
            FOR UPDATE
          `;
        }
      }

      const booking = await tx.booking.findUnique({ where: { booking_id: bookingId } });
      if (!booking) {
        return { status: 404, message: "Customer request not found.", data: null };
      }

      const worker = await tx.worker.findUnique({ where: { worker_id } });
      if (!worker) {
        return { status: 404, message: "Worker not found.", data: null };
      }

      if (booking.owner_id !== authenticatedOwnerId) {
        return { status: 403, message: "Forbidden: Booking belongs to another service owner.", data: null };
      }

      if (worker.owner_id !== authenticatedOwnerId) {
        return { status: 403, message: "Forbidden: Worker belongs to another service owner.", data: null };
      }

      if (worker.is_active !== true || worker.is_verified !== true) {
        return { status: 409, message: "Worker is inactive or not verified.", data: null };
      }

      if (booking.status !== "Pending" && booking.status !== "Assigned") {
        return { status: 409, message: `Cannot assign a worker because the booking status is '${booking.status}'.`, data: null };
      }

      if (booking.slot_start >= booking.slot_end) {
        return { status: 400, message: "Booking has an invalid time slot range.", data: null };
      }

      const existingAssignment = await tx.assignment.findUnique({ where: { booking_id: bookingId } });
      if (existingAssignment && existingAssignment.work_status && existingAssignment.work_status !== "Scheduled") {
        return { status: 409, message: "Cannot reassign a booking that is already in progress or completed.", data: null };
      }

      // Half-open interval [start, end) overlap guard under active row locks
      const conflicts = await tx.$queryRaw<Array<{ assignment_id: string }>>`
        SELECT a.assignment_id
        FROM assignment a
        JOIN booking b
          ON b.booking_id = a.booking_id
        WHERE a.worker_id = ${worker_id}
          AND a.booking_id <> ${bookingId}
          AND COALESCE(b.status::text, 'Pending') <> 'Cancelled'
          AND COALESCE(a.work_status::text, 'Scheduled') IN ('Scheduled', 'In-Progress')
          AND b.slot_start < ${booking.slot_end}
          AND b.slot_end > ${booking.slot_start}
        LIMIT 1
      `;

      if (conflicts.length > 0) {
        return {
          status: 409,
          message: "Worker already has an assignment during this time slot.",
          data: null
        };
      }

      const assignmentId = existingAssignment
        ? existingAssignment.assignment_id
        : `ASG-${randomUUID().replace(/-/g, "").slice(0, 12)}`;

      await tx.assignment.upsert({
        where: { booking_id: bookingId },
        create: {
          assignment_id: assignmentId,
          booking_id: bookingId,
          worker_id,
          work_status: "Scheduled"
        },
        update: {
          worker_id,
          work_status: "Scheduled",
          assigned_at: new Date()
        }
      });

      await tx.booking.update({
        where: { booking_id: bookingId },
        data: { status: "Assigned" }
      });

      return {
        status: 200,
        message: "Worker successfully assigned.",
        data: {
          booking_id: bookingId,
          worker_id: worker.worker_id,
          worker_name: worker.name,
          new_status: "Assigned"
        }
      };
    },
    {
      maxWait: 5000,
      timeout: E4_LOCK_TIMEOUT_MS + 7000
    }
  );
}

router.post("/requests/:booking_id/assign", async (req: Request, res: Response) => {
  const bookingId = getSingleParam(req.params.booking_id);
  const rawWorkerId = req.body?.worker_id;
  const worker_id = typeof rawWorkerId === "string" ? rawWorkerId.trim() : "";

  let authenticatedOwnerId: string;
  try {
    authenticatedOwnerId = resolveOwnerId(req);
  } catch (err: any) {
    return res.status(err.statusCode || 401).json({ success: false, message: err.message });
  }

  if (!bookingId) {
    return res.status(400).json({ success: false, message: "Invalid booking ID" });
  }

  if (!worker_id) {
    return res.status(400).json({ success: false, message: "Valid Worker ID is required." });
  }

  let lastError: any = null;

  for (let attempt = 0; attempt <= E4_MAX_RETRIES; attempt++) {
    try {
      const result = await executeAssignmentTransaction(bookingId, worker_id, authenticatedOwnerId);
      if (result.status !== 200 || result.data === null) {
        return res.status(result.status).json({ success: false, message: result.message });
      }
      return res.status(200).json({ success: true, message: result.message, data: result.data });
    } catch (error: any) {
      lastError = error;
      const pgCode = extractPgErrorCode(error);

      if (PERMANENT_PG_CODES.has(pgCode)) {
        return res.status(409).json({
          success: false,
          message: "Assignment conflict: a concurrent operation completed first."
        });
      }

      if (RETRYABLE_PG_CODES.has(pgCode) && attempt < E4_MAX_RETRIES) {
        const jitter = Math.floor(Math.random() * 50);
        const delay = Math.min(100 * Math.pow(2, attempt) + jitter, 2000);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }

      break;
    }
  }

  const pgCode = extractPgErrorCode(lastError);
  if (pgCode === "55P03") {
    return res.status(423).json({
      success: false,
      message: "Resource is temporarily locked. Please try again shortly."
    });
  }
  if (pgCode === "40P01" || pgCode === "40001") {
    return res.status(503).json({
      success: false,
      message: "Temporary contention detected. Please retry."
    });
  }

  const formatted = formatDatabaseErrorResponse(lastError, "Assignment transaction failed.");
  return res.status(formatted.statusCode).json({ success: false, message: formatted.message });
});

router.post("/workers/request-add", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const {
      worker_name,
      phone,
      address,
      skills,
      start_time,
      end_time,
      working_hours,
      notes
    } = req.body;

    const trimmedName = String(worker_name || "").trim();
    if (!trimmedName || trimmedName.length < 2 || trimmedName.length > 60) {
      return res.status(400).json({
        success: false,
        message: "Worker full name is required and must be between 2 and 60 characters."
      });
    }
    if (!/^[a-zA-Z\s.'-]+$/.test(trimmedName)) {
      return res.status(400).json({
        success: false,
        message: "Worker name can only contain letters, spaces, dots, and hyphens."
      });
    }

    const rawPhone = String(phone || "").trim();
    const cleanDigits = rawPhone.replace(/^(\+91|0)/, "").replace(/\D/g, "");
    if (cleanDigits.length !== 10) {
      return res.status(400).json({
        success: false,
        message: `Phone number must be exactly 10 digits (received ${cleanDigits.length} digits).`
      });
    }
    if (!/^[6-9]/.test(cleanDigits)) {
      return res.status(400).json({
        success: false,
        message: "Indian mobile phone number must begin with 6, 7, 8, or 9."
      });
    }
    const formattedPhone = `+91 ${cleanDigits.slice(0, 5)} ${cleanDigits.slice(5)}`;

    const trimmedAddress = String(address || "").trim();
    if (!trimmedAddress || trimmedAddress.length < 5) {
      return res.status(400).json({
        success: false,
        message: "Residential address must be at least 5 characters long."
      });
    }

    const hoursVal = parseInt(working_hours, 10);
    if (isNaN(hoursVal) || hoursVal < 4 || hoursVal > 12) {
      return res.status(400).json({
        success: false,
        message: "Daily working hours must be an integer between 4 and 12."
      });
    }

    const rawSkillList = Array.isArray(skills) ? skills : String(skills || "").split(",");
    const skillList = rawSkillList.map((s: any) => String(s).trim()).filter(Boolean);
    if (skillList.length === 0) {
      return res.status(400).json({
        success: false,
        message: "At least one qualified skill or service must be provided."
      });
    }

    const startTimeVal = start_time || "09:00:00";
    const endTimeVal = end_time || "17:00:00";
    if (startTimeVal >= endTimeVal) {
      return res.status(400).json({
        success: false,
        message: "Daily working end time must be later than start time."
      });
    }

    const adminRecord = await prisma.admin.findFirst({ select: { admin_id: true } });
    const adminId = adminRecord?.admin_id;
    if (!adminId) {
      return res.status(500).json({ success: false, message: "No active administrator configured." });
    }

    const requestId = `REQ-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;

    let proposedType: "Electrician" | "Technician" | "Plumber" = "Electrician";
    const sLower = (skillList.join(" ") + " " + trimmedName).toLowerCase();
    if (sLower.includes("plumb") || sLower.includes("pipe")) proposedType = "Plumber";
    else if (sLower.includes("tech") || sLower.includes("ac") || sLower.includes("appl")) proposedType = "Technician";

    const txResult = await withTransactionRetry(async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s';");
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('OWNER_FLEET_' || $1)::bigint);`, [String(ownerId)]);

        const activeRes = await client.query(
          `SELECT COUNT(*)::int AS count FROM worker WHERE owner_id = $1 AND is_active = true;`,
          [ownerId]
        );
        const pendingRes = await client.query(
          `SELECT COUNT(*)::int AS count FROM worker_registration_request WHERE owner_id = $1 AND status = 'Pending';`,
          [ownerId]
        );

        const activeCount = Number(activeRes.rows[0]?.count) || 0;
        const pendingCount = Number(pendingRes.rows[0]?.count) || 0;

        if (activeCount >= 6) {
          await client.query("ROLLBACK");
          return {
            status: 409,
            body: {
              success: false,
              message: "Workforce capacity limit reached: Service Owner already has the maximum of 6 active workers."
            }
          };
        }

        if (activeCount + pendingCount >= 6) {
          await client.query("ROLLBACK");
          return {
            status: 409,
            body: {
              success: false,
              message: `Workforce capacity limit reached: ${activeCount} active workers and ${pendingCount} pending registration requests already reach the 6-worker maximum.`
            }
          };
        }

        await client.query(`
          INSERT INTO worker_registration_request 
          (request_id, owner_id, admin_id, applicant_name, applicant_phone, proposed_worker_type, worker_name, phone, address, skills, start_time, end_time, working_hours, notes, status, submitted_at)
          VALUES ($1, $2, $3, $4, $5, $6, $4, $5, $7, $8, $9, $10, $11, $12, 'Pending', CURRENT_TIMESTAMP)
        `, [requestId, ownerId, adminId, trimmedName, formattedPhone, proposedType, trimmedAddress, skillList, startTimeVal, endTimeVal, hoursVal, notes || ""]);

        await client.query("COMMIT");
        return {
          status: 200,
          body: {
            success: true,
            message: `Worker addition request for '${trimmedName}' submitted to Administrator for formal approval.`,
            data: {
              request_id: requestId,
              status: "Pending"
            }
          }
        };
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    });

    return res.status(txResult.status).json(txResult.body);
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to submit worker addition request.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.get("/workers/requests", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const result = await pool.query(
      `SELECT * FROM worker_registration_request WHERE owner_id = $1 ORDER BY submitted_at DESC`,
      [ownerId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

async function resolveWorkerAndRequestForDoc(
  ownerId: string,
  userRole: string | undefined,
  rawWorkerId: unknown,
  rawRequestId: unknown
): Promise<{ workerId: string | null; requestId: string }> {
  let resolvedWorkerId: string | null = rawWorkerId ? String(rawWorkerId).trim() : null;

  if (resolvedWorkerId) {
    const worker = await prisma.worker.findFirst({
      where: {
        worker_id: resolvedWorkerId,
        ...(userRole === "SERVICE_OWNER" ? { owner_id: ownerId } : {})
      },
      select: { worker_id: true }
    });

    if (!worker) {
      const err: any = new Error("Worker not found under this service owner.");
      err.statusCode = 404;
      throw err;
    }
  }

  let targetRequestId: string | null = null;

  if (rawRequestId) {
    const explicitReq = await pool.query(
      `SELECT request_id, owner_id, worker_id FROM worker_registration_request WHERE request_id = $1;`,
      [String(rawRequestId).trim()]
    );
    if (explicitReq.rows.length === 0) {
      const err: any = new Error("Specified worker registration request was not found.");
      err.statusCode = 404;
      throw err;
    }
    const reqRow = explicitReq.rows[0];
    if (userRole === "SERVICE_OWNER" && reqRow.owner_id !== ownerId) {
      const err: any = new Error("Unauthorized: Registration request belongs to another service owner.");
      err.statusCode = 403;
      throw err;
    }
    if (resolvedWorkerId && reqRow.worker_id && reqRow.worker_id !== resolvedWorkerId) {
      const err: any = new Error("Specified registration request does not belong to the selected worker.");
      err.statusCode = 400;
      throw err;
    }
    targetRequestId = reqRow.request_id;
    if (!resolvedWorkerId && reqRow.worker_id) {
      resolvedWorkerId = reqRow.worker_id;
    }
  } else if (resolvedWorkerId) {
    const workerReq = await pool.query(
      `SELECT request_id FROM worker_registration_request WHERE worker_id = $1 AND owner_id = $2 ORDER BY submitted_at DESC LIMIT 1;`,
      [resolvedWorkerId, ownerId]
    );
    if (workerReq.rows.length > 0) {
      targetRequestId = workerReq.rows[0].request_id;
    }
  }

  if (!targetRequestId) {
    const err: any = new Error("No registration request found for this worker. Submit a registration request or provide its request_id.");
    err.statusCode = 400;
    throw err;
  }

  return { workerId: resolvedWorkerId, requestId: targetRequestId };
}

router.post(
  "/workers/submit-document",
  express.raw({ type: "multipart/form-data", limit: "6mb" }),
  async (req: Request, res: Response) => {
    let writtenFilePath: string | null = null;

    try {
      const ownerId = resolveOwnerId(req);
      const contentType = String(req.headers["content-type"] || "");

      let rawWorkerId: unknown;
      let rawRequestId: unknown;
      let rawDocType: unknown;
      let documentNumber: unknown;
      let fileName: string | undefined;
      let fileUrl: string | undefined;
      let uploadedFile: ParsedMultipartFile | null = null;
      let detectedExt: "pdf" | "jpg" | "png" | null = null;

      if (contentType.toLowerCase().includes("multipart/form-data")) {
        if (!Buffer.isBuffer(req.body)) {
          return res.status(400).json({ success: false, message: "Malformed multipart form-data payload." });
        }
        const parsed = parseMultipartFormData(req.body, contentType);
        if (!parsed) {
          return res.status(400).json({ success: false, message: "Malformed multipart form-data payload." });
        }

        rawWorkerId = parsed.fields.worker_id;
        rawRequestId = parsed.fields.request_id;
        rawDocType = parsed.fields.doc_type;
        documentNumber = parsed.fields.document_number;
        uploadedFile = parsed.file;

        if ((!rawWorkerId && !rawRequestId) || !rawDocType || typeof rawDocType !== "string" || !rawDocType.trim()) {
          return res.status(400).json({
            success: false,
            message: "Document Type and either Worker ID or Registration Request ID are required."
          });
        }

        if (!uploadedFile || uploadedFile.buffer.length === 0) {
          return res.status(400).json({
            success: false,
            message: "A document file (PDF, JPG, or PNG) is required."
          });
        }

        if (uploadedFile.buffer.length > MAX_DOCUMENT_BYTES) {
          return res.status(413).json({
            success: false,
            message: "Document file exceeds the 5 MB size limit."
          });
        }

        const detected = detectDocumentFormat(uploadedFile.buffer);
        if (!detected) {
          return res.status(400).json({
            success: false,
            message: "Unsupported or invalid file format. Only PDF, JPG, and PNG documents are allowed."
          });
        }

        const rawExt = path.extname(uploadedFile.originalName || "").toLowerCase().replace(".", "");
        if (rawExt) {
          const extValid =
            (detected.ext === "pdf" && rawExt === "pdf") ||
            (detected.ext === "jpg" && (rawExt === "jpg" || rawExt === "jpeg")) ||
            (detected.ext === "png" && rawExt === "png");
          if (!extValid) {
            return res.status(400).json({
              success: false,
              message: "File extension does not match actual file contents."
            });
          }
        }
        detectedExt = detected.ext;
      } else {
        rawWorkerId = req.body?.worker_id;
        rawRequestId = req.body?.request_id;
        rawDocType = req.body?.doc_type;
        documentNumber = req.body?.document_number;
        fileName = req.body?.file_name;
        fileUrl = req.body?.file_url;

        if ((!rawWorkerId && !rawRequestId) || !rawDocType) {
          return res.status(400).json({
            success: false,
            message: "Document Type and either Worker ID or Registration Request ID are required."
          });
        }
      }

      const cleanDocType = String(rawDocType).trim();
      const { workerId: resolvedWorkerId, requestId: targetRequestId } = await resolveWorkerAndRequestForDoc(
        ownerId,
        req.user?.role,
        rawWorkerId,
        rawRequestId
      );

      const docId = `DOC-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;
      const docNum = documentNumber
        ? String(documentNumber).trim().slice(0, 50)
        : `DOC-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;

      let fName = fileName || `${cleanDocType.toLowerCase().replace(/\s+/g, "_")}.pdf`;
      let fUrl = fileUrl || `/uploads/docs/${fName}`;

      if (uploadedFile && detectedExt) {
        fName = sanitizeDisplayFilename(uploadedFile.originalName, detectedExt);
        fUrl = `/api/owner/workers/documents/${docId}/file`;

        await fs.promises.mkdir(DOCUMENT_STORAGE_DIR, { recursive: true });
        const targetPath = path.resolve(DOCUMENT_STORAGE_DIR, `${docId}.${detectedExt}`);
        if (!targetPath.startsWith(DOCUMENT_STORAGE_DIR + path.sep)) {
          return res.status(400).json({ success: false, message: "Invalid storage path." });
        }
        await fs.promises.writeFile(targetPath, uploadedFile.buffer);
        writtenFilePath = targetPath;
      }

      let docTypeEnum: "Aadhaar_KYC" | "Trade_License" | "Police_Clearance" = "Aadhaar_KYC";
      const dtLower = cleanDocType.toLowerCase();
      if (dtLower.includes("trade") || dtLower.includes("licen")) {
        docTypeEnum = "Trade_License";
      } else if (dtLower.includes("police") || dtLower.includes("clear")) {
        docTypeEnum = "Police_Clearance";
      }

      await pool.query(
        `INSERT INTO worker_document (document_id, request_id, worker_id, document_type, document_number, file_url, verification_status, uploaded_at, doc_type, file_name, status, submitted_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'Pending', CURRENT_TIMESTAMP, $7, $8, 'Pending', CURRENT_TIMESTAMP)`,
        [docId, targetRequestId, resolvedWorkerId, docTypeEnum, docNum, fUrl, cleanDocType, fName]
      );

      writtenFilePath = null;

      return res.status(uploadedFile ? 201 : 200).json({
        success: true,
        message: `Document '${cleanDocType}' submitted to Administrator for verification review.`,
        data: {
          document_id: docId,
          request_id: targetRequestId,
          worker_id: resolvedWorkerId,
          file_name: fName,
          file_url: fUrl,
          status: "Pending"
        }
      });
    } catch (error: any) {
      if (writtenFilePath) {
        await fs.promises.unlink(writtenFilePath).catch(() => {});
      }
      if (error.statusCode) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      const formatted = formatDatabaseErrorResponse(error, "Failed to submit worker document.");
      return res.status(formatted.statusCode).json({ success: false, message: formatted.message });
    }
  }
);

router.get("/workers/documents/:document_id/file", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const documentId = getSingleParam(req.params.document_id);

    if (!documentId || !/^[a-zA-Z0-9_-]+$/.test(documentId)) {
      return res.status(400).json({ success: false, message: "Invalid document ID." });
    }

    const docRes = await pool.query(
      `SELECT d.document_id, d.file_name
       FROM worker_document d
       JOIN worker w ON d.worker_id = w.worker_id
       WHERE d.document_id = $1 AND w.owner_id = $2
       LIMIT 1`,
      [documentId, ownerId]
    );

    if (docRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }

    const candidates = ["pdf", "jpg", "png"].map((ext) => ({
      ext,
      filePath: path.resolve(DOCUMENT_STORAGE_DIR, `${documentId}.${ext}`)
    }));

    const found = candidates.find(
      (c) => c.filePath.startsWith(DOCUMENT_STORAGE_DIR + path.sep) && fs.existsSync(c.filePath)
    );

    if (!found) {
      return res.status(404).json({ success: false, message: "Uploaded file not found on server." });
    }

    const mimeMap: Record<string, string> = {
      pdf: "application/pdf",
      jpg: "image/jpeg",
      png: "image/png"
    };

    const downloadName = sanitizeDisplayFilename(docRes.rows[0].file_name || `${documentId}.${found.ext}`, found.ext);
    res.setHeader("Content-Type", mimeMap[found.ext] || "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `attachment; filename="${downloadName}"`);
    return res.sendFile(found.filePath);
  } catch (error: any) {
    const status = error.statusCode || 500;
    return res.status(status).json({ success: false, message: error.message });
  }
});

router.get("/workers/documents", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);

    const workers = await prisma.worker.findMany({
      where: { owner_id: ownerId },
      select: { worker_id: true, name: true }
    });

    const workerIds = workers.map(w => w.worker_id);
    if (workerIds.length === 0) {
      return res.json({ success: true, data: [] });
    }

    const workerNameMap = new Map<string, string>();
    workers.forEach(w => workerNameMap.set(w.worker_id, w.name));

    const result = await pool.query(
      `SELECT * FROM worker_document WHERE worker_id = ANY($1) ORDER BY submitted_at DESC`,
      [workerIds]
    );

    const documents = result.rows.map(d => ({
      ...d,
      worker_name: workerNameMap.get(d.worker_id) || d.worker_id,
      submitted_date: d.submitted_at ? new Date(d.submitted_at).toLocaleDateString("en-GB") : null
    }));

    res.json({ success: true, data: documents });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

router.get("/payments", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);

    const query = `
      SELECT 
        p.payment_id,
        p.booking_id,
        p.amount,
        p.method,
        p.payment_status,
        p.created_at,
        c.name AS customer_name,
        s.service_name,
        w.name AS worker_name
      FROM payment p
      JOIN booking b ON p.booking_id = b.booking_id
      JOIN customer c ON b.customer_id = c.customer_id
      JOIN service s ON b.service_id = s.service_id
      LEFT JOIN assignment a ON b.booking_id = a.booking_id
      LEFT JOIN worker w ON a.worker_id = w.worker_id
      WHERE b.owner_id = $1
      ORDER BY p.created_at DESC
    `;

    const result = await pool.query(query, [ownerId]);
    const payments = result.rows;

    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];
    const currentMonth = now.getUTCMonth();
    const currentYear = now.getUTCFullYear();

    let todayCount = 0;
    let todayAmount = 0;
    let monthCount = 0;
    let monthAmount = 0;

    let completedCount = 0;
    let pendingCount = 0;
    let failedCount = 0;

    payments.forEach(p => {
      if (!p.created_at) return;
      const pDate = new Date(p.created_at);
      const isToday = pDate.toISOString().split("T")[0] === todayStr;
      const isCurrentMonth = pDate.getUTCMonth() === currentMonth && pDate.getUTCFullYear() === currentYear;
      const amt = Number(p.amount) || 0;

      if (p.payment_status === "Completed") {
        completedCount++;
        if (isToday) {
          todayCount++;
          todayAmount += amt;
        }
        if (isCurrentMonth) {
          monthCount++;
          monthAmount += amt;
        }
      } else if (p.payment_status === "Failed" || p.payment_status === "Refunded") {
        failedCount++;
      } else {
        pendingCount++;
      }
    });

    const formattedDaily = payments.map(p => ({
      transaction_id: p.payment_id,
      booking_id: p.booking_id,
      customer_name: p.customer_name || "Unknown Customer",
      assigned_worker: p.worker_name || "Unassigned",
      service_type: p.service_name,
      amount: Number(p.amount) || 0,
      payment_date: p.created_at ? new Date(p.created_at).toLocaleString("en-GB") : null,
      method: p.method,
      status: p.payment_status
    }));

    res.json({
      success: true,
      summary: {
        today_total_transactions: todayCount,
        today_total_amount: Math.round(todayAmount),
        month_total_transactions: monthCount,
        month_total_amount: Math.round(monthAmount)
      },
      monthly_breakdown: {
        total_transactions: payments.length,
        total_amount: Math.round(payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0)),
        completed_transactions: completedCount,
        pending_transactions: pendingCount,
        failed_transactions: failedCount
      },
      daily_transactions: formattedDaily
    });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

export default router;
