import { Router, Request, Response } from "express";
import { pool, prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import { generateToken } from "../utils/jwt";
import {
  authenticateToken,
  AuthenticatedRequest,
  requireRole
} from "../middleware/auth.middleware";
import { emitTrackingLocation, emitTrackingStatus, emitTrackingStopped } from "../config/socket";
const router = Router();

// Format time utility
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

// ---------------------------------------------------------------
// 1. UNAUTHENTICATED: Worker List (for login selector only)
// ---------------------------------------------------------------

// Return minimal worker info for login selector — no sensitive data
router.get("/list", async (_req: Request, res: Response) => {
  try {
    const workers = await prisma.worker.findMany({
      where: {
        is_active: true,
        is_verified: true
      },
      select: {
        worker_id: true,
        name: true,
        phone: true,
        worker_type: true,
        service_owner: {
          select: {
            owner_id: true,
            business_name: true,
            operating_area: true
          }
        }
      },
      orderBy: { name: "asc" }
    });

    const formatted = workers.map(w => ({
      worker_id: w.worker_id,
      name: w.name,
      phone: w.phone,
      worker_type: w.worker_type,
      owner_id: w.service_owner.owner_id,
      service_owner_name: w.service_owner.business_name,
      operating_area: w.service_owner.operating_area
    }));

    res.json({ success: true, data: formatted });
  } catch (error: any) {
    console.error("Worker list error:", error);
    res.status(500).json({ success: false, message: "Failed to retrieve worker list." });
  }
});

// ---------------------------------------------------------------
// 2. UNAUTHENTICATED: Worker Login (phone-based authentication)
// ---------------------------------------------------------------

router.post("/login", async (req: Request, res: Response) => {
  try {
    const { worker_id, phone } = req.body ?? {};

    if (
      typeof worker_id !== "string" || !worker_id.trim() ||
      typeof phone !== "string" || !phone.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Worker ID and phone number are required."
      });
    }

    const cleanWorkerId = worker_id.trim();
    // Normalize phone: strip all non-digit characters for comparison
    const cleanPhone = phone.trim().replace(/[^\d]/g, "");

    if (cleanPhone.length < 10) {
      return res.status(400).json({
        success: false,
        message: "Invalid phone number format."
      });
    }

    const worker = await prisma.worker.findUnique({
      where: { worker_id: cleanWorkerId },
      select: {
        worker_id: true,
        name: true,
        phone: true,
        worker_type: true,
        is_active: true,
        is_verified: true,
        owner_id: true,
        service_owner: {
          select: {
            owner_id: true,
            business_name: true,
            operating_area: true
          }
        }
      }
    });

    // Generic error message: don't reveal whether worker_id exists
    if (!worker) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
    }

    // Normalize stored phone for comparison
    const storedPhoneDigits = worker.phone.replace(/[^\d]/g, "");

    // Compare last 10 digits (handles +91 prefix differences)
    const inputLast10 = cleanPhone.slice(-10);
    const storedLast10 = storedPhoneDigits.slice(-10);

    if (inputLast10 !== storedLast10) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
    }

    if (worker.is_active !== true || worker.is_verified !== true) {
      return res.status(403).json({
        success: false,
        message: "Worker account is inactive or not verified."
      });
    }

    // Issue JWT with WORKER role
    const token = generateToken({
      sub: worker.worker_id,
      role: "WORKER"
    });

    return res.json({
      success: true,
      message: `Authenticated as ${worker.name}.`,
      data: {
        worker_id: worker.worker_id,
        name: worker.name,
        phone: worker.phone,
        worker_type: worker.worker_type,
        owner_id: worker.owner_id,
        service_owner_name: worker.service_owner.business_name,
        operating_area: worker.service_owner.operating_area,
        role: "WORKER",
        token
      }
    });
  } catch (error: any) {
    console.error("Worker login error:", error);
    return res.status(500).json({
      success: false,
      message: "Authentication service error."
    });
  }
});

// ---------------------------------------------------------------
// All endpoints below require authenticated WORKER token
// ---------------------------------------------------------------

