import { Router, Request, Response } from "express";
import { pool, prisma } from "../config/prisma";
import crypto from "crypto";

const router = Router();

function hashPassword(password: string): string {
  return crypto.createHash("sha256").update(password).digest("hex");
}

function parseSlotTimes(dateStr: string, slotStr: string): { start: Date; end: Date } {
  const defaultDate = dateStr || new Date().toISOString().split("T")[0];
  let startHour = 9, startMin = 0, endHour = 11, endMin = 0;

  if (slotStr && slotStr.includes("â€“")) {
    const parts = slotStr.split("â€“").map(s => s.trim());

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

  const start = new Date(`${defaultDate}T${String(startHour).padStart(2, "0")}:${String(startMin).padStart(2, "0")}:00`);
  const end = new Date(`${defaultDate}T${String(endHour).padStart(2, "0")}:${String(endMin).padStart(2, "0")}:00`);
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

    const pwdHash = hashPassword(password);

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
    console.error("Error registering customer:", error);
    res.status(500).json({ success: false, message: error.message || "Registration failed." });
  }
});

// Customer Login
router.post("/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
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
    const incomingHash = hashPassword(password);

    if (customer.password_hash && customer.password_hash !== incomingHash) {
      return res.status(401).json({
        success: false,
        message: "Invalid Email ID or Password. Please try again."
      });
    }

    res.json({
      success: true,
      message: `Welcome back, ${customer.name}!`,
      data: {
        customer_id: customer.customer_id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        address: customer.address
      }
    });
  } catch (error: any) {
    console.error("Error logging in customer:", error);
    res.status(500).json({ success: false, message: error.message || "Login failed." });
  }
});

// List all registered customers (for easy testing selector)
router.get("/list", async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT customer_id, name, email, phone, address FROM customer ORDER BY customer_id ASC;`
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 2. CUSTOMER PROFILE
// -------------------------------------------------------------

router.get("/profile", async (req: Request, res: Response) => {
  try {
    const customerId = (req.query.customer_id as string) || (req.headers["x-customer-id"] as string);
    if (!customerId) {
      return res.status(400).json({ success: false, message: "Customer ID is required." });
    }

    const result = await pool.query(
      `SELECT customer_id, name, email, phone, address FROM customer WHERE customer_id = $1;`,
      [customerId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Customer not found." });
    }

    // Booking count & review stats
    const statsRes = await pool.query(`
      SELECT 
        (SELECT COUNT(*) FROM booking WHERE customer_id = $1) as total_bookings,
        (SELECT COUNT(*) FROM booking WHERE customer_id = $1 AND status = 'Completed') as completed_bookings,
        (SELECT COUNT(*) FROM review r JOIN booking b ON r.booking_id = b.booking_id WHERE b.customer_id = $1) as total_reviews
    `, [customerId]);

    res.json({
      success: true,
      data: {
        ...result.rows[0],
        stats: statsRes.rows[0]
      }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.put("/profile", async (req: Request, res: Response) => {
  try {
    const { customer_id, name, phone, address } = req.body;
    if (!customer_id) {
      return res.status(400).json({ success: false, message: "Customer ID is required." });
    }

    if (!name || !phone || !address) {
      return res.status(400).json({ success: false, message: "Name, phone, and address are required." });
    }

    await pool.query(
      `UPDATE customer SET name = $1, phone = $2, address = $3 WHERE customer_id = $4;`,
      [name.trim(), phone.trim(), address.trim(), customer_id]
    );

    res.json({
      success: true,
      message: "Profile updated successfully!",
      data: { customer_id, name: name.trim(), phone: phone.trim(), address: address.trim() }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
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
        so.phone,
        so.email,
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
      GROUP BY so.owner_id, so.business_name, so.phone, so.email, so.operating_area, so.is_verified;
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
        phone: o.phone,
        email: o.email,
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
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 5. BOOKING SERVICE REQUESTS
// -------------------------------------------------------------

router.post("/bookings", async (req: Request, res: Response) => {
  try {
    const { customer_id, owner_id, service_id, service_name, category, custom_description, date, slot } = req.body;

    if (!customer_id || !owner_id) {
      return res.status(400).json({
        success: false,
        message: "Customer ID and Service Owner ID are required to send a booking request."
      });
    }

    if (!date || !slot) {
      return res.status(400).json({
        success: false,
        message: "Please select a preferred service date and time slot."
      });
    }

    // Ensure customer exists
    const custRes = await pool.query(`SELECT customer_id, name FROM customer WHERE customer_id = $1;`, [customer_id]);
    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Customer account not found." });
    }

    // Ensure owner exists
    const ownerRes = await pool.query(`SELECT owner_id, business_name FROM service_owner WHERE owner_id = $1;`, [owner_id]);
    if (ownerRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Selected service owner not found." });
    }

    let targetServiceId = service_id;
    if (!targetServiceId) {
      const srvRes = await pool.query(
        `SELECT service_id FROM service WHERE owner_id = $1 LIMIT 1;`,
        [owner_id]
      );
      if (srvRes.rows.length > 0) {
        targetServiceId = srvRes.rows[0].service_id;
      } else {
        const newSrvId = `SRV-${Date.now().toString().slice(-4)}`;
        let mappedCat: "Electrician" | "Technician" | "Plumber" = "Electrician";
        const catLower = (category || "").toLowerCase();
        if (catLower.includes("plumb")) mappedCat = "Plumber";
        else if (catLower.includes("tech")) mappedCat = "Technician";
        else mappedCat = "Electrician";

        await pool.query(
          `INSERT INTO service (service_id, owner_id, service_category, service_name, price, duration_min, description)
           VALUES ($1, $2, $3, $4, 299.00, 45, $5);`,
          [newSrvId, owner_id, mappedCat, service_name || "Custom Service Request", custom_description || "On-demand customer request"]
        );
        targetServiceId = newSrvId;
      }
    }

    const { start, end } = parseSlotTimes(date, slot);

    const bookingId = `BK-${Math.floor(1000 + Math.random() * 9000)}`;

    await pool.query(
      `INSERT INTO booking (booking_id, customer_id, owner_id, service_id, slot_start, slot_end, status, custom_description, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'Pending', $7, NOW());`,
      [
        bookingId,
        customer_id,
        owner_id,
        targetServiceId,
        start,
        end,
        custom_description || (service_name ? `${service_name} (${category || "General"})` : "Standard Service")
      ]
    );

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
    console.error("Error creating booking:", error);
    res.status(500).json({ success: false, message: error.message || "Failed to submit booking." });
  }
});

function formatSlotString(startVal: any, endVal: any): string {
  const to12 = (d: any) => {
    if (!d) return "09:00 AM";
    const date = new Date(d);
    if (isNaN(date.getTime())) return String(d);
    let hours = date.getHours();
    const minutes = date.getMinutes();
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${ampm}`;
  };
  return `${to12(startVal)} – ${to12(endVal)}`;
}

