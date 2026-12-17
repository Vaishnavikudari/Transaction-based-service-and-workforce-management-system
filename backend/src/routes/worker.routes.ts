import { Router, Request, Response } from "express";
import { pool, prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import {
  authenticateToken,
  authorizeRoles,
  AuthenticatedRequest
} from "../middleware/auth.middleware";
import { generateToken } from "../utils/jwt";
import { hashPassword, verifyPasswordWithLegacySupport, validateStrongPassword } from "../utils/password";
import { runPrismaTransaction, formatDatabaseErrorResponse } from "../services/transaction.service";
import { authRateLimiter } from "../middleware/rateLimit.middleware";
import { emitTrackingLocation, emitTrackingStatus, emitTrackingStopped } from "../config/socket";
import { formatUtcSlotTime } from "../utils/scheduleTime";

const router = Router();

function resolveWorkerId(req: Request): string {
  if (!req.user) {
    const error: any = new Error("Authentication required.");
    error.statusCode = 401;
    throw error;
  }

  if (req.user.role === "WORKER") {
    if (!req.user.sub) {
      const error: any = new Error("Invalid worker token.");
      error.statusCode = 401;
      throw error;
    }
    return req.user.sub;
  }

  if (req.user.role === "ADMIN") {
    const specifiedWorkerId = (req.query.worker_id as string) || (req.body && req.body.worker_id);
    if (specifiedWorkerId && typeof specifiedWorkerId === "string" && specifiedWorkerId.trim()) {
      return specifiedWorkerId.trim();
    }
    const error: any = new Error("Worker ID must be specified for admin operations.");
    error.statusCode = 400;
    throw error;
  }

  const error: any = new Error("You do not have permission to access worker resources.");
  error.statusCode = 403;
  throw error;
}

function mapWorkStatusToDisplay(status: string | null | undefined): string {
  switch (status) {
    case "Scheduled":
      return "Assigned";
    case "In_Progress":
      return "Work In Progress";
    case "Completed":
      return "Completed";
    default:
      return status || "Assigned";
  }
}

function isValidStatusTransition(currentDb: string | null | undefined, requestedDisplay: string): boolean {
  const current = currentDb || "Scheduled";
  switch (requestedDisplay) {
    case "Travelling":
      return current === "Scheduled";
    case "Work In Progress":
    case "In-Progress":
      return current === "Scheduled";
    case "Completed":
      return current === "Scheduled" || current === "In_Progress";
    default:
      return false;
  }
}

router.get("/list", async (_req: Request, res: Response) => {
  try {
    const workers = await prisma.worker.findMany({
      where: { is_active: true, is_verified: true },
      include: {
        service_owner: {
          select: {
            owner_id: true,
            business_name: true,
            operating_area: true,
            phone: true
          }
        },
        worker_skill: true
      },
      orderBy: { worker_id: "asc" }
    });

    const formatted = workers.map(w => ({
      worker_id: w.worker_id,
      name: w.name,
      phone: w.phone,
      is_verified: w.is_verified,
      owner_id: w.owner_id,
      service_owner_name: w.service_owner.business_name,
      operating_area: w.service_owner.operating_area,
      skills: w.worker_skill.map(s => s.skill_name)
    }));

    res.json({ success: true, data: formatted });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to load worker directory.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load worker directory." : formatted.message
    });
  }
});

