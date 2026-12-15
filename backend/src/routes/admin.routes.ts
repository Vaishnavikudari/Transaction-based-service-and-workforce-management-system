import { randomUUID } from "crypto";
import { Router, Request, Response } from "express";
import { prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import { comparePassword, hashPassword } from "../utils/password";
import { generateToken } from "../utils/jwt";
import { runPrismaTransaction, formatDatabaseErrorResponse } from "../services/transaction.service";

const router = Router();

function determineTradeDomain(text: string): "Electrician" | "Technician" | "Plumber" {
  const lower = text.toLowerCase();
  if (lower.includes("plumb") || lower.includes("pipe") || lower.includes("leak") || lower.includes("valve") || lower.includes("tap") || lower.includes("sanitary") || lower.includes("drain") || lower.includes("spindle") || lower.includes("tank")) {
    return "Plumber";
  }
  if (lower.includes("ac") || lower.includes("air condition") || lower.includes("refriger") || lower.includes("appliance") || lower.includes("inverter") || lower.includes("microwave") || lower.includes("ups") || lower.includes("tech")) {
    return "Technician";
  }
  return "Electrician";
}

function formatSlotTime(date: Date | string): string {
  const d = new Date(date);
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const ampm = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 || 12;
  const mStr = minutes.toString().padStart(2, "0");
  const hStr = h12.toString().padStart(2, "0");
  return `${hStr}:${mStr} ${ampm}`;
}

router.post("/auth/login", async (req: Request, res: Response) => {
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
      message: "Administrator authenticated successfully via Neon PostgreSQL",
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
    res.status(500).json({ success: false, message: "Authentication service error", error: err.message });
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

    res.json({
      success: true,
      data: {
        totalOwners,
        verifiedOwners,
        totalWorkers,
        verifiedWorkers,
        totalServices,
        pendingRequests,
        avgTariff,
        minTariff,
        maxTariff,
      }
    });
  } catch (err: any) {
    console.error("Error fetching metrics:", err);
    res.status(500).json({ success: false, message: "Failed to fetch database metrics", error: err.message });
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
        service: true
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

      return {
        owner_id: o.owner_id,
        business_name: o.business_name,
        proprietor_name: o.business_name.split(" ")[0] + " Proprietor",
        email: o.email,
        phone: o.phone,
        operating_area: o.operating_area,
        trade_domains,
        is_verified: o.is_verified ?? false,
        rating: 4.8,
        joined_date: "12-Jan-2025",
        workforce_count: o.worker.length,
        workforce_limit: 6,
        services_count: o.service.length
      };
    });

    res.json({ success: true, data: owners });
  } catch (err: any) {
    console.error("Error fetching owners:", err);
    res.status(500).json({ success: false, message: "Failed to fetch service owners", error: err.message });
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
            worker_schedule: true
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

    const workers = owner.worker.map(w => ({
      worker_id: w.worker_id,
      name: w.name,
      phone: w.phone,
      trade: determineTradeDomain(
        w.worker_skill.map(s => s.skill_name).join(" ") || w.name
      ),
      rating: 4.8,
      jobs_per_day: 4,
      completed_jobs: 85,
      time_slots: w.worker_schedule.map(
        s => `${formatSlotTime(s.slot_start)} - ${formatSlotTime(s.slot_end)}`
      ),
      skills: w.worker_skill.map(s => s.skill_name),
      status: w.worker_schedule.some(
        s => s.availability === "Booked"
      ) ? "On Job" : "Available",
      is_verified: w.is_verified ?? false
    }));

    const services = owner.service.map(s => ({
      service_id: s.service_id,
      service_name: s.service_name,
      category: determineTradeDomain(s.service_name),
      price: Number(s.price),
      duration_min: s.duration_min,
      description: s.description || ""
    }));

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
        rating: 4.8,
        workforce_count: workers.length,
        workforce_limit: 6,
        workers,
        services
      }
    });
  } catch (err: any) {
    console.error("Error fetching owner detail:", err);
    res.status(500).json({
      success: false,
      message: "Failed to fetch owner details",
      error: err.message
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
        assignment: true
      },
      orderBy: { worker_id: "asc" }
    });

    const workers = rawWorkers.map((w, idx) => {
      const skills = w.worker_skill.map(s => s.skill_name);
      const trade = determineTradeDomain(skills.join(" ") || w.name);
      const isBooked = w.worker_schedule.some(s => s.availability === "Booked");
      const status = isBooked ? "On Job" : (idx % 7 === 0 ? "Off Duty" : "Available");

      const time_slots = w.worker_schedule.length > 0
        ? w.worker_schedule.map(s => `${formatSlotTime(s.slot_start)} - ${formatSlotTime(s.slot_end)}`)
        : ["09:00 AM - 01:00 PM", "02:00 PM - 06:00 PM"];

      const rating = Number((4.6 + ((idx * 3) % 4) * 0.1).toFixed(1));
      const jobs_per_day = 3 + (idx % 4);
      const completed_jobs = 45 + (idx * 7);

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
        skills: skills.length > 0 ? skills : [trade + " Core Repairs"],
        status,
        is_verified: w.is_verified ?? false
      };
    });

    res.json({ success: true, data: workers });
  } catch (err: any) {
    console.error("Error fetching workers:", err);
    res.status(500).json({ success: false, message: "Failed to fetch workers", error: err.message });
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
    res.status(500).json({ success: false, message: "Failed to decommission worker", error: err.message });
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
    res.status(500).json({ success: false, message: "Failed to fetch services", error: err.message });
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

    const validCategories = ["Electrician", "Technician", "Plumber"];
    if (!validCategories.includes(category)) {
      return res.status(400).json({
        success: false,
        message: "Invalid service category."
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
        message: `Domain Violation: ${owner.business_name} is an Electrical/Technician provider and cannot offer Plumbing services.`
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

    let cat: "Electrician" | "Technician" | "Plumber" = "Electrician";
    const lower = service_name.toLowerCase();
    if (lower.includes("plumb") || lower.includes("pipe") || lower.includes("tap") || lower.includes("drain")) cat = "Plumber";
    else if (lower.includes("ac") || lower.includes("laptop") || lower.includes("computer") || lower.includes("cctv") || lower.includes("appliance") || lower.includes("refrigerator")) cat = "Technician";

    const newServiceId = `SRV-${Date.now().toString().slice(-4)}`;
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
    res.status(500).json({ success: false, message: "Failed to create service", error: err.message });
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
          ? w.worker_schedule.map(s => `${formatSlotTime(s.slot_start)} - ${formatSlotTime(s.slot_end)}`)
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
          ? [`${formatSlotTime(r.start_time)} - ${formatSlotTime(r.end_time)}`]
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
    res.status(500).json({ success: false, message: "Failed to fetch onboarding requests", error: err.message });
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
      const updated = await prisma.service_owner.update({
        where: { owner_id: ownerId },
        data: { is_verified: true }
      });
      return res.json({
        success: true,
        message: `Service Owner '${updated.business_name}' has been verified and activated in Neon DB by Administrator (${adminId}).`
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

      const updated = await runPrismaTransaction(async (tx) => {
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

        return verifiedWorker;
      });

      return res.json({
        success: true,
        message: `Worker '${updated.name}' verified and enrolled in Neon DB by Administrator (${adminId}).`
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

      await runPrismaTransaction(async (tx) => {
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
            name: regRecord.applicant_name || regRecord.worker_name!,
            phone: regRecord.applicant_phone || regRecord.phone!,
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
      });

      return res.json({
        success: true,
        worker_id: workerId,
        message: `Worker registration ${id} approved and Worker ${workerId} created by Administrator (${adminId}).`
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

export default router;