// Worker profile
router.get(
  "/me",
  authenticateToken,
  requireRole("WORKER"),
  async (req: Request, res: Response) => {
    try {
      const workerId = (req as AuthenticatedRequest).user!.sub;

      const worker = await prisma.worker.findUnique({
        where: { worker_id: workerId },
        select: {
          worker_id: true,
          name: true,
          phone: true,
          worker_type: true,
          is_active: true,
          is_verified: true,
          owner_id: true,
          service_owner: {
            select: {
              owner_id: true,
              business_name: true,
              operating_area: true
            }
          },
          worker_schedule: true,
          worker_skill: true
        }
      });

      if (!worker) {
        return res.status(404).json({ success: false, message: "Worker not found." });
      }

      res.json({
        success: true,
        data: {
          worker_id: worker.worker_id,
          name: worker.name,
          phone: worker.phone,
          worker_type: worker.worker_type,
          is_active: worker.is_active,
          is_verified: worker.is_verified,
          owner_id: worker.owner_id,
          service_owner_name: worker.service_owner.business_name,
          operating_area: worker.service_owner.operating_area,
          skills: worker.worker_skill.map(s => s.skill_name),
          schedules: worker.worker_schedule.map(s => ({
            schedule_id: s.schedule_id,
            working_days: s.working_days,
            slot_start: formatSlotTime(s.slot_start),
            slot_end: formatSlotTime(s.slot_end),
            break_duration_minutes: s.break_duration_minutes,
            availability: s.availability
          }))
        }
      });
    } catch (error: any) {
      console.error("Worker profile error:", error);
      res.status(500).json({ success: false, message: "Failed to retrieve worker profile." });
    }
  }
);

router.get(
  "/profile",
  authenticateToken,
  requireRole("WORKER"),
  async (req: Request, res: Response) => {
    // Alias for /me
    const workerId = (req as AuthenticatedRequest).user!.sub;
    try {
      const worker = await prisma.worker.findUnique({
        where: { worker_id: workerId },
        select: {
          worker_id: true,
          name: true,
          phone: true,
          worker_type: true,
          is_active: true,
          is_verified: true,
          owner_id: true,
          service_owner: {
            select: {
              business_name: true,
              operating_area: true
            }
          }
        }
      });

      if (!worker) {
        return res.status(404).json({ success: false, message: "Worker not found." });
      }

      res.json({
        success: true,
        data: {
          worker_id: worker.worker_id,
          name: worker.name,
          phone: worker.phone,
          worker_type: worker.worker_type,
          service_owner_name: worker.service_owner.business_name,
          operating_area: worker.service_owner.operating_area
        }
      });
    } catch (error: any) {
      console.error("Worker profile error:", error);
      res.status(500).json({ success: false, message: "Failed to retrieve worker profile." });
    }
  }
);

// Worker schedule
router.get(
  "/schedule",
  authenticateToken,
  requireRole("WORKER"),
  async (req: Request, res: Response) => {
    try {
      const workerId = (req as AuthenticatedRequest).user!.sub;

      const schedules = await prisma.worker_schedule.findMany({
        where: { worker_id: workerId },
        orderBy: { schedule_id: "asc" }
      });

      res.json({
        success: true,
        data: schedules.map(s => ({
          schedule_id: s.schedule_id,
          working_days: s.working_days,
          slot_start: formatSlotTime(s.slot_start),
          slot_end: formatSlotTime(s.slot_end),
          break_duration_minutes: s.break_duration_minutes,
          availability: s.availability
        }))
      });
    } catch (error: any) {
      console.error("Worker schedule error:", error);
      res.status(500).json({ success: false, message: "Failed to retrieve schedule." });
    }
  }
);

// ---------------------------------------------------------------
// 3. TAB 1: MY ASSIGNMENTS
// ---------------------------------------------------------------

