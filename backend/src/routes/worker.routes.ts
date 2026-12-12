import { verifyPasswordWithLegacySupport } from "../utils/password";
import { Router, Request, Response } from "express";
import { pool, prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import { generateToken } from "../utils/jwt";
import { runPrismaTransaction, formatDatabaseErrorResponse } from "../services/transaction.service";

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

function formatSlotTime(date: any): string {
  if (!date) return "09:00 AM";
  const d = new Date(date);
  if (isNaN(d.getTime())) return String(date);
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const ampm = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 || 12;
  return `${String(h12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
}

router.get("/list", async (_req: Request, res: Response) => {
  try {
    const workers = await prisma.worker.findMany({
      where: { is_active: true },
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
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/login", async (req: Request, res: Response) => {
  try {
    const { worker_id, phone, password } = req.body;

    if (!worker_id && !phone) {
      return res.status(400).json({
        success: false,
        message: "Worker ID or Phone number is required."
      });
    }

    if (!password) {
      return res.status(400).json({
        success: false,
        message: "Password is required."
      });
    }

    let worker = null;

    if (worker_id) {
      worker = await prisma.worker.findUnique({
        where: { worker_id: String(worker_id).trim() },
        include: { service_owner: true, worker_skill: true }
      });
    } else if (phone) {
      worker = await prisma.worker.findFirst({
        where: { phone: String(phone).trim() },
        include: { service_owner: true, worker_skill: true }
      });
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
      return res.status(401).json({
        success: false,
        message: "Password setup is required for this account."
      });
    }

    const verification = await verifyPasswordWithLegacySupport(
      password,
      credential.password_hash
    );

    if (!verification.valid) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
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

    const token = generateToken({
      sub: worker.worker_id,
      role: "WORKER"
    });

    return res.json({
      success: true,
      message: `Welcome, ${worker.name}`,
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
        skills: worker.worker_skill.map(s => s.skill_name),
        token
      }
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.use(authenticateToken);
router.use(authorizeRoles("WORKER", "ADMIN"));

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

    const activeAssignments = worker.assignment.filter(a => a.work_status !== "Completed" && a.booking?.status !== "Completed");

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
          slot: `${formatSlotTime(s.slot_start)} – ${formatSlotTime(s.slot_end)}`,
          availability: s.availability
        })),
        active_assignments_count: activeAssignments.length
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to update work status.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
};

router.get("/me", getWorkerProfileHandler);
router.get("/profile", getWorkerProfileHandler);

router.get("/schedule", async (req: Request, res: Response) => {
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
        slot: `${formatSlotTime(s.slot_start)} – ${formatSlotTime(s.slot_end)}`,
        availability: s.availability,
        working_days: s.working_days
      }))
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to update work status.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.get("/assignments", async (req: Request, res: Response) => {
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

    const assignmentIds = assignments.map(a => a.assignment_id);
    const trackingRes = await pool.query(
      `SELECT * FROM worker_live_tracking WHERE assignment_id = ANY($1)`,
      [assignmentIds]
    );
    const trackingMap = new Map();
    trackingRes.rows.forEach(r => trackingMap.set(r.assignment_id, r));

    const formatted = assignments.map(a => {
      const b = a.booking;
      const tracking = trackingMap.get(a.assignment_id);
      const isTrackingActive = tracking ? Boolean(tracking.is_active) : (String(a.work_status) === "In_Progress");

      const serviceDate = b.slot_start ? new Date(b.slot_start).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric"
      }) : "Scheduled Date";

      const timeSlot = b.slot_start && b.slot_end
        ? `${formatSlotTime(b.slot_start)} – ${formatSlotTime(b.slot_end)}`
        : "10:00 AM – 01:00 PM";

      const lat = tracking?.current_lat ? Number(tracking.current_lat) : (tracking?.latitude ? Number(tracking.latitude) : null);
      const lng = tracking?.current_lng ? Number(tracking.current_lng) : (tracking?.longitude ? Number(tracking.longitude) : null);

      return {
        assignment_id: a.assignment_id,
        booking_id: a.booking_id,
        service_type: b.service?.service_name || "General Service",
        service_id: b.service_id,
        service_description: b.service?.description || "Standard fixed price verified service.",
        tariff: b.service?.price ? Number(b.service.price) : 299,
        customer_name: b.customer?.name || "Customer",
        customer_phone: b.customer?.phone || "+91 98450 00000",
        service_location: b.customer?.address || "Hubballi, Karnataka",
        service_date: serviceDate,
        time_slot: timeSlot,
        assignment_status: a.work_status || b.status || "Scheduled",
        booking_status: b.status,
        service_owner_name: b.service_owner?.business_name,
        service_owner_phone: b.service_owner?.phone,
        service_owner_id: b.owner_id,
        current_lat: lat,
        current_lng: lng,
        is_tracking_active: isTrackingActive && a.work_status !== "Completed",
        payment_status: b.payment?.payment_status || "Pending",
        payment_amount: b.payment?.amount ? Number(b.payment.amount) : Number(b.service?.price || 299)
      };
    });

    const active = formatted.filter(a => a.assignment_status !== "Completed" && a.assignment_status !== "Cancelled");
    const history = formatted.filter(a => a.assignment_status === "Completed" || a.assignment_status === "Cancelled");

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
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/assignments/:booking_id/status", async (req: Request, res: Response) => {
  try {
    const bookingId = getSingleParam(req.params.booking_id);
    const { status, latitude, longitude } = req.body;

    if (!bookingId) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID"
      });
    }

    const effectiveWorkerId = resolveWorkerId(req);

    const validStatuses = ["Assigned", "Accepted", "Travelling", "Work In Progress", "Completed", "Cancelled"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: `Invalid status '${status}'. Must be one of: ${validStatuses.join(", ")}` });
    }

    const assignment = await prisma.assignment.findUnique({
      where: { booking_id: bookingId },
      include: { booking: true }
    });

    if (!assignment) {
      return res.status(404).json({ success: false, message: "Assignment not found." });
    }

    if (req.user?.role === "WORKER" && assignment.worker_id !== effectiveWorkerId) {
      return res.status(403).json({ success: false, message: "Unauthorized. You are not assigned to this service request." });
    }

    if (assignment.work_status === "Completed") {
      return res.status(400).json({
        success: false,
        message: "Assignment is already completed and cannot transition to a new status."
      });
    }

    if (assignment.booking?.status === "Cancelled") {
      return res.status(400).json({
        success: false,
        message: "Cannot update status of a cancelled booking."
      });
    }

    if (status === "Completed") {
      await runPrismaTransaction(async (tx) => {
        await tx.assignment.update({
          where: { booking_id: bookingId },
          data: {
            work_status: "Completed"
          }
        });

        await tx.booking.update({
          where: { booking_id: bookingId },
          data: { status: "Completed" }
        });

        await tx.$executeRawUnsafe(
          `UPDATE worker_live_tracking SET is_active = FALSE, tracking_status = 'Completed', latitude = NULL, longitude = NULL, updated_at = NOW() WHERE booking_id = $1 OR assignment_id = $2`,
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
      });

      try {
        await prisma.worker_schedule.updateMany({
          where: { worker_id: assignment.worker_id, availability: "Booked" },
          data: { availability: "Available" }
        });
      } catch (e) {
      }

      return res.json({
        success: true,
        message: `Service for Booking ${bookingId} marked as Completed. Location sharing has been immediately stopped.`,
        data: {
          booking_id: bookingId,
          work_status: "Completed",
          is_tracking_active: false
        }
      });
    }

    await prisma.assignment.update({
      where: { booking_id: bookingId },
      data: { work_status: "In_Progress" }
    });

    await prisma.booking.update({
      where: { booking_id: bookingId },
      data: { status: "In_Progress" }
    });

    if (latitude && longitude) {
      const trackingStatus = status === "Travelling" ? "En_Route" : "On_Site";
      const trackingId = `TRK-${assignment.assignment_id}`.slice(0, 20);
      await pool.query(`
        INSERT INTO worker_live_tracking (tracking_id, assignment_id, booking_id, worker_id, current_lat, current_lng, latitude, longitude, tracking_status, is_active, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $5, $6, $7, TRUE, NOW())
        ON CONFLICT (tracking_id) DO UPDATE SET
          current_lat = EXCLUDED.current_lat,
          current_lng = EXCLUDED.current_lng,
          latitude = EXCLUDED.latitude,
          longitude = EXCLUDED.longitude,
          tracking_status = EXCLUDED.tracking_status,
          is_active = TRUE,
          updated_at = NOW();
      `, [trackingId, assignment.assignment_id, bookingId, assignment.worker_id, latitude, longitude, trackingStatus]);
    }

    res.json({
      success: true,
      message: `Work status updated to '${status}'.`,
      data: {
        booking_id: bookingId,
        work_status: status,
        is_tracking_active: true
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to update work status.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.post("/location", async (req: Request, res: Response) => {
  try {
    const { booking_id, latitude, longitude } = req.body;

    if (!booking_id || !latitude || !longitude) {
      return res.status(400).json({ success: false, message: "booking_id, latitude, and longitude are required." });
    }

    const effectiveWorkerId = resolveWorkerId(req);

    const assignment = await prisma.assignment.findUnique({
      where: { booking_id },
      include: { booking: true }
    });

    if (!assignment) {
      return res.status(404).json({ success: false, message: "Assignment not found." });
    }

    if (assignment.work_status === "Completed" || assignment.booking?.status === "Completed" || assignment.booking?.status === "Cancelled") {
      return res.status(400).json({
        success: false,
        message: "Location tracking is permanently disabled for completed or cancelled services."
      });
    }

    if (req.user?.role === "WORKER" && assignment.worker_id !== effectiveWorkerId) {
      return res.status(403).json({ success: false, message: "Unauthorized. Worker mismatch." });
    }

    const trackingId = `TRK-${assignment.assignment_id}`.slice(0, 20);
    await pool.query(`
      INSERT INTO worker_live_tracking (tracking_id, assignment_id, booking_id, worker_id, current_lat, current_lng, latitude, longitude, tracking_status, is_active, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $5, $6, 'En_Route', TRUE, NOW())
      ON CONFLICT (tracking_id) DO UPDATE SET
        current_lat = EXCLUDED.current_lat,
        current_lng = EXCLUDED.current_lng,
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        is_active = TRUE,
        updated_at = NOW();
    `, [trackingId, assignment.assignment_id, booking_id, assignment.worker_id, latitude, longitude]);

    res.json({
      success: true,
      data: {
        booking_id,
        latitude: Number(latitude),
        longitude: Number(longitude),
        timestamp: new Date().toISOString(),
        is_active: true
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to update work status.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.get("/assignments/:booking_id/location", async (req: Request, res: Response) => {
  try {
    const bookingId = getSingleParam(req.params.booking_id);

    if (!bookingId) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID"
      });
    }

    const assignment = await prisma.assignment.findUnique({
      where: { booking_id: bookingId },
      include: {
        worker: { select: { worker_id: true, name: true, phone: true } },
        booking: {
          include: {
            customer: { select: { name: true, phone: true, address: true } },
            service: { select: { service_name: true } },
            service_owner: { select: { business_name: true } }
          }
        }
      }
    });

    if (!assignment) {
      return res.status(404).json({ success: false, message: "Assignment not found." });
    }

    // Check if completed -> live location MUST NOT be exposed
    if (assignment.work_status === "Completed" || assignment.booking?.status === "Completed") {
      return res.json({
        success: true,
        data: {
          booking_id: bookingId,
          is_tracking_active: false,
          work_status: "Completed",
          message: "Service completed. Live tracking has ended."
        }
      });
    }

    const trackingRes = await pool.query(
      `SELECT * FROM worker_live_tracking WHERE (booking_id = $1 OR assignment_id = $2) AND is_active = TRUE`,
      [bookingId, assignment.assignment_id]
    );

    const tracking = trackingRes.rows[0];
    const lat = tracking ? Number(tracking.current_lat || tracking.latitude) : 15.364708;
    const lng = tracking ? Number(tracking.current_lng || tracking.longitude) : 75.123955;

    res.json({
      success: true,
      data: {
        booking_id: bookingId,
        worker_id: assignment.worker.worker_id,
        worker_name: assignment.worker.name,
        worker_phone: assignment.worker.phone,
        work_status: assignment.work_status,
        latitude: lat,
        longitude: lng,
        current_lat: lat,
        current_lng: lng,
        is_tracking_active: tracking ? Boolean(tracking.is_active) : (assignment.work_status === "In_Progress"),
        updated_at: tracking ? tracking.updated_at : assignment.assigned_at,
        customer_name: assignment.booking?.customer?.name,
        service_location: assignment.booking?.customer?.address,
        service_type: assignment.booking?.service?.service_name,
        service_owner: assignment.booking?.service_owner?.business_name
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to update work status.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.get("/payments", async (req: Request, res: Response) => {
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

    const paymentItems = assignments.map(a => {
      const b = a.booking;
      const owner = b.service_owner;
      const price = b.service?.price ? Number(b.service.price) : 299;

      const sanitizedOwner = owner.business_name.toLowerCase().replace(/[^a-z0-9]/g, "");
      const upiId = `${sanitizedOwner}@oksbi`;
      const upiPayload = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(owner.business_name)}&am=${price}&cu=INR&tn=${encodeURIComponent(`Booking_${b.booking_id}`)}`;

      return {
        booking_id: b.booking_id,
        service_type: b.service?.service_name || "General Service",
        customer_name: b.customer?.name || "Customer",
        customer_phone: b.customer?.phone || "+91 98450 00000",
        amount: price,
        assignment_status: a.work_status,
        service_owner: {
          owner_id: owner.owner_id,
          business_name: owner.business_name,
          phone: owner.phone,
          operating_area: owner.operating_area,
          upi_id: upiId,
          upi_payload: upiPayload
        },
        payment_record: b.payment ? {
          payment_id: b.payment.payment_id,
          amount: Number(b.payment.amount),
          method: b.payment.method,
          payment_status: b.payment.payment_status,
          created_at: b.payment.created_at
        } : null
      };
    });

    res.json({
      success: true,
      data: paymentItems
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to update work status.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

export default router;
