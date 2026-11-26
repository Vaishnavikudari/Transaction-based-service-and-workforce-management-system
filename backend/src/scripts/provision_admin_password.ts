/**
 * Safe Administrator Credential Provisioning Script
 *
 * Usage:
 *   $env:ADMIN_PROVISION_PASSWORD="<strong-password>"
 *   npx tsx src/scripts/provision_admin_password.ts <admin_email> [admin_name]
 *
 * Rules:
 * - Never assigns a universal default password in source control.
 * - Never logs plaintext passwords or password hashes.
 * - Hashes with bcrypt (cost 12).
 */
import dotenv from "dotenv";
import path from "path";
import bcrypt from "bcrypt";
import { randomUUID } from "crypto";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { prisma } from "../config/prisma";

async function main() {
  const emailArg = process.argv[2];
  const nameArg = process.argv[3];
  const password = process.env.ADMIN_PROVISION_PASSWORD;

  if (!emailArg || !emailArg.trim()) {
    console.error("Usage: npx tsx src/scripts/provision_admin_password.ts <admin_email> [admin_name]");
    process.exitCode = 1;
    return;
  }

  if (!password || password.length < 8) {
    console.error("Error: ADMIN_PROVISION_PASSWORD environment variable must be set and at least 8 characters.");
    process.exitCode = 1;
    return;
  }

  const normalizedEmail = emailArg.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(password, 12);

  const existing = await prisma.admin.findUnique({
    where: { email: normalizedEmail },
    select: { admin_id: true, name: true, password_hash: true }
  });

  if (existing) {
    const isAlreadyBcrypt = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(existing.password_hash);
    if (isAlreadyBcrypt) {
      console.error(`Provisioning rejected: admin ${existing.admin_id} already has a valid bcrypt password hash configured.`);
      process.exitCode = 1;
      return;
    }

    await prisma.admin.update({
      where: { admin_id: existing.admin_id },
      data: { password_hash: passwordHash }
    });

    console.log(`Password hash provisioned for existing admin ${existing.admin_id} (${existing.name}).`);
    return;
  }

  const adminId = `ADM-${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  const adminName = (nameArg && nameArg.trim()) || "System Administrator";

  await prisma.admin.create({
    data: {
      admin_id: adminId,
      name: adminName,
      email: normalizedEmail,
      password_hash: passwordHash
    }
  });

  console.log(`Admin account created and password hash provisioned for ${adminId} (${adminName}).`);
}

main()
  .catch((err) => {
    console.error("Provisioning failed:", err instanceof Error ? err.message : "Unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