router.post("/login", authRateLimiter, async (req: Request, res: Response) => {
  try {
    const { identifier, name, worker_id, phone, password } = req.body ?? {};
    const rawIdent =
      (typeof identifier === "string" && identifier.trim()) ||
      (typeof name === "string" && name.trim()) ||
      "";
    const hasWorkerId = typeof worker_id === "string" && worker_id.trim().length > 0;
    const hasPhone = typeof phone === "string" && phone.trim().length > 0;

    if (!rawIdent && !hasWorkerId && !hasPhone) {
      return res.status(400).json({
        success: false,
        message: "Registered name, phone number, or Worker ID is required."
      });
    }

    if (typeof password !== "string" || !password) {
      return res.status(400).json({
        success: false,
        message: "Password is required."
      });
    }

    let worker: any = null;

    if (hasWorkerId) {
      worker = await prisma.worker.findUnique({
        where: { worker_id: String(worker_id).trim() },
        include: { service_owner: true, worker_skill: true }
      });
    } else if (hasPhone && !rawIdent) {
      if (prisma.worker.findMany) {
        const matches = await prisma.worker.findMany({
          where: { phone: String(phone).trim() },
          include: { service_owner: true, worker_skill: true }
        });
        if (matches.length === 1) {
          worker = matches[0];
        } else if (matches.length > 1) {
          return res.status(409).json({
            success: false,
            message: "Multiple worker profiles share this phone number. Please enter your unique Worker ID."
          });
        }
      } else {
        worker = await prisma.worker.findFirst({
          where: { phone: String(phone).trim() },
          include: { service_owner: true, worker_skill: true }
        });
      }
    } else {
      const cleanIdent = rawIdent;
      const matches = prisma.worker.findMany
        ? await prisma.worker.findMany({
            where: {
              OR: [
                { worker_id: { equals: cleanIdent, mode: "insensitive" } },
                { phone: cleanIdent },
                { name: { equals: cleanIdent, mode: "insensitive" } }
              ]
            },
            include: { service_owner: true, worker_skill: true }
          })
        : [];

      if (matches.length === 1) {
        worker = matches[0];
      } else if (matches.length > 1) {
        const activeMatches = matches.filter((m: any) => m.is_active !== false);
        if (activeMatches.length === 1) {
          worker = activeMatches[0];
        } else {
          return res.status(409).json({
            success: false,
            message: "Multiple workers share this registered name. Please enter your unique registered phone number or Worker ID."
          });
        }
      }
    }

    if (!worker) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
    }

    const credential = await prisma.auth_credential.findUnique({
      where: {
        role_user_id: {
          role: "WORKER",
          user_id: worker.worker_id
        }
      }
    });

    if (!credential) {
      if (!worker.is_verified || !worker.is_active) {
        return res.status(403).json({
          success: false,
          message: worker.is_active ? "Worker account is pending administrator verification." : "Worker account is inactive."
        });
      }
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
    }

    const verification = await verifyPasswordWithLegacySupport(password, credential.password_hash);
    if (!verification.valid) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
    }

    if (verification.needsUpgrade) {
      try {
        const newBcryptHash = await hashPassword(password);
        await prisma.auth_credential.update({
          where: { credential_id: credential.credential_id },
          data: { password_hash: newBcryptHash, password_updated_at: new Date() }
        });
      } catch {}
    }

    if (!worker.is_active) {
      return res.status(403).json({
        success: false,
        message: "Worker account is inactive or has been decommissioned."
      });
    }

    if (!worker.is_verified) {
      return res.status(403).json({
        success: false,
        message: "Worker account is pending administrator verification."
      });
    }

    const mustChangePassword = Boolean((credential as any).must_change_password);
    const tokenVersion = typeof (credential as any).token_version === "number"
      ? (credential as any).token_version
      : undefined;

    const token = generateToken({
      sub: worker.worker_id,
      role: "WORKER",
      ...(tokenVersion !== undefined ? { tv: tokenVersion } : {}),
      ...(mustChangePassword ? { pwd_change_only: true } : {})
    });

    return res.json({
      success: true,
      message: mustChangePassword
        ? "Temporary password verified. You must create a new password to continue."
        : `Welcome, ${worker.name}`,
      data: {
        worker_id: worker.worker_id,
        name: worker.name,
        phone: worker.phone,
        is_verified: worker.is_verified,
        role: "WORKER",
        owner_id: worker.owner_id,
        service_owner_name: worker.service_owner.business_name,
        service_owner_phone: worker.service_owner.phone,
        operating_area: worker.service_owner.operating_area,
        skills: worker.worker_skill.map((s: any) => s.skill_name),
        must_change_password: mustChangePassword,
        token
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Worker authentication service error.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Worker authentication service error." : formatted.message
    });
  }
});

