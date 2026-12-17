import express, { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { pool, prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import { resolveOwnerId } from "../utils/ownerAuth";
import { withTransactionRetry } from "../utils/db_errors";
import { formatDatabaseErrorResponse } from "../services/transaction.service";
import {
  ParsedMultipartFile,
  parseMultipartFormData,
  detectDocumentFormat,
  sanitizeDisplayFilename
} from "../utils/multipart";
import {
  parseTimeToMinutes,
  parseTimeSlotRange,
  calculateScheduleHours,
  isValidIsoDate,
  formatTimeStr
} from "../utils/scheduleTime";

const router = Router();

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
const DOCUMENT_STORAGE_DIR = path.resolve(__dirname, "../../storage/worker-documents");

router.get("/workers", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const workers = await prisma.worker.findMany({
      where: {
        owner_id: ownerId,
        is_active: true
      },
      include: {
        worker_skill: true,
        worker_schedule: true,
        worker_registration_request: {
          select: { address: true }
        },
        assignment: {
          include: {
            booking: true
          }
        }
      },
      orderBy: { worker_id: "asc" }
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const startOfToday = new Date(`${todayStr}T00:00:00.000Z`);
    const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);

    const formattedWorkers = workers.map((w) => {
      const skills = w.worker_skill.map((s) => s.skill_name);
      let dailyWorkingTime = "Not scheduled";
      let totalWorkingHours = 0;
      let assignedTimeSlot = "Not scheduled";

      if (w.worker_schedule && w.worker_schedule.length > 0) {
        const first = w.worker_schedule[0];
        const last = w.worker_schedule[w.worker_schedule.length - 1];
        if (first && last) {
          dailyWorkingTime = `${formatTimeStr(first.slot_start)} – ${formatTimeStr(last.slot_end)}`;
          assignedTimeSlot = `${formatTimeStr(first.slot_start)} – ${formatTimeStr(last.slot_end)}`;
          totalWorkingHours = calculateScheduleHours(w.worker_schedule);
        }
      }

      const assignments = w.assignment || [];
      const completedJobs = assignments.filter(
        (a) => a.work_status === "Completed" || a.booking?.status === "Completed"
      ).length;
      const pendingOrOngoing = assignments.filter(
        (a) =>
          a.booking?.status !== "Cancelled" &&
          a.booking?.status !== "Completed" &&
          (a.work_status === "In_Progress" || a.work_status === "Scheduled")
      ).length;

      const bookingsToday = assignments.filter((a) => {
        if (!a.booking?.slot_start || a.booking.status === "Cancelled") return false;
        const bookingDate = new Date(a.booking.slot_start);
        return bookingDate >= startOfToday && bookingDate < endOfToday;
      }).length;

      const maxDailyCapacity = 5;
      const remainingSlots = Math.max(0, maxDailyCapacity - bookingsToday);

      let remainingAvailability = `Available (${remainingSlots} slots remaining)`;
      if (w.worker_schedule.length === 0) {
        remainingAvailability = "No Schedule Configured";
      } else if (remainingSlots === 0) {
        remainingAvailability = "Fully Occupied";
      } else if (pendingOrOngoing > 0) {
        remainingAvailability = `On Job (${remainingSlots} slots remaining)`;
      }

      const workloadScore = bookingsToday * 2 + pendingOrOngoing;

      return {
        worker_id: w.worker_id,
        name: w.name,
        phone: w.phone,
        address: w.worker_registration_request?.address || "Not on file",
        verification_status: w.is_verified ? "Verified" : "Pending",
        is_verified: Boolean(w.is_verified),
        is_active: Boolean(w.is_active),
        skills,
        daily_working_time: dailyWorkingTime,
        total_working_hours: totalWorkingHours,
        assigned_time_slot: assignedTimeSlot,
        bookings_today: bookingsToday,
        completed_jobs: completedJobs,
        pending_jobs: pendingOrOngoing,
        remaining_availability: remainingAvailability,
        total_workload: `${workloadScore} Work Units (${bookingsToday} bookings, ${pendingOrOngoing} ongoing)`,
        workload_score: workloadScore
      };
    });

    res.json({ success: true, data: formattedWorkers });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to load enterprise workers.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load enterprise workers." : formatted.message
    });
  }
});

