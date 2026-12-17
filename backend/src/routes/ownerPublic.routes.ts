import { Router, Request, Response } from "express";
import { randomUUID } from "crypto";
import { prisma } from "../config/prisma";
import { generateToken } from "../utils/jwt";
import { hashPassword, verifyPasswordWithLegacySupport } from "../utils/password";
import { runPrismaTransaction, formatDatabaseErrorResponse } from "../services/transaction.service";
import { authRateLimiter } from "../middleware/rateLimit.middleware";

const router = Router();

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
    const formatted = formatDatabaseErrorResponse(error, "Failed to fetch service owners.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to fetch service owners." : formatted.message
    });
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

    const ownerId = `OWN-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    const normalizedNameKey = cleanBusinessName.replace(/\s+/g, " ").toLowerCase();
    const lockKeys = [
      `OWNER_REG_EMAIL_${cleanEmail}`,
      `OWNER_REG_NAME_${normalizedNameKey}`
    ].sort();

    const txResult = await runPrismaTransaction(async (tx: any) => {
      // Acquire deterministic transaction-scoped advisory locks before uniqueness checks under READ COMMITTED
      if (typeof tx.$executeRaw === "function") {
        await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
        for (const key of lockKeys) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key})::bigint)`;
        }
      }

      const existingEmail = await tx.service_owner.findFirst({
        where: { email: { equals: cleanEmail, mode: "insensitive" } }
      });
      if (existingEmail) {
        return {
          status: 409,
          body: { success: false, message: "An enterprise account is already registered with this email address." }
        };
      }

      const existingName = await tx.service_owner.findFirst({
        where: { business_name: { equals: cleanBusinessName, mode: "insensitive" } }
      });
      if (existingName) {
        return {
          status: 409,
          body: { success: false, message: "An enterprise with this registered name already exists." }
        };
      }

      const adminRecord = await tx.admin.findFirst({ select: { admin_id: true } });
      if (!adminRecord) {
        return {
          status: 500,
          body: { success: false, message: "No active system administrator available for onboarding." }
        };
      }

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

      return {
        status: 201,
        body: {
          success: true,
          message: "Enterprise application submitted. An administrator will verify your account and issue initial login credentials.",
          data: {
            owner_id: ownerId,
            business_name: cleanBusinessName,
            email: cleanEmail,
            operating_area: cleanArea,
            is_verified: false
          }
        }
      };
    });

    return res.status(txResult.status).json(txResult.body);
  } catch (error: any) {
    console.error("Error submitting owner registration:", error);
    const formatted = formatDatabaseErrorResponse(error, "Failed to submit enterprise registration.");
    return res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to submit enterprise registration." : formatted.message
    });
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
    const formatted = formatDatabaseErrorResponse(error, "Authentication service error.");
    return res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Authentication service error." : formatted.message
    });
  }
});

export default router;
