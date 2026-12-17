import { randomUUID } from "crypto";
import { Router, Request, Response } from "express";
import { prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import {
  comparePassword,
  hashPassword,
  generateSecureTemporaryPassword
} from "../utils/password";
import { generateToken } from "../utils/jwt";
import { runPrismaTransaction, formatDatabaseErrorResponse } from "../services/transaction.service";
import { authRateLimiter, adminResetRateLimiter } from "../middleware/rateLimit.middleware";
import { formatUtcSlotTime } from "../utils/scheduleTime";

const router = Router();

function determineTradeDomain(text: string): "Electrician" | "Plumber" {
  const lower = text.toLowerCase();
  if (lower.includes("plumb") || lower.includes("pipe") || lower.includes("leak") || lower.includes("valve") || lower.includes("tap") || lower.includes("sanitary") || lower.includes("drain") || lower.includes("spindle") || lower.includes("tank")) {
    return "Plumber";
  }
  return "Electrician";
}

router.post("/auth/login", authRateLimiter, async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: "Email and password are required" });
    }

    const cleanEmail = String(email).trim().toLowerCase();

    const admin = await prisma.admin.findFirst({
      where: {
        email: {
          equals: cleanEmail,
          mode: "insensitive"
        }
      }
    });

    if (!admin || !admin.password_hash) {
      return res.status(401).json({ success: false, message: "Invalid administrator credentials provided." });
    }

    const isMatch = await comparePassword(password, admin.password_hash).catch(() => false);

    if (!isMatch) {
      return res.status(401).json({ success: false, message: "Invalid administrator credentials provided." });
    }

    const token = generateToken({ sub: admin.admin_id, role: "ADMIN" });

    return res.json({
      success: true,
      message: "Administrator authenticated successfully",
      data: {
        admin_id: admin.admin_id,
        name: admin.name || "Administrator",
        email: admin.email,
        role: "ADMIN",
        token
      }
    });
  } catch (err: any) {
    console.error("Login error:", err);
    const formatted = formatDatabaseErrorResponse(err, "Authentication service error.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Authentication service error." : formatted.message
    });
  }
});

router.use(authenticateToken);
router.use(authorizeRoles("ADMIN"));

router.get("/metrics", async (_req: Request, res: Response) => {
  try {
    const totalOwners = await prisma.service_owner.count();
    const verifiedOwners = await prisma.service_owner.count({ where: { is_verified: true } });

    const totalWorkers = await prisma.worker.count({ where: { is_active: true } });
    const verifiedWorkers = await prisma.worker.count({ where: { is_verified: true, is_active: true } });

    const totalServices = await prisma.service.count();

    const services = await prisma.service.findMany({ select: { price: true } });
    const prices = services.map(s => Number(s.price));
    const avgTariff = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
    const minTariff = prices.length ? Math.min(...prices) : 0;
    const maxTariff = prices.length ? Math.max(...prices) : 0;

    const unverifiedOwners = await prisma.service_owner.count({ where: { is_verified: false } });
    const unverifiedWorkers = await prisma.worker.count({ where: { is_verified: false, is_active: true } });
    const pendingRequests = unverifiedOwners + unverifiedWorkers;

    const totalCustomers = await prisma.customer.count();
    const totalBookings = await prisma.booking.count();
    const pendingBookings = await prisma.booking.count({ where: { status: "Pending" } });
    const completedBookings = await prisma.booking.count({ where: { status: "Completed" } });
    const cancelledBookings = await prisma.booking.count({ where: { status: "Cancelled" } });
    const allPayments = await prisma.payment.findMany({ select: { amount: true, payment_status: true } });
    const completedRevenue = allPayments
      .filter(p => p.payment_status === "Completed")
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const escrowBalance = allPayments
      .filter(p => p.payment_status === "Held_in_Escrow")
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    res.json({
      success: true,
      data: {
        totalOwners,
        verifiedOwners,
        totalWorkers,
        verifiedWorkers,
        totalServices,
        pendingRequests,
        totalCustomers,
        totalBookings,
        pendingBookings,
        completedBookings,
        cancelledBookings,
        completedRevenue,
        escrowBalance,
        avgTariff,
        minTariff,
        maxTariff,
      }
    });
  } catch (err: any) {
    console.error("Error fetching metrics:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to fetch database metrics.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to fetch database metrics." : formatted.message
    });
  }
});

router.get("/owners", async (_req: Request, res: Response) => {
  try {
    const rawOwners = await prisma.service_owner.findMany({
      include: {
        worker: {
          where: { is_active: true },
          include: { worker_skill: true, worker_schedule: true }
        },
        service: true,
        booking: {
          select: {
            review: { select: { rating: true } }
          }
        }
      },
      orderBy: { owner_id: "asc" }
    });

    const owners = rawOwners.map((o) => {
      const domainsSet = new Set<string>();
      o.service.forEach(s => domainsSet.add(determineTradeDomain(s.service_name)));
      o.worker.forEach(w => {
        w.worker_skill.forEach(sk => domainsSet.add(determineTradeDomain(sk.skill_name)));
      });
      if (domainsSet.size === 0) {
        domainsSet.add(determineTradeDomain(o.business_name));
      }

      let trade_domains = Array.from(domainsSet);
      if (trade_domains.includes("Plumber") && trade_domains.length > 1) {
        const isPrimarilyPlumber = o.business_name.toLowerCase().includes("plumb") || o.business_name.toLowerCase().includes("flow");
        trade_domains = isPrimarilyPlumber ? ["Plumber"] : trade_domains.filter(t => t !== "Plumber");
      }

      const ratings = o.booking
        .map(b => (b.review ? Number(b.review.rating) : null))
        .filter((val): val is number => val !== null && Number.isFinite(val));
      const rating = ratings.length > 0
        ? Number((ratings.reduce((sum, r) => sum + r, 0) / ratings.length).toFixed(1))
        : 0;

      return {
        owner_id: o.owner_id,
        business_name: o.business_name,
        proprietor_name: o.business_name.split(" ")[0] + " Proprietor",
        email: o.email,
        phone: o.phone,
        operating_area: o.operating_area,
        trade_domains,
        is_verified: o.is_verified ?? false,
        rating,
        reviews_count: ratings.length,
        joined_date: o.is_verified ? "Verified Partner" : "Pending Verification",
        workforce_count: o.worker.length,
        workforce_limit: 6,
        services_count: o.service.length
      };
    });

    res.json({ success: true, data: owners });
  } catch (err: any) {
    console.error("Error fetching owners:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to fetch service owners.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to fetch service owners." : formatted.message
    });
  }
});