router.get("/workers/eligible", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const serviceType = typeof req.query.service_type === "string" ? req.query.service_type.trim().toLowerCase() : "";
    const timeSlotRaw = typeof req.query.time_slot === "string" ? req.query.time_slot.trim() : "";
    const dateQuery = typeof req.query.date === "string" ? req.query.date.trim() : "";
    const bookingIdQuery = typeof req.query.booking_id === "string" ? req.query.booking_id.trim() : "";

    if (dateQuery && !isValidIsoDate(dateQuery)) {
      return res.status(400).json({ success: false, message: "Invalid date format. Use YYYY-MM-DD." });
    }

    let requestedRange = timeSlotRaw ? parseTimeSlotRange(timeSlotRaw) : null;
    if (timeSlotRaw && !requestedRange) {
      return res.status(400).json({
        success: false,
        message: "Invalid time_slot format. Expected e.g. '09:00 AM – 11:00 AM'."
      });
    }

    let windowStart: Date | null = null;
    let windowEnd: Date | null = null;
    let targetDayName: string | null = null;
    let targetServiceCategory: string | null = null;

    if (bookingIdQuery) {
      const targetBooking = await prisma.booking.findFirst({
        where: { booking_id: bookingIdQuery, owner_id: ownerId },
        select: {
          slot_start: true,
          slot_end: true,
          service: { select: { service_category: true } }
        }
      });

      if (!targetBooking) {
        return res.status(404).json({ success: false, message: "Booking not found." });
      }

      targetServiceCategory = targetBooking.service?.service_category?.toLowerCase() ?? null;
      windowStart = new Date(targetBooking.slot_start);
      windowEnd = new Date(targetBooking.slot_end);
      const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      targetDayName = dayNames[windowStart.getUTCDay()] ?? null;

      if (!requestedRange) {
        const sMin = parseTimeToMinutes(windowStart);
        const eMin = parseTimeToMinutes(windowEnd);
        if (sMin !== null && eMin !== null && sMin < eMin) {
          requestedRange = { startMin: sMin, endMin: eMin };
        }
      }
    } else if (requestedRange) {
      const effectiveDate = dateQuery || new Date().toISOString().slice(0, 10);
      const baseMs = new Date(`${effectiveDate}T00:00:00.000Z`).getTime();
      windowStart = new Date(baseMs + requestedRange.startMin * 60 * 1000);
      windowEnd = new Date(baseMs + requestedRange.endMin * 60 * 1000);
      const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      targetDayName = dayNames[new Date(`${effectiveDate}T00:00:00.000Z`).getUTCDay()] ?? null;
    }

    const workers = await prisma.worker.findMany({
      where: {
        owner_id: ownerId,
        is_active: true,
        is_verified: true
      },
      include: {
        worker_skill: true,
        worker_schedule: true,
        assignment: {
          include: { booking: true }
        }
      },
      orderBy: { worker_id: "asc" }
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const startOfToday = new Date(`${todayStr}T00:00:00.000Z`);
    const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);

    const eligibleWorkers = [];

    for (const w of workers) {
      const skills = w.worker_skill.map((s) => s.skill_name.toLowerCase());
      const workerTypeLower = w.worker_type.toLowerCase();

      let matchesService = true;
      if (serviceType || targetServiceCategory) {
        const serviceTokens = serviceType.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
        const hasTokenMatch = skills.some((skill) => {
          if (serviceType && (serviceType.includes(skill) || skill.includes(serviceType))) return true;
          const skillTokens = skill.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
          return skillTokens.some((st) => serviceTokens.includes(st));
        });
        const matchesCategory = Boolean(targetServiceCategory && workerTypeLower === targetServiceCategory);
        const matchesDomainKeyword =
          (workerTypeLower === "electrician" && /(electric|switch|fan|wire|wiring|mcb|light|inverter|panel)/.test(serviceType)) ||
          (workerTypeLower === "plumber" && /(plumb|pipe|valve|tap|tank|leak|drain|sanitary)/.test(serviceType));

        matchesService = hasTokenMatch || matchesCategory || matchesDomainKeyword;
      }

      const schedules = w.worker_schedule || [];
      let slotDisplay = "Not scheduled";
      if (schedules.length > 0 && schedules[0]) {
        slotDisplay = `${formatTimeStr(schedules[0].slot_start)} – ${formatTimeStr(schedules[0].slot_end)}`;
      }

      let matchesTimeSlot = !requestedRange;
      if (requestedRange) {
        matchesTimeSlot = schedules.some((sch) => {
          if (sch.availability && sch.availability.toLowerCase() !== "available") return false;
          if (targetDayName && sch.working_days) {
            const days = sch.working_days.split(",").map((d) => d.trim().toLowerCase());
            if (days.length > 0 && !days.includes(targetDayName.toLowerCase())) return false;
          }
          const schStart = parseTimeToMinutes(sch.slot_start);
          const schEnd = parseTimeToMinutes(sch.slot_end);
          if (schStart === null || schEnd === null) return false;
          return schStart <= requestedRange.startMin && schEnd >= requestedRange.endMin;
        });
      }

      const assignments = w.assignment || [];
      let hasOverlap = false;
      if (windowStart && windowEnd) {
        hasOverlap = assignments.some((a) => {
          if (!a.booking || a.booking_id === bookingIdQuery) return false;
          if (a.booking.status === "Cancelled") return false;
          const workStatus = a.work_status ?? "Scheduled";
          if (workStatus !== "Scheduled" && workStatus !== "In_Progress") return false;
          const bStart = new Date(a.booking.slot_start);
          const bEnd = new Date(a.booking.slot_end);
          return bStart < windowEnd! && bEnd > windowStart!;
        });
      }

      if (matchesService && matchesTimeSlot && !hasOverlap) {
        const completedJobs = assignments.filter(
          (a) => a.work_status === "Completed" || a.booking?.status === "Completed"
        ).length;
        const pendingJobs = assignments.filter(
          (a) =>
            a.booking?.status !== "Cancelled" &&
            a.booking?.status !== "Completed" &&
            (a.work_status === "In_Progress" || a.work_status === "Scheduled")
        ).length;
        const bookingsToday = assignments.filter((a) => {
          if (!a.booking?.slot_start || a.booking.status === "Cancelled") return false;
          const bookingDate = new Date(a.booking.slot_start);
          return bookingDate >= startOfToday && bookingDate < endOfToday;
        }).length;

        const workloadScore = bookingsToday * 3 + pendingJobs * 2;
        eligibleWorkers.push({
          worker_id: w.worker_id,
          name: w.name,
          phone: w.phone,
          is_verified: Boolean(w.is_verified),
          skills: w.worker_skill.map((s) => s.skill_name),
          assigned_time_slot: slotDisplay,
          bookings_today: bookingsToday,
          completed_jobs: completedJobs,
          pending_jobs: pendingJobs,
          workload_score: workloadScore,
          workload_label: `${workloadScore} Work Units (${bookingsToday} jobs today, ${pendingJobs} active)`
        });
      }
    }

    eligibleWorkers.sort((a, b) =>
      b.workload_score - a.workload_score ||
      b.bookings_today - a.bookings_today ||
      b.pending_jobs - a.pending_jobs ||
      a.worker_id.localeCompare(b.worker_id)
    );

    const rankedWithRank = eligibleWorkers.map((w, idx) => ({
      ...w,
      rank: idx + 1,
      is_recommended_for_distribution: idx === eligibleWorkers.length - 1
    }));

    res.json({
      success: true,
      filters_applied: { service_type: serviceType, time_slot: timeSlotRaw.toLowerCase() },
      total_eligible: rankedWithRank.length,
      data: rankedWithRank
    });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

router.get("/attendance", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const dateQuery: string =
      typeof req.query.date === "string" && req.query.date.length > 0
        ? req.query.date
        : new Date().toISOString().slice(0, 10);

    if (!isValidIsoDate(dateQuery)) {
      return res.status(400).json({
        success: false,
        message: "Invalid date format. Use YYYY-MM-DD."
      });
    }

    const workers = await prisma.worker.findMany({
      where: { owner_id: ownerId, is_active: true },
      include: { worker_schedule: true },
      orderBy: { worker_id: "asc" }
    });

    const workerIds = workers.map((w) => w.worker_id);
    const attRes = await pool.query(
      `SELECT * FROM worker_attendance WHERE worker_id = ANY($1) AND attendance_date = $2`,
      [workerIds, dateQuery]
    );

    const attMap = new Map<string, any>();
    attRes.rows.forEach((r) => attMap.set(r.worker_id, r));

    const groups: Record<string, any[]> = {};
    let presentWorkers = 0;
    let absentWorkers = 0;
    let notMarkedWorkers = 0;
    let currentlyWorking = 0;
    let onLeaveWorkers = 0;
    let inactiveWorkers = 0;

    workers.forEach((w) => {
      let timeSlot = "Not Scheduled";
      if (w.worker_schedule && w.worker_schedule.length > 0 && w.worker_schedule[0]) {
        timeSlot = `${formatTimeStr(w.worker_schedule[0].slot_start)} – ${formatTimeStr(w.worker_schedule[0].slot_end)}`;
      }

      const record = attMap.get(w.worker_id);
      let status = "Not Marked";
      let checkIn = "-";
      let checkOut = "-";
      let hoursWorked = "-";

      if (record) {
        const rawCheckIn = record.check_in ?? record.check_in_time ?? null;
        const rawCheckOut = record.check_out ?? record.check_out_time ?? null;
        checkIn = rawCheckIn ? formatTimeStr(rawCheckIn) : "-";
        checkOut = rawCheckOut ? formatTimeStr(rawCheckOut) : "-";

        const dbStatus = String(record.status);
        if (dbStatus === "Present") {
          if (rawCheckIn && !rawCheckOut) {
            status = "In Progress";
            currentlyWorking++;
          } else {
            status = "Present";
            presentWorkers++;
          }
        } else if (dbStatus === "Absent") {
          status = "Absent";
          absentWorkers++;
        } else if (dbStatus === "On_Leave") {
          status = "On Leave";
          onLeaveWorkers++;
        } else if (dbStatus === "Inactive") {
          status = "Inactive";
          inactiveWorkers++;
        } else {
          status = "Not Marked";
          notMarkedWorkers++;
        }

        if (rawCheckIn && rawCheckOut) {
          const startMinutes = parseTimeToMinutes(rawCheckIn);
          const endMinutes = parseTimeToMinutes(rawCheckOut);
          if (startMinutes !== null && endMinutes !== null) {
            let durationMinutes = endMinutes - startMinutes;
            if (durationMinutes < 0) durationMinutes += 24 * 60;
            hoursWorked = `${(durationMinutes / 60).toFixed(2)} Hours`;
          }
        } else if (rawCheckIn && !rawCheckOut) {
          hoursWorked = "In Progress";
        }
      } else {
        status = "Not Marked";
        notMarkedWorkers++;
      }

      const timeSlotGroup = groups[timeSlot] ?? (groups[timeSlot] = []);
      timeSlotGroup.push({
        worker_id: w.worker_id,
        name: w.name,
        assigned_time_slot: timeSlot,
        attendance_status: status,
        check_in_time: checkIn,
        check_out_time: checkOut,
        actual_hours_worked: hoursWorked,
        attendance_date: dateQuery
      });
    });

    res.json({
      success: true,
      date: dateQuery,
      summary: {
        total_workers: workers.length,
        present_workers: presentWorkers,
        absent_workers: absentWorkers,
        not_marked: notMarkedWorkers,
        currently_working: currentlyWorking,
        on_leave_workers: onLeaveWorkers,
        inactive_workers: inactiveWorkers
      },
      grouped_attendance: groups
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to load worker attendance.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load worker attendance." : formatted.message
    });
  }
});

