/**
 * Safe Service Owner Credential Provisioning Script
 *
 * Usage:
 *   $env:OWNER_PROVISION_PASSWORD="<strong-password>"
 *   npx tsx src/scripts/provision_owner_password.ts <owner_email>
 *
 * Rules:
 * - Never assigns a universal default password.
 * - Never logs plaintext passwords.
 * - Hashes with bcrypt (cost 12) and updates only the target service_owner row.
 */
import dotenv from "dotenv";
import path from "path";
import bcrypt from "bcrypt";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { prisma } from "../config/prisma";

async function main() {
  const emailArg = process.argv[2];
  const password = process.env.OWNER_PROVISION_PASSWORD;

  if (!emailArg || !emailArg.trim()) {
    console.error("Usage: npx tsx src/scripts/provision_owner_password.ts <owner_email>");
    process.exitCode = 1;
    return;
  }

  if (!password || password.length < 8) {
    console.error("Error: OWNER_PROVISION_PASSWORD environment variable must be set and at least 8 characters.");
    process.exitCode = 1;
    return;
  }

  const normalizedEmail = emailArg.trim().toLowerCase();
  const owner = await prisma.service_owner.findUnique({
    where: { email: normalizedEmail },
    select: { owner_id: true, business_name: true, is_verified: true, password_hash: true }
  });

  if (!owner) {
    console.error(`Service owner not found for email: ${normalizedEmail}`);
    process.exitCode = 1;
    return;
  }

  if (owner.is_verified !== true) {
    console.error(`Provisioning rejected: service owner ${owner.owner_id} is not verified.`);
    process.exitCode = 1;
    return;
  }

  if (owner.password_hash !== null) {
    console.error(`Provisioning rejected: service owner ${owner.owner_id} already has a password hash configured.`);
    process.exitCode = 1;
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const updateResult = await prisma.$transaction(async (tx) => {
    const res = await tx.service_owner.updateMany({
      where: {
        owner_id: owner.owner_id,
        password_hash: null,
        is_verified: true
      },
      data: { password_hash: passwordHash }
    });

    if (res.count === 1) {
      await tx.auth_credential.upsert({
        where: {
          role_user_id: {
            role: "SERVICE_OWNER",
            user_id: owner.owner_id
          }
        },
        update: { password_hash: passwordHash },
        create: {
          role: "SERVICE_OWNER",
          user_id: owner.owner_id,
          password_hash: passwordHash
        }
      });
    }

    return res;
  });

  if (updateResult.count !== 1) {
    console.error(`Provisioning was not completed for ${owner.owner_id} (updated rows: ${updateResult.count}).`);
    process.exitCode = 1;
    return;
  }

  console.log(`Password hash provisioned for ${owner.owner_id} (${owner.business_name}).`);
}

main()
  .catch((err) => {
    console.error("Provisioning failed:", err instanceof Error ? err.message : "Unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
