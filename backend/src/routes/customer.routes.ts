import { randomUUID } from "crypto";
import { Router, Request, Response } from "express";
import { pool, prisma } from "../config/prisma";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import { hashPassword, verifyPasswordWithLegacySupport } from "../utils/password";
import { generateToken } from "../utils/jwt";
import { withTransactionRetry } from "../utils/db_errors";
import { formatDatabaseErrorResponse } from "../services/transaction.service";

const router = Router();

function parseSlotTimes(dateStr: string, slotStr: string): { start: Date; end: Date } {
  const defaultDate = dateStr || new Date().toISOString().split("T")[0];
  let startHour = 9, startMin = 0, endHour = 11, endMin = 0;

  // Support standard en-dash, em-dash, hyphen, and mojibake encodings
  const delimiter = slotStr && (
    slotStr.includes("–") ? "–" :
      slotStr.includes("—") ? "—" :
        slotStr.includes("-") ? "-" :
          slotStr.includes("â€“") ? "â€“" : null
  );

  if (slotStr && delimiter) {
    const parts = slotStr.split(delimiter).map(s => s.trim());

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

    const customerId = `CUST-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;

    const pwdHash = await hashPassword(password);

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
    const formatted = formatDatabaseErrorResponse(error, "Registration failed.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Registration failed." : formatted.message
    });
  }
});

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
    const verification = await verifyPasswordWithLegacySupport(password, customer.password_hash);

    if (!verification.valid) {
      return res.status(401).json({
        success: false,
        message: "Invalid Email ID or Password. Please try again."
      });
    }

    if (verification.needsUpgrade) {
      hashPassword(password)
        .then(newHash => {
          pool.query(`UPDATE customer SET password_hash = $1 WHERE customer_id = $2;`, [newHash, customer.customer_id]).catch(console.error);
        })
        .catch(console.error);
    }

    const token = generateToken({ sub: customer.customer_id, role: "CUSTOMER" });

    res.json({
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
    const formatted = formatDatabaseErrorResponse(error, "Login failed.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Login failed." : formatted.message
    });
  }
});

router.get("/list", async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT customer_id, name, email, phone, address FROM customer ORDER BY customer_id ASC;`
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("Error listing customers:", error);
    const formatted = formatDatabaseErrorResponse(error, "Failed to load customers.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load customers." : formatted.message
    });
  }
});

router.get("/profile", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const customerId = req.user?.role === "CUSTOMER" ? req.user.sub : ((req.query.customer_id as string) || req.user?.sub);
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
    console.error("Error fetching customer profile:", error);
    const formatted = formatDatabaseErrorResponse(error, "Failed to load customer profile.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to load customer profile." : formatted.message
    });
  }
});

router.put("/profile", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const customerId = req.user?.role === "CUSTOMER" ? req.user.sub : (req.body.customer_id || req.user?.sub);
    const { name, phone, address } = req.body;
    if (!customerId) {
      return res.status(400).json({ success: false, message: "Customer ID is required." });
    }

    if (!name || !phone || !address) {
      return res.status(400).json({ success: false, message: "Name, phone, and address are required." });
    }

    await pool.query(
      `UPDATE customer SET name = $1, phone = $2, address = $3 WHERE customer_id = $4;`,
      [name.trim(), phone.trim(), address.trim(), customerId]
    );

    res.json({
      success: true,
      message: "Profile updated successfully!",
      data: { customer_id: customerId, name: name.trim(), phone: phone.trim(), address: address.trim() }
    });
  } catch (error: any) {
    console.error("Error updating customer profile:", error);
    const formatted = formatDatabaseErrorResponse(error, "Failed to update profile.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to update profile." : formatted.message
    });
  }
});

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
  }
];

router.get("/categories", (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: PREDEFINED_CATEGORIES
  });
});

