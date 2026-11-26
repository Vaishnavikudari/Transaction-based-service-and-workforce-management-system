import { Router, Request, Response } from "express";
import { pool, prisma } from "../config/prisma";
import crypto from "crypto";
import bcrypt from "bcrypt";
import { generateToken } from "../utils/jwt";
import { authenticateToken, AuthenticatedRequest } from "../middleware/auth.middleware";

const router = Router();

// Legacy password hashing — retained temporarily for existing accounts
function hashPassword(password: string): string {
  return crypto.createHash("sha256").update(password).digest("hex");
}
function parseSlotTimes(dateStr: string, slotStr: string): { start: Date; end: Date } {
  const defaultDate = dateStr || new Date().toISOString().split("T")[0];
  let startHour = 9, startMin = 0, endHour = 11, endMin = 0;

  if (slotStr) {
    const parts = slotStr.split(/\s*[–—-]\s*/).map(s => s.trim());

    const parseTime = (t: string) => {
      const [timePart = "9:00", ampm] = t.trim().split(/\s+/);
      const [hourText = "9", minuteText = "0"] = timePart.split(":");

      let hr = Number(hourText);
      const minute = Number(minuteText);

      if (ampm && ampm.toUpperCase() === "PM" && hr < 12) {
        hr += 12;
      }

      if (ampm && ampm.toUpperCase() === "AM" && hr === 12) {
        hr = 0;
      }

      return {
        hour: Number.isFinite(hr) ? hr : 9,
        minute: Number.isFinite(minute) ? minute : 0
      };
    };

    const startText = parts[0];
    const endText = parts[1];

    if (startText && endText) {
      const st = parseTime(startText);
      const et = parseTime(endText);

      startHour = st.hour;
      startMin = st.minute;
      endHour = et.hour;
      endMin = et.minute;
    }
  }

  const start = new Date(`${defaultDate}T${String(startHour).padStart(2, "0")}:${String(startMin).padStart(2, "0")}:00.000Z`);
  const end = new Date(`${defaultDate}T${String(endHour).padStart(2, "0")}:${String(endMin).padStart(2, "0")}:00.000Z`);
  return { start, end };
}

// -------------------------------------------------------------
// 1. REGISTRATION & AUTHENTICATION
// -------------------------------------------------------------

// Customer Registration
router.post("/register", async (req: Request, res: Response) => {
  try {
    const { name, email, phone, address, password } = req.body;

    if (!name || !email || !phone || !address || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields (Full Name, Email, Phone, Address, Password) are required."
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address."
      });
    }

    const cleanPhone = phone.replace(/[^\d+]/g, "");
    if (cleanPhone.length < 10) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid phone number (at least 10 digits)."
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters long."
      });
    }

    // Check duplicate email
    const existing = await pool.query(
      `SELECT customer_id FROM customer WHERE LOWER(email) = LOWER($1);`,
      [email.trim()]
    );
    if (existing.rows.length > 0) {
      return res.status(400).json({
        success: false,
        message: "An account with this Email ID is already registered. Please login."
      });
    }

    // Generate customer_id: CUST-XXX
    const countRes = await pool.query(`SELECT COUNT(*) FROM customer;`);
    const count = parseInt(countRes.rows[0].count, 10) + 1;
    const customerId = `CUST-${String(500 + count)}`;

    const pwdHash = await bcrypt.hash(password, 12);

    await pool.query(
      `INSERT INTO customer (customer_id, name, email, phone, address, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6);`,
      [customerId, name.trim(), email.trim().toLowerCase(), phone.trim(), address.trim(), pwdHash]
    );

    res.status(201).json({
      success: true,
      message: "Customer registration successful! You can now log in.",
      data: {
        customer_id: customerId,
        name: name.trim(),
        email: email.trim().toLowerCase()
      }
    });
  } catch (error: any) {
    console.error("Error creating booking:", error);
    res.status(500).json({
      success: false,
      message: "Failed to submit booking. Please try again later."
    });
  }
});