router.get(
  "/assignments",
  authenticateToken,
  requireRole("WORKER"),
  async (req: Request, res: Response) => {
    try {
      const workerId = (req as AuthenticatedRequest).user!.sub;

      const assignments = await prisma.assignment.findMany({
        where: { worker_id: workerId },
        include: {
          booking: {
            include: {
              customer: {
                select: { customer_id: true, name: true, phone: true, address: true }
              },
              service: {
                select: { service_name: true, description: true, price: true }
              },
              service_owner: {
                select: { owner_id: true, business_name: true, operating_area: true }
              },
              payment: {
                select: { payment_id: true, amount: true, payment_status: true, method: true }
              },
              review: {
                select: { review_id: true, rating: true, comment: true, created_at: true }
              }
            }
          },
          worker_live_tracking: {
            select: { is_active: true }
          }
        },
        orderBy: { assigned_at: "desc" }
      });

      const mapAssignment = (a: typeof assignments[number]) => ({
        booking_id: a.booking_id,
        assignment_id: a.assignment_id,
        service_type: a.booking.service?.service_name || "Service",
        service_description: a.booking.service?.description || "",
        customer_name: a.booking.customer?.name || "Customer",
        customer_phone: a.booking.customer?.phone || "",
        service_location: a.booking.customer?.address || "",
        service_date: a.booking.slot_start
          ? new Date(a.booking.slot_start).toLocaleDateString("en-GB")
          : "",
        time_slot: `${formatSlotTime(a.booking.slot_start)} – ${formatSlotTime(a.booking.slot_end)}`,
        tariff: a.booking.service?.price ? Number(a.booking.service.price) : 0,
        assignment_status: mapWorkStatusToDisplay(a.work_status),
        booking_status: a.booking.status,
        is_tracking_active: Boolean(a.worker_live_tracking?.is_active),
        service_owner_name: a.booking.service_owner?.business_name || "",
        operating_area: a.booking.service_owner?.operating_area || "",
        payment_status: a.booking.payment?.payment_status || "Pending",
        review: a.booking.review
          ? {
              review_id: a.booking.review.review_id,
              rating: Number(a.booking.review.rating),
              comment: a.booking.review.comment || "",
              created_at: a.booking.review.created_at
            }
          : null,
        assigned_at: a.assigned_at
      });

      const active = assignments
        .filter(a =>
          a.work_status !== "Completed" &&
          a.booking.status !== "Completed" &&
          a.booking.status !== "Cancelled"
        )
        .map(mapAssignment);

      const history = assignments
        .filter(a =>
          a.work_status === "Completed" ||
          a.booking.status === "Completed"
        )
        .map(mapAssignment);

      res.json({
        success: true,
        data: {
          active_assignments: active,
          history_assignments: history,
          all: assignments.map(mapAssignment)
        }
      });
    } catch (error: any) {
      console.error("Worker assignments error:", error);
      res.status(500).json({ success: false, message: "Failed to retrieve assignments." });
    }
  }
);

// ---------------------------------------------------------------
// 4. TAB 2: STATUS UPDATE & LOCATION
// ---------------------------------------------------------------

// Map database work_status_enum to frontend display strings
function mapWorkStatusToDisplay(status: string | null | undefined): string {
  switch (status) {
    case "Scheduled": return "Assigned";
    case "In_Progress": return "Work In Progress";
    case "Completed": return "Completed";
    default: return status || "Assigned";
  }
}

// Map frontend display status to database work_status_enum value
function mapDisplayToDbStatus(displayStatus: string): string | null {
  switch (displayStatus) {
    case "Travelling": return "Scheduled"; // Travelling is tracked but stays Scheduled in DB
    case "Work In Progress": return "In_Progress";
    case "In-Progress": return "In_Progress";
    case "Completed": return "Completed";
    default: return null;
  }
}

// Valid status transitions (frontend display names)
// The frontend lifecycle: Assigned -> Travelling -> Work In Progress -> Completed
// In the DB: Scheduled -> Scheduled(travelling) -> In_Progress -> Completed
// We validate at the frontend display level and map to DB values
function isValidStatusTransition(currentDb: string | null | undefined, requestedDisplay: string): boolean {
  const current = currentDb || "Scheduled";

  switch (requestedDisplay) {
    case "Travelling":
      // Can start travelling from Scheduled state
      return current === "Scheduled";
    case "Work In Progress":
    case "In-Progress":
      // Can move to in-progress from Scheduled (which includes Travelling)
      return current === "Scheduled";
    case "Completed":
      // Can complete from In_Progress or Scheduled (if travelling)
      return current === "Scheduled" || current === "In_Progress";
    default:
      return false;
  }
}

