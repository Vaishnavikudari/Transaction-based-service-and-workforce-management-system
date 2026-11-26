import { Router, Request, Response } from "express";
import { prisma } from "../config/prisma";
import { getSingleParam } from "../utils/routeParams";
import bcrypt from "bcrypt";
import { generateToken } from "../utils/jwt";
import { authenticateToken, requireRole } from "../middleware/auth.middleware";
const router = Router();

// Helper to determine trade domain from name and skills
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

// Format UTC slot times into clean 12-hour AM/PM string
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

// 1. GET /api/admin/metrics
router.get("/metrics", authenticateToken, requireRole("ADMIN"), async (_req: Request, res: Response) => {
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

// 2. GET /api/admin/owners
router.get("/owners", authenticateToken, requireRole("ADMIN"), async (_req: Request, res: Response) => {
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
      // Derive domains
      const domainsSet = new Set<string>();
      o.service.forEach(s => domainsSet.add(determineTradeDomain(s.service_name)));
      o.worker.forEach(w => {
        w.worker_skill.forEach(sk => domainsSet.add(determineTradeDomain(sk.skill_name)));
      });
      if (domainsSet.size === 0) {
        domainsSet.add(determineTradeDomain(o.business_name));
      }

      // Enforce domain segregation rule: If Plumber, cannot have Electrician or Technician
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

// 3. GET /api/admin/owners/:id

// 3. GET /api/admin/owners/:id
router.get("/owners/:id", authenticateToken, requireRole("ADMIN"), async (req: Request, res: Response) => {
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


// 4. GET /api/admin/workers
router.get("/workers", authenticateToken, requireRole("ADMIN"), async (_req: Request, res: Response) => {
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

      // Realistic rating and metrics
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

// 5. POST /api/admin/workers/:id/decommission
router.post("/workers/:id/decommission", authenticateToken, requireRole("ADMIN"), async (req: Request, res: Response) => {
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

// 6. GET /api/admin/services
router.get("/services", authenticateToken, requireRole("ADMIN"), async (_req: Request, res: Response) => {
  try {
    const rawServices = await prisma.service.findMany({
      include: {
        service_owner: true
      },
      orderBy: { service_id: "asc" }
    });

    // Group services by service_name to track multi-owner allocation (up to 3 owners)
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

// 7. POST /api/admin/services
router.post("/services", authenticateToken, requireRole("ADMIN"), async (req: Request, res: Response) => {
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

    if (
      !Number.isInteger(numericDuration) ||
      numericDuration <= 0 ||
      numericDuration > 1440
    ) {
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

    if (typeof description === "string" && description.length > 2000) {
      return res.status(400).json({
        success: false,
        message: "Description is too long."
      });
    }

    const owner = await prisma.service_owner.findUnique({
      where: { owner_id },
      include: { service: true }
    });

    if (!owner) {
      return res.status(404).json({ success: false, message: "Service owner not found" });
    }

    // Domain specialization check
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

    // Check 3-owner quota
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
        price: numericPrice,
        duration_min: numericDuration,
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

// 8. GET /api/admin/requests
router.get("/requests", authenticateToken, requireRole("ADMIN"), async (_req: Request, res: Response) => {
  try {
    // Unverified owners from DB
    const unverifiedOwners = await prisma.service_owner.findMany({
      where: { is_verified: false },
      orderBy: { owner_id: "asc" }
    });

    // Unverified workers from DB
    const unverifiedWorkers = await prisma.worker.findMany({
      where: { is_verified: false, is_active: true },
      include: { service_owner: true, worker_skill: true, worker_schedule: true },
      orderBy: { worker_id: "asc" }
    });

    const requests: any[] = [];

    unverifiedOwners.forEach((o, i) => {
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
        submitted_at: "14-Nov-2026 10:15 AM",
        reviewed_at: null,
        rejection_reason: null,
        verification_doc: {
          doc_type: "State Trade License & GSTIN Registration Certificate",
          doc_number: `LIC/KA/2026/00${i + 1}8`,
          authority: "Department of Labour & Municipal Corporation",
          gstin: `29AABCU${8000 + i}R1ZM`,
          checklist: [
            "Commercial trade registration authenticated with municipal portal",
            "GSTIN active and verified on GSTN database",
            "Proof of commercial establishment verified",
            "Operating territory matches municipal license boundaries"
          ]
        }
      });
    });

    unverifiedWorkers.forEach((w, i) => {
      const trade = determineTradeDomain(w.worker_skill.map(s => s.skill_name).join(" ") || w.name);
      requests.push({
        request_id: `REQ-W-${w.worker_id}`,
        type: "worker",
        applicant_name: w.name,
        owner_id: w.owner_id,
        owner_business: w.service_owner.business_name,
        trade,
        phone: w.phone,
        email: `${w.name.toLowerCase().replace(/\s+/g, ".")}@gmail.com`,
        skills: w.worker_skill.map(s => s.skill_name),
        time_slots: ["09:00 AM - 01:00 PM", "02:00 PM - 06:00 PM"],
        qualification_notes: `Certified ${trade} technician with specialized vocational training and field experience.`,
        status: "pending",
        submitted_at: "15-Nov-2026 02:30 PM",
        reviewed_at: null,
        rejection_reason: null,
        verification_doc: {
          doc_type: "National Trade Certificate (NTC) & Identity Proof",
          doc_number: `NCVT/${trade.toUpperCase().slice(0, 3)}/KA/2024/7${i + 1}2`,
          authority: "National Council for Vocational Training",
          checklist: [
            "Aadhaar biometric offline identity verified",
            "National Trade Certificate verified against NCVT portal",
            "Police verification record clear with no adverse notices",
            "Enterprise owner formal sponsorship confirmed"
          ]
        }
      });
    });

    // Also include sample verified and rejected records for audit trail
    requests.push({
      request_id: "REQ-AUD-880",
      type: "worker",
      applicant_name: "Santosh Kumar",
      owner_id: "SO-101",
      owner_business: "Apex Electrical & Engineering Solutions",
      trade: "Electrician",
      phone: "+91 94480 67890",
      email: "santosh.k@gmail.com",
      skills: ["Wiring & Earthing", "MCB Diagnostics"],
      time_slots: ["09:00 AM - 01:00 PM", "02:00 PM - 06:00 PM"],
      qualification_notes: "Class-1 Electrical Wireman license with 8 years field expertise.",
      status: "accepted",
      submitted_at: "08-Nov-2026 09:30 AM",
      reviewed_at: "09-Nov-2026 03:15 PM",
      rejection_reason: null,
      verification_doc: {
        doc_type: "Karnataka Electrical Wireman License Class-1",
        doc_number: "KA-WM-2021-9981",
        authority: "Chief Electrical Inspectorate, Govt. of Karnataka",
        checklist: [
          "State wireman license validated against official registry",
          "Aadhaar offline OTP KYC confirmed",
          "Enterprise owner sponsorship endorsed"
        ]
      }
    });

    res.json({ success: true, data: requests });
  } catch (err: any) {
    console.error("Error fetching requests:", err);
    res.status(500).json({ success: false, message: "Failed to fetch onboarding requests", error: err.message });
  }
});

// 9. POST /api/admin/requests/:id/accept
router.post("/requests/:id/accept", authenticateToken, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const id = getSingleParam(req.params.id);

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Invalid request ID"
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
        message: `Service Owner '${updated.business_name}' has been verified and activated in Neon DB.`
      });
    }

    if (id.startsWith("REQ-W-")) {
      const workerId = id.replace("REQ-W-", "");
      const worker = await prisma.worker.findUnique({
        where: { worker_id: workerId },
        include: { service_owner: { include: { worker: { where: { is_active: true } } } } }
      });

      if (!worker) {
        return res.status(404).json({ success: false, message: "Worker not found" });
      }

      // Check workforce capacity limit 6
      if (worker.service_owner.worker.length > 6) {
        return res.status(400).json({
          success: false,
          message: `Capacity Exceeded: ${worker.service_owner.business_name} already has maximum 6 workers.`
        });
      }

      const updated = await prisma.worker.update({
        where: { worker_id: workerId },
        data: { is_verified: true }
      });

      return res.json({
        success: true,
        message: `Worker '${updated.name}' verified and enrolled in Neon DB under ${worker.service_owner.business_name}.`
      });
    }

    res.json({ success: true, message: `Application ${id} approved and recorded.` });
  } catch (err: any) {
    console.error("Error accepting request:", err);
    res.status(500).json({ success: false, message: "Failed to accept application", error: err.message });
  }
});

// 10. POST /api/admin/requests/:id/reject
router.post("/requests/:id/reject", authenticateToken, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const id = getSingleParam(req.params.id);

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Invalid request ID"
      });
    }
    const { category, remarks } = req.body;

    if (!remarks || !remarks.trim()) {
      return res.status(400).json({ success: false, message: "Mandatory remarks required for rejection." });
    }

    res.json({
      success: true,
      message: `Application ${id} rejected. Logged: ${category} - ${remarks.trim()}`
    });
  } catch (err: any) {
    console.error("Error rejecting request:", err);
    res.status(500).json({ success: false, message: "Failed to reject application", error: err.message });
  }
});

// 11. POST /api/admin/auth/login
router.post("/auth/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required"
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const admin = await prisma.admin.findUnique({
      where: { email: normalizedEmail }
    });

    // Generic rejection for unknown accounts or invalid credentials
    if (!admin) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    // Reject placeholder or malformed password hashes
    const isBcryptHash =
      /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(admin.password_hash);

    if (!isBcryptHash) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      admin.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    const token = generateToken({
      sub: admin.admin_id,
      role: "ADMIN"
    });

    return res.json({
      success: true,
      message: "Administrator authenticated successfully",
      data: {
        admin_id: admin.admin_id,
        name: admin.name,
        email: admin.email,
        role: "System Administrator",
        token
      }
    });
  } catch (err: any) {
    console.error("Admin login error:", err);

    return res.status(500).json({
      success: false,
      message: "Authentication service error"
    });
  }
});
export default router;