router.get("/owners/:id", async (req: Request, res: Response) => {
  try {
    const id = getSingleParam(req.params.id);

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Invalid owner ID"
      });
    }

    const owner = await prisma.service_owner.findUnique({
      where: { owner_id: id },
      include: {
        worker: {
          where: { is_active: true },
          include: {
            worker_skill: true,
            worker_schedule: true,
            assignment: {
              include: {
                booking: {
                  select: {
                    status: true,
                    review: { select: { rating: true } }
                  }
                }
              }
            }
          }
        },
        service: true
      }
    });

    if (!owner) {
      return res.status(404).json({
        success: false,
        message: "Owner not found"
      });
    }

    const workers = owner.worker.map(w => {
      const completedJobs = w.assignment.filter(
        a => a.work_status === "Completed" || a.booking?.status === "Completed"
      ).length;
      const activeJobs = w.assignment.filter(
        a => a.booking?.status !== "Cancelled" && a.booking?.status !== "Completed" && a.work_status !== "Completed"
      ).length;
      const wRatings = w.assignment
        .map(a => (a.booking?.review ? Number(a.booking.review.rating) : null))
        .filter((val): val is number => val !== null && Number.isFinite(val));
      const workerRating = wRatings.length > 0
        ? Number((wRatings.reduce((sum, r) => sum + r, 0) / wRatings.length).toFixed(1))
        : 0;

      return {
        worker_id: w.worker_id,
        name: w.name,
        phone: w.phone,
        trade: determineTradeDomain(
          w.worker_skill.map(s => s.skill_name).join(" ") || w.name
        ),
        rating: workerRating,
        jobs_per_day: activeJobs,
        completed_jobs: completedJobs,
        time_slots: w.worker_schedule.map(
          s => `${formatUtcSlotTime(s.slot_start)} - ${formatUtcSlotTime(s.slot_end)}`
        ),
        skills: w.worker_skill.map(s => s.skill_name),
        status: w.worker_schedule.some(
          s => s.availability === "Booked"
        ) || activeJobs > 0 ? "On Job" : "Available",
        is_verified: w.is_verified ?? false
      };
    });

    const services = owner.service.map(s => ({
      service_id: s.service_id,
      service_name: s.service_name,
      category: determineTradeDomain(s.service_name),
      price: Number(s.price),
      duration_min: s.duration_min,
      description: s.description || ""
    }));

    const ownerRatings = workers.map(w => w.rating).filter(r => r > 0);
    const ownerRating = ownerRatings.length > 0
      ? Number((ownerRatings.reduce((sum, r) => sum + r, 0) / ownerRatings.length).toFixed(1))
      : 0;

    res.json({
      success: true,
      data: {
        owner_id: owner.owner_id,
        business_name: owner.business_name,
        proprietor_name: owner.business_name.split(" ")[0] + " Proprietor",
        email: owner.email,
        phone: owner.phone,
        operating_area: owner.operating_area,
        is_verified: owner.is_verified ?? false,
        rating: ownerRating,
        workforce_count: workers.length,
        workforce_limit: 6,
        workers,
        services
      }
    });
  } catch (err: any) {
    console.error("Error fetching owner detail:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to fetch owner details.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to fetch owner details." : formatted.message
    });
  }
});

router.get("/workers", async (_req: Request, res: Response) => {
  try {
    const rawWorkers = await prisma.worker.findMany({
      where: { is_active: true },
      include: {
        service_owner: true,
        worker_skill: true,
        worker_schedule: true,
        assignment: {
          include: {
            booking: {
              select: {
                status: true,
                slot_start: true,
                review: { select: { rating: true } }
              }
            }
          }
        }
      },
      orderBy: { worker_id: "asc" }
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const workers = rawWorkers.map((w) => {
      const skills = w.worker_skill.map(s => s.skill_name);
      const trade = determineTradeDomain(skills.join(" ") || w.name);
      const completed_jobs = w.assignment.filter(
        a => a.work_status === "Completed" || a.booking?.status === "Completed"
      ).length;
      const activeAssignments = w.assignment.filter(
        a => a.booking?.status !== "Cancelled" && a.booking?.status !== "Completed" && a.work_status !== "Completed"
      ).length;
      const jobs_per_day = w.assignment.filter(
        a => a.booking?.slot_start && new Date(a.booking.slot_start).toISOString().slice(0, 10) === todayStr && a.booking.status !== "Cancelled"
      ).length;
      const isBooked = w.worker_schedule.some(s => s.availability === "Booked") || activeAssignments > 0;
      const status = isBooked ? "On Job" : (w.worker_schedule.length > 0 ? "Available" : "Off Duty");

      const time_slots = w.worker_schedule.length > 0
        ? w.worker_schedule.map(s => `${formatUtcSlotTime(s.slot_start)} - ${formatUtcSlotTime(s.slot_end)}`)
        : [];

      const ratings = w.assignment
        .map(a => (a.booking?.review ? Number(a.booking.review.rating) : null))
        .filter((val): val is number => val !== null && Number.isFinite(val));
      const rating = ratings.length > 0
        ? Number((ratings.reduce((sum, r) => sum + r, 0) / ratings.length).toFixed(1))
        : 0;

      return {
        worker_id: w.worker_id,
        owner_id: w.owner_id,
        owner_business: w.service_owner.business_name,
        owner_area: w.service_owner.operating_area,
        owner_phone: w.service_owner.phone,
        name: w.name,
        phone: w.phone,
        trade,
        rating,
        jobs_per_day,
        completed_jobs,
        time_slots,
        skills,
        status,
        is_verified: w.is_verified ?? false
      };
    });

    res.json({ success: true, data: workers });
  } catch (err: any) {
    console.error("Error fetching workers:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to fetch workers.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to fetch workers." : formatted.message
    });
  }
});

router.post("/workers/:id/decommission", async (req: Request, res: Response) => {
  try {
    const id = getSingleParam(req.params.id);
    const { reason } = req.body;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Invalid worker ID"
      });
    }

    const worker = await prisma.worker.findUnique({
      where: { worker_id: id },
      include: { service_owner: true }
    });

    if (!worker) {
      return res.status(404).json({ success: false, message: "Worker not found" });
    }

    await prisma.worker.update({
      where: { worker_id: id },
      data: { is_active: false }
    });

    res.json({
      success: true,
      message: `Worker ${worker.name} successfully decommissioned from ${worker.service_owner.business_name}. (${reason || "Owner Request"})`
    });
  } catch (err: any) {
    console.error("Error decommissioning worker:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to decommission worker.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to decommission worker." : formatted.message
    });
  }
});