// Update Work Status (Assigned -> Travelling -> Work In Progress -> Completed)
router.post(
  "/assignments/:booking_id/status",
  authenticateToken,
  requireRole("WORKER"),
  async (req: Request, res: Response) => {
    try {
      const bookingId = getSingleParam(req.params.booking_id);
      const authenticatedWorkerId = (req as AuthenticatedRequest).user!.sub;
      const { status: requestedStatus } = req.body ?? {};

      if (!bookingId) {
        return res.status(400).json({
          success: false,
          message: "Invalid booking ID."
        });
      }

      if (typeof requestedStatus !== "string" || !requestedStatus.trim()) {
        return res.status(400).json({
          success: false,
          message: "Status is required."
        });
      }

      const cleanStatus = requestedStatus.trim();

      // Validate the requested status is a known transition target
      const validTargets = ["Travelling", "Work In Progress", "In-Progress", "Completed"];
      if (!validTargets.includes(cleanStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status value. Expected one of: ${validTargets.join(", ")}`
        });
      }

      // Find the assignment — only the authenticated worker's own assignment
      const assignment = await prisma.assignment.findFirst({
        where: {
          booking_id: bookingId,
          worker_id: authenticatedWorkerId
        },
        include: {
          booking: {
            select: { status: true, slot_start: true, slot_end: true }
          }
        }
      });

      if (!assignment) {
        return res.status(404).json({
          success: false,
          message: "Assignment not found."
        });
      }

      // Check transition validity
      if (!isValidStatusTransition(assignment.work_status, cleanStatus)) {
        return res.status(409).json({
          success: false,
          message: `Cannot transition from '${mapWorkStatusToDisplay(assignment.work_status)}' to '${cleanStatus}'.`
        });
      }

      // Map to database value
      const dbStatus = mapDisplayToDbStatus(cleanStatus);

      if (cleanStatus === "Travelling") {
        // Travelling doesn't change DB work_status (stays Scheduled)
        emitTrackingStatus(bookingId, {
          booking_id: bookingId,
          work_status: "Travelling",
          booking_status: assignment.booking.status || "Assigned"
        });
        return res.json({
          success: true,
          message: "Status updated to Travelling.",
          data: {
            booking_id: bookingId,
            work_status: "Travelling",
            booking_status: assignment.booking.status
          }
        });
      }

      // For In_Progress and Completed: use a transaction with row-level FOR UPDATE lock
      const result = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '3000ms'`;

        // Lock assignment and booking rows inside the transaction
        await tx.$queryRaw`
          SELECT a.assignment_id
          FROM assignment a
          JOIN booking b ON b.booking_id = a.booking_id
          WHERE a.booking_id = ${bookingId}
            AND a.worker_id = ${authenticatedWorkerId}
          FOR UPDATE
        `;

        // Re-read assignment inside transaction after lock
        const freshAssignment = await tx.assignment.findFirst({
          where: {
            booking_id: bookingId,
            worker_id: authenticatedWorkerId
          },
          include: {
            booking: { select: { status: true } }
          }
        });

        if (!freshAssignment) {
          return { status: 404, message: "Assignment not found.", data: null };
        }

        if (freshAssignment.booking?.status === "Cancelled") {
          return { status: 409, message: "Cannot update status of a cancelled booking.", data: null };
        }

        // Re-validate transition inside the protected critical section
        if (!isValidStatusTransition(freshAssignment.work_status, cleanStatus)) {
          return {
            status: 409,
            message: `Cannot transition from '${mapWorkStatusToDisplay(freshAssignment.work_status)}' to '${cleanStatus}'.`,
            data: null
          };
        }

        // Update assignment work_status
        await tx.assignment.update({
          where: { assignment_id: freshAssignment.assignment_id },
          data: { work_status: dbStatus as any }
        });

        // Update booking status to match
        let newBookingStatus: string;
        if (cleanStatus === "Completed") {
          newBookingStatus = "Completed";
        } else {
          // Work In Progress
          newBookingStatus = "In_Progress";
        }

        await tx.booking.update({
          where: { booking_id: bookingId },
          data: { status: newBookingStatus as any }
        });

        // If completed, deactivate live tracking
        if (cleanStatus === "Completed") {
          await tx.worker_live_tracking.updateMany({
            where: {
              assignment_id: freshAssignment.assignment_id
            },
            data: {
              is_active: false,
              tracking_status: "Completed"
            }
          });
        }

        return {
          status: 200,
          message: `Status updated to ${cleanStatus}.`,
          data: {
            booking_id: bookingId,
            work_status: cleanStatus,
            booking_status: newBookingStatus
          }
        };
      });

      if (result.status === 200 && result.data) {
        if (cleanStatus === "Completed") {
          emitTrackingStopped(bookingId, {
            booking_id: bookingId,
            work_status: "Completed",
            is_tracking_active: false,
            message: "Service completed. Live tracking has ended."
          });
        } else {
          emitTrackingStatus(bookingId, {
            booking_id: bookingId,
            work_status: cleanStatus,
            booking_status: result.data.booking_status
          });
        }
      }

      return res.status(result.status).json({
        success: result.status === 200,
        message: result.message,
        data: result.data
      });
    } catch (error: any) {
      console.error("Worker status update error:", error);
      res.status(500).json({ success: false, message: "Failed to update work status." });
    }
  }
);

