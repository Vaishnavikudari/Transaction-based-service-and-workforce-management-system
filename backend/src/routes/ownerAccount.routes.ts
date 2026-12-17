import { Router, Request, Response } from "express";
import { pool, prisma } from "../config/prisma";
import { resolveOwnerId } from "../utils/ownerAuth";
import { generateToken } from "../utils/jwt";
import { hashPassword, verifyPasswordWithLegacySupport, validateStrongPassword } from "../utils/password";
import { runPrismaTransaction, formatDatabaseErrorResponse } from "../services/transaction.service";
import { authRateLimiter } from "../middleware/rateLimit.middleware";

const router = Router();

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
    const formatted = formatDatabaseErrorResponse(error, "Failed to load enterprise profile.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load enterprise profile." : formatted.message
    });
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

    payments.forEach((p) => {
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

    const formattedDaily = payments.map((p) => ({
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
    const formatted = formatDatabaseErrorResponse(error, "Failed to load owner payment history.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load owner payment history." : formatted.message
    });
  }
});

export default router;