router.post("/workers/request-add", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const {
      worker_name,
      phone,
      address,
      skills,
      start_time,
      end_time,
      working_hours,
      notes
    } = req.body;

    const trimmedName = String(worker_name || "").trim();
    if (!trimmedName || trimmedName.length < 2 || trimmedName.length > 60) {
      return res.status(400).json({
        success: false,
        message: "Worker full name is required and must be between 2 and 60 characters."
      });
    }
    if (!/^[a-zA-Z\s.'-]+$/.test(trimmedName)) {
      return res.status(400).json({
        success: false,
        message: "Worker name can only contain letters, spaces, dots, and hyphens."
      });
    }

    const rawPhone = String(phone || "").trim();
    const cleanDigits = rawPhone.replace(/^(\+91|0)/, "").replace(/\D/g, "");
    if (cleanDigits.length !== 10) {
      return res.status(400).json({
        success: false,
        message: `Phone number must be exactly 10 digits (received ${cleanDigits.length} digits).`
      });
    }
    if (!/^[6-9]/.test(cleanDigits)) {
      return res.status(400).json({
        success: false,
        message: "Indian mobile phone number must begin with 6, 7, 8, or 9."
      });
    }
    const formattedPhone = `+91 ${cleanDigits.slice(0, 5)} ${cleanDigits.slice(5)}`;

    const trimmedAddress = String(address || "").trim();
    if (!trimmedAddress || trimmedAddress.length < 5) {
      return res.status(400).json({
        success: false,
        message: "Residential address must be at least 5 characters long."
      });
    }

    const hoursVal = parseInt(working_hours, 10);
    if (isNaN(hoursVal) || hoursVal < 4 || hoursVal > 12) {
      return res.status(400).json({
        success: false,
        message: "Daily working hours must be an integer between 4 and 12."
      });
    }

    const rawSkillList = Array.isArray(skills) ? skills : String(skills || "").split(",");
    const skillList = rawSkillList.map((s: any) => String(s).trim()).filter(Boolean);
    if (skillList.length === 0) {
      return res.status(400).json({
        success: false,
        message: "At least one qualified skill or service must be provided."
      });
    }

    const startTimeVal = start_time || "09:00:00";
    const endTimeVal = end_time || "17:00:00";
    if (startTimeVal >= endTimeVal) {
      return res.status(400).json({
        success: false,
        message: "Daily working end time must be later than start time."
      });
    }

    const adminRecord = await prisma.admin.findFirst({ select: { admin_id: true } });
    const adminId = adminRecord?.admin_id;
    if (!adminId) {
      return res.status(500).json({ success: false, message: "No active administrator configured." });
    }

    const requestId = `REQ-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;

    let proposedType: "Electrician" | "Plumber" = "Electrician";
    const sLower = (skillList.join(" ") + " " + trimmedName).toLowerCase();
    if (sLower.includes("plumb") || sLower.includes("pipe") || sLower.includes("leak") || sLower.includes("tap") || sLower.includes("drain")) {
      proposedType = "Plumber";
    }

    const txResult = await withTransactionRetry(async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s';");
        // Serialize concurrent worker registration cap checks per service owner
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('OWNER_FLEET_' || $1)::bigint);`, [String(ownerId)]);

        const activeRes = await client.query(
          `SELECT COUNT(*)::int AS count FROM worker WHERE owner_id = $1 AND is_active = true;`,
          [ownerId]
        );
        const pendingRes = await client.query(
          `SELECT COUNT(*)::int AS count FROM worker_registration_request WHERE owner_id = $1 AND status = 'Pending';`,
          [ownerId]
        );

        const activeCount = Number(activeRes.rows[0]?.count) || 0;
        const pendingCount = Number(pendingRes.rows[0]?.count) || 0;

        if (activeCount >= 6) {
          await client.query("ROLLBACK");
          return {
            status: 409,
            body: {
              success: false,
              message: "Workforce capacity limit reached: Service Owner already has the maximum of 6 active workers."
            }
          };
        }

        if (activeCount + pendingCount >= 6) {
          await client.query("ROLLBACK");
          return {
            status: 409,
            body: {
              success: false,
              message: `Workforce capacity limit reached: ${activeCount} active workers and ${pendingCount} pending registration requests already reach the 6-worker maximum.`
            }
          };
        }

        await client.query(`
          INSERT INTO worker_registration_request 
          (request_id, owner_id, admin_id, applicant_name, applicant_phone, proposed_worker_type, worker_name, phone, address, skills, start_time, end_time, working_hours, notes, status, submitted_at)
          VALUES ($1, $2, $3, $4, $5, $6, $4, $5, $7, $8, $9, $10, $11, $12, 'Pending', CURRENT_TIMESTAMP)
        `, [requestId, ownerId, adminId, trimmedName, formattedPhone, proposedType, trimmedAddress, skillList, startTimeVal, endTimeVal, hoursVal, notes || ""]);

        await client.query("COMMIT");
        return {
          status: 200,
          body: {
            success: true,
            message: `Worker addition request for '${trimmedName}' submitted to Administrator for formal approval.`,
            data: {
              request_id: requestId,
              status: "Pending"
            }
          }
        };
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    });

    return res.status(txResult.status).json(txResult.body);
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to submit worker addition request.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.get("/workers/requests", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const result = await pool.query(
      `SELECT * FROM worker_registration_request WHERE owner_id = $1 ORDER BY submitted_at DESC`,
      [ownerId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to load worker registration requests.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load worker registration requests." : formatted.message
    });
  }
});

