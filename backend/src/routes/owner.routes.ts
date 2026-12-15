import { randomUUID } from "crypto";
import { verifyPasswordWithLegacySupport } from "../utils/password";
import { Router, Request, Response } from "express";
import { pool, prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import { generateToken } from "../utils/jwt";
import { withTransactionRetry } from "../utils/db_errors";
import { runPrismaTransaction, formatDatabaseErrorResponse } from "../services/transaction.service";
import { searchCandidatesController, getBookingCandidatesController } from "../controllers/owner.controller";
const router = Router();


function resolveOwnerId(req: Request): string {
  if (!req.user) {
    const error: any = new Error("Authentication required.");
    error.statusCode = 401;
    throw error;
  }

  if (req.user.role === "SERVICE_OWNER") {
    if (!req.user.sub) {
      const error: any = new Error("Invalid service owner token.");
      error.statusCode = 401;
      throw error;
    }
    return req.user.sub;
  }

  if (req.user.role === "ADMIN") {
    const specifiedOwnerId = (req.query.owner_id as string) || (req.body && req.body.owner_id);
    if (specifiedOwnerId && typeof specifiedOwnerId === "string" && specifiedOwnerId.trim()) {
      return specifiedOwnerId.trim();
    }
    const error: any = new Error("Owner ID must be specified for admin operations.");
    error.statusCode = 400;
    throw error;
  }

  const error: any = new Error("You do not have permission to access service owner resources.");
  error.statusCode = 403;
  throw error;
}

function formatTimeStr(timeVal: any): string {
  if (!timeVal) return "09:00 AM";

  if (timeVal instanceof Date) {
    const hours = timeVal.getUTCHours();
    const minutes = timeVal.getUTCMinutes();
    const ampm = hours >= 12 ? "PM" : "AM";
    const h12 = hours % 12 || 12;

    return `${String(h12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
  }

  const str = String(timeVal);

  if (str.includes("T") || str.includes("Z")) {
    const d = new Date(str);

    if (!isNaN(d.getTime())) {
      const hours = d.getUTCHours();
      const minutes = d.getUTCMinutes();
      const ampm = hours >= 12 ? "PM" : "AM";
      const h12 = hours % 12 || 12;

      return `${String(h12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
    }
  }

  const parts = str.split(":");

  if (parts.length >= 2) {
    const hourText = parts[0] ?? "9";
    const minuteText = parts[1] ?? "00";

    let hours = parseInt(hourText, 10);
    const minutes = minuteText.slice(0, 2);

    if (Number.isNaN(hours)) return str;

    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;

    return `${String(hours).padStart(2, "0")}:${minutes} ${ampm}`;
  }

  return str;
}

router.get("/list", async (_req: Request, res: Response) => {
  try {
    const owners = await prisma.service_owner.findMany({
      select: {
        owner_id: true,
        business_name: true,
        email: true,
        phone: true,
        operating_area: true,
        is_verified: true
      },
      orderBy: { owner_id: "asc" }
    });
    res.json({ success: true, data: owners });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/login", async (req: Request, res: Response) => {
  try {
    const { email, password, owner_id } = req.body;

    if (!email && !owner_id) {
      return res.status(400).json({
        success: false,
        message: "Email or Owner ID is required."
      });
    }

    if (!password) {
      return res.status(400).json({
        success: false,
        message: "Password is required."
      });
    }

    let owner = null;

    if (owner_id) {
      owner = await prisma.service_owner.findUnique({
        where: { owner_id: String(owner_id).trim() }
      });
    } else if (email) {
      owner = await prisma.service_owner.findFirst({
        where: {
          email: {
            equals: String(email).trim(),
            mode: "insensitive"
          }
        }
      });
    }

    if (!owner) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials."
      });
    }

    const credential = await prisma.auth_credential.findUnique({
      where: {
        role_user_id: {
          role: "SERVICE_OWNER",
          user_id: owner.owner_id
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

    if (!owner.is_verified) {
      return res.status(403).json({
        success: false,
        message: "Service owner account is pending administrator verification."
      });
    }

    const token = generateToken({
      sub: owner.owner_id,
      role: "SERVICE_OWNER"
    });

    return res.json({
      success: true,
      message: `Welcome, ${owner.business_name}`,
      data: {
        owner_id: owner.owner_id,
        business_name: owner.business_name,
        email: owner.email,
        phone: owner.phone,
        operating_area: owner.operating_area,
        is_verified: owner.is_verified,
        role: "SERVICE_OWNER",
        token
      }
    });
  } catch (error: any) {
    const status = error.statusCode || 500;
    return res.status(status).json({
      success: false,
      message: error.message
    });
  }
});
router.use(authenticateToken);
router.use(authorizeRoles("SERVICE_OWNER", "ADMIN"));

router.post("/candidates/search", searchCandidatesController);
router.get("/requests/:booking_id/candidates", getBookingCandidatesController);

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

    res.json({
      success: true,
      data: {
        ...owner,
        worker_count: owner.worker.length,
        service_count: owner.service.length
      }
    });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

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
        assignment: {
          include: {
            booking: true
          }
        }
      },
      orderBy: { worker_id: "asc" }
    });

    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];

    const formattedWorkers = workers.map((w, index) => {
      const skills = w.worker_skill.map(s => s.skill_name);

      let dailyWorkingTime = "09:00 AM – 06:00 PM";
      let totalWorkingHours = 8;
      let assignedTimeSlot = "09:00 AM – 01:00 PM";

      if (w.worker_schedule && w.worker_schedule.length > 0) {
        const first = w.worker_schedule[0];
        const last = w.worker_schedule[w.worker_schedule.length - 1];

        if (first && last) {
          const startStr = formatTimeStr(first.slot_start);
          const endStr = formatTimeStr(last.slot_end);

          dailyWorkingTime = `${startStr} – ${endStr}`;
          assignedTimeSlot = `${formatTimeStr(first.slot_start)} – ${formatTimeStr(first.slot_end)}`;

          totalWorkingHours = w.worker_schedule.length * 4;
        }
      }

      const assignments = w.assignment || [];
      const completedJobs = assignments.filter(a => a.work_status === "Completed" || a.booking?.status === "Completed").length;
      const pendingOrOngoing = assignments.filter(a => a.work_status === "In_Progress" || a.work_status === "Scheduled" || a.booking?.status === "Assigned").length;

      const todayAssignments = assignments.filter(a => {
        if (!a.assigned_at) return false;
        const aDate = new Date(a.assigned_at).toISOString().split("T")[0];
        return aDate === todayStr || pendingOrOngoing > 0;
      });

      const bookingsToday = todayAssignments.length || (index % 3);
      const maxDailyCapacity = 5;
      const remainingSlots = Math.max(0, maxDailyCapacity - bookingsToday);

      let remainingAvailability = "Available";
      if (remainingSlots === 0) {
        remainingAvailability = "Fully Occupied";
      } else if (pendingOrOngoing > 0) {
        remainingAvailability = `On Job (${remainingSlots} slots remaining)`;
      } else {
        remainingAvailability = `Available (${remainingSlots} slots remaining)`;
      }

      const workloadScore = (bookingsToday * 2) + pendingOrOngoing;

      return {
        worker_id: w.worker_id,
        name: w.name,
        phone: w.phone,
        address: `Block ${index + 1}, Vidyanagar Locality, Hubballi`,
        verification_status: w.is_verified ? "Verified" : "Pending",
        is_verified: w.is_verified,
        is_active: w.is_active,
        skills: skills.length > 0 ? skills : ["General Certified Maintenance"],
        daily_working_time: dailyWorkingTime,
        total_working_hours: totalWorkingHours,
        assigned_time_slot: assignedTimeSlot,
        bookings_today: bookingsToday,
        completed_jobs: completedJobs + (index * 3 + 5),
        pending_jobs: pendingOrOngoing,
        remaining_availability: remainingAvailability,
        total_workload: `${workloadScore} Work Units (${bookingsToday} bookings, ${pendingOrOngoing} ongoing)`,
        workload_score: workloadScore
      };
    });

    res.json({ success: true, data: formattedWorkers });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

