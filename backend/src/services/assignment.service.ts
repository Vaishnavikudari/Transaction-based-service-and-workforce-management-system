import { randomUUID } from "crypto";
import { prisma } from "../config/prisma";
import { extractPgErrorCode } from "../utils/db_errors";
import { formatDatabaseErrorResponse } from "./transaction.service";

const RETRYABLE_PG_CODES = new Set(["40001", "40P01", "55P03", "57014"]);
const PERMANENT_PG_CODES = new Set(["23505", "23P01"]);
export const E4_LOCK_TIMEOUT_MS = Number(process.env.E4_LOCK_TIMEOUT_MS) || 3000;
export const E4_MAX_RETRIES = Number(process.env.E4_MAX_RETRIES) || 3;

export interface AssignmentOutcome {
  status: number;
  message: string;
  data: any;
}

/**
 * Engine 4 critical section: acquires deterministic `FOR UPDATE` row locks on both booking and worker
 * before re-validating ownership, active status, half-open slot overlaps, and persisting atomically.
 */
export async function executeAssignmentTransaction(
  bookingId: string,
  worker_id: string,
  authenticatedOwnerId: string
): Promise<AssignmentOutcome> {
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
        return {
          status: 409,
          message: `Cannot assign a worker because the booking status is '${booking.status}'.`,
          data: null
        };
      }

      if (booking.slot_start >= booking.slot_end) {
        return { status: 400, message: "Booking has an invalid time slot range.", data: null };
      }

      const existingAssignment = await tx.assignment.findUnique({ where: { booking_id: bookingId } });
      if (existingAssignment && existingAssignment.work_status && existingAssignment.work_status !== "Scheduled") {
        return {
          status: 409,
          message: "Cannot reassign a booking that is already in progress or completed.",
          data: null
        };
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

/**
 * Retries transient serialization/deadlock/lock-timeout errors with bounded exponential backoff + jitter.
 */
export async function assignWorkerWithRetry(
  bookingId: string,
  workerId: string,
  authenticatedOwnerId: string
): Promise<{ status: number; body: Record<string, any> }> {
  let lastError: any = null;

  for (let attempt = 0; attempt <= E4_MAX_RETRIES; attempt++) {
    try {
      const result = await executeAssignmentTransaction(bookingId, workerId, authenticatedOwnerId);
      if (result.status !== 200 || result.data === null) {
        return { status: result.status, body: { success: false, message: result.message } };
      }
      return { status: 200, body: { success: true, message: result.message, data: result.data } };
    } catch (error: any) {
      lastError = error;
      const pgCode = extractPgErrorCode(error);

      if (PERMANENT_PG_CODES.has(pgCode)) {
        return {
          status: 409,
          body: {
            success: false,
            message: "Assignment conflict: a concurrent operation completed first."
          }
        };
      }

      if (RETRYABLE_PG_CODES.has(pgCode) && attempt < E4_MAX_RETRIES) {
        const jitter = Math.floor(Math.random() * 50);
        const delay = Math.min(100 * Math.pow(2, attempt) + jitter, 2000);
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }

      break;
    }
  }

  const pgCode = extractPgErrorCode(lastError);
  if (pgCode === "55P03") {
    return {
      status: 423,
      body: {
        success: false,
        message: "Resource is temporarily locked. Please try again shortly."
      }
    };
  }
  if (pgCode === "40P01" || pgCode === "40001") {
    return {
      status: 503,
      body: {
        success: false,
        message: "Temporary contention detected. Please retry."
      }
    };
  }

  const formatted = formatDatabaseErrorResponse(lastError, "Assignment transaction failed.");
  return { status: formatted.statusCode, body: { success: false, message: formatted.message } };
}