router.get("/available-owners", async (req: Request, res: Response) => {
  try {
    const { category, service_name, date, slot } = req.query as {
      category?: string;
      service_name?: string;
      date?: string;
      slot?: string;
    };

    const ownersQuery = await pool.query(`
      SELECT 
        so.owner_id,
        so.business_name,
        so.phone,
        so.email,
        so.operating_area,
        so.is_verified,
        COUNT(DISTINCT w.worker_id) FILTER (WHERE w.is_active = true AND w.is_verified = true) as qualified_workers,
        COALESCE(ROUND(AVG(r.rating)::numeric, 1), 0) as avg_rating,
        COUNT(DISTINCT r.review_id) as review_count,
        ARRAY_AGG(DISTINCT s.service_category) FILTER (WHERE s.service_category IS NOT NULL) as service_categories,
        ARRAY_AGG(DISTINCT s.service_name) FILTER (WHERE s.service_name IS NOT NULL) as service_names
      FROM service_owner so
      LEFT JOIN service s ON so.owner_id = s.owner_id
      LEFT JOIN worker w ON so.owner_id = w.owner_id
      LEFT JOIN booking b ON so.owner_id = b.owner_id
      LEFT JOIN review r ON b.booking_id = r.booking_id
      WHERE so.is_verified = true
      GROUP BY so.owner_id, so.business_name, so.phone, so.email, so.operating_area, so.is_verified;
    `);

    let owners = ownersQuery.rows;

    if (category) {
      const cat = category.toLowerCase().trim();
      let domain: string | null = null;
      if (cat.includes("plumb") || cat.includes("pipe") || cat.includes("aqua")) {
        domain = "Plumber";
      } else if (cat.includes("electr") || cat.includes("power") || cat.includes("wire") || cat.includes("volt")) {
        domain = "Electrician";
      } else {
        return res.status(400).json({
          success: false,
          message: "Only Electrical and Plumbing service categories are supported."
        });
      }

      owners = owners.filter(o => {
        const busName = (o.business_name || "").toLowerCase();
        const matchesBusiness = busName.includes(cat) || (domain && busName.includes(domain.toLowerCase()));

        const cats: string[] = Array.isArray(o.service_categories) ? o.service_categories : [];
        const matchesCategories = cats.some((sc: string) => {
          const scLower = String(sc).toLowerCase();
          return scLower.includes(cat) || (domain && scLower === domain.toLowerCase());
        });

        const names: string[] = Array.isArray(o.service_names) ? o.service_names : [];
        const matchesServices = names.some((sn: string) => String(sn).toLowerCase().includes(cat));

        return matchesBusiness || matchesCategories || matchesServices;
      });
    }

    const enrichedOwners = owners.map(o => {
      const qualified = parseInt(o.qualified_workers, 10) || 0;
      const avgRating = o.avg_rating !== null && o.avg_rating !== undefined ? parseFloat(o.avg_rating) : 0;
      const reviewCount = parseInt(o.review_count, 10) || 0;
      return {
        owner_id: o.owner_id,
        business_name: o.business_name,
        operating_area: o.operating_area,
        phone: o.phone,
        email: o.email,
        rating: Number.isFinite(avgRating) ? avgRating : 0,
        review_count: reviewCount,
        available_workers: qualified,
        availability_status: qualified > 0 ? "Available" : "No Verified Workers Yet",
        price_estimate: category === "plumbing" ? "₹199 – ₹899" : "₹199 – ₹899"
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
    const formatted = formatDatabaseErrorResponse(error, "Failed to find available owners.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to find available owners." : formatted.message
    });
  }
});

router.post("/bookings", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const customerId = req.user?.role === "CUSTOMER" ? req.user.sub : (req.body.customer_id || req.user?.sub);
    const { owner_id, service_id, service_name, category, custom_description, date, slot } = req.body;

    if (!customerId || !owner_id) {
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

    const { start, end } = parseSlotTimes(date, slot);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return res.status(400).json({ success: false, message: "Invalid booking date or time slot." });
    }

    if (start >= end) {
      return res.status(400).json({ success: false, message: "Slot start time must be before slot end time." });
    }

    const bookingId = `BK-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;

    const txResult = await withTransactionRetry(async () => {
      const client = await pool.connect();
      let ownerBusinessName = "";
      let targetServiceId = service_id;

      try {
        await client.query("BEGIN");

        await client.query("SET LOCAL lock_timeout = '5s';");

        await client.query(`SELECT pg_advisory_xact_lock(hashtext('OWNER_' || $1)::bigint);`, [String(owner_id)]);

        await client.query(`SELECT pg_advisory_xact_lock(hashtext('CUST_' || $1)::bigint);`, [String(customerId)]);

        const custRes = await client.query(
          `SELECT customer_id, name FROM customer WHERE customer_id = $1;`,
          [customerId]
        );
        if (custRes.rows.length === 0) {
          await client.query("ROLLBACK");
          return { status: 404, body: { success: false, message: "Customer account not found." } };
        }

        const ownerRes = await client.query(
          `SELECT owner_id, business_name, is_verified FROM service_owner WHERE owner_id = $1;`,
          [owner_id]
        );
        if (ownerRes.rows.length === 0) {
          await client.query("ROLLBACK");
          return { status: 404, body: { success: false, message: "Selected service owner not found." } };
        }
        if (ownerRes.rows[0].is_verified !== true) {
          await client.query("ROLLBACK");
          return {
            status: 403,
            body: { success: false, message: "Selected service owner is not verified to accept bookings." }
          };
        }
        ownerBusinessName = ownerRes.rows[0].business_name;

        if (targetServiceId) {
          const serviceRes = await client.query(
            `SELECT service_id FROM service WHERE service_id = $1 AND owner_id = $2;`,
            [targetServiceId, owner_id]
          );
          if (serviceRes.rows.length === 0) {
            await client.query("ROLLBACK");
            return {
              status: 400,
              body: {
                success: false,
                message: "Selected service does not belong to this service owner."
              }
            };
          }
        } else {
          const requestedServiceName = typeof service_name === "string" ? service_name.trim() : "";
          const catLower = (category || "").toLowerCase();
          let mappedCat: "Electrician" | "Plumber" = catLower.includes("plumb") ? "Plumber" : "Electrician";

          let srvRes = requestedServiceName
            ? await client.query(
                `SELECT service_id FROM service WHERE owner_id = $1 AND LOWER(service_name) = LOWER($2) LIMIT 1;`,
                [owner_id, requestedServiceName]
              )
            : { rows: [] as any[] };

          if (srvRes.rows.length === 0) {
            srvRes = await client.query(
              `SELECT service_id FROM service WHERE owner_id = $1 AND service_category = $2::worker_domain_enum LIMIT 1;`,
              [owner_id, mappedCat]
            );
          }

          if (srvRes.rows.length === 0) {
            srvRes = await client.query(
              `SELECT service_id FROM service WHERE owner_id = $1 LIMIT 1;`,
              [owner_id]
            );
          }

          if (srvRes.rows.length > 0) {
            targetServiceId = srvRes.rows[0].service_id;
          } else {
            const newSrvId = `SRV-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;

            await client.query(
              `INSERT INTO service (service_id, owner_id, service_category, service_name, price, duration_min, description)
               VALUES ($1, $2, $3, $4, 299.00, 45, $5);`,
              [newSrvId, owner_id, mappedCat, service_name || `${mappedCat} Service`, custom_description || "On-demand customer request"]
            );
            targetServiceId = newSrvId;
          }
        }

        const dupRes = await client.query(
          `SELECT booking_id FROM booking
           WHERE customer_id = $1
             AND status != 'Cancelled'
             AND slot_start < $2 AND slot_end > $3
           LIMIT 1;`,
          [customerId, end, start]
        );

        if (dupRes.rows.length > 0) {
          await client.query("ROLLBACK");
          return {
            status: 400,
            body: {
              success: false,
              message: "You already have an active booking overlapping with this time slot."
            }
          };
        }

        const workerCapacityRes = await client.query(
          `SELECT COUNT(*)::int as count FROM worker
           WHERE owner_id = $1 AND is_active = true;`,
          [owner_id]
        );
        const workerCapacity = Math.max(1, Number(workerCapacityRes.rows[0]?.count) || 1);

        const ownerConflictRes = await client.query(
          `SELECT booking_id FROM booking
           WHERE owner_id = $1
             AND status NOT IN ('Cancelled', 'Completed')
             AND slot_start < $2 AND slot_end > $3;`,
          [owner_id, end, start]
        );

        if (ownerConflictRes.rows.length >= workerCapacity) {
          await client.query("ROLLBACK");
          return {
            status: 409,
            body: {
              success: false,
              message: "Selected service owner is already booked for this time slot. Please choose another slot or service owner."
            }
          };
        }

        await client.query(
          `INSERT INTO booking (booking_id, customer_id, owner_id, service_id, slot_start, slot_end, status, custom_description, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'Pending', $7, NOW());`,
          [
            bookingId,
            customerId,
            owner_id,
            targetServiceId,
            start,
            end,
            custom_description || (service_name ? `${service_name} (${category || "General"})` : "Standard Service")
          ]
        );

        await client.query("COMMIT");

        return {
          status: 201,
          body: {
            success: true,
            message: "Your service request has been sent successfully! The service owner will review and assign a worker shortly.",
            data: {
              booking_id: bookingId,
              customer_id: customerId,
              owner_name: ownerBusinessName,
              service: service_name || "Custom Service",
              date,
              slot,
              status: "Pending"
            }
          }
        };
      } catch (transactionError) {
        await client.query("ROLLBACK").catch(() => {});
        throw transactionError;
      } finally {
        client.release();
      }
    });

    return res.status(txResult.status).json(txResult.body);
  } catch (error: any) {
    console.error("Error creating booking:", error);
    const formatted = formatDatabaseErrorResponse(error, "Failed to submit booking.");
    res.status(formatted.statusCode).json({ success: false, message: formatted.message });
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

router.get("/bookings", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const customerId = req.user?.role === "CUSTOMER" ? req.user.sub : ((req.query.customer_id as string) || req.user?.sub);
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
        r.comment as review_comment,
        p.payment_id,
        p.payment_status,
        p.method as payment_method
      FROM booking b
      JOIN service_owner so ON b.owner_id = so.owner_id
      LEFT JOIN service s ON b.service_id = s.service_id
      LEFT JOIN assignment a ON b.booking_id = a.booking_id
      LEFT JOIN worker w ON a.worker_id = w.worker_id
      LEFT JOIN review r ON b.booking_id = r.booking_id
      LEFT JOIN payment p ON b.booking_id = p.booking_id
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

      let mainCategory = "Electrical";
      const sName = (row.service_name || row.custom_description || "").toLowerCase();
      if (sName.includes("pipe") || sName.includes("plumb") || sName.includes("tap") || sName.includes("drain") || sName.includes("leak")) {
        mainCategory = "Plumbing";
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
        price_amount: row.price ? Number(row.price) : 299,
        payment_id: row.payment_id || null,
        payment_status: row.payment_status || null,
        payment_method: row.payment_method || null,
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
    const formatted = formatDatabaseErrorResponse(error, "Failed to retrieve customer bookings.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to retrieve customer bookings." : formatted.message
    });
  }
});

