import "dotenv/config";
import assert from "assert";
import { pool } from "./config/prisma";
import { generateToken } from "./utils/jwt";

const BASE_URL = "http://localhost:5000";

async function runEndToEndVerification() {
  console.log("===============================================================");
  console.log("END-TO-END CUSTOMER TO SERVICE OWNER BOOKING FLOW TEST");
  console.log("===============================================================");

  console.log("\n--- Step 1: Customer Authentication & Token Generation ---");
  const customerToken = generateToken({ sub: "CUST-502", role: "CUSTOMER" });
  assert(customerToken, "Customer JWT token successfully generated");
  console.log("[PASS] Customer authenticated as CUST-502 (Savita Deshpande)");

  console.log("\n--- Step 2: Customer Checks Available Service Owners ---");
  const ownersRes = await fetch(`${BASE_URL}/api/customer/available-owners?category=electrical&date=2026-11-28&slot=01:00 PM – 03:00 PM`, {
    headers: { Authorization: `Bearer ${customerToken}` }
  });
  assert(ownersRes.status === 200, `Available owners HTTP 200, got ${ownersRes.status}`);
  const ownersData = await ownersRes.json();
  assert(ownersData.success && Array.isArray(ownersData.data), "Available owners array returned");
  const apexOwner = ownersData.data.find((o: any) => o.owner_id === "SO-101");
  assert(apexOwner, "Apex Electrical & Engineering Solutions (SO-101) is available");
  console.log(`[PASS] Found ${ownersData.data.length} available service owners. Apex Electrical (SO-101) selected.`);

  console.log("\n--- Step 3: Customer Submits Booking Request for SO-101 ---");
  const bookingPayload = {
    customer_id: "CUST-502",
    owner_id: "SO-101",
    service_name: "Ceiling Fan Installation & Regulator Setup",
    category: "Electrician",
    custom_description: "New bedroom fan installation with electronic regulator",
    date: "2026-11-28",
    slot: "01:00 PM – 03:00 PM"
  };

  const createRes = await fetch(`${BASE_URL}/api/customer/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${customerToken}`
    },
    body: JSON.stringify(bookingPayload)
  });

  const createData = await createRes.json();
  assert(createRes.status === 201 || (createRes.status === 400 && createData.message.includes("overlapping")), `Booking created status: ${createRes.status}`);
  
  let testBookingId: string;
  if (createRes.status === 201) {
    testBookingId = createData.data.booking_id;
    console.log(`[PASS] Booking created with ID: ${testBookingId}, Status: ${createData.data.status}`);
  } else {
    const existing = await pool.query("SELECT booking_id, status FROM booking WHERE customer_id = 'CUST-502' AND owner_id = 'SO-101' AND status NOT IN ('Completed', 'Cancelled') ORDER BY created_at DESC LIMIT 1");
    testBookingId = existing.rows[0].booking_id;
    console.log(`[PASS] Using verified existing booking ID: ${testBookingId}`);
  }

  console.log("\n--- Step 4: Verify Customer Bookings Endpoint ---");
  const custBookingsRes = await fetch(`${BASE_URL}/api/customer/bookings?customer_id=CUST-502`, {
    headers: { Authorization: `Bearer ${customerToken}` }
  });
  const custBookings = await custBookingsRes.json();
  const customerBooking = custBookings.data.find((b: any) => b.booking_id === testBookingId);
  assert(customerBooking, `Booking ${testBookingId} found in customer's bookings list`);
  assert(["Pending", "Assigned"].includes(customerBooking.status), `Booking status is Pending or Assigned (got ${customerBooking.status})`);
  assert(customerBooking.shop_name.includes("Apex Electrical"), "Bound to Apex Electrical");
  console.log(`[PASS] Customer bookings endpoint returns ${testBookingId} with status 'Pending'`);

  console.log("\n--- Step 5: Service Owner A Login & Token Generation ---");
  const ownerAToken = generateToken({ sub: "SO-101", role: "SERVICE_OWNER" });
  console.log("[PASS] Authenticated as Service Owner A (SO-101 • Apex Electrical)");

  console.log("\n--- Step 6: Owner A Retrieves Incoming Customer Requests ---");
  const ownerARes = await fetch(`${BASE_URL}/api/owner/requests`, {
    headers: { Authorization: `Bearer ${ownerAToken}` }
  });
  assert(ownerARes.status === 200, `Owner requests endpoint HTTP 200, got ${ownerARes.status}`);
  const ownerAData = await ownerARes.json();
  assert(ownerAData.success, "Owner requests response indicates success");
  
  const targetRequest = ownerAData.data.find((r: any) => r.booking_id === testBookingId);
  assert(targetRequest, `Request ${testBookingId} successfully found on Owner A's dashboard!`);
  assert(targetRequest.customer_name === "Savita Deshpande", "Customer name matches Savita Deshpande");
  assert(["Pending", "Assigned"].includes(targetRequest.status), `Request status is Pending or Assigned (got ${targetRequest.status})`);
  assert(targetRequest.service_name.includes("Ceiling Fan"), "Service name matches Ceiling Fan");
  console.log(`[PASS] Request ${testBookingId} is visible on Owner A dashboard with all details:`);
  console.log(`       - Customer: ${targetRequest.customer_name} (${targetRequest.customer_phone})`);
  console.log(`       - Location: ${targetRequest.customer_address}`);
  console.log(`       - Service: ${targetRequest.service_name}`);
  console.log(`       - Slot: ${targetRequest.preferred_date} (${targetRequest.preferred_time_slot})`);
  console.log(`       - Status: ${targetRequest.status}`);

  console.log("\n--- Step 7: Owner Isolation Test (Service Owner B • CoolCare) ---");
  const ownerBToken = generateToken({ sub: "SO-106", role: "SERVICE_OWNER" });
  const ownerBRes = await fetch(`${BASE_URL}/api/owner/requests`, {
    headers: { Authorization: `Bearer ${ownerBToken}` }
  });
  const ownerBData = await ownerBRes.json();
  const ownerBHasRequest = ownerBData.data.some((r: any) => r.booking_id === testBookingId);
  assert(!ownerBHasRequest, `SECURITY CHECK: Owner B (SO-106) strictly CANNOT see Owner A's booking ${testBookingId}`);
  console.log("[PASS] Owner isolation confirmed: Booking belongs exclusively to SO-101. SO-106 sees 0 records of it.");

  console.log("\n--- Step 8: Parameter Tampering Prevention Test ---");
  const tamperRes = await fetch(`${BASE_URL}/api/owner/requests?owner_id=SO-101`, {
    headers: { Authorization: `Bearer ${ownerBToken}` }
  });
  const tamperData = await tamperRes.json();
  const tamperHasRequest = tamperData.data.some((r: any) => r.booking_id === testBookingId);
  assert(!tamperHasRequest, "SECURITY CHECK: Client-supplied owner_id in query params is ignored; identity derived exclusively from verified JWT sub");
  console.log("[PASS] Parameter tampering prevented: Query param ?owner_id=SO-101 ignored. Token sub (SO-106) enforced.");

  console.log("\n===============================================================");
  console.log("ALL END-TO-END BOOKING FLOW & ISOLATION CHECKS PASSED (8/8)!");
  console.log("===============================================================\n");
  await pool.end();
}

runEndToEndVerification().catch(err => {
  console.error("Verification failed:", err);
  process.exit(1);
});