// Get all bookings for authenticated customer
router.get("/bookings", async (req: Request, res: Response) => {
  try {
    const customerId = (req.query.customer_id as string) || (req.headers["x-customer-id"] as string);
    if (!customerId) {
      return res.status(400).json({ success: false, message: "Customer ID is required." });
    }

    const result = await pool.query(
      `SELECT 
        b.booking_id,
        b.customer_id,
        b.owner_id,
        b.service_id,
        b.slot_start,
        b.slot_end,
        b.status,
        b.custom_description,
        b.created_at,
        so.business_name as shop_name,
        so.operating_area as shop_location,
        so.phone as shop_phone,
        s.service_name,
        s.price,
        a.assignment_id,
        a.work_status,
        w.name as worker_name,
        w.phone as worker_phone,
        r.review_id,
        r.rating,
        r.comment as review_comment
      FROM booking b
      JOIN service_owner so ON b.owner_id = so.owner_id
      LEFT JOIN service s ON b.service_id = s.service_id
      LEFT JOIN assignment a ON b.booking_id = a.booking_id
      LEFT JOIN worker w ON a.worker_id = w.worker_id
      LEFT JOIN review r ON b.booking_id = r.booking_id
      WHERE b.customer_id = $1
      ORDER BY b.created_at DESC;`,
      [customerId]
    );

    const formatted = result.rows.map(row => {
      const slotDate = row.slot_start ? new Date(row.slot_start).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
      }) : "Scheduled Date";

      const slotTime = formatSlotString(row.slot_start, row.slot_end);

      let mainCategory = "Technical";
      const sName = (row.service_name || row.custom_description || "").toLowerCase();
      if (sName.includes("pipe") || sName.includes("plumb") || sName.includes("tap") || sName.includes("drain") || sName.includes("leak")) {
        mainCategory = "Plumbing";
      } else if (sName.includes("fan") || sName.includes("switch") || sName.includes("electr") || sName.includes("mcb") || sName.includes("wire")) {
        mainCategory = "Electrical";
      }

      return {
        booking_id: row.booking_id,
        main_service: mainCategory,
        service_type: row.custom_description || row.service_name || "General Service",
        service_name: row.service_name,
        custom_description: row.custom_description,
        owner_name: row.shop_name,
        shop_name: row.shop_name,
        shop_location: row.shop_location,
        shop_phone: row.shop_phone,
        slot_date: slotDate,
        slot_time: slotTime,
        status: row.status || "Pending",
        work_status: row.work_status || null,
        worker_name: row.worker_name || null,
        worker_phone: row.worker_phone || null,
        price: row.price ? `₹${parseFloat(row.price).toFixed(2)}` : "₹299.00",
        created_at: row.created_at,
        is_reviewed: !!row.review_id,
        review: row.review_id ? {
          review_id: row.review_id,
          rating: parseFloat(row.rating),
          comment: row.review_comment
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
router.post("/reviews", async (req: Request, res: Response) => {
  try {
    const { customer_id, booking_id, rating, comment } = req.body;

    if (!customer_id || !booking_id || rating === undefined) {
      return res.status(400).json({
        success: false,
        message: "Customer ID, Booking ID, and Rating (1-5) are required."
      });
    }

    const numRating = parseFloat(rating);
    if (isNaN(numRating) || numRating < 1 || numRating > 5) {
      return res.status(400).json({
        success: false,
        message: "Rating must be a number between 1 and 5."
      });
    }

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

    // Insert review
    const reviewId = `REV-${Date.now().toString().slice(-4)}`;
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
    res.status(500).json({ success: false, message: error.message || "Failed to submit review." });
  }
});

// Get completed bookings and submitted reviews for this customer
router.get("/reviews", async (req: Request, res: Response) => {
  try {
    const customerId = (req.query.customer_id as string) || (req.headers["x-customer-id"] as string);
    if (!customerId) {
      return res.status(400).json({ success: false, message: "Customer ID is required." });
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
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