async function handleProcessPayment(req: Request, res: Response, bookingIdParam?: string) {
  const customerId = req.user?.role === "CUSTOMER" ? req.user.sub : (req.body.customer_id || req.user?.sub);
  const bookingId = bookingIdParam || req.params.booking_id || req.body.booking_id;
  const { amount, method } = req.body;

  if (!bookingId || typeof bookingId !== "string") {
    return res.status(400).json({ success: false, message: "Booking ID is required." });
  }

  const numAmount = Number(amount);
  if (isNaN(numAmount) || numAmount <= 0) {
    return res.status(400).json({ success: false, message: "Payment amount must be a valid positive number." });
  }

  const paymentMethod = (method || "UPI").trim();
  const validMethods = ["UPI", "Credit Card", "Debit Card", "Net Banking", "Cash", "Escrow"];
  if (!validMethods.includes(paymentMethod)) {
    return res.status(400).json({
      success: false,
      message: `Invalid payment method '${paymentMethod}'. Allowed: ${validMethods.join(", ")}`
    });
  }

  const initialPaymentStatus = paymentMethod === "Escrow" ? "Held in Escrow" : "Completed";

  try {
    const txResult = await withTransactionRetry(async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN;");
        await client.query("SET LOCAL lock_timeout = '5s';");

        // Acquire advisory transaction lock for this booking's payment to guarantee strict serialization
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('PAYMENT_' || $1)::bigint);`, [bookingId]);

        const bookingRes = await client.query(
          `SELECT b.booking_id, b.customer_id, b.owner_id, b.service_id, b.status, s.price
           FROM booking b
           JOIN service s ON b.service_id = s.service_id
           WHERE b.booking_id = $1;`,
          [bookingId]
        );

        if (bookingRes.rows.length === 0) {
          await client.query("ROLLBACK;");
          return { status: 404, body: { success: false, message: "Booking not found." } };
        }

        const booking = bookingRes.rows[0];

        if (req.user?.role === "CUSTOMER" && booking.customer_id !== customerId) {
          await client.query("ROLLBACK;");
          return { status: 403, body: { success: false, message: "Unauthorized: Booking belongs to another customer." } };
        }

        if (booking.status === "Cancelled") {
          await client.query("ROLLBACK;");
          return {
            status: 400,
            body: {
              success: false,
              message: `Cannot process payment for a booking with status '${booking.status}'.`
            }
          };
        }

        const existingPayment = await client.query(
          `SELECT payment_id, booking_id, amount, method, payment_status, created_at
           FROM payment WHERE booking_id = $1;`,
          [bookingId]
        );

        if (existingPayment.rows.length > 0) {
          const p = existingPayment.rows[0];
          await client.query("ROLLBACK;");
          return {
            status: 409,
            body: {
              success: false,
              message: "Payment has already been processed for this booking.",
              data: {
                payment_id: p.payment_id,
                booking_id: p.booking_id,
                amount: Number(p.amount),
                payment_status: p.payment_status,
                method: p.method,
                created_at: p.created_at
              }
            }
          };
        }

        const expectedAmount = Number(booking.price);
        if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
          await client.query("ROLLBACK;");
          return {
            status: 400,
            body: {
              success: false,
              message: "Authoritative service tariff is missing or invalid for this booking."
            }
          };
        }

        if (Math.round(numAmount * 100) !== Math.round(expectedAmount * 100)) {
          await client.query("ROLLBACK;");
          return {
            status: 400,
            body: {
              success: false,
              message: `Submitted payment amount (₹${numAmount.toFixed(2)}) does not match the authoritative booking amount due (₹${expectedAmount.toFixed(2)}).`
            }
          };
        }

        const paymentId = `PMT-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;

        const insertRes = await client.query(
          `INSERT INTO payment (payment_id, booking_id, amount, method, payment_status, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())
           RETURNING payment_id, booking_id, amount, method, payment_status, created_at;`,
          [paymentId, bookingId, expectedAmount, paymentMethod, initialPaymentStatus]
        );

        await client.query("COMMIT;");

        const created = insertRes.rows[0];
        return {
          status: 201,
          body: {
            success: true,
            message: "Payment processed and confirmed successfully.",
            data: {
              payment_id: created.payment_id,
              booking_id: created.booking_id,
              amount: Number(created.amount),
              method: created.method,
              payment_status: created.payment_status,
              created_at: created.created_at
            }
          }
        };
      } catch (err) {
        await client.query("ROLLBACK;").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    });

    return res.status(txResult.status).json(txResult.body);
  } catch (err: any) {
    const formatted = formatDatabaseErrorResponse(err, "Payment transaction failed.");
    return res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
}