async function resolveWorkerAndRequestForDoc(
  ownerId: string,
  userRole: string | undefined,
  rawWorkerId: unknown,
  rawRequestId: unknown
): Promise<{ workerId: string | null; requestId: string }> {
  let resolvedWorkerId: string | null = rawWorkerId ? String(rawWorkerId).trim() : null;

  if (resolvedWorkerId) {
    const worker = await prisma.worker.findFirst({
      where: {
        worker_id: resolvedWorkerId,
        ...(userRole === "SERVICE_OWNER" ? { owner_id: ownerId } : {})
      },
      select: { worker_id: true }
    });

    if (!worker) {
      const err: any = new Error("Worker not found under this service owner.");
      err.statusCode = 404;
      throw err;
    }
  }

  let targetRequestId: string | null = null;

  if (rawRequestId) {
    const explicitReq = await pool.query(
      `SELECT request_id, owner_id, worker_id FROM worker_registration_request WHERE request_id = $1;`,
      [String(rawRequestId).trim()]
    );
    if (explicitReq.rows.length === 0) {
      const err: any = new Error("Specified worker registration request was not found.");
      err.statusCode = 404;
      throw err;
    }
    const reqRow = explicitReq.rows[0];
    if (userRole === "SERVICE_OWNER" && reqRow.owner_id !== ownerId) {
      const err: any = new Error("Unauthorized: Registration request belongs to another service owner.");
      err.statusCode = 403;
      throw err;
    }
    if (resolvedWorkerId && reqRow.worker_id && reqRow.worker_id !== resolvedWorkerId) {
      const err: any = new Error("Specified registration request does not belong to the selected worker.");
      err.statusCode = 400;
      throw err;
    }
    targetRequestId = reqRow.request_id;
    if (!resolvedWorkerId && reqRow.worker_id) {
      resolvedWorkerId = reqRow.worker_id;
    }
  } else if (resolvedWorkerId) {
    const workerReq = await pool.query(
      `SELECT request_id FROM worker_registration_request WHERE worker_id = $1 AND owner_id = $2 ORDER BY submitted_at DESC LIMIT 1;`,
      [resolvedWorkerId, ownerId]
    );
    if (workerReq.rows.length > 0) {
      targetRequestId = workerReq.rows[0].request_id;
    }
  }

  if (!targetRequestId) {
    const err: any = new Error("No registration request found for this worker. Submit a registration request or provide its request_id.");
    err.statusCode = 400;
    throw err;
  }

  return { workerId: resolvedWorkerId, requestId: targetRequestId };
}