// Customer Login
router.post("/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password || typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({
        success: false,
        message: "Please provide both Email ID and Password."
      });
    }

    const result = await pool.query(
      `SELECT customer_id, name, email, phone, address, password_hash
       FROM customer
       WHERE LOWER(email) = LOWER($1);`,
      [email.trim()]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid Email ID or Password. Please try again."
      });
    }

    const customer = result.rows[0];
    const storedHash = customer.password_hash;

    // Reject accounts with missing password hashes (prevents password bypass)
    if (!storedHash || typeof storedHash !== "string") {
      return res.status(401).json({
        success: false,
        message: "Invalid Email ID or Password. Please try again."
      });
    }

    let passwordValid = false;
    let needsUpgrade = false;

    // Bcrypt password verification
    if (/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(storedHash)) {
      passwordValid = await bcrypt.compare(password, storedHash);
    }
    // Legacy SHA-256 verification for existing accounts
    else if (/^[a-fA-F0-9]{64}$/.test(storedHash)) {
      const incomingHash = hashPassword(password);

      passwordValid = crypto.timingSafeEqual(
        Buffer.from(storedHash.toLowerCase(), "hex"),
        Buffer.from(incomingHash.toLowerCase(), "hex")
      );

      needsUpgrade = passwordValid;
    }

    if (!passwordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid Email ID or Password. Please try again."
      });
    }

    // Upgrade legacy SHA-256 hash to bcrypt after successful authentication
    if (needsUpgrade) {
      const upgradedHash = await bcrypt.hash(password, 12);

      await pool.query(
        `UPDATE customer
         SET password_hash = $1
         WHERE customer_id = $2;`,
        [upgradedHash, customer.customer_id]
      );
    }

    // Issue Customer JWT
    const token = generateToken({
      sub: String(customer.customer_id),
      role: "CUSTOMER"
    });

    return res.json({
      success: true,
      message: `Welcome back, ${customer.name}!`,
      data: {
        customer_id: customer.customer_id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        address: customer.address,
        token
      }
    });
  } catch (error: any) {
    console.error("Error logging in customer:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Login failed."
    });
  }
});
// Customer list — disabled to prevent public customer enumeration
router.get("/list", async (_req: Request, res: Response) => {
  return res.status(503).json({
    success: false,
    message: "Customer list is temporarily unavailable."
  });
});

// -------------------------------------------------------------
// 2. CUSTOMER PROFILE
// -------------------------------------------------------------