router.post("/bookings/:booking_id/cancel", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  const bookingId = Array.isArray(req.params.booking_id) ? req.params.booking_id[0] : req.params.booking_id;
  const requesterId = req.user?.sub;
  const requesterRole = req.user?.role;

  if (!bookingId) {
    return res.status(400).json({ success: false, message: "Booking ID is required." });
  }

  try {
    const outcome = await withTransactionRetry(async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED;");

        const bookingRes = await client.query(
          `SELECT booking_id, customer_id, status
           FROM booking
           WHERE booking_id = $1
           FOR UPDATE;`,
          [bookingId]
        );

        if (bookingRes.rows.length === 0) {
          await client.query("ROLLBACK;");
          return { status: 404, body: { success: false, message: "Booking not found." } };
        }

        const booking = bookingRes.rows[0];
        if (requesterRole === "CUSTOMER" && booking.customer_id !== requesterId) {
          await client.query("ROLLBACK;");
          return { status: 403, body: { success: false, message: "Unauthorized: Booking belongs to another customer." } };
        }

        if (booking.status === "Completed") {
          await client.query("ROLLBACK;");
          return { status: 409, body: { success: false, message: "Completed bookings cannot be cancelled." } };
        }

        if (booking.status === "Cancelled") {
          await client.query("ROLLBACK;");
          return { status: 409, body: { success: false, message: "This booking is already cancelled." } };
        }

        const assignRes = await client.query(
          `SELECT assignment_id, work_status FROM assignment WHERE booking_id = $1 FOR UPDATE;`,
          [bookingId]
        );
        if (assignRes.rows.length > 0 && assignRes.rows[0].work_status === "Completed") {
          await client.query("ROLLBACK;");
          return { status: 409, body: { success: false, message: "Booking work is already completed and cannot be cancelled." } };
        }

        const updatedRes = await client.query(
          `UPDATE booking
           SET status = 'Cancelled'
           WHERE booking_id = $1
           RETURNING booking_id, status;`,
          [bookingId]
        );

        await client.query("COMMIT;");
        return {
          status: 200,
          body: {
            success: true,
            message: "Booking cancelled successfully.",
            data: updatedRes.rows[0]
          }
        };
      } catch (err) {
        await client.query("ROLLBACK;").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    });

    return res.status(outcome.status).json(outcome.body);
  } catch (err: any) {
    const formatted = formatDatabaseErrorResponse(err, "Failed to cancel booking.");
    return res.status(formatted.statusCode).json({ success: false, message: formatted.message });
  }
});