router.post(
  "/workers/submit-document",
  express.raw({ type: "multipart/form-data", limit: "6mb" }),
  async (req: Request, res: Response) => {
    let writtenFilePath: string | null = null;

    try {
      const ownerId = resolveOwnerId(req);
      const contentType = String(req.headers["content-type"] || "");

      let rawWorkerId: unknown;
      let rawRequestId: unknown;
      let rawDocType: unknown;
      let documentNumber: unknown;
      let fileName: string | undefined;
      let fileUrl: string | undefined;
      let uploadedFile: ParsedMultipartFile | null = null;
      let detectedExt: "pdf" | "jpg" | "png" | null = null;

      if (contentType.toLowerCase().includes("multipart/form-data")) {
        if (!Buffer.isBuffer(req.body)) {
          return res.status(400).json({ success: false, message: "Malformed multipart form-data payload." });
        }
        const parsed = parseMultipartFormData(req.body, contentType);
        if (!parsed) {
          return res.status(400).json({ success: false, message: "Malformed multipart form-data payload." });
        }

        rawWorkerId = parsed.fields.worker_id;
        rawRequestId = parsed.fields.request_id;
        rawDocType = parsed.fields.doc_type;
        documentNumber = parsed.fields.document_number;
        uploadedFile = parsed.file;

        if ((!rawWorkerId && !rawRequestId) || !rawDocType || typeof rawDocType !== "string" || !rawDocType.trim()) {
          return res.status(400).json({
            success: false,
            message: "Document Type and either Worker ID or Registration Request ID are required."
          });
        }

        if (!uploadedFile || uploadedFile.buffer.length === 0) {
          return res.status(400).json({
            success: false,
            message: "A document file (PDF, JPG, or PNG) is required."
          });
        }

        if (uploadedFile.buffer.length > MAX_DOCUMENT_BYTES) {
          return res.status(413).json({
            success: false,
            message: "Document file exceeds the 5 MB size limit."
          });
        }

        const detected = detectDocumentFormat(uploadedFile.buffer);
        if (!detected) {
          return res.status(400).json({
            success: false,
            message: "Unsupported or invalid file format. Only PDF, JPG, and PNG documents are allowed."
          });
        }

        const rawExt = path.extname(uploadedFile.originalName || "").toLowerCase().replace(".", "");
        if (rawExt) {
          const extValid =
            (detected.ext === "pdf" && rawExt === "pdf") ||
            (detected.ext === "jpg" && (rawExt === "jpg" || rawExt === "jpeg")) ||
            (detected.ext === "png" && rawExt === "png");
          if (!extValid) {
            return res.status(400).json({
              success: false,
              message: "File extension does not match actual file contents."
            });
          }
        }
        detectedExt = detected.ext;
      } else {
        rawWorkerId = req.body?.worker_id;
        rawRequestId = req.body?.request_id;
        rawDocType = req.body?.doc_type;
        documentNumber = req.body?.document_number;
        fileName = req.body?.file_name;
        fileUrl = req.body?.file_url;

        if ((!rawWorkerId && !rawRequestId) || !rawDocType) {
          return res.status(400).json({
            success: false,
            message: "Document Type and either Worker ID or Registration Request ID are required."
          });
        }
      }

      const cleanDocType = String(rawDocType).trim();
      const { workerId: resolvedWorkerId, requestId: targetRequestId } = await resolveWorkerAndRequestForDoc(
        ownerId,
        req.user?.role,
        rawWorkerId,
        rawRequestId
      );

      const docId = `DOC-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;
      const docNum = documentNumber
        ? String(documentNumber).trim().slice(0, 50)
        : `DOC-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;

      let fName = fileName || `${cleanDocType.toLowerCase().replace(/\s+/g, "_")}.pdf`;
      let fUrl = fileUrl || `/uploads/docs/${fName}`;

      if (uploadedFile && detectedExt) {
        fName = sanitizeDisplayFilename(uploadedFile.originalName, detectedExt);
        fUrl = `/api/owner/workers/documents/${docId}/file`;

        await fs.promises.mkdir(DOCUMENT_STORAGE_DIR, { recursive: true });
        const targetPath = path.resolve(DOCUMENT_STORAGE_DIR, `${docId}.${detectedExt}`);
        if (!targetPath.startsWith(DOCUMENT_STORAGE_DIR + path.sep)) {
          return res.status(400).json({ success: false, message: "Invalid storage path." });
        }
        await fs.promises.writeFile(targetPath, uploadedFile.buffer);
        writtenFilePath = targetPath;
      }

      let docTypeEnum: "Aadhaar_KYC" | "Trade_License" | "Police_Clearance" = "Aadhaar_KYC";
      const dtLower = cleanDocType.toLowerCase();
      if (dtLower.includes("trade") || dtLower.includes("licen")) {
        docTypeEnum = "Trade_License";
      } else if (dtLower.includes("police") || dtLower.includes("clear")) {
        docTypeEnum = "Police_Clearance";
      }

      await pool.query(
        `INSERT INTO worker_document (document_id, request_id, worker_id, document_type, document_number, file_url, verification_status, uploaded_at, doc_type, file_name, status, submitted_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'Pending', CURRENT_TIMESTAMP, $7, $8, 'Pending', CURRENT_TIMESTAMP)`,
        [docId, targetRequestId, resolvedWorkerId, docTypeEnum, docNum, fUrl, cleanDocType, fName]
      );

      writtenFilePath = null;

      return res.status(uploadedFile ? 201 : 200).json({
        success: true,
        message: `Document '${cleanDocType}' submitted to Administrator for verification review.`,
        data: {
          document_id: docId,
          request_id: targetRequestId,
          worker_id: resolvedWorkerId,
          file_name: fName,
          file_url: fUrl,
          status: "Pending"
        }
      });
    } catch (error: any) {
      if (writtenFilePath) {
        await fs.promises.unlink(writtenFilePath).catch(() => {});
      }
      if (error.statusCode) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      const formatted = formatDatabaseErrorResponse(error, "Failed to submit worker document.");
      return res.status(formatted.statusCode).json({ success: false, message: formatted.message });
    }
  }
);