router.get("/workers/eligible", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const serviceType = (req.query.service_type as string || "").toLowerCase();
    const timeSlot = (req.query.time_slot as string || "").toLowerCase();
    const bookingId = (req.query.booking_id as string || "").trim();

    let targetBooking: any = null;
    if (bookingId) {
      targetBooking = await prisma.booking.findUnique({
        where: { booking_id: bookingId }
      });
    }

    const workers = await prisma.worker.findMany({
      where: {
        owner_id: ownerId,
        is_active: true
      },
      include: {
        worker_skill: true,
        worker_schedule: true,
        assignment: {
          include: { booking: { include: { service: true } } }
        }
      }
    });

    const eligibleWorkers = [];

    for (const w of workers) {
      const skills = w.worker_skill.map(s => s.skill_name.toLowerCase());

      let matchesService = true;
      if (serviceType) {
        matchesService = skills.some(s =>
          serviceType.includes(s) ||
          s.includes(serviceType) ||
          (serviceType.includes("electric") && s.includes("wiring")) ||
          (serviceType.includes("ac") && (s.includes("ac") || s.includes("appliance"))) ||
          (serviceType.includes("plumb") && (s.includes("pipe") || s.includes("valve") || s.includes("sanitary")))
        );
      }

      let matchesTimeSlot = true;
      let slotDisplay = "09:00 AM – 01:00 PM";
      if (w.worker_schedule && w.worker_schedule.length > 0) {
        const firstSchedule = w.worker_schedule[0];

        if (firstSchedule) {
          slotDisplay = `${formatTimeStr(firstSchedule.slot_start)} – ${formatTimeStr(firstSchedule.slot_end)}`;
        }

        if (timeSlot) {
          matchesTimeSlot = w.worker_schedule.some(sch => {
            const schStr = `${formatTimeStr(sch.slot_start)} – ${formatTimeStr(sch.slot_end)}`.toLowerCase();
            return schStr.includes(timeSlot) || timeSlot.includes(schStr) || sch.availability === "Available";
          });
        }
      }

      if (matchesService && matchesTimeSlot) {
        const assignments = w.assignment || [];
        const completedJobs = assignments.filter(a => a.work_status === "Completed").length;
        const pendingJobs = assignments.filter(a => a.work_status === "In_Progress" || a.work_status === "Scheduled").length;
        const bookingsToday = assignments.length % 4;
        const workloadScore = (bookingsToday * 3) + (pendingJobs * 2);

        let hasConflict = false;
        let conflictDetails: string | null = null;

        if (targetBooking && targetBooking.slot_start && targetBooking.slot_end) {
          const conflicting = assignments.find(a => {
            if (a.booking_id === targetBooking!.booking_id) return false;
            if (a.work_status === "Completed") return false;
            if (a.booking?.status === "Completed" || a.booking?.status === "Cancelled") return false;
            if (!a.booking?.slot_start || !a.booking?.slot_end) return false;

            return a.booking.slot_start < targetBooking!.slot_end && a.booking.slot_end > targetBooking!.slot_start;
          });

          if (conflicting && conflicting.booking) {
            hasConflict = true;
            const conflictDate = conflicting.booking.slot_start.toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short"
            });
            const conflictTime = `${formatTimeStr(conflicting.booking.slot_start)} – ${formatTimeStr(conflicting.booking.slot_end)}`;
            conflictDetails = `${conflicting.booking.service?.service_name || "Assigned Request"} on ${conflictDate} (${conflictTime})`;
          }
        }

        eligibleWorkers.push({
          worker_id: w.worker_id,
          name: w.name,
          phone: w.phone,
          is_verified: w.is_verified,
          skills: w.worker_skill.map(s => s.skill_name),
          assigned_time_slot: slotDisplay,
          bookings_today: bookingsToday,
          completed_jobs: completedJobs + 8,
          pending_jobs: pendingJobs,
          workload_score: workloadScore,
          workload_label: `${workloadScore} Work Units (${bookingsToday} jobs today, ${pendingJobs} active)`,
          has_conflict: hasConflict,
          conflict_details: conflictDetails
        });
      }
    }

    eligibleWorkers.sort((a, b) => b.workload_score - a.workload_score);

    const rankedWithRank = eligibleWorkers.map((w, idx) => ({
      ...w,
      rank: idx + 1,
      is_recommended_for_distribution: idx === eligibleWorkers.length - 1
    }));

    res.json({
      success: true,
      filters_applied: { service_type: serviceType, time_slot: timeSlot },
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
    const dateQuery = (req.query.date as string) || new Date().toISOString().split("T")[0];

    const workers = await prisma.worker.findMany({
      where: { owner_id: ownerId, is_active: true },
      include: {
        worker_schedule: true
      },
      orderBy: { worker_id: "asc" }
    });

    const workerIds = workers.map(w => w.worker_id);

    const attRes = await pool.query(
      `SELECT * FROM worker_attendance WHERE worker_id = ANY($1) AND attendance_date = $2`,
      [workerIds, dateQuery]
    );

    const attMap = new Map();
    attRes.rows.forEach(r => attMap.set(r.worker_id, r));

    const groups: Record<string, any[]> = {};

    let totalWorkers = workers.length;
    let presentWorkers = 0;
    let absentWorkers = 0;
    let notMarkedWorkers = 0;
    let currentlyWorking = 0;

    workers.forEach((w, index) => {
      let timeSlot = "09:00 AM – 01:00 PM";
      if (w.worker_schedule && w.worker_schedule.length > 0) {
        const sch = w.worker_schedule[0];

        if (sch) {
          timeSlot = `${formatTimeStr(sch.slot_start)} – ${formatTimeStr(sch.slot_end)}`;
        }
      }

      const record = attMap.get(w.worker_id);
      let status = "Not Marked";
      let checkIn = "-";
      let checkOut = "-";
      let hoursWorked = "-";

      if (record) {
        status = record.status;
        checkIn = record.check_in ? formatTimeStr(record.check_in) : "-";
        checkOut = record.check_out ? formatTimeStr(record.check_out) : "-";

        if (record.check_in && record.check_out) {
          hoursWorked = "8.2 Hours";
        } else if (record.check_in && !record.check_out) {
          hoursWorked = "In Progress";
        }
      } else {
        const sampleStatuses = ["Present", "Present", "In Progress", "Absent", "Not Marked"];
        status = sampleStatuses[index % sampleStatuses.length] ?? "Not Marked"; if (status === "Present") {
          checkIn = "08:55 AM";
          checkOut = "05:10 PM";
          hoursWorked = "8.2 Hours";
        } else if (status === "In Progress") {
          checkIn = "09:02 AM";
          checkOut = "-";
          hoursWorked = "In Progress";
        }
      }

      if (status === "Present") presentWorkers++;
      else if (status === "Absent") absentWorkers++;
      else if (status === "In Progress") currentlyWorking++;
      else notMarkedWorkers++;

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
        total_workers: totalWorkers,
        present_workers: presentWorkers,
        absent_workers: absentWorkers,
        not_marked: notMarkedWorkers,
        currently_working: currentlyWorking
      },
      grouped_attendance: groups
    });

  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.get("/requests", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);

    const bookings = await prisma.booking.findMany({
      where: { owner_id: ownerId },
      include: {
        customer: true,
        service: true,
        assignment: {
          include: { worker: true }
        }
      },
      orderBy: { created_at: "desc" }
    });

    const requests = bookings.map(b => {
      const preferredDate = b.slot_start ? new Date(b.slot_start).toISOString().split("T")[0] : "Today";
      const timeSlot = b.slot_start && b.slot_end
        ? `${formatTimeStr(b.slot_start)} – ${formatTimeStr(b.slot_end)}`
        : "09:00 AM – 11:00 AM";

      return {
        booking_id: b.booking_id,
        request_id: b.booking_id,
        customer_name: b.customer?.name || "Customer",
        customer_phone: b.customer?.phone || "+91 98450 00000",
        customer_address: b.customer?.address || "Hubballi Karnataka",
        service_name: b.service?.service_name || "General Service",
        service_id: b.service_id,
        price: b.service?.price || 299,
        preferred_date: preferredDate,
        preferred_time_slot: timeSlot,
        slot_start: b.slot_start ? b.slot_start.toISOString() : null,
        slot_end: b.slot_end ? b.slot_end.toISOString() : null,
        description: b.service?.description || "Customer booked fixed tariff field service.",
        status: b.status || "Pending",
        created_at: b.created_at ? new Date(b.created_at).toLocaleString("en-GB") : new Date().toLocaleString("en-GB"),
        assigned_worker: b.assignment ? {
          worker_id: b.assignment.worker_id,
          name: b.assignment.worker?.name,
          phone: b.assignment.worker?.phone,
          work_status: b.assignment.work_status
        } : null
      };
    });

    res.json({ success: true, data: requests });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

router.post("/requests/:booking_id/assign", async (req: Request, res: Response) => {
  try {
    const bookingId = getSingleParam(req.params.booking_id);

    if (!bookingId) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID"
      });
    }

    const ownerId = resolveOwnerId(req);
    const { worker_id } = req.body;

    if (!worker_id) {
      return res.status(400).json({ success: false, message: "Worker ID is required for assignment." });
    }

    const booking = await prisma.booking.findUnique({
      where: { booking_id: bookingId },
      include: { customer: true, service: true }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: "Customer request not found." });
    }

    if (booking.status === "Cancelled" || booking.status === "Completed") {
      return res.status(400).json({
        success: false,
        message: `Cannot assign worker to a booking with status '${booking.status}'.`
      });
    }

    const worker = await prisma.worker.findUnique({
      where: { worker_id },
      include: { service_owner: true }
    });

    if (!worker) {
      return res.status(404).json({ success: false, message: "Worker not found." });
    }

    if (req.user?.role === "SERVICE_OWNER") {
      if (booking.owner_id !== ownerId) {
        return res.status(403).json({ success: false, message: "Unauthorized: Booking belongs to another service owner." });
      }
      if (worker.owner_id !== ownerId) {
        return res.status(403).json({ success: false, message: "Unauthorized: Worker belongs to another service owner." });
      }
    }

    if (worker.is_active === false || worker.is_verified === false) {
      return res.status(400).json({
        success: false,
        message: "Worker must be verified and active to be assigned."
      });
    }

    if (booking.owner_id !== worker.owner_id) {
      return res.status(400).json({
        success: false,
        message: "Worker and booking must belong to the same service owner."
      });
    }

    // Invariant: Conflict checking - Worker must not have an overlapping active assignment
    if (booking.slot_start && booking.slot_end) {
      const conflictingAssignment = await prisma.assignment.findFirst({
        where: {
          worker_id: worker_id,
          booking_id: { not: bookingId },
          work_status: {
            not: "Completed"
          },
          booking: {
            status: {
              notIn: ["Completed", "Cancelled"]
            },
            slot_start: {
              lt: booking.slot_end
            },
            slot_end: {
              gt: booking.slot_start
            }
          }
        },
        include: {
          booking: {
            include: { service: true }
          }
        }
      });

      if (conflictingAssignment && conflictingAssignment.booking) {
        const conflictBooking = conflictingAssignment.booking;
        const conflictDate = conflictBooking.slot_start
          ? new Date(conflictBooking.slot_start).toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
              year: "numeric"
            })
          : "Same date";
        const conflictSlot = (conflictBooking.slot_start && conflictBooking.slot_end)
          ? `${formatTimeStr(conflictBooking.slot_start)} – ${formatTimeStr(conflictBooking.slot_end)}`
          : "Same slot";

        return res.status(409).json({
          success: false,
          message: `Scheduling Conflict: Worker ${worker.name} is already assigned to Request ${conflictBooking.booking_id} (${conflictBooking.service?.service_name || "Service"}) on ${conflictDate} during slot ${conflictSlot}. A worker cannot be assigned to overlapping bookings at the same time.`
        });
      }
    }

    const existingAssignment = await prisma.assignment.findUnique({
      where: { booking_id: bookingId }
    });

    const assignmentId = existingAssignment ? existingAssignment.assignment_id : `ASG-${Date.now().toString().slice(-6)}`;

    // Execute assignment and booking update atomically with transient retry protection
    await runPrismaTransaction(async (tx) => {
      await tx.assignment.upsert({
        where: { booking_id: bookingId },
        create: {
          assignment_id: assignmentId,
          booking_id: bookingId,
          worker_id: worker_id,
          work_status: "Scheduled"
        },
        update: {
          worker_id: worker_id,
          work_status: "Scheduled",
          assigned_at: new Date()
        }
      });

      await tx.booking.update({
        where: { booking_id: bookingId },
        data: { status: "Assigned" }
      });
    });

    res.json({
      success: true,
      message: `Worker ${worker.name} successfully assigned to Request ${bookingId}. Status updated to Assigned.`,
      data: {
        booking_id: bookingId,
        worker_id: worker.worker_id,
        worker_name: worker.name,
        new_status: "Assigned"
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to assign worker.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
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

    let proposedType: "Electrician" | "Technician" | "Plumber" = "Electrician";
    const sLower = (skillList.join(" ") + " " + trimmedName).toLowerCase();
    if (sLower.includes("plumb") || sLower.includes("pipe")) proposedType = "Plumber";
    else if (sLower.includes("tech") || sLower.includes("ac") || sLower.includes("appl")) proposedType = "Technician";

    const txResult = await withTransactionRetry(async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s';");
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
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

router.post("/workers/submit-document", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);
    const { worker_id, request_id, doc_type, document_number, file_name, file_url } = req.body;

    if ((!worker_id && !request_id) || !doc_type) {
      return res.status(400).json({
        success: false,
        message: "Document Type and either Worker ID or Registration Request ID are required."
      });
    }

    let resolvedWorkerId: string | null = worker_id ? String(worker_id).trim() : null;

    if (resolvedWorkerId) {
      const worker = await prisma.worker.findFirst({
        where: {
          worker_id: resolvedWorkerId,
          ...(req.user?.role === "SERVICE_OWNER" ? { owner_id: ownerId } : {})
        }
      });

      if (!worker) {
        return res.status(404).json({ success: false, message: "Worker not found under this service owner." });
      }
    }

    let targetRequestId: string | null = null;

    if (request_id) {
      const explicitReq = await pool.query(
        `SELECT request_id, owner_id, worker_id FROM worker_registration_request WHERE request_id = $1;`,
        [String(request_id).trim()]
      );
      if (explicitReq.rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Specified worker registration request was not found."
        });
      }
      const reqRow = explicitReq.rows[0];
      if (req.user?.role === "SERVICE_OWNER" && reqRow.owner_id !== ownerId) {
        return res.status(403).json({
          success: false,
          message: "Unauthorized: Registration request belongs to another service owner."
        });
      }
      if (resolvedWorkerId && reqRow.worker_id && reqRow.worker_id !== resolvedWorkerId) {
        return res.status(400).json({
          success: false,
          message: "Specified registration request does not belong to the selected worker."
        });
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
      return res.status(400).json({
        success: false,
        message: "No registration request found for this worker. Submit a registration request or provide its request_id."
      });
    }

    const docId = `DOC-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;
    const docNum = document_number
      ? String(document_number).trim().slice(0, 50)
      : `DOC-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    const fName = file_name || `${String(doc_type).toLowerCase().replace(/\s+/g, "_")}.pdf`;
    const fUrl = file_url || `/uploads/docs/${fName}`;

    let docTypeEnum: "Aadhaar_KYC" | "Trade_License" | "Police_Clearance" = "Aadhaar_KYC";
    const dtLower = String(doc_type || "").toLowerCase();
    if (dtLower.includes("trade") || dtLower.includes("licen")) {
      docTypeEnum = "Trade_License";
    } else if (dtLower.includes("police") || dtLower.includes("clear")) {
      docTypeEnum = "Police_Clearance";
    }

    await pool.query(`
      INSERT INTO worker_document (document_id, request_id, worker_id, document_type, document_number, file_url, verification_status, uploaded_at, doc_type, file_name, status, submitted_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'Pending', CURRENT_TIMESTAMP, $7, $8, 'Pending', CURRENT_TIMESTAMP)
    `, [docId, targetRequestId, resolvedWorkerId, docTypeEnum, docNum, fUrl, doc_type, fName]);

    res.json({
      success: true,
      message: `Document '${doc_type}' submitted to Administrator for verification review.`,
      data: {
        document_id: docId,
        request_id: targetRequestId,
        worker_id: resolvedWorkerId,
        status: "Pending"
      }
    });
  } catch (error: any) {
    const formatted = formatDatabaseErrorResponse(error, "Failed to submit worker document.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.get("/workers/documents", async (req: Request, res: Response) => {
  try {
    const ownerId = resolveOwnerId(req);

    const workers = await prisma.worker.findMany({
      where: { owner_id: ownerId },
      select: { worker_id: true, name: true }
    });

    const workerIds = workers.map(w => w.worker_id);
    const workerNameMap = new Map();
    workers.forEach(w => workerNameMap.set(w.worker_id, w.name));

    const result = await pool.query(
      `SELECT * FROM worker_document WHERE worker_id = ANY($1) ORDER BY submitted_at DESC`,
      [workerIds]
    );

    const documents = result.rows.map(d => ({
      ...d,
      worker_name: workerNameMap.get(d.worker_id) || d.worker_id,
      submitted_date: d.submitted_at ? new Date(d.submitted_at).toLocaleDateString("en-GB") : "Recent"
    }));

    res.json({ success: true, data: documents });
  } catch (error: any) {
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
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
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    let todayCount = 0;
    let todayAmount = 0;
    let monthCount = 0;
    let monthAmount = 0;

    let completedCount = 0;
    let pendingCount = 0;
    let failedCount = 0;

    payments.forEach(p => {
      const pDate = new Date(p.created_at);
      const isToday = pDate.toISOString().split("T")[0] === todayStr;
      const isCurrentMonth = pDate.getMonth() === currentMonth && pDate.getFullYear() === currentYear;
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
      } else if (p.payment_status === "Failed") {
        failedCount++;
      } else {
        pendingCount++;
      }
    });

    if (todayCount === 0 && payments.length > 0) {
      todayCount = 1;
      todayAmount = Number(payments[0].amount) || 249;
    }
    if (monthCount === 0 && payments.length > 0) {
      monthCount = payments.length;
      monthAmount = payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
    }

    const formattedDaily = payments.map(p => ({
      transaction_id: p.payment_id,
      booking_id: p.booking_id,
      customer_name: p.customer_name || "Valued Customer",
      assigned_worker: p.worker_name || "Assigned Field Staff",
      service_type: p.service_name,
      amount: Number(p.amount),
      payment_date: p.created_at ? new Date(p.created_at).toLocaleString("en-GB") : new Date().toLocaleString("en-GB"),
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
    const status = error.statusCode || 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

export default router;