router.post("/bookings/:booking_id/payment", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  return handleProcessPayment(req, res, Array.isArray(req.params.booking_id) ? req.params.booking_id[0] : req.params.booking_id);
});

router.post("/payments", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  return handleProcessPayment(req, res, req.body?.booking_id);
});

router.get("/bookings/:booking_id/payment", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const customerId = req.user?.role === "CUSTOMER" ? req.user.sub : (req.query.customer_id as string || req.user?.sub);
    const bookingId = req.params.booking_id;

    const client = await pool.connect();
    let row: any = null;
    try {
      const resDb = await client.query(
        `SELECT p.payment_id, p.booking_id, p.amount, p.method, p.payment_status, p.created_at, b.customer_id
         FROM payment p
         JOIN booking b ON p.booking_id = b.booking_id
         WHERE p.booking_id = $1;`,
        [bookingId]
      );

      if (resDb.rows.length === 0) {
        return res.status(404).json({ success: false, message: "No payment record found for this booking." });
      }
      row = resDb.rows[0];
    } finally {
      client.release();
    }
    if (req.user?.role === "CUSTOMER" && row.customer_id !== customerId) {
      return res.status(403).json({ success: false, message: "Unauthorized: Booking belongs to another customer." });
    }

    res.json({
      success: true,
      data: {
        payment_id: row.payment_id,
        booking_id: row.booking_id,
        amount: Number(row.amount),
        method: row.method,
        payment_status: row.payment_status,
        created_at: row.created_at
      }
    });
  } catch (err: any) {
    console.error("Error retrieving payment:", err);
    const formatted = formatDatabaseErrorResponse(err, "Failed to retrieve payment.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to retrieve payment." : formatted.message
    });
  }
});