router.get("/workers/documents/:document_id/file", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const documentId = getSingleParam(req.params.document_id);

    if (!documentId || !/^[a-zA-Z0-9_-]+$/.test(documentId)) {
      return res.status(400).json({ success: false, message: "Invalid document ID." });
    }

    const docRes = await pool.query(
      `SELECT d.document_id, d.file_name
       FROM worker_document d
       JOIN worker w ON d.worker_id = w.worker_id
       WHERE d.document_id = $1 AND w.owner_id = $2
       LIMIT 1`,
      [documentId, ownerId]
    );

    if (docRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }

    const candidates = ["pdf", "jpg", "png"].map((ext) => ({
      ext,
      filePath: path.resolve(DOCUMENT_STORAGE_DIR, `${documentId}.${ext}`)
    }));

    const found = candidates.find(
      (c) => c.filePath.startsWith(DOCUMENT_STORAGE_DIR + path.sep) && fs.existsSync(c.filePath)
    );

    if (!found) {
      return res.status(404).json({ success: false, message: "Uploaded file not found on server." });
    }

    const mimeMap: Record<string, string> = {
      pdf: "application/pdf",
      jpg: "image/jpeg",
      png: "image/png"
    };

    const downloadName = sanitizeDisplayFilename(docRes.rows[0].file_name || `${documentId}.${found.ext}`, found.ext);
    res.setHeader("Content-Type", mimeMap[found.ext] || "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `attachment; filename="${downloadName}"`);
    return res.sendFile(found.filePath);
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to download document.");
    return res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to download document." : formatted.message
    });
  }
});

router.get("/workers/documents", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);

    const workers = await prisma.worker.findMany({
      where: { owner_id: ownerId },
      select: { worker_id: true, name: true }
    });

    const workerIds = workers.map((w) => w.worker_id);
    if (workerIds.length === 0) {
      return res.json({ success: true, data: [] });
    }

    const workerNameMap = new Map<string, string>();
    workers.forEach((w) => workerNameMap.set(w.worker_id, w.name));

    const result = await pool.query(
      `SELECT * FROM worker_document WHERE worker_id = ANY($1) ORDER BY submitted_at DESC`,
      [workerIds]
    );

    const documents = result.rows.map((d) => ({
      ...d,
      worker_name: workerNameMap.get(d.worker_id) || d.worker_id,
      submitted_date: d.submitted_at ? new Date(d.submitted_at).toLocaleDateString("en-GB") : null
    }));

    res.json({ success: true, data: documents });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to load worker documents.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load worker documents." : formatted.message
    });
  }
});

export default router;
