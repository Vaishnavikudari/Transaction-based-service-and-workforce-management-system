import "dotenv/config";
import { randomUUID } from "crypto";
import { prisma, pool } from "../config/prisma";
import { hashPassword } from "../utils/password";
import { runPrismaTransaction } from "../services/transaction.service";

const DEV_DEFAULT_ADMIN_EMAIL = "admin@voltandvalve.local";
const DEV_DEFAULT_ADMIN_PASSWORD = "VoltValve@Admin2026!";
const DEV_DEFAULT_ADMIN_NAME = "Volt & Valve Operations Admin";

export interface SeedDevAdminResult {
  admin_id: string;
  email: string;
  name: string;
  created: boolean;
}

/**
 * Idempotent development-only administrator seeder.
 * Creates or updates the development administrator inside a single transaction
 * across `admin` and `auth_credential` without creating duplicate records.
 */
export async function seedDevelopmentAdmin(): Promise<SeedDevAdminResult> {
  const nodeEnv = (process.env.NODE_ENV || "development").trim().toLowerCase();
  const explicitEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const explicitPassword = process.env.ADMIN_PASSWORD;
  const adminName = process.env.ADMIN_NAME?.trim() || DEV_DEFAULT_ADMIN_NAME;

  if (nodeEnv === "production" && (!explicitEmail || !explicitPassword)) {
    throw new Error(
      "Refusing to seed default development admin credentials in production. Provide explicit ADMIN_EMAIL and ADMIN_PASSWORD environment variables."
    );
  }

  const email = explicitEmail || DEV_DEFAULT_ADMIN_EMAIL;
  const password = explicitPassword || DEV_DEFAULT_ADMIN_PASSWORD;

  if (password.length < 8) {
    throw new Error("Admin seed password must be at least 8 characters.");
  }

  const passwordHash = await hashPassword(password);

  return runPrismaTransaction(async (tx: any) => {
    const existingByEmail = await tx.admin.findFirst({
      where: {
        email: {
          equals: email,
          mode: "insensitive"
        }
      }
    });

    let adminRecord: any;
    let created = false;

    if (existingByEmail) {
      adminRecord = await tx.admin.update({
        where: { admin_id: existingByEmail.admin_id },
        data: {
          name: adminName,
          email,
          password_hash: passwordHash
        }
      });
    } else {
      const preferredTaken = await tx.admin.findUnique({
        where: { admin_id: "ADM-DEV-001" }
      });
      const adminId = preferredTaken
        ? `ADM-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`
        : "ADM-DEV-001";

      adminRecord = await tx.admin.create({
        data: {
          admin_id: adminId,
          name: adminName,
          email,
          password_hash: passwordHash
        }
      });
      created = true;
    }

    if (tx.auth_credential?.upsert) {
      await tx.auth_credential.upsert({
        where: {
          role_user_id: {
            role: "ADMIN",
            user_id: adminRecord.admin_id
          }
        },
        update: {
          login_identifier: email,
          password_hash: passwordHash,
          must_change_password: false,
          password_updated_at: new Date()
        },
        create: {
          role: "ADMIN",
          user_id: adminRecord.admin_id,
          login_identifier: email,
          password_hash: passwordHash,
          must_change_password: false,
          password_updated_at: new Date(),
          token_version: 1
        }
      });
    }

    if (tx.audit_log?.create) {
      await tx.audit_log.create({
        data: {
          actor_id: adminRecord.admin_id,
          actor_role: "ADMIN",
          action: created ? "DEV_ADMIN_CREATED" : "DEV_ADMIN_UPDATED",
          target_role: "ADMIN",
          target_id: adminRecord.admin_id,
          details: `Idempotent admin seed executed for ${email}.`
        }
      });
    }

    return {
      admin_id: adminRecord.admin_id,
      email: adminRecord.email,
      name: adminRecord.name,
      created
    };
  });
}

if (require.main === module) {
  seedDevelopmentAdmin()
    .then(async (res) => {
      console.log(
        `Admin seed ${res.created ? "created" : "updated"}: ${res.admin_id} (${res.email})`
      );
      await prisma.$disconnect();
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("Failed to seed development admin:", err?.message || err);
      await prisma.$disconnect().catch(() => {});
      await pool.end().catch(() => {});
      process.exit(1);
    });
}