router.get("/services", async (_req: Request, res: Response) => {
  try {
    const rawServices = await prisma.service.findMany({
      include: {
        service_owner: true
      },
      orderBy: { service_id: "asc" }
    });

    const groupedMap = new Map<string, any>();

    rawServices.forEach(s => {
      const key = s.service_name.trim().toLowerCase();
      if (!groupedMap.has(key)) {
        groupedMap.set(key, {
          service_id: s.service_id,
          service_name: s.service_name,
          category: determineTradeDomain(s.service_name),
          price: Number(s.price),
          duration_min: s.duration_min,
          description: s.description || "Standard fixed-price certified service.",
          owner_ids: [s.owner_id],
          owners: [
            {
              owner_id: s.service_owner.owner_id,
              business_name: s.service_owner.business_name,
              proprietor_name: s.service_owner.business_name.split(" ")[0]
            }
          ]
        });
      } else {
        const item = groupedMap.get(key);
        if (!item.owner_ids.includes(s.owner_id)) {
          item.owner_ids.push(s.owner_id);
          item.owners.push({
            owner_id: s.service_owner.owner_id,
            business_name: s.service_owner.business_name,
            proprietor_name: s.service_owner.business_name.split(" ")[0]
          });
        }
      }
    });

    const services = Array.from(groupedMap.values());
    res.json({ success: true, data: services });
  } catch (err: any) {
    console.error("Error fetching services:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to fetch services.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to fetch services." : formatted.message
    });
  }
});