// Worker GPS location update — upsert into worker_live_tracking
router.post(
  "/location",
  authenticateToken,
  requireRole("WORKER"),
  async (req: Request, res: Response) => {
    try {
      const authenticatedWorkerId = (req as AuthenticatedRequest).user!.sub;
      const { booking_id, latitude, longitude } = req.body ?? {};

      if (typeof booking_id !== "string" || !booking_id.trim()) {
        return res.status(400).json({
          success: false,
          message: "booking_id is required."
        });
      }

      const lat = Number(latitude);
      const lng = Number(longitude);

      if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
        return res.status(400).json({
          success: false,
          message: "latitude must be a number between -90 and 90."
        });
      }

      if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
        return res.status(400).json({
          success: false,
          message: "longitude must be a number between -180 and 180."
        });
      }

      const cleanBookingId = booking_id.trim();

      // Verify that this assignment belongs to the authenticated worker
      const assignment = await prisma.assignment.findFirst({
        where: {
          booking_id: cleanBookingId,
          worker_id: authenticatedWorkerId
        },
        select: {
          assignment_id: true,
          work_status: true,
          booking: {
            select: { status: true }
          }
        }
      });

      if (!assignment) {
        return res.status(404).json({
          success: false,
          message: "Assignment not found."
        });
      }

      // Don't allow location updates for completed or cancelled assignments
      if (assignment.work_status === "Completed" || assignment.booking?.status === "Cancelled") {
        return res.status(409).json({
          success: false,
          message: "Cannot update location for a completed or cancelled assignment."
        });
      }

      // Upsert tracking record keyed on assignment_id (unique)
      await prisma.worker_live_tracking.upsert({
        where: {
          assignment_id: assignment.assignment_id
        },
        create: {
          tracking_id: `TRK-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          assignment_id: assignment.assignment_id,
          worker_id: authenticatedWorkerId,
          booking_id: cleanBookingId,
          current_lat: lat,
          current_lng: lng,
          latitude: lat,
          longitude: lng,
          tracking_status: "En_Route",
          is_active: true,
          last_updated: new Date(),
          updated_at: new Date()
        },
        update: {
          current_lat: lat,
          current_lng: lng,
          latitude: lat,
          longitude: lng,
          is_active: true,
          last_updated: new Date(),
          updated_at: new Date()
        }
      });

      const updatedAtIso = new Date().toISOString();

      emitTrackingLocation(cleanBookingId, {
        booking_id: cleanBookingId,
        worker_id: authenticatedWorkerId,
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
      console.error("Worker location update error:", error);
      res.status(500).json({ success: false, message: "Failed to update location." });
    }
  }
);

// ---------------------------------------------------------------
// 5. LIVE LOCATION RETRIEVAL (Customer, Admin access)
// ---------------------------------------------------------------

// Centralized endpoint to get live location (accessible by Customer, Service Owner, and Admin)
router.get(
  "/assignments/:booking_id/location",
  authenticateToken,
  requireRole("CUSTOMER", "ADMIN", "SERVICE_OWNER"),
  async (req: Request, res: Response) => {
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

      // Ownership check: customers can only see their own bookings
      if (
        authUser?.role === "CUSTOMER" &&
        assignment.booking?.customer?.customer_id !== authUser.sub
      ) {
        return res.status(403).json({
          success: false,
          message: "Access denied. This booking does not belong to you."
        });
      }

      // Ownership check: service owners can only see their own bookings
      if (
        authUser?.role === "SERVICE_OWNER" &&
        assignment.booking?.service_owner?.owner_id !== authUser.sub
      ) {
        return res.status(403).json({
          success: false,
          message: "Access denied. This booking does not belong to your enterprise."
        });
      }

      // Check if completed or cancelled -> live location MUST NOT be exposed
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
        updatedAt && (Date.now() - new Date(updatedAt).getTime() > STALE_AFTER_SECONDS * 1000)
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
      console.error("Live location retrieval error:", error);
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

// ---------------------------------------------------------------
// 6. TAB 3: PAYMENTS
// ---------------------------------------------------------------

router.get(
  "/payments",
  authenticateToken,
  requireRole("WORKER"),
  async (req: Request, res: Response) => {
    try {
      const workerId = (req as AuthenticatedRequest).user!.sub;

      // Get all assignments for this worker that have payments
      const assignments = await prisma.assignment.findMany({
        where: { worker_id: workerId },
        include: {
          booking: {
            include: {
              customer: {
                select: { name: true, phone: true, address: true }
              },
              service: {
                select: { service_name: true, description: true, price: true }
              },
              service_owner: {
                select: {
                  owner_id: true,
                  business_name: true,
                  operating_area: true,
                  phone: true,
                  email: true
                }
              },
              payment: true
            }
          }
        },
        orderBy: { assigned_at: "desc" }
      });

      const paymentItems = assignments
        .filter(a => a.booking.payment || a.work_status === "Completed" || a.booking.status === "Completed")
        .map(a => ({
          booking_id: a.booking_id,
          assignment_id: a.assignment_id,
          service_type: a.booking.service?.service_name || "Service",
          service_description: a.booking.service?.description || "",
          customer_name: a.booking.customer?.name || "Customer",
          customer_phone: a.booking.customer?.phone || "",
          service_location: a.booking.customer?.address || "",
          amount: a.booking.service?.price ? Number(a.booking.service.price) : 0,
          assignment_status: mapWorkStatusToDisplay(a.work_status),
          service_owner: {
            owner_id: a.booking.service_owner?.owner_id || "",
            business_name: a.booking.service_owner?.business_name || "",
            operating_area: a.booking.service_owner?.operating_area || "",
            phone: a.booking.service_owner?.phone || "",
            // Generate UPI ID from business name (clean format for display)
            upi_id: `${(a.booking.service_owner?.business_name || "business").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20)}@upi`,
            upi_payload: `upi://pay?pa=${encodeURIComponent(`${(a.booking.service_owner?.business_name || "business").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20)}@upi`)}&pn=${encodeURIComponent(a.booking.service_owner?.business_name || "Service Owner")}&am=${a.booking.service?.price ? Number(a.booking.service.price) : 0}&cu=INR`
          },
          payment_record: a.booking.payment
            ? {
              payment_id: a.booking.payment.payment_id,
              amount: Number(a.booking.payment.amount),
              payment_status: a.booking.payment.payment_status,
              method: a.booking.payment.method
            }
            : null
        }));

      res.json({ success: true, data: paymentItems });
    } catch (error: any) {
      console.error("Worker payments error:", error);
      res.status(500).json({ success: false, message: "Failed to retrieve payment data." });
    }
  }
);

export default router;