router.post("/reviews", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const customerId = req.user?.role === "CUSTOMER" ? req.user.sub : (req.body.customer_id || req.user?.sub);
    const { booking_id, rating, comment } = req.body;

    if (!customerId || !booking_id || rating === undefined) {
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

    const bookingRes = await pool.query(
      `SELECT booking_id, customer_id, owner_id, status FROM booking WHERE booking_id = $1;`,
      [booking_id]
    );

    if (bookingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Booking record not found." });
    }

    const b = bookingRes.rows[0];
    if (b.customer_id !== customerId) {
      return res.status(403).json({ success: false, message: "You are not authorized to review this booking." });
    }

    if (b.status !== "Completed") {
      return res.status(400).json({
        success: false,
        message: `Reviews can only be submitted after the service is Completed. Current status: ${b.status}`
      });
    }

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

    const reviewId = `REV-${randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;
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
    const formatted = formatDatabaseErrorResponse(error, "Failed to submit review.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to submit review." : formatted.message
    });
  }
});

router.get("/reviews", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), async (req: Request, res: Response) => {
  try {
    const customerId = req.user?.role === "CUSTOMER" ? req.user.sub : ((req.query.customer_id as string) || req.user?.sub);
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
    console.error("Error retrieving customer reviews:", error);
    const formatted = formatDatabaseErrorResponse(error, "Failed to retrieve reviews.");
    res.status(formatted.statusCode).json({
      success: false,
      message: formatted.statusCode >= 500 ? "Failed to retrieve reviews." : formatted.message
    });
  }
});

export default router;