router.post("/services", async (req: Request, res: Response) => {
  try {
    const { service_name, owner_id, category, price, duration_min, description } = req.body;

    if (
      typeof service_name !== "string" ||
      typeof owner_id !== "string" ||
      typeof category !== "string" ||
      service_name.trim().length === 0 ||
      owner_id.trim().length === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid service name, owner ID, and category are required."
      });
    }

    const validCategories = ["Electrician", "Plumber"];
    if (!validCategories.includes(category)) {
      return res.status(400).json({
        success: false,
        message: "Only Electrical (Electrician) and Plumbing (Plumber) service categories are supported."
      });
    }

    const numericPrice = Number(price);
    const numericDuration = Number(duration_min);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({
        success: false,
        message: "Price must be a valid positive number."
      });
    }

    if (!Number.isInteger(numericDuration) || numericDuration <= 0 || numericDuration > 1440) {
      return res.status(400).json({
        success: false,
        message: "Duration must be a positive whole number up to 1440 minutes."
      });
    }

    if (description !== undefined && typeof description !== "string") {
      return res.status(400).json({
        success: false,
        message: "Description must be text."
      });
    }

    const owner = await prisma.service_owner.findUnique({
      where: { owner_id },
      include: { service: true }
    });

    if (!owner) {
      return res.status(404).json({ success: false, message: "Service owner not found" });
    }

    const isPlumberOwner = owner.business_name.toLowerCase().includes("plumb") || owner.business_name.toLowerCase().includes("flow");
    if (isPlumberOwner && category !== "Plumber") {
      return res.status(400).json({
        success: false,
        message: `Domain Violation: ${owner.business_name} specializes exclusively in Plumbing and cannot offer ${category} services.`
      });
    }
    if (!isPlumberOwner && category === "Plumber") {
      return res.status(400).json({
        success: false,
        message: `Domain Violation: ${owner.business_name} is an Electrical provider and cannot offer Plumbing services.`
      });
    }

    const existingSameName = await prisma.service.findMany({
      where: {
        service_name: {
          equals: service_name.trim(),
          mode: "insensitive"
        }
      }
    });

    if (existingSameName.length >= 3) {
      return res.status(400).json({
        success: false,
        message: `Quota Limit: Maximum 3 service owners are already offering '${service_name}'.`
      });
    }

    const cat: "Electrician" | "Plumber" = category === "Plumber" ? "Plumber" : "Electrician";

    const newServiceId = `SRV-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;
    const created = await prisma.service.create({
      data: {
        service_id: newServiceId,
        owner_id,
        service_category: cat,
        service_name: service_name.trim(),
        price: price,
        duration_min: Number(duration_min),
        description: description?.trim() || "Standard certified field service."
      }
    });

    res.json({
      success: true,
      message: `Service '${created.service_name}' successfully created in database for ${owner.business_name}.`,
      data: created
    });
  } catch (err: any) {
    console.error("Error creating service:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to create service.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to create service." : formatted.message
    });
  }
});

router.get("/requests", async (_req: Request, res: Response) => {
  try {
    const unverifiedOwners = await prisma.service_owner.findMany({
      where: { is_verified: false },
      orderBy: { owner_id: "asc" }
    });

    const unverifiedWorkers = await prisma.worker.findMany({
      where: { is_verified: false, is_active: true },
      include: { service_owner: true, worker_skill: true, worker_schedule: true },
      orderBy: { worker_id: "asc" }
    });

    const unverifiedWorkerIds = unverifiedWorkers.map(w => w.worker_id);
    const workerDocs = unverifiedWorkerIds.length > 0 && prisma.worker_document
      ? await prisma.worker_document.findMany({
          where: { worker_id: { in: unverifiedWorkerIds } },
          orderBy: { submitted_at: "desc" }
        })
      : [];

    const docsByWorkerId = new Map<string, any[]>();
    workerDocs.forEach((d: any) => {
      if (!d.worker_id) return;
      const arr = docsByWorkerId.get(d.worker_id) || [];
      arr.push({
        document_id: d.document_id,
        request_id: d.request_id,
        doc_type: d.doc_type || d.document_type,
        document_type: d.document_type,
        doc_number: d.document_number,
        document_number: d.document_number,
        file_name: d.file_name,
        file_url: d.file_url,
        verification_status: d.verification_status || d.status || "Pending",
        submitted_at: d.submitted_at ? d.submitted_at.toISOString() : null,
        admin_remarks: d.admin_remarks || null
      });
      docsByWorkerId.set(d.worker_id, arr);
    });

    const requests: any[] = [];

    unverifiedOwners.forEach((o) => {
      const trade = determineTradeDomain(o.business_name);
      requests.push({
        request_id: `REQ-O-${o.owner_id}`,
        type: "owner",
        applicant_name: o.business_name.split(" ")[0] + " Proprietor",
        business_name: o.business_name,
        trade_domains: [trade],
        operating_area: o.operating_area,
        phone: o.phone,
        email: o.email,
        qualification_notes: `Registered commercial service enterprise filed in municipal zone. Trade domain: ${trade}.`,
        status: "pending",
        submitted_at: null,
        reviewed_at: null,
        rejection_reason: null,
        documents: [],
        verification_doc: null
      });
    });

    unverifiedWorkers.forEach((w) => {
      const trade = determineTradeDomain(w.worker_skill.map(s => s.skill_name).join(" ") || w.name);
      const realDocs = docsByWorkerId.get(w.worker_id) || [];
      const firstDoc = realDocs.length > 0 ? realDocs[0] : null;

      requests.push({
        request_id: `REQ-W-${w.worker_id}`,
        type: "worker",
        applicant_name: w.name,
        owner_id: w.owner_id,
        owner_business: w.service_owner.business_name,
        trade,
        phone: w.phone,
        email: null,
        skills: w.worker_skill.map(s => s.skill_name),
        time_slots: w.worker_schedule.length > 0
          ? w.worker_schedule.map(s => `${formatUtcSlotTime(s.slot_start)} - ${formatUtcSlotTime(s.slot_end)}`)
          : [],
        qualification_notes: `Certified ${trade} technician with specialized vocational training and field experience.`,
        status: "pending",
        submitted_at: firstDoc?.submitted_at || null,
        reviewed_at: null,
        rejection_reason: null,
        documents: realDocs,
        verification_doc: firstDoc
      });
    });

    const dbRequests = await prisma.worker_registration_request.findMany({
      include: {
        service_owner: true,
        worker_document: true
      },
      orderBy: { submitted_at: "desc" }
    });

    dbRequests.forEach((r) => {
      const workerName = r.worker_name || r.applicant_name || "Applicant";
      const skillsArr = Array.isArray(r.skills) ? r.skills : (r.skills ? [String(r.skills)] : []);
      const tradeContext = `${r.proposed_worker_type || ""} ${skillsArr.join(" ")} ${workerName}`;
      const trade = determineTradeDomain(tradeContext);
      const realDocs = Array.isArray(r.worker_document)
        ? r.worker_document.map((d: any) => ({
            document_id: d.document_id,
            request_id: d.request_id,
            doc_type: d.doc_type || d.document_type,
            document_type: d.document_type,
            doc_number: d.document_number,
            document_number: d.document_number,
            file_name: d.file_name,
            file_url: d.file_url,
            verification_status: d.verification_status || d.status || "Pending",
            submitted_at: d.submitted_at ? d.submitted_at.toISOString() : null,
            admin_remarks: d.admin_remarks || null
          }))
        : [];
      const firstDoc = realDocs.length > 0 ? realDocs[0] : null;

      requests.push({
        request_id: r.request_id,
        type: "worker",
        applicant_name: workerName,
        owner_id: r.owner_id,
        owner_business: r.service_owner?.business_name || "Registered Enterprise",
        trade,
        phone: r.phone || r.applicant_phone || "",
        email: null,
        skills: skillsArr.length > 0 ? skillsArr : [trade],
        time_slots: r.start_time && r.end_time
          ? [`${formatUtcSlotTime(r.start_time)} - ${formatUtcSlotTime(r.end_time)}`]
          : [],
        qualification_notes: r.notes || `Application for ${trade} filed under ${r.service_owner?.business_name || "Enterprise"}.`,
        status: (r.status || "Pending").toLowerCase(),
        submitted_at: r.submitted_at ? r.submitted_at.toISOString() : null,
        reviewed_at: r.reviewed_at ? r.reviewed_at.toISOString() : null,
        rejection_reason: r.remarks,
        documents: realDocs,
        verification_doc: firstDoc
      });
    });

    res.json({ success: true, data: requests });
  } catch (err: any) {
    console.error("Error fetching requests:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to fetch onboarding requests.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to fetch onboarding requests." : formatted.message
    });
  }
});

router.post("/requests/:id/accept", async (req: Request, res: Response) => {
  try {
    const id = getSingleParam(req.params.id);

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Invalid request ID"
      });
    }

    const adminId = req.user?.sub;
    if (!adminId) {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required."
      });
    }

    if (id.startsWith("REQ-O-")) {
      const ownerId = id.replace("REQ-O-", "");
      const existingOwner = await prisma.service_owner.findUnique({ where: { owner_id: ownerId } });
      if (!existingOwner) {
        return res.status(404).json({ success: false, message: "Service Owner application not found." });
      }
      if (existingOwner.is_verified === true) {
        return res.status(409).json({ success: false, message: "Service Owner is already verified." });
      }

      const existingCred = prisma.auth_credential?.findUnique
        ? await prisma.auth_credential.findUnique({
            where: { role_user_id: { role: "SERVICE_OWNER", user_id: ownerId } }
          })
        : null;

      let provisionedTempPassword: string | null = null;
      let provisionedHash: string | null = null;
      if (!existingCred && !existingOwner.password_hash) {
        provisionedTempPassword = generateSecureTemporaryPassword(14);
        provisionedHash = await hashPassword(provisionedTempPassword);
      }

      const updated = await runPrismaTransaction(async (tx: any) => {
        const ownerUpdateData: any = { is_verified: true };
        if (provisionedHash) {
          ownerUpdateData.password_hash = provisionedHash;
        }
        const upd = await tx.service_owner.update({
          where: { owner_id: ownerId },
          data: ownerUpdateData
        });

        if (provisionedHash && tx.auth_credential?.upsert) {
          await tx.auth_credential.upsert({
            where: { role_user_id: { role: "SERVICE_OWNER", user_id: ownerId } },
            create: {
              role: "SERVICE_OWNER",
              user_id: ownerId,
              password_hash: provisionedHash,
              login_identifier: existingOwner.email.toLowerCase(),
              must_change_password: true,
              password_updated_at: new Date(),
              token_version: 1
            },
            update: {
              password_hash: provisionedHash,
              login_identifier: existingOwner.email.toLowerCase(),
              must_change_password: true,
              password_updated_at: new Date()
            }
          });
        }

        if (tx.audit_log?.create) {
          await tx.audit_log.create({
            data: {
              actor_id: adminId,
              actor_role: "ADMIN",
              action: "PROVISION_SERVICE_OWNER",
              target_role: "SERVICE_OWNER",
              target_id: ownerId,
              details: `Verified enterprise '${existingOwner.business_name}'${provisionedTempPassword ? " with temporary initial password" : ""}`
            }
          });
        }

        return upd;
      });

      return res.json({
        success: true,
        message: `Service Owner '${updated.business_name}' has been verified and activated by Administrator (${adminId}).`,
        ...(provisionedTempPassword
          ? {
              credentials: {
                role: "SERVICE_OWNER",
                owner_id: updated.owner_id,
                registered_name: updated.business_name,
                email: updated.email,
                temporary_password: provisionedTempPassword,
                must_change_password: true
              }
            }
          : {})
      });
    }

    if (id.startsWith("REQ-W-")) {
      const workerId = id.replace("REQ-W-", "");

      const targetWorker = await prisma.worker.findUnique({ where: { worker_id: workerId } });
      if (!targetWorker) {
        return res.status(404).json({ success: false, message: "Worker not found." });
      }

      if (!prisma.worker_document || typeof prisma.worker_document.findMany !== "function") {
        return res.status(500).json({ success: false, message: "Document verification service unavailable." });
      }
      const docs = await prisma.worker_document.findMany({ where: { worker_id: workerId } });
      if (!Array.isArray(docs) || docs.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Cannot verify worker: mandatory verification documents have not been submitted."
        });
      }
      if (docs.some(d => d.verification_status === "Rejected" || d.status === "Rejected")) {
        return res.status(400).json({
          success: false,
          message: "Cannot verify worker: one or more KYC documents are Rejected."
        });
      }

      const existingCred = prisma.auth_credential?.findUnique
        ? await prisma.auth_credential.findUnique({
            where: { role_user_id: { role: "WORKER", user_id: workerId } }
          })
        : null;

      let provisionedTempPassword: string | null = null;
      let provisionedHash: string | null = null;
      if (!existingCred) {
        provisionedTempPassword = generateSecureTemporaryPassword(14);
        provisionedHash = await hashPassword(provisionedTempPassword);
      }

      const updated = await runPrismaTransaction(async (tx: any) => {
        if (tx.worker && typeof tx.worker.count === "function") {
          const otherActiveCount = await tx.worker.count({
            where: {
              owner_id: targetWorker.owner_id,
              is_active: true,
              worker_id: { not: workerId }
            }
          });
          if (otherActiveCount >= 6) {
            const capErr: any = new Error(
              "Workforce capacity limit reached: Service Owner already has 6 active workers."
            );
            capErr.statusCode = 409;
            throw capErr;
          }
        }

        const verifiedWorker = await tx.worker.update({
          where: { worker_id: workerId },
          data: { is_verified: true }
        });

        await tx.worker_document.updateMany({
          where: { worker_id: workerId, verification_status: "Pending" },
          data: { verification_status: "Verified", status: "Verified" }
        });

        if (provisionedHash && tx.auth_credential?.upsert) {
          await tx.auth_credential.upsert({
            where: { role_user_id: { role: "WORKER", user_id: workerId } },
            create: {
              role: "WORKER",
              user_id: workerId,
              password_hash: provisionedHash,
              login_identifier: workerId.toLowerCase(),
              must_change_password: true,
              password_updated_at: new Date(),
              token_version: 1
            },
            update: {
              password_hash: provisionedHash,
              must_change_password: true,
              password_updated_at: new Date()
            }
          });
        }

        if (tx.audit_log?.create) {
          await tx.audit_log.create({
            data: {
              actor_id: adminId,
              actor_role: "ADMIN",
              action: "PROVISION_WORKER",
              target_role: "WORKER",
              target_id: workerId,
              details: `Verified worker '${verifiedWorker.name}'${provisionedTempPassword ? " with temporary initial password" : ""}`
            }
          });
        }

        return verifiedWorker;
      });

      return res.json({
        success: true,
        message: `Worker '${updated.name}' verified and enrolled by Administrator (${adminId}).`,
        ...(provisionedTempPassword
          ? {
              credentials: {
                role: "WORKER",
                worker_id: updated.worker_id,
                registered_name: updated.name,
                phone: updated.phone,
                temporary_password: provisionedTempPassword,
                must_change_password: true
              }
            }
          : {})
      });
    }

    const regRecord = await prisma.worker_registration_request.findUnique({
      where: { request_id: id },
      include: { worker_document: true, service_owner: true }
    });

    if (regRecord) {
      if (regRecord.status === "Approved" || regRecord.worker_id) {
        return res.status(409).json({
          success: false,
          message: "This worker registration has already been approved."
        });
      }

      if (!Array.isArray(regRecord.worker_document) || regRecord.worker_document.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Cannot approve worker registration: mandatory verification documents have not been submitted."
        });
      }

      if (
        regRecord.worker_document.some((d: any) => d.verification_status === "Rejected" || d.status === "Rejected")
      ) {
        return res.status(400).json({
          success: false,
          message: "Cannot approve worker registration: one or more submitted KYC documents are Rejected."
        });
      }

      const workerId = `WRK-${randomUUID().replace(/-/g, "").slice(0, 15)}`;
      const workerName = regRecord.applicant_name || regRecord.worker_name!;
      const workerPhone = regRecord.applicant_phone || regRecord.phone!;
      const provisionedTempPassword = generateSecureTemporaryPassword(14);
      const provisionedHash = await hashPassword(provisionedTempPassword);

      await runPrismaTransaction(async (tx: any) => {
        if (tx.worker && typeof tx.worker.count === "function") {
          const activeCount = await tx.worker.count({
            where: { owner_id: regRecord.owner_id, is_active: true }
          });
          if (activeCount >= 6) {
            const capErr: any = new Error(
              "Workforce capacity limit reached: Service Owner already has the maximum of 6 active workers."
            );
            capErr.statusCode = 409;
            throw capErr;
          }
        }

        await tx.worker.create({
          data: {
            worker_id: workerId,
            owner_id: regRecord.owner_id,
            name: workerName,
            phone: workerPhone,
            worker_type: regRecord.proposed_worker_type,
            is_verified: true,
            is_active: true
          }
        });

        const updateResult = await tx.worker_registration_request.updateMany({
          where: {
            request_id: id,
            status: "Pending",
            worker_id: null
          },
          data: {
            worker_id: workerId,
            status: "Approved",
            reviewed_at: new Date(),
            admin_id: adminId
          }
        });

        if (updateResult.count !== 1) {
          const conflictErr: any = new Error("Registration was already processed or modified.");
          conflictErr.statusCode = 409;
          throw conflictErr;
        }

        await tx.worker_document.updateMany({
          where: { request_id: id },
          data: { verification_status: "Verified" }
        });

        if (tx.auth_credential?.upsert) {
          await tx.auth_credential.upsert({
            where: { role_user_id: { role: "WORKER", user_id: workerId } },
            create: {
              role: "WORKER",
              user_id: workerId,
              password_hash: provisionedHash,
              login_identifier: workerId.toLowerCase(),
              must_change_password: true,
              password_updated_at: new Date(),
              token_version: 1
            },
            update: {
              password_hash: provisionedHash,
              must_change_password: true,
              password_updated_at: new Date()
            }
          });
        }

        if (tx.audit_log?.create) {
          await tx.audit_log.create({
            data: {
              actor_id: adminId,
              actor_role: "ADMIN",
              action: "PROVISION_WORKER",
              target_role: "WORKER",
              target_id: workerId,
              details: `Approved request ${id} and provisioned worker '${workerName}'`
            }
          });
        }
      });

      return res.json({
        success: true,
        worker_id: workerId,
        message: `Worker registration ${id} approved and Worker ${workerId} created by Administrator (${adminId}).`,
        credentials: {
          role: "WORKER",
          worker_id: workerId,
          registered_name: workerName,
          phone: workerPhone,
          temporary_password: provisionedTempPassword,
          must_change_password: true
        }
      });
    }

    res.json({
      success: true,
      message: `Application ${id} approved and recorded by Administrator (${adminId}).`
    });
  } catch (err: any) {
    console.error("Error approving request:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to approve application");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.post("/requests/:id/reject", async (req: Request, res: Response) => {
  try {
    const id = getSingleParam(req.params.id);
    const { category, remarks } = req.body;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Invalid request ID"
      });
    }

    const adminId = req.user?.sub;
    if (!adminId) {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required."
      });
    }

    const formattedRemarks = category ? `${category}: ${remarks || "No details provided"}` : (remarks || "Rejected by administrator");

    if (id.startsWith("REQ-O-")) {
      const ownerId = id.replace("REQ-O-", "");
      const updated = await prisma.service_owner.update({
        where: { owner_id: ownerId },
        data: { is_verified: false }
      });
      return res.json({
        success: true,
        message: `Service Owner '${updated.business_name}' verification rejected by Administrator (${adminId}).`
      });
    }

    if (id.startsWith("REQ-W-")) {
      const workerId = id.replace("REQ-W-", "");
      const updated = await prisma.worker.update({
        where: { worker_id: workerId },
        data: { is_verified: false, is_active: false }
      });

      return res.json({
        success: true,
        message: `Worker '${updated.name}' rejected by Administrator (${adminId}).`
      });
    }

    const regRecord = await prisma.worker_registration_request.findUnique({
      where: { request_id: id },
      include: { worker_document: true, service_owner: true }
    });

    if (regRecord) {
      if (regRecord.status === "Approved" || regRecord.worker_id) {
        return res.status(409).json({
          success: false,
          message: "Cannot reject an application that has already been approved."
        });
      }

      await runPrismaTransaction(async (tx) => {
        const updateResult = await tx.worker_registration_request.updateMany({
          where: {
            request_id: id,
            status: "Pending",
            worker_id: null
          },
          data: {
            status: "Rejected",
            remarks: formattedRemarks.slice(0, 255),
            reviewed_at: new Date(),
            admin_id: adminId
          }
        });

        if (updateResult.count !== 1) {
          throw new Error("Registration was already processed or modified.");
        }

        await tx.worker_document.updateMany({
          where: { request_id: id },
          data: {
            verification_status: "Rejected",
            admin_remarks: formattedRemarks.slice(0, 255),
            status: "Rejected"
          }
        });
      });

      return res.json({
        success: true,
        message: `Worker registration ${id} rejected by Administrator (${adminId}). Reason: ${formattedRemarks}`
      });
    }

    res.json({
      success: true,
      message: `Application ${id} rejected by Administrator (${adminId}).`
    });
  } catch (err: any) {
    console.error("Error rejecting request:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to reject application");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.post("/owners/:ownerId/set-password", async (req: Request, res: Response) => {
  try {
    const ownerId = getSingleParam(req.params.ownerId);
    const { password } = req.body;

    if (!ownerId || typeof password !== "string" || password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Valid Owner ID and password (minimum 8 characters) are required."
      });
    }

    const owner = await prisma.service_owner.findUnique({
      where: { owner_id: ownerId }
    });

    if (!owner) {
      return res.status(404).json({
        success: false,
        message: "Service Owner not found."
      });
    }

    if (!owner.is_verified) {
      return res.status(403).json({
        success: false,
        message: "Only verified Service Owners can have passwords initialized."
      });
    }
    const passwordHash = await hashPassword(password);

    await runPrismaTransaction(async (tx: any) => {
      await tx.auth_credential.upsert({
        where: {
          role_user_id: {
            role: "SERVICE_OWNER",
            user_id: owner.owner_id
          }
        },
        update: {
          password_hash: passwordHash
        },
        create: {
          role: "SERVICE_OWNER",
          user_id: owner.owner_id,
          password_hash: passwordHash
        }
      });

      await tx.service_owner.update({
        where: { owner_id: owner.owner_id },
        data: { password_hash: passwordHash }
      });
    });

    return res.json({
      success: true,
      message: "Service Owner password initialized/updated successfully."
    });
  } catch (err: any) {
    console.error("Error setting Owner password:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to initialize/update Owner password."
    });
  }
});

router.post("/workers/:workerId/set-password", async (req: Request, res: Response) => {
  try {
    const workerId = getSingleParam(req.params.workerId);
    const { password } = req.body;

    if (!workerId || typeof password !== "string" || password.length < 4) {
      return res.status(400).json({
        success: false,
        message: "Valid Worker ID and password/PIN (minimum 4 characters) are required."
      });
    }

    const worker = await prisma.worker.findUnique({
      where: { worker_id: workerId }
    });

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: "Worker not found."
      });
    }

    if (!worker.is_verified) {
      return res.status(403).json({
        success: false,
        message: "Only verified Workers can have passwords initialized."
      });
    }

    const passwordHash = await hashPassword(password);

    await prisma.auth_credential.upsert({
      where: {
        role_user_id: {
          role: "WORKER",
          user_id: worker.worker_id
        }
      },
      update: {
        password_hash: passwordHash
      },
      create: {
        role: "WORKER",
        user_id: worker.worker_id,
        password_hash: passwordHash
      }
    });

    return res.json({
      success: true,
      message: "Worker password initialized/updated successfully."
    });
  } catch (err: any) {
    console.error("Error setting Worker password:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to initialize/update Worker password."
    });
  }
});

router.post("/owners/:ownerId/reset-password", adminResetRateLimiter, async (req: Request, res: Response) => {
  try {
    const ownerId = getSingleParam(req.params.ownerId);
    const adminId = req.user?.sub;

    if (!ownerId || !adminId) {
      return res.status(400).json({ success: false, message: "Valid Owner ID is required." });
    }

    const owner = await prisma.service_owner.findUnique({ where: { owner_id: ownerId } });
    if (!owner) {
      return res.status(404).json({ success: false, message: "Service Owner not found." });
    }

    if (!owner.is_verified) {
      return res.status(403).json({
        success: false,
        message: "Only verified Service Owners can receive a temporary password reset."
      });
    }

    const tempPassword = generateSecureTemporaryPassword(14);
    const passwordHash = await hashPassword(tempPassword);

    await runPrismaTransaction(async (tx: any) => {
      await tx.auth_credential.upsert({
        where: {
          role_user_id: {
            role: "SERVICE_OWNER",
            user_id: owner.owner_id
          }
        },
        update: {
          password_hash: passwordHash,
          login_identifier: owner.email.toLowerCase(),
          must_change_password: true,
          password_updated_at: new Date(),
          token_version: { increment: 1 }
        },
        create: {
          role: "SERVICE_OWNER",
          user_id: owner.owner_id,
          password_hash: passwordHash,
          login_identifier: owner.email.toLowerCase(),
          must_change_password: true,
          password_updated_at: new Date(),
          token_version: 1
        }
      });

      await tx.service_owner.update({
        where: { owner_id: owner.owner_id },
        data: { password_hash: passwordHash }
      });

      if (tx.audit_log?.create) {
        await tx.audit_log.create({
          data: {
            actor_id: adminId,
            actor_role: "ADMIN",
            action: "ADMIN_RESET_OWNER_PASSWORD",
            target_role: "SERVICE_OWNER",
            target_id: owner.owner_id,
            details: `Administrator reset password for enterprise '${owner.business_name}'; mandatory change enforced.`
          }
        });
      }
    });

    return res.json({
      success: true,
      message: "Temporary password generated. Previous credentials and active sessions are invalidated.",
      data: {
        role: "SERVICE_OWNER",
        owner_id: owner.owner_id,
        registered_name: owner.business_name,
        email: owner.email,
        temporary_password: tempPassword,
        must_change_password: true
      }
    });
  } catch (err: any) {
    console.error("Error resetting Owner password:", err.message);
    return res.status(500).json({ success: false, message: "Failed to reset Service Owner password." });
  }
});

router.post("/workers/:workerId/reset-password", adminResetRateLimiter, async (req: Request, res: Response) => {
  try {
    const workerId = getSingleParam(req.params.workerId);
    const adminId = req.user?.sub;

    if (!workerId || !adminId) {
      return res.status(400).json({ success: false, message: "Valid Worker ID is required." });
    }

    const worker = await prisma.worker.findUnique({ where: { worker_id: workerId } });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Worker not found." });
    }

    if (!worker.is_verified || !worker.is_active) {
      return res.status(403).json({
        success: false,
        message: "Only active, verified Workers can receive a temporary password reset."
      });
    }

    const tempPassword = generateSecureTemporaryPassword(14);
    const passwordHash = await hashPassword(tempPassword);

    await runPrismaTransaction(async (tx: any) => {
      await tx.auth_credential.upsert({
        where: {
          role_user_id: {
            role: "WORKER",
            user_id: worker.worker_id
          }
        },
        update: {
          password_hash: passwordHash,
          must_change_password: true,
          password_updated_at: new Date(),
          token_version: { increment: 1 }
        },
        create: {
          role: "WORKER",
          user_id: worker.worker_id,
          password_hash: passwordHash,
          login_identifier: worker.worker_id.toLowerCase(),
          must_change_password: true,
          password_updated_at: new Date(),
          token_version: 1
        }
      });

      if (tx.audit_log?.create) {
        await tx.audit_log.create({
          data: {
            actor_id: adminId,
            actor_role: "ADMIN",
            action: "ADMIN_RESET_WORKER_PASSWORD",
            target_role: "WORKER",
            target_id: worker.worker_id,
            details: `Administrator reset password for worker '${worker.name}'; mandatory change enforced.`
          }
        });
      }
    });

    return res.json({
      success: true,
      message: "Temporary password generated. Previous credentials and active sessions are invalidated.",
      data: {
        role: "WORKER",
        worker_id: worker.worker_id,
        registered_name: worker.name,
        phone: worker.phone,
        temporary_password: tempPassword,
        must_change_password: true
      }
    });
  } catch (err: any) {
    console.error("Error resetting Worker password:", err.message);
    return res.status(500).json({ success: false, message: "Failed to reset Worker password." });
  }
});

router.get("/customers", async (_req: Request, res: Response) => {
  try {
    const customers = await prisma.customer.findMany({
      select: {
        customer_id: true,
        name: true,
        email: true,
        phone: true,
        address: true,
        booking: {
          select: {
            booking_id: true,
            status: true,
            payment: { select: { amount: true, payment_status: true } }
          }
        }
      },
      orderBy: { customer_id: "asc" }
    });

    const formatted = customers.map(c => ({
      customer_id: c.customer_id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      address: c.address,
      total_bookings: c.booking.length,
      completed_bookings: c.booking.filter(b => b.status === "Completed").length,
      total_spent: c.booking.reduce((s, b) => s + Number(b.payment?.amount || 0), 0)
    }));

    return res.json({ success: true, data: formatted });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: "Failed to fetch customers." });
  }
});

router.get("/bookings", async (_req: Request, res: Response) => {
  try {
    const bookings = await prisma.booking.findMany({
      include: {
        customer: { select: { customer_id: true, name: true, phone: true, address: true } },
        service_owner: { select: { owner_id: true, business_name: true, operating_area: true } },
        service: { select: { service_id: true, service_name: true, service_category: true, price: true } },
        assignment: {
          include: { worker: { select: { worker_id: true, name: true, phone: true } } }
        },
        payment: true,
        review: true
      },
      orderBy: { created_at: "desc" }
    });

    const formatted = bookings.map(b => ({
      booking_id: b.booking_id,
      status: b.status || "Pending",
      slot_start: b.slot_start,
      slot_end: b.slot_end,
      created_at: b.created_at,
      customer_id: b.customer_id,
      customer_name: b.customer?.name || "-",
      customer_phone: b.customer?.phone || "-",
      address: b.customer?.address || "-",
      owner_id: b.owner_id,
      business_name: b.service_owner?.business_name || "-",
      service_name: b.service?.service_name || "-",
      category: b.service?.service_category || "-",
      price: Number(b.service?.price || 0),
      worker_id: b.assignment?.worker_id || null,
      worker_name: b.assignment?.worker?.name || null,
      work_status: b.assignment?.work_status || null,
      payment_status: b.payment?.payment_status || "Pending",
      payment_amount: b.payment ? Number(b.payment.amount) : Number(b.service?.price || 0),
      rating: b.review ? Number(b.review.rating) : null
    }));

    return res.json({ success: true, data: formatted });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: "Failed to fetch bookings." });
  }
});

router.get("/payments", async (_req: Request, res: Response) => {
  try {
    const payments = await prisma.payment.findMany({
      include: {
        booking: {
          include: {
            customer: { select: { customer_id: true, name: true } },
            service_owner: { select: { owner_id: true, business_name: true } },
            service: { select: { service_name: true, service_category: true } }
          }
        }
      },
      orderBy: { created_at: "desc" }
    });

    const formatted = payments.map(p => ({
      payment_id: p.payment_id,
      booking_id: p.booking_id,
      amount: Number(p.amount),
      method: p.method,
      payment_status: p.payment_status || "Completed",
      created_at: p.created_at,
      booking_status: p.booking?.status || "Pending",
      customer_name: p.booking?.customer?.name || "-",
      business_name: p.booking?.service_owner?.business_name || "-",
      service_name: p.booking?.service?.service_name || "-"
    }));

    return res.json({ success: true, data: formatted });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: "Failed to fetch payments." });
  }
});

router.get("/reports", async (_req: Request, res: Response) => {
  try {
    const [bookings, payments, owners, workers, requests, audits] = await Promise.all([
      prisma.booking.findMany({ select: { status: true, owner_id: true } }),
      prisma.payment.findMany({ select: { amount: true, payment_status: true, method: true } }),
      prisma.service_owner.findMany({ select: { owner_id: true, business_name: true, is_verified: true } }),
      prisma.worker.findMany({ select: { worker_id: true, is_active: true, is_verified: true } }),
      prisma.worker_registration_request.findMany({ select: { status: true } }),
      prisma.audit_log.findMany({ orderBy: { created_at: "desc" }, take: 50 })
    ]);

    const bookingByStatus: Record<string, number> = {};
    for (const b of bookings) {
      const k = b.status || "Pending";
      bookingByStatus[k] = (bookingByStatus[k] || 0) + 1;
    }

    const paymentByStatus: Record<string, number> = {};
    let totalRevenue = 0;
    let escrowAmount = 0;
    for (const p of payments) {
      const k = p.payment_status || "Completed";
      paymentByStatus[k] = (paymentByStatus[k] || 0) + 1;
      if (k === "Completed") totalRevenue += Number(p.amount || 0);
      if (k === "Held_in_Escrow") escrowAmount += Number(p.amount || 0);
    }

    return res.json({
      success: true,
      data: {
        booking_breakdown: bookingByStatus,
        payment_breakdown: paymentByStatus,
        total_revenue: totalRevenue,
        escrow_balance: escrowAmount,
        owner_summary: {
          total: owners.length,
          verified: owners.filter(o => o.is_verified).length,
          pending: owners.filter(o => !o.is_verified).length
        },
        worker_summary: {
          total: workers.length,
          active_verified: workers.filter(w => w.is_active && w.is_verified).length,
          inactive: workers.filter(w => !w.is_active).length
        },
        request_summary: {
          pending: requests.filter(r => r.status === "Pending").length,
          approved: requests.filter(r => r.status === "Approved").length,
          rejected: requests.filter(r => r.status === "Rejected").length
        },
        audit_logs: audits
      }
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: "Failed to build reports summary." });
  }
});

router.get("/audit-logs", async (_req: Request, res: Response) => {
  try {
    const logs = await prisma.audit_log.findMany({
      orderBy: { created_at: "desc" },
      take: 100
    });
    return res.json({ success: true, data: logs });
  } catch {
    return res.status(500).json({ success: false, message: "Failed to fetch audit logs." });
  }
});

export default router;
