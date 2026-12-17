import { Router, Request, Response } from "express";
import { prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import { resolveOwnerId } from "../utils/ownerAuth";
import { formatUtcSlotTime } from "../utils/scheduleTime";
import { assignWorkerWithRetry } from "../services/assignment.service";
import { formatDatabaseErrorResponse } from "../services/transaction.service";
import {
  searchCandidatesController,
  getBookingCandidatesController
} from "../controllers/owner.controller";

const router = Router();

router.post("/candidates/search", searchCandidatesController);
router.get("/requests/:booking_id/candidates", getBookingCandidatesController);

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
        ? `${formatUtcSlotTime(b.slot_start)} – ${formatUtcSlotTime(b.slot_end)}`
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
    const formatted = formatDatabaseErrorResponse(error, "Failed to load booking requests.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load booking requests." : formatted.message
    });
  }
});

router.post("/requests/:booking_id/assign", async (req: Request, res: Response) => {
  const bookingId = getSingleParam(req.params.booking_id);
  const rawWorkerId = req.body?.worker_id;
  const workerId = typeof rawWorkerId === "string" ? rawWorkerId.trim() : "";

  let authenticatedOwnerId: string;
  try {
    authenticatedOwnerId = resolveOwnerId(req);
  } catch (err: any) {
    return res.status(err.statusCode || 401).json({ success: false, message: err.message });
  }

  if (!bookingId) {
    return res.status(400).json({ success: false, message: "Invalid booking ID" });
  }

  if (!workerId) {
    return res.status(400).json({ success: false, message: "Valid Worker ID is required." });
  }

  const outcome = await assignWorkerWithRetry(bookingId, workerId, authenticatedOwnerId);
  return res.status(outcome.status).json(outcome.body);
});

export default router;