router.get("/profile", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const customerId = req.user!.sub;

    if (req.user!.role !== "CUSTOMER") {
      return res.status(403).json({
        success: false,
        message: "Customer access required."
      });
    }

    const result = await pool.query(
      `SELECT customer_id, name, email, phone, address
       FROM customer
       WHERE customer_id = $1;`,
      [customerId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer not found."
      });
    }


    const statsRes = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM booking WHERE customer_id = $1) as total_bookings,
        (SELECT COUNT(*) FROM booking WHERE customer_id = $1 AND status = 'Completed') as completed_bookings,
        (SELECT COUNT(*) FROM review r JOIN booking b ON r.booking_id = b.booking_id WHERE b.customer_id = $1) as total_reviews
    `, [customerId]);

    return res.json({
      success: true,
      data: {
        ...result.rows[0],
        stats: statsRes.rows[0]
      }
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

router.put("/profile", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const customerId = req.user!.sub;

    if (req.user!.role !== "CUSTOMER") {
      return res.status(403).json({
        success: false,
        message: "Customer access required."
      });
    }

    const { name, phone, address } = req.body;

    if (!name || !phone || !address) {
      return res.status(400).json({
        success: false,
        message: "Name, phone, and address are required."
      });
    }

    await pool.query(
      `UPDATE customer
       SET name = $1, phone = $2, address = $3
       WHERE customer_id = $4;`,
      [name.trim(), phone.trim(), address.trim(), customerId]
    );

    return res.json({
      success: true,
      message: "Profile updated successfully!",
      data: {
        customer_id: customerId,
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim()
      }
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// -------------------------------------------------------------
// 3. SERVICE CATEGORIES & TYPES
// -------------------------------------------------------------

const PREDEFINED_CATEGORIES = [
  {
    id: "plumbing",
    name: "Plumbing Services",
    icon: "wrench",
    description: "Expert repair of pipe leaks, taps, bathroom fixtures, and drainage cleaning.",
    serviceTypes: [
      { id: "pipe-leakage", name: "Pipe Leakage Repair", estPrice: "₹299", estDuration: "45 mins" },
      { id: "tap-installation", name: "Tap Installation", estPrice: "₹199", estDuration: "30 mins" },
      { id: "tap-repair", name: "Tap Repair", estPrice: "₹149", estDuration: "25 mins" },
      { id: "bathroom-plumbing", name: "Bathroom Plumbing", estPrice: "₹499", estDuration: "60 mins" },
      { id: "drainage-cleaning", name: "Drainage Cleaning", estPrice: "₹349", estDuration: "45 mins" },
      { id: "water-tank", name: "Water Tank Installation", estPrice: "₹899", estDuration: "90 mins" },
      { id: "water-motor", name: "Water Motor Repair", estPrice: "₹549", estDuration: "60 mins" }
    ]
  },
  {
    id: "electrical",
    name: "Electrical Services",
    icon: "zap",
    description: "Certified electricians for fans, switches, rewiring, earthing & tripping issues.",
    serviceTypes: [
      { id: "fan-installation", name: "Ceiling Fan Installation & Regulator Setup", estPrice: "₹249", estDuration: "35 mins" },
      { id: "fan-repair", name: "Fan Repair & Bearing Fix", estPrice: "₹199", estDuration: "30 mins" },
      { id: "switchboard-repair", name: "MCB Trip Diagnostics & Switchboard Rewiring", estPrice: "₹349", estDuration: "45 mins" },
      { id: "wiring-rewiring", name: "Wiring and Rewiring", estPrice: "₹499", estDuration: "60 mins" },
      { id: "light-installation", name: "Light Installation & Chandelier Setup", estPrice: "₹219", estDuration: "30 mins" },
      { id: "electrical-fault", name: "House Electrical Safety & Earthing Audit", estPrice: "₹899", estDuration: "90 mins" },
      { id: "mcb-repair", name: "MCB Repair & Distribution Board Fix", estPrice: "₹399", estDuration: "45 mins" }
    ]
  },
  {
    id: "technical",
    name: "Technical Services",
    icon: "cpu",
    description: "Diagnostics & repair for AC, appliances, computers, routers and CCTV.",
    serviceTypes: [
      { id: "split-ac", name: "Split AC Jet Pump Servicing & Gas Check", estPrice: "₹799", estDuration: "90 mins" },
      { id: "refrigerator", name: "Refrigerator Cooling & Thermostat Diagnostics", estPrice: "₹449", estDuration: "60 mins" },
      { id: "computer-repair", name: "Computer & PC Hardware Diagnostics", estPrice: "₹499", estDuration: "60 mins" },
      { id: "laptop-repair", name: "Laptop Screen / OS / Battery Repair", estPrice: "₹599", estDuration: "60 mins" },
      { id: "printer-repair", name: "Printer Head & Cartridge Repair", estPrice: "₹349", estDuration: "45 mins" },
      { id: "network-troubleshoot", name: "Router Configuration & Wi-Fi Setup", estPrice: "₹299", estDuration: "30 mins" },
      { id: "cctv-install", name: "CCTV Installation & DVR Wiring", estPrice: "₹999", estDuration: "120 mins" }
    ]
  }
];

// Get Main Service Categories
router.get("/categories", (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: PREDEFINED_CATEGORIES
  });
});

// -------------------------------------------------------------
// 4. AVAILABLE SERVICE OWNERS SEARCH
// -------------------------------------------------------------

router.get("/available-owners", async (req: Request, res: Response) => {
  try {
    const { category, service_name, date, slot } = req.query as {
      category?: string;
      service_name?: string;
      date?: string;
      slot?: string;
    };

    // Find all verified service owners
    const ownersQuery = await pool.query(`
      SELECT 
        so.owner_id,
        so.business_name,

        so.operating_area,
        so.is_verified,
        COUNT(DISTINCT w.worker_id) FILTER (WHERE w.is_active = true AND w.is_verified = true) as qualified_workers,
        COALESCE(ROUND(AVG(r.rating)::numeric, 1), 4.8) as avg_rating,
        COUNT(DISTINCT r.review_id) as review_count
      FROM service_owner so
      LEFT JOIN worker w ON so.owner_id = w.owner_id
      LEFT JOIN booking b ON so.owner_id = b.owner_id
      LEFT JOIN review r ON b.booking_id = r.booking_id
      WHERE so.is_verified = true
      GROUP BY so.owner_id, so.business_name, so.operating_area, so.is_verified;
    `);

    let owners = ownersQuery.rows;

    // Filter owners based on category relevance
    if (category) {
      const cat = category.toLowerCase();
      if (cat.includes("plumb")) {
        owners = owners.filter(o =>
          o.business_name.toLowerCase().includes("plumb") ||
          o.business_name.toLowerCase().includes("pipe") ||
          o.business_name.toLowerCase().includes("aqua") ||
          o.owner_id === "SO-103" || o.owner_id === "SO-104"
        );
      } else if (cat.includes("electr")) {
        owners = owners.filter(o =>
          o.business_name.toLowerCase().includes("electr") ||
          o.business_name.toLowerCase().includes("electro") ||
          o.owner_id === "SO-101" || o.owner_id === "SO-102" || o.owner_id === "SO-105"
        );
      } else if (cat.includes("tech")) {
        owners = owners.filter(o =>
          o.business_name.toLowerCase().includes("appliance") ||
          o.business_name.toLowerCase().includes("cool") ||
          o.business_name.toLowerCase().includes("tech") ||
          o.owner_id === "SO-101" || o.owner_id === "SO-102" || o.owner_id === "SO-106"
        );
      }
    }

    const enrichedOwners = owners.map(o => {
      const qualified = parseInt(o.qualified_workers, 10) || 1;
      return {
        owner_id: o.owner_id,
        business_name: o.business_name,
        operating_area: o.operating_area,

        rating: parseFloat(o.avg_rating) || 4.8,
        review_count: parseInt(o.review_count, 10) || 3,
        available_workers: qualified,
        availability_status: qualified > 0 ? "Available" : "Limited Slots",
        price_estimate: category === "plumbing" ? "₹199 – ₹499" : (category === "electrical" ? "₹249 – ₹599" : "₹449 – ₹799")
      };
    });

    res.json({
      success: true,
      count: enrichedOwners.length,
      data: enrichedOwners,
      query: { category, service_name, date, slot }
    });
  } catch (error: any) {
    console.error("Error finding available owners:", error);
    res.status(500).json({
      success: false,
      message: "Unable to retrieve service providers at this time."
    });
  }
});

// -------------------------------------------------------------
// 5. BOOKING SERVICE REQUESTS
// -------------------------------------------------------------

router.post("/bookings", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { owner_id, service_id, service_name, category, custom_description, date, slot } = req.body;
    const customer_id = req.user!.sub;

    if (req.user!.role !== "CUSTOMER") {
      return res.status(403).json({
        success: false,
        message: "Customer access required."
      });
    }

    if (!owner_id) {
      return res.status(400).json({
        success: false,
        message: "Service Owner ID is required to send a booking request."
      });
    }

    if (typeof date !== "string" || typeof slot !== "string") {
      return res.status(400).json({
        success: false,
        message: "A valid service date and time slot are required."
      });
    }

    const validDateFormat = /^\d{4}-\d{2}-\d{2}$/;
    const parsedDate = new Date(`${date}T00:00:00.000Z`);

    if (
      !validDateFormat.test(date) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid service date."
      });
    }

    const nowLocal = new Date();
    const localTodayStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, "0")}-${String(nowLocal.getDate()).padStart(2, "0")}`;
    const todayUtc = new Date(`${localTodayStr}T00:00:00.000Z`);

    if (parsedDate < todayUtc) {
      return res.status(400).json({
        success: false,
        message: "Service date cannot be in the past."
      });
    }

    const normalizedSlot = slot.replace(/\s*[–—-]\s*/g, " – ").trim();
    const validSlots = [
      "09:00 AM – 11:00 AM",
      "11:00 AM – 01:00 PM",
      "01:00 PM – 03:00 PM",
      "03:00 PM – 05:00 PM",
      "05:00 PM – 07:00 PM"
    ];

    if (!validSlots.includes(normalizedSlot)) {
      return res.status(400).json({
        success: false,
        message: "Invalid service time slot."
      });
    }

    // Ensure customer exists
    const custRes = await pool.query(`SELECT customer_id, name FROM customer WHERE customer_id = $1;`, [customer_id]);
    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Customer account not found." });
    }

    // Ensure owner exists
    const ownerRes = await pool.query(
      `SELECT owner_id, business_name
   FROM service_owner
   WHERE owner_id = $1 AND is_verified = true;`,
      [owner_id]
    ); if (ownerRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Selected service owner not found." });
    }

    let targetServiceId = "";

    if (typeof service_id === "string" && service_id.trim()) {
      const serviceCheck = await pool.query(
        `SELECT service_id FROM service WHERE service_id = $1 AND owner_id = $2;`,
        [service_id.trim(), owner_id]
      );
      if (serviceCheck.rows.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid service selected for this service provider."
        });
      }
      targetServiceId = serviceCheck.rows[0].service_id;
    } else {
      const ownerServices = await pool.query(
        `SELECT service_id, service_name FROM service WHERE owner_id = $1 ORDER BY service_id ASC;`,
        [owner_id]
      );
      if (ownerServices.rows.length === 0) {
        return res.status(400).json({
          success: false,
          message: "No catalog service configured for this service provider."
        });
      }
      const reqName = typeof service_name === "string" ? service_name.trim().toLowerCase() : "";
      const matched = ownerServices.rows.find(s =>
        reqName && s.service_name.toLowerCase().includes(reqName.split(" ")[0])
      );
      targetServiceId = (matched || ownerServices.rows[0]).service_id;
    }

    const { start, end } = parseSlotTimes(date, normalizedSlot);

    const bookingId = `BK-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    await prisma.booking.create({
      data: {
        booking_id: bookingId,
        customer_id,
        owner_id,
        service_id: targetServiceId,
        slot_start: start,
        slot_end: end,
        status: "Pending",
        custom_description: custom_description || (service_name ? `${service_name} (${category || "General"})` : "Standard Service"),
        created_at: new Date()
      }
    });

    res.status(201).json({
      success: true,
      message: "Your service request has been sent successfully! The service owner will review and assign a worker shortly.",
      data: {
        booking_id: bookingId,
        customer_id,
        owner_name: ownerRes.rows[0].business_name,
        service: service_name || "Custom Service",
        date,
        slot,
        status: "Pending"
      }
    });
  } catch (error: any) {
    console.error("Error retrieving customer bookings:", error);
    res.status(500).json({
      success: false,
      message: "Unable to retrieve your bookings at this time."
    });
  }
});

function formatSlotString(startVal: any, endVal: any): string {
  const to12 = (d: any) => {
    if (!d) return "09:00 AM";
    const date = new Date(d);
    if (isNaN(date.getTime())) return String(d);
    let hours = date.getUTCHours();
    const minutes = date.getUTCMinutes();
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
  };
  return `${to12(startVal)} – ${to12(endVal)}`;
}

// Get all bookings for authenticated customer
router.get("/bookings", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const customerId = req.user!.sub;

    if (req.user!.role !== "CUSTOMER") {
      return res.status(403).json({
        success: false,
        message: "Customer access required."
      });
    }
    const bookings = await prisma.booking.findMany({
      where: { customer_id: customerId },
      include: {
        service_owner: {
          select: { business_name: true, operating_area: true, phone: true }
        },
        service: {
          select: { service_name: true, price: true }
        },
        assignment: {
          include: {
            worker: { select: { name: true, phone: true } }
          }
        },
        review: {
          select: { review_id: true, rating: true, comment: true }
        }
      },
      orderBy: { created_at: "desc" }
    });

    const formatted = bookings.map(b => {
      const slotDate = b.slot_start
        ? new Date(b.slot_start).toLocaleDateString("en-IN", {
            timeZone: "UTC",
            day: "2-digit",
            month: "short",
            year: "numeric"
          })
        : "Scheduled Date";

      const slotTime = formatSlotString(b.slot_start, b.slot_end);

      let mainCategory = "Technical";
      const sName = (b.service?.service_name || b.custom_description || "").toLowerCase();
      if (sName.includes("pipe") || sName.includes("plumb") || sName.includes("tap") || sName.includes("drain") || sName.includes("leak")) {
        mainCategory = "Plumbing";
      } else if (sName.includes("fan") || sName.includes("switch") || sName.includes("electr") || sName.includes("mcb") || sName.includes("wire")) {
        mainCategory = "Electrical";
      }

      return {
        booking_id: b.booking_id,
        main_service: mainCategory,
        service_type: b.custom_description || b.service?.service_name || "General Service",
        service_name: b.service?.service_name || null,
        custom_description: b.custom_description,
        owner_name: b.service_owner?.business_name,
        shop_name: b.service_owner?.business_name,
        shop_location: b.service_owner?.operating_area,
        shop_phone: b.service_owner?.phone,
        slot_date: slotDate,
        slot_time: slotTime,
        status: b.status || "Pending",
        work_status: b.assignment?.work_status || null,
        worker_name: b.assignment?.worker?.name || null,
        worker_phone: b.assignment?.worker?.phone || null,
        price: b.service?.price !== undefined && b.service?.price !== null ? `₹${Number(b.service.price).toFixed(2)}` : "₹299.00",
        created_at: b.created_at,
        is_reviewed: !!b.review,
        review: b.review ? {
          review_id: b.review.review_id,
          rating: Number(b.review.rating),
          comment: b.review.comment
        } : null
      };
    });

    res.json({
      success: true,
      count: formatted.length,
      data: formatted
    });
  } catch (error: any) {
    console.error("Error retrieving customer bookings:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 6. RATINGS & REVIEWS
// -------------------------------------------------------------

// Submit rating and review for a completed booking
router.post("/reviews", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { booking_id, rating, comment } = req.body;
    if (
      comment !== undefined &&
      comment !== null &&
      typeof comment !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Review comment must be text."
      });
    }

    if (typeof comment === "string" && comment.length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Review comment must not exceed 1000 characters."
      });
    }
    const customer_id = req.user!.sub;

    if (req.user!.role !== "CUSTOMER") {
      return res.status(403).json({
        success: false,
        message: "Customer access required."
      });
    }

    if (!booking_id || rating === undefined) {
      return res.status(400).json({
        success: false,
        message: "Customer ID, Booking ID, and Rating (1-5) are required."
      });
    }

    if (
      (typeof rating !== "number" && typeof rating !== "string") ||
      !/^[1-5]$/.test(String(rating).trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Rating must be a whole number between 1 and 5."
      });
    }

    const numRating = Number(rating);

    // Verify booking belongs to this customer and is Completed
    const bookingRes = await pool.query(
      `SELECT booking_id, customer_id, owner_id, status FROM booking WHERE booking_id = $1;`,
      [booking_id]
    );

    if (bookingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Booking record not found." });
    }

    const b = bookingRes.rows[0];
    if (b.customer_id !== customer_id) {
      return res.status(403).json({ success: false, message: "You are not authorized to review this booking." });
    }

    if (b.status !== "Completed") {
      return res.status(400).json({
        success: false,
        message: `Reviews can only be submitted after the service is Completed. Current status: ${b.status}`
      });
    }

    // Check if review already submitted
    const existingReview = await pool.query(
      `SELECT review_id FROM review WHERE booking_id = $1;`,
      [booking_id]
    );
    if (existingReview.rows.length > 0) {
      return res.status(400).json({
        success: false,
        message: "You have already submitted a review for this completed booking."
      });
    }

    // Insert review (fits VARCHAR(20))
    const reviewId = `REV-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    await pool.query(
      `INSERT INTO review (review_id, booking_id, rating, comment, created_at)
       VALUES ($1, $2, $3, $4, NOW());`,
      [reviewId, booking_id, numRating.toFixed(1), comment?.trim() || ""]
    );

    res.status(201).json({
      success: true,
      message: "Thank you! Your rating and review have been submitted successfully.",
      data: {
        review_id: reviewId,
        booking_id,
        rating: numRating,
        comment: comment?.trim() || ""
      }
    });
  } catch (error: any) {
    console.error("Error submitting review:", error);
    res.status(500).json({
      success: false,
      message: "Unable to submit your review at this time. Please try again later."
    });
  }
});
// Get completed bookings and submitted reviews for this customer
router.get("/reviews", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const customerId = req.user!.sub;

    if (req.user!.role !== "CUSTOMER") {
      return res.status(403).json({
        success: false,
        message: "Customer access required."
      });
    }
    const pendingReviewsRes = await pool.query(`
      SELECT 
        b.booking_id,
        b.service_id,
        b.slot_start,
        b.slot_end,
        b.status,
        b.custom_description,
        so.business_name as shop_name,
        so.operating_area as shop_location,
        s.service_name
      FROM booking b
      JOIN service_owner so ON b.owner_id = so.owner_id
      LEFT JOIN service s ON b.service_id = s.service_id
      LEFT JOIN review r ON b.booking_id = r.booking_id
      WHERE b.customer_id = $1 AND b.status = 'Completed' AND r.review_id IS NULL
      ORDER BY b.slot_end DESC;
    `, [customerId]);

    const submittedReviewsRes = await pool.query(`
      SELECT 
        r.review_id,
        r.rating,
        r.comment,
        r.created_at,
        b.booking_id,
        b.custom_description,
        s.service_name,
        so.business_name as shop_name,
        so.operating_area as shop_location
      FROM review r
      JOIN booking b ON r.booking_id = b.booking_id
      JOIN service_owner so ON b.owner_id = so.owner_id
      LEFT JOIN service s ON b.service_id = s.service_id
      WHERE b.customer_id = $1
      ORDER BY r.created_at DESC;
    `, [customerId]);

    res.json({
      success: true,
      pending_review_bookings: pendingReviewsRes.rows.map(r => ({
        booking_id: r.booking_id,
        service: r.custom_description || r.service_name || "Completed Service",
        shop_name: r.shop_name,
        shop_location: r.shop_location,
        date: r.slot_start ? new Date(r.slot_start).toLocaleDateString("en-IN") : ""
      })),
      submitted_reviews: submittedReviewsRes.rows.map(r => ({
        review_id: r.review_id,
        booking_id: r.booking_id,
        rating: parseFloat(r.rating),
        comment: r.comment,
        created_at: r.created_at ? new Date(r.created_at).toLocaleDateString("en-IN") : "",
        service: r.custom_description || r.service_name || "General Service",
        shop_name: r.shop_name,
        shop_location: r.shop_location
      }))
    });
  } catch (error: any) {
    console.error("Error retrieving customer reviews:", error);
    res.status(500).json({
      success: false,
      message: "Unable to retrieve your reviews at this time."
    });
  }
});



export default router;