router.post("/change-password", authRateLimiter, authenticateToken, authorizeRoles("WORKER"), async (req: Request, res: Response) => {
  try {
    const workerId = resolveWorkerId(req);
    const { current_password, new_password, confirm_password } = req.body ?? {};

    if (typeof current_password !== "string" || !current_password) {
      return res.status(400).json({ success: false, message: "Current or temporary password is required." });
    }

    const strength = validateStrongPassword(new_password, confirm_password, current_password);
    if (!strength.valid) {
      return res.status(400).json({ success: false, message: strength.errors[0], errors: strength.errors });
    }

    const worker = await prisma.worker.findUnique({
      where: { worker_id: workerId },
      include: { service_owner: true, worker_skill: true }
    });
    if (!worker || !worker.is_active || !worker.is_verified) {
      return res.status(403).json({ success: false, message: "Worker account is not active or verified." });
    }

    const cred = await prisma.auth_credential.findUnique({
      where: { role_user_id: { role: "WORKER", user_id: workerId } }
    });
    if (!cred) {
      return res.status(401).json({ success: false, message: "Credential record not found." });
    }

    const verification = await verifyPasswordWithLegacySupport(current_password, cred.password_hash);
    if (!verification.valid) {
      return res.status(401).json({ success: false, message: "Current or temporary password is incorrect." });
    }

    const newHash = await hashPassword(new_password);
    const nextVersion = ((cred as any).token_version || 1) + 1;

    await runPrismaTransaction(async (tx: any) => {
      await tx.auth_credential.update({
        where: { credential_id: cred.credential_id },
        data: {
          password_hash: newHash,
          must_change_password: false,
          password_updated_at: new Date(),
          token_version: nextVersion
        }
      });

      if (tx.audit_log?.create) {
        await tx.audit_log.create({
          data: {
            actor_id: workerId,
            actor_role: "WORKER",
            action: "WORKER_PASSWORD_CHANGED",
            target_role: "WORKER",
            target_id: workerId,
            details: `Worker changed password (${(cred as any).must_change_password ? "temporary password replaced" : "self-service change"}).`
          }
        });
      }
    });

    const freshToken = generateToken({
      sub: worker.worker_id,
      role: "WORKER",
      tv: nextVersion
    });

    return res.json({
      success: true,
      message: "Password updated successfully.",
      data: {
        worker_id: worker.worker_id,
        name: worker.name,
        phone: worker.phone,
        is_verified: worker.is_verified,
        role: "WORKER",
        owner_id: worker.owner_id,
        service_owner_name: worker.service_owner.business_name,
        service_owner_phone: worker.service_owner.phone,
        operating_area: worker.service_owner.operating_area,
        skills: worker.worker_skill.map((s: any) => s.skill_name),
        must_change_password: false,
        token: freshToken
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to update password.");
    return res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

const getWorkerProfileHandler = async (req: Request, res: Response) => {
  try {
    const workerId = resolveWorkerId(req);

    const worker = await prisma.worker.findUnique({
      where: { worker_id: workerId },
      include: {
        service_owner: true,
        worker_skill: true,
        worker_schedule: true,
        assignment: {
          include: { booking: true }
        }
      }
    });

    if (!worker) {
      return res.status(404).json({ success: false, message: "Worker not found." });
    }

    const activeAssignments = worker.assignment.filter(
      a => a.work_status !== "Completed" && a.booking?.status !== "Completed"
    );

    res.json({
      success: true,
      data: {
        worker_id: worker.worker_id,
        name: worker.name,
        phone: worker.phone,
        is_verified: worker.is_verified,
        owner_id: worker.owner_id,
        service_owner_name: worker.service_owner.business_name,
        service_owner_phone: worker.service_owner.phone,
        operating_area: worker.service_owner.operating_area,
        skills: worker.worker_skill.map(s => s.skill_name),
        schedule: worker.worker_schedule.map(s => ({
          slot: `${formatUtcSlotTime(s.slot_start)} – ${formatUtcSlotTime(s.slot_end)}`,
          availability: s.availability
        })),
        active_assignments_count: activeAssignments.length
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to retrieve worker profile.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
};

router.get("/me", authenticateToken, authorizeRoles("WORKER", "ADMIN"), getWorkerProfileHandler);
router.get("/profile", authenticateToken, authorizeRoles("WORKER", "ADMIN"), getWorkerProfileHandler);

router.get("/schedule", authenticateToken, authorizeRoles("WORKER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const workerId = resolveWorkerId(req);
    const schedules = await prisma.worker_schedule.findMany({
      where: { worker_id: workerId },
      orderBy: { slot_start: "asc" }
    });
    res.json({
      success: true,
      data: schedules.map(s => ({
        schedule_id: s.schedule_id,
        slot: `${formatUtcSlotTime(s.slot_start)} – ${formatUtcSlotTime(s.slot_end)}`,
        availability: s.availability,
        working_days: s.working_days
      }))
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to retrieve worker schedule.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.get("/assignments", authenticateToken, authorizeRoles("WORKER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const workerId = resolveWorkerId(req);

    const assignments = await prisma.assignment.findMany({
      where: { worker_id: workerId },
      include: {
        booking: {
          include: {
            customer: true,
            service: true,
            service_owner: true,
            payment: true,
            review: true
          }
        },
        worker_live_tracking: true
      },
      orderBy: { assigned_at: "desc" }
    });

    const formatted = assignments.map((a: any) => {
      const b = a.booking;
      const tracking = a.worker_live_tracking;
      const isTrackingActive = tracking ? Boolean(tracking.is_active) : String(a.work_status) === "In_Progress";

      const serviceDate = b.slot_start
        ? new Date(b.slot_start).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric"
          })
        : "Scheduled Date";

      const timeSlot = b.slot_start && b.slot_end
        ? `${formatUtcSlotTime(b.slot_start)} – ${formatUtcSlotTime(b.slot_end)}`
        : "Not scheduled";

      const isEnded = a.work_status === "Completed" || b.status === "Completed" || b.status === "Cancelled";
      const lat = !isEnded && tracking?.current_lat ? Number(tracking.current_lat) : (!isEnded && tracking?.latitude ? Number(tracking.latitude) : null);
      const lng = !isEnded && tracking?.current_lng ? Number(tracking.current_lng) : (!isEnded && tracking?.longitude ? Number(tracking.longitude) : null);

      return {
        assignment_id: a.assignment_id,
        booking_id: a.booking_id,
        service_type: b.service?.service_name || "General Service",
        service_id: b.service_id,
        service_description: b.service?.description || "Standard fixed price verified service.",
        tariff: b.service?.price ? Number(b.service.price) : 0,
        customer_name: b.customer?.name || "Customer",
        customer_phone: b.customer?.phone || "-",
        service_location: b.customer?.address || "-",
        service_date: serviceDate,
        time_slot: timeSlot,
        assignment_status: mapWorkStatusToDisplay(a.work_status || b.status),
        work_status: a.work_status || b.status || "Scheduled",
        booking_status: b.status,
        service_owner_name: b.service_owner?.business_name,
        service_owner_phone: b.service_owner?.phone,
        service_owner_id: b.owner_id,
        current_lat: lat,
        current_lng: lng,
        is_tracking_active: isTrackingActive && a.work_status !== "Completed" && b.status !== "Cancelled",
        payment_status: b.payment?.payment_status || "Pending",
        payment_amount: b.payment?.amount ? Number(b.payment.amount) : Number(b.service?.price || 0),
        review: b.review
          ? {
              review_id: b.review.review_id,
              rating: Number(b.review.rating),
              comment: b.review.comment || "",
              created_at: b.review.created_at
            }
          : null
      };
    });

    const active = formatted.filter(a => a.work_status !== "Completed" && a.booking_status !== "Completed" && a.booking_status !== "Cancelled");
    const history = formatted.filter(a => a.work_status === "Completed" || a.booking_status === "Completed" || a.booking_status === "Cancelled");

    res.json({
      success: true,
      summary: {
        total_assignments: formatted.length,
        active_assignments: active.length,
        completed_assignments: history.length
      },
      data: {
        active_assignments: active,
        history_assignments: history,
        all: formatted
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to retrieve assignments.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.post(
  "/assignments/:booking_id/status",
  authenticateToken,
  authorizeRoles("WORKER", "ADMIN"),
  async (req: Request, res: Response) => {
    try {
      const bookingId = getSingleParam(req.params.booking_id);
      const { status, latitude, longitude } = req.body ?? {};

      if (!bookingId) {
        return res.status(400).json({ success: false, message: "Invalid booking ID." });
      }

      const effectiveWorkerId = resolveWorkerId(req);

      const validStatuses = ["Travelling", "Work In Progress", "In-Progress", "Completed"];
      if (typeof status !== "string" || !validStatuses.includes(status.trim())) {
        return res.status(400).json({
          success: false,
          message: `Invalid status '${status}'. Must be one of: ${validStatuses.join(", ")}`
        });
      }

      const cleanStatus = status.trim();

      const assignment = await prisma.assignment.findUnique({
        where: { booking_id: bookingId },
        include: { booking: true }
      });

      if (!assignment) {
        return res.status(404).json({ success: false, message: "Assignment not found." });
      }

      if (req.user?.role === "WORKER" && assignment.worker_id !== effectiveWorkerId) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized. You are not assigned to this service request."
        });
      }

      if (assignment.booking?.status === "Cancelled") {
        return res.status(409).json({
          success: false,
          message: "Cannot update status of a cancelled booking."
        });
      }

      if (!isValidStatusTransition(assignment.work_status, cleanStatus)) {
        return res.status(409).json({
          success: false,
          message: `Cannot transition from '${mapWorkStatusToDisplay(assignment.work_status)}' to '${cleanStatus}'.`
        });
      }

      if (cleanStatus === "Travelling") {
        await prisma.assignment.update({
          where: { booking_id: bookingId },
          data: { work_status: "Scheduled" }
        });

        await prisma.booking.update({
          where: { booking_id: bookingId },
          data: { status: assignment.booking?.status || "Assigned" }
        });

        if (latitude !== undefined && longitude !== undefined) {
          const lat = Number(latitude);
          const lng = Number(longitude);
          if (Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180) {
            const trackingId = `TRK-${assignment.assignment_id}`.slice(0, 20);
            await pool.query(
              `INSERT INTO worker_live_tracking (tracking_id, assignment_id, booking_id, worker_id, current_lat, current_lng, latitude, longitude, tracking_status, is_active, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $5, $6, 'En_Route', TRUE, NOW())
               ON CONFLICT (assignment_id) DO UPDATE SET
                 current_lat = EXCLUDED.current_lat,
                 current_lng = EXCLUDED.current_lng,
                 latitude = EXCLUDED.latitude,
                 longitude = EXCLUDED.longitude,
                 tracking_status = 'En_Route',
                 is_active = TRUE,
                 last_updated = (NOW() AT TIME ZONE 'UTC'),
                 updated_at = (NOW() AT TIME ZONE 'UTC');`,
              [trackingId, assignment.assignment_id, bookingId, assignment.worker_id, lat, lng]
            );
            emitTrackingLocation(bookingId, {
              booking_id: bookingId,
              worker_id: assignment.worker_id,
              latitude: lat,
              longitude: lng,
              work_status: "Travelling",
              is_tracking_active: true,
              updated_at: new Date().toISOString()
            });
          }
        }

        emitTrackingStatus(bookingId, {
          booking_id: bookingId,
          work_status: "Travelling",
          booking_status: assignment.booking?.status || "Assigned"
        });

        return res.json({
          success: true,
          message: "Work status updated to 'Travelling'.",
          data: {
            booking_id: bookingId,
            work_status: "Travelling",
            booking_status: assignment.booking?.status || "Assigned",
            is_tracking_active: true
          }
        });
      }

      if (cleanStatus === "Completed") {
        const txResult = await runPrismaTransaction(async (tx: any) => {
          if (typeof tx.$executeRaw === "function") {
            await tx.$executeRaw`SET LOCAL lock_timeout = '3000ms'`;
          }
          if (typeof tx.$queryRaw === "function") {
            await tx.$queryRaw`
              SELECT a.assignment_id
              FROM assignment a
              JOIN booking b ON b.booking_id = a.booking_id
              WHERE a.booking_id = ${bookingId}
                AND a.worker_id = ${assignment.worker_id}
              FOR UPDATE
            `;
            const fresh = await tx.assignment?.findUnique?.({
              where: { booking_id: bookingId },
              include: { booking: { select: { status: true } } }
            });
            if (fresh) {
              if (fresh.booking?.status === "Cancelled") {
                return { status: 409, message: "Cannot update status of a cancelled booking." };
              }
              if (!isValidStatusTransition(fresh.work_status, "Completed")) {
                return {
                  status: 409,
                  message: `Cannot transition from '${mapWorkStatusToDisplay(fresh.work_status)}' to 'Completed'.`
                };
              }
            }
          }

          await tx.assignment.update({
            where: { booking_id: bookingId },
            data: { work_status: "Completed" }
          });

          await tx.booking.update({
            where: { booking_id: bookingId },
            data: { status: "Completed" }
          });

          await tx.$executeRawUnsafe(
            `UPDATE worker_live_tracking SET is_active = FALSE, tracking_status = 'Completed', latitude = NULL, longitude = NULL, current_lat = 0, current_lng = 0, updated_at = (NOW() AT TIME ZONE 'UTC') WHERE booking_id = $1 OR assignment_id = $2`,
            bookingId,
            assignment.assignment_id
          );

          if (tx.payment && typeof tx.payment.updateMany === "function") {
            await tx.payment.updateMany({
              where: {
                booking_id: bookingId,
                payment_status: "Held_in_Escrow"
              },
              data: { payment_status: "Completed" }
            });
          }

          return { status: 200, message: `Service for Booking ${bookingId} marked as Completed. Location sharing has been immediately stopped.` };
        });

        if (txResult.status !== 200) {
          return res.status(txResult.status).json({ success: false, message: txResult.message });
        }

        try {
          await prisma.worker_schedule.updateMany({
            where: { worker_id: assignment.worker_id, availability: "Booked" },
            data: { availability: "Available" }
          });
        } catch {}

        emitTrackingStopped(bookingId, {
          booking_id: bookingId,
          work_status: "Completed",
          is_tracking_active: false,
          message: "Service completed. Live tracking has ended."
        });

        return res.json({
          success: true,
          message: txResult.message,
          data: {
            booking_id: bookingId,
            work_status: "Completed",
            booking_status: "Completed",
            is_tracking_active: false
          }
        });
      }

      // Work In Progress / In-Progress transition protected against concurrent transitions
      const inProgResult = await runPrismaTransaction(async (tx: any) => {
        if (typeof tx.$executeRaw === "function") {
          await tx.$executeRaw`SET LOCAL lock_timeout = '3000ms'`;
        }
        if (typeof tx.$queryRaw === "function") {
          await tx.$queryRaw`
            SELECT a.assignment_id
            FROM assignment a
            JOIN booking b ON b.booking_id = a.booking_id
            WHERE a.booking_id = ${bookingId}
              AND a.worker_id = ${assignment.worker_id}
            FOR UPDATE
          `;
          const fresh = await tx.assignment?.findUnique?.({
            where: { booking_id: bookingId },
            include: { booking: { select: { status: true } } }
          });
          if (fresh) {
            if (fresh.booking?.status === "Cancelled") {
              return { status: 409, message: "Cannot update status of a cancelled booking." };
            }
            if (!isValidStatusTransition(fresh.work_status, cleanStatus)) {
              return {
                status: 409,
                message: `Cannot transition from '${mapWorkStatusToDisplay(fresh.work_status)}' to '${cleanStatus}'.`
              };
            }
          }
        }

        await tx.assignment.update({
          where: { booking_id: bookingId },
          data: { work_status: "In_Progress" }
        });

        await tx.booking.update({
          where: { booking_id: bookingId },
          data: { status: "In_Progress" }
        });

        return { status: 200, message: `Work status updated to '${cleanStatus}'.` };
      });

      if (inProgResult.status !== 200) {
        return res.status(inProgResult.status).json({ success: false, message: inProgResult.message });
      }

      emitTrackingStatus(bookingId, {
        booking_id: bookingId,
        work_status: cleanStatus,
        booking_status: "In_Progress"
      });

      return res.json({
        success: true,
        message: inProgResult.message,
        data: {
          booking_id: bookingId,
          work_status: cleanStatus,
          booking_status: "In_Progress",
          is_tracking_active: true
        }
      });
    } catch (error: any) {
      const formatted = formatDatabaseErrorResponse(error, "Failed to update work status.");
      res.status(formatted.statusCode).json({ success: false, message: formatted.message });
    }
  }
);

router.post(
  "/location",
  authenticateToken,
  authorizeRoles("WORKER", "ADMIN"),
  async (req: Request, res: Response) => {
    try {
      const effectiveWorkerId = resolveWorkerId(req);
      const { booking_id, latitude, longitude } = req.body ?? {};

      if (typeof booking_id !== "string" || !booking_id.trim()) {
        return res.status(400).json({ success: false, message: "booking_id is required." });
      }

      const lat = Number(latitude);
      const lng = Number(longitude);

      if (latitude === undefined || latitude === null || !Number.isFinite(lat) || lat < -90 || lat > 90) {
        return res.status(400).json({
          success: false,
          message: "latitude must be a number between -90 and 90."
        });
      }

      if (longitude === undefined || longitude === null || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        return res.status(400).json({
          success: false,
          message: "longitude must be a number between -180 and 180."
        });
      }

      const cleanBookingId = booking_id.trim();

      const assignment = await prisma.assignment.findFirst({
        where: {
          booking_id: cleanBookingId,
          worker_id: effectiveWorkerId
        },
        select: {
          assignment_id: true,
          work_status: true,
          booking: { select: { status: true } }
        }
      });

      if (!assignment) {
        return res.status(404).json({ success: false, message: "Assignment not found." });
      }

      if (
        assignment.work_status === "Completed" ||
        assignment.booking?.status === "Completed" ||
        assignment.booking?.status === "Cancelled"
      ) {
        return res.status(409).json({
          success: false,
          message: "Cannot update location for a completed or cancelled assignment."
        });
      }

      const trackingId = `TRK-${assignment.assignment_id}`.slice(0, 20);
      const now = new Date();

      await prisma.worker_live_tracking.upsert({
        where: { assignment_id: assignment.assignment_id },
        create: {
          tracking_id: trackingId,
          assignment_id: assignment.assignment_id,
          worker_id: effectiveWorkerId,
          booking_id: cleanBookingId,
          current_lat: lat,
          current_lng: lng,
          latitude: lat,
          longitude: lng,
          tracking_status: "En_Route",
          is_active: true,
          last_updated: now,
          updated_at: now
        },
        update: {
          current_lat: lat,
          current_lng: lng,
          latitude: lat,
          longitude: lng,
          is_active: true,
          last_updated: now,
          updated_at: now
        }
      });

      const updatedAtIso = now.toISOString();

      emitTrackingLocation(cleanBookingId, {
        booking_id: cleanBookingId,
        worker_id: effectiveWorkerId,
        latitude: lat,
        longitude: lng,
        work_status: assignment.work_status || "Scheduled",
        is_tracking_active: true,
        updated_at: updatedAtIso
      });

      res.json({
        success: true,
        message: "Location updated.",
        data: {
          booking_id: cleanBookingId,
          latitude: lat,
          longitude: lng,
          updated_at: updatedAtIso
        }
      });
    } catch (error: any) {
      const formatted = formatDatabaseErrorResponse(error, "Failed to update location.");
      res.status(formatted.statusCode).json({ success: false, message: formatted.message });
    }
  }
);

router.get(
  "/assignments/:booking_id/location",
  authenticateToken,
  authorizeRoles("WORKER", "CUSTOMER", "SERVICE_OWNER", "ADMIN"),
  async (req: Request, res: Response) => {
    try {
      const bookingId = getSingleParam(req.params.booking_id);
      if (!bookingId) {
        return res.status(400).json({ success: false, message: "Invalid booking ID" });
      }

      const assignment = await prisma.assignment.findUnique({
        where: { booking_id: bookingId },
        include: {
          worker: { select: { worker_id: true, name: true, phone: true } },
          booking: {
            include: {
              customer: { select: { customer_id: true, name: true, phone: true, address: true } },
              service: { select: { service_name: true } },
              service_owner: { select: { business_name: true, owner_id: true } }
            }
          },
          worker_live_tracking: true
        }
      });

      if (!assignment) {
        return res.status(404).json({ success: false, message: "Assignment not found." });
      }

      const authUser = (req as AuthenticatedRequest).user;
      if (authUser?.role === "CUSTOMER" && assignment.booking?.customer?.customer_id !== authUser.sub) {
        return res.status(403).json({
          success: false,
          message: "Access denied. This booking does not belong to you."
        });
      }
      if (authUser?.role === "SERVICE_OWNER" && assignment.booking?.service_owner?.owner_id !== authUser.sub) {
        return res.status(403).json({
          success: false,
          message: "Access denied. This booking does not belong to your enterprise."
        });
      }
      if (authUser?.role === "WORKER" && assignment.worker_id !== authUser.sub) {
        return res.status(403).json({
          success: false,
          message: "Access denied. This assignment does not belong to you."
        });
      }

      // Live coordinates must never be exposed after completion or cancellation
      if (
        assignment.work_status === "Completed" ||
        assignment.booking?.status === "Completed" ||
        assignment.booking?.status === "Cancelled"
      ) {
        const isCancelled = assignment.booking?.status === "Cancelled";
        return res.json({
          success: true,
          data: {
            booking_id: bookingId,
            is_tracking_active: false,
            work_status: isCancelled ? "Cancelled" : "Completed",
            message: isCancelled
              ? "Booking cancelled. Live tracking has ended."
              : "Service completed. Live tracking has ended."
          }
        });
      }

      const tracking = assignment.worker_live_tracking;
      const rawLat = tracking?.current_lat ?? tracking?.latitude ?? null;
      const rawLng = tracking?.current_lng ?? tracking?.longitude ?? null;
      const lat = rawLat === null ? null : Number(rawLat);
      const lng = rawLng === null ? null : Number(rawLng);
      const updatedAt = tracking ? tracking.updated_at || tracking.last_updated : null;
      const STALE_AFTER_SECONDS = 120;
      const isStale = Boolean(
        updatedAt && Date.now() - new Date(updatedAt).getTime() > STALE_AFTER_SECONDS * 1000
      );

      res.json({
        success: true,
        data: {
          booking_id: bookingId,
          worker_id: assignment.worker.worker_id,
          worker_name: assignment.worker.name,
          worker_phone: assignment.worker.phone,
          work_status: assignment.work_status || "Scheduled",
          latitude: lat,
          longitude: lng,
          current_lat: lat,
          current_lng: lng,
          is_tracking_active:
            Boolean(tracking?.is_active) &&
            lat !== null &&
            lng !== null &&
            Number.isFinite(lat) &&
            Number.isFinite(lng),
          is_stale: isStale,
          stale_after_seconds: STALE_AFTER_SECONDS,
          updated_at: updatedAt || assignment.assigned_at,
          customer_name: assignment.booking?.customer?.name,
          service_location: assignment.booking?.customer?.address,
          service_type: assignment.booking?.service?.service_name,
          service_owner: assignment.booking?.service_owner?.business_name
        }
      });
    } catch (error: any) {
      const formatted = formatDatabaseErrorResponse(error, "Failed to retrieve live location.");
      res.status(formatted.statusCode).json({ success: false, message: formatted.message });
    }
  }
);

router.get("/payments", authenticateToken, authorizeRoles("WORKER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const workerId = resolveWorkerId(req);

    const assignments = await prisma.assignment.findMany({
      where: { worker_id: workerId },
      include: {
        booking: {
          include: {
            customer: true,
            service: true,
            service_owner: true,
            payment: true
          }
        }
      },
      orderBy: { assigned_at: "desc" }
    });

    const paymentItems = assignments
      .filter(a => a.booking.payment || a.work_status === "Completed" || a.booking.status === "Completed")
      .map(a => {
        const b = a.booking;
        const owner = b.service_owner;
        const price = b.service?.price ? Number(b.service.price) : 0;

        const sanitizedOwner = owner.business_name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20) || "business";
        const upiId = `${sanitizedOwner}@upi`;
        const upiPayload = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(owner.business_name)}&am=${price}&cu=INR&tn=${encodeURIComponent(`Booking_${b.booking_id}`)}`;

        return {
          booking_id: b.booking_id,
          assignment_id: a.assignment_id,
          service_type: b.service?.service_name || "General Service",
          service_description: b.service?.description || "",
          customer_name: b.customer?.name || "Customer",
          customer_phone: b.customer?.phone || "-",
          service_location: b.customer?.address || "-",
          amount: price,
          assignment_status: mapWorkStatusToDisplay(a.work_status),
          service_owner: {
            owner_id: owner.owner_id,
            business_name: owner.business_name,
            phone: owner.phone,
            operating_area: owner.operating_area,
            upi_id: upiId,
            upi_payload: upiPayload
          },
          payment_record: b.payment
            ? {
                payment_id: b.payment.payment_id,
                amount: Number(b.payment.amount),
                method: b.payment.method,
                payment_status: b.payment.payment_status,
                created_at: b.payment.created_at
              }
            : null
        };
      });

    res.json({
      success: true,
      data: paymentItems
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to retrieve payment data.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

export default router;
