import {
  APPROVED_TEST_TARGET,
  createIsolatedTestPool,
  ensureIsolatedTestDatabase,
  provisionIsolatedSchemaIfNeeded,
  assertEngineIsolation,
  getLocalTestCredentials
} from "./config/test_db";
import { pool as productionPool } from "./config/prisma";
import customerRouter from "./routes/customer.routes";
import { generateToken } from "./utils/jwt";
import express from "express";
import http from "http";
import { Pool, Client } from "pg";

const PASS = "\x1b[32m[PASS]\x1b[0m";
const FAIL = "\x1b[31m[FAIL]\x1b[0m";
const WARN = "\x1b[33m[DEFECT DETECTED]\x1b[0m";

let totalTests = 0;
let passedTests = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`${PASS} ${testName}`);
  } else {
    console.error(`${FAIL} ${testName}${detail ? ` -> ${detail}` : ""}`);
  }
}

async function runRealIntegrationSuite() {
  console.log("===============================================================");
  console.log("E2 REAL POSTGRESQL INTEGRATION & CONCURRENCY TEST SUITE");
  console.log("Scope: Vaishnavi — E2 Database & Transaction Management");
  console.log("Engine: Real Local PostgreSQL 18 (127.0.0.1:5432)");
  console.log("Target Database: swms_e2_test");
  console.log("Production Neon Isolation: STRICTLY ENFORCED & VERIFIED");
  console.log("===============================================================\n");

  const { password } = getLocalTestCredentials();
  if (!password) {
    console.log("---------------------------------------------------------------");
    console.log("CREDENTIAL NOTICE:");
    console.log("Local PostgreSQL password not detected in environment or backend/.env.test.");
    console.log("To run real database integration tests against local PostgreSQL 18:");
    console.log("1. Create backend/.env.test (strictly git-ignored via .env.*):");
    console.log("   TEST_DB_PASSWORD=<your_local_postgres_password>");
    console.log("2. Or set PGPASSWORD in your local terminal environment.");
    console.log("---------------------------------------------------------------\n");
    return;
  }

  console.log("--- PHASE 0: Preflight Isolation Verification & Provisioning ---");
  const dbStatus = await ensureIsolatedTestDatabase();
  console.log(`[ISOLATION] Database 'swms_e2_test' status: exists=${dbStatus.exists}, tableCount=${dbStatus.tableCount}`);

  const testPool = createIsolatedTestPool();

  const engineCheck = await assertEngineIsolation(testPool, APPROVED_TEST_TARGET.database);
  console.log(`[ISOLATION VERIFIED] Connected to Engine IP: ${engineCheck.ip}, Database: ${engineCheck.db}`);
  assert(engineCheck.ip === "127.0.0.1" || engineCheck.ip === "::1", "Isolation 0.1: Connected strictly to local loopback interface");
  assert(engineCheck.db === "swms_e2_test", "Isolation 0.2: Connected strictly to isolated database swms_e2_test");

  await provisionIsolatedSchemaIfNeeded(testPool);

  const cleaner = await testPool.connect();
  try {
    await cleaner.query("DELETE FROM review;");
    await cleaner.query("DELETE FROM payment;");
    await cleaner.query("DELETE FROM worker_live_tracking;");
    await cleaner.query("DELETE FROM assignment;");
    await cleaner.query("DELETE FROM booking;");
    await cleaner.query("DELETE FROM worker_schedule;");
    await cleaner.query("DELETE FROM worker_skill;");
    await cleaner.query("DELETE FROM worker_document;");
    await cleaner.query("DELETE FROM worker_registration_request;");
    await cleaner.query("DELETE FROM worker;");
    await cleaner.query("DELETE FROM service;");
    await cleaner.query("DELETE FROM service_owner;");
    await cleaner.query("DELETE FROM customer;");
    await cleaner.query("DELETE FROM admin;");
    await cleaner.query("DELETE FROM auth_credential;");

    await cleaner.query(`
      INSERT INTO admin (admin_id, name, email, password_hash)
      VALUES ('ADM-TEST-1', 'Test Admin', 'admin@test.local', '$2b$10$abcdefghijklmnopqrstuu');

      INSERT INTO service_owner (owner_id, admin_id, business_name, email, phone, operating_area, is_verified)
      VALUES 
        ('OWN-REAL-1', 'ADM-TEST-1', 'Apex Electricals Local', 'owner@test.local', '9876543210', 'Pune City', TRUE),
        ('OWN-REAL-2', 'ADM-TEST-1', 'Zenith Electricals Local', 'zenith@test.local', '9876543211', 'Pune City', TRUE);

      INSERT INTO service (service_id, owner_id, service_category, service_name, price, duration_min, description)
      VALUES 
        ('SRV-REAL-1', 'OWN-REAL-1', 'Electrician', 'Switchboard Repair', 299.00, 45, 'Standard repair service'),
        ('SRV-REAL-2', 'OWN-REAL-2', 'Electrician', 'Wiring Inspection', 349.00, 60, 'Complete home wiring check');

      INSERT INTO customer (customer_id, name, email, phone, address)
      VALUES 
        ('CUST-REAL-1', 'Rahul Sharma', 'rahul@test.local', '9123456780', 'Model Colony, Pune'),
        ('CUST-REAL-2', 'Priya Deshmukh', 'priya@test.local', '9123456781', 'Kothrud, Pune');
    `);
  } finally {
    cleaner.release();
  }

  console.log("\n--- TEST A: Real PostgreSQL Transaction Commit on Success ---");

  const clientA1 = await testPool.connect();
  const clientA2 = await testPool.connect();

  try {
    await clientA1.query("BEGIN;");
    await clientA1.query(`
      INSERT INTO booking (booking_id, customer_id, owner_id, service_id, slot_start, slot_end, status, created_at)
      VALUES ('BKG-REAL-001', 'CUST-REAL-1', 'OWN-REAL-1', 'SRV-REAL-1', '2026-12-01 09:00:00', '2026-12-01 11:00:00', 'Pending', NOW());
    `);
    await clientA1.query("COMMIT;");

    const verifyA = await clientA2.query("SELECT booking_id, status FROM booking WHERE booking_id = 'BKG-REAL-001';");
    assert(verifyA.rows.length === 1, "Test A.1: Real PostgreSQL transaction committed booking to disk");
    assert(verifyA.rows[0].status === "Pending", "Test A.2: Booking status is correctly persisted as 'Pending'");
  } finally {
    clientA1.release();
    clientA2.release();
  }

  console.log("\n--- TEST B: Real PostgreSQL Rollback on Intentional Failure ---");

  const clientB1 = await testPool.connect();
  const clientB2 = await testPool.connect();

  try {
    await clientB1.query("BEGIN;");
    await clientB1.query(`
      INSERT INTO booking (booking_id, customer_id, owner_id, service_id, slot_start, slot_end, status, created_at)
      VALUES ('BKG-REAL-002', 'CUST-REAL-1', 'OWN-REAL-1', 'SRV-REAL-1', '2026-12-01 13:00:00', '2026-12-01 15:00:00', 'Pending', NOW());
    `);

    await clientB1.query("ROLLBACK;");

    const verifyB = await clientB2.query("SELECT booking_id FROM booking WHERE booking_id = 'BKG-REAL-002';");
    assert(verifyB.rows.length === 0, "Test B.1: Rolled-back record is completely absent on disk (zero partial persistence)");
  } finally {
    clientB1.release();
    clientB2.release();
  }

  console.log("\n--- TEST C: Atomic Multi-Operation Failure Rollback ---");

  const clientC1 = await testPool.connect();
  const clientC2 = await testPool.connect();

  try {
    let errorCaught = false;
    await clientC1.query("BEGIN;");

    await clientC1.query(`
      INSERT INTO booking (booking_id, customer_id, owner_id, service_id, slot_start, slot_end, status, created_at)
      VALUES ('BKG-REAL-003', 'CUST-REAL-1', 'OWN-REAL-1', 'SRV-REAL-1', '2026-12-01 16:00:00', '2026-12-01 18:00:00', 'Pending', NOW());
    `);

    try {
      await clientC1.query(`
        INSERT INTO booking (booking_id, customer_id, owner_id, service_id, slot_start, slot_end, status, created_at)
        VALUES ('BKG-INVALID-INTERVAL', 'CUST-REAL-1', 'OWN-REAL-1', 'SRV-REAL-1', '2026-12-01 18:00:00', '2026-12-01 16:00:00', 'Pending', NOW());
      `);
    } catch (err: any) {
      errorCaught = true;
      await clientC1.query("ROLLBACK;");
    }

    assert(errorCaught === true, "Test C.1: Invalid interval triggered PostgreSQL constraint rejection");

    const verifyC = await clientC2.query("SELECT booking_id FROM booking WHERE booking_id = 'BKG-REAL-003';");
    assert(verifyC.rows.length === 0, "Test C.2: Step 1 booking rolled back atomically with Step 2 failure");
  } finally {
    clientC1.release();
    clientC2.release();
  }

  console.log("\n--- TEST D: Real Foreign Key Constraint Enforcement ---");

  const clientD = await testPool.connect();
  try {
    let fkErrorCode = "";
    try {
      await clientD.query(`
        INSERT INTO booking (booking_id, customer_id, owner_id, service_id, slot_start, slot_end, status, created_at)
        VALUES ('BKG-FK-FAIL', 'CUST-NONEXISTENT', 'OWN-REAL-1', 'SRV-REAL-1', '2026-12-02 09:00:00', '2026-12-02 11:00:00', 'Pending', NOW());
      `);
    } catch (err: any) {
      fkErrorCode = err.code;
    }

    assert(fkErrorCode === "23503", "Test D.1: PostgreSQL rejected invalid FK with native code 23503 (foreign_key_violation)");
  } finally {
    clientD.release();
  }

  console.log("\n--- TEST E: Real Unique Constraint Enforcement ---");

  const clientE = await testPool.connect();
  try {
    await clientE.query(`
      INSERT INTO worker (worker_id, owner_id, name, phone, worker_type, is_verified, is_active)
      VALUES ('WRK-REAL-1', 'OWN-REAL-1', 'Vijay Kale', '9898989898', 'Electrician', TRUE, TRUE)
      ON CONFLICT (worker_id) DO NOTHING;
    `);

    await clientE.query(`
      INSERT INTO assignment (assignment_id, booking_id, worker_id, work_status)
      VALUES ('ASG-REAL-1', 'BKG-REAL-001', 'WRK-REAL-1', 'Scheduled');
    `);

    let uniqueErrorCode = "";
    try {
      await clientE.query(`
        INSERT INTO assignment (assignment_id, booking_id, worker_id, work_status)
        VALUES ('ASG-REAL-DUPLICATE', 'BKG-REAL-001', 'WRK-REAL-1', 'Scheduled');
      `);
    } catch (err: any) {
      uniqueErrorCode = err.code;
    }

    assert(uniqueErrorCode === "23505", "Test E.1: PostgreSQL rejected duplicate booking assignment with native code 23505 (unique_violation)");
  } finally {
    clientE.release();
  }

  console.log("\n--- TEST F: Real Concurrency & Multi-Customer Isolation Tests ---");

  const app = express();
  app.use(express.json());

  const originalConnect = productionPool.connect;
  productionPool.connect = testPool.connect.bind(testPool);

  app.use("/api/customer", customerRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as any).port;
  const bookingUrl = `http://127.0.0.1:${port}/api/customer/bookings`;

  const tokenCustomer1 = `Bearer ${generateToken({ sub: "CUST-REAL-1", role: "CUSTOMER" })}`;
  const tokenCustomer2 = `Bearer ${generateToken({ sub: "CUST-REAL-2", role: "CUSTOMER" })}`;

  try {
    console.log("Scenario F.1: Customer 1 and Customer 2 simultaneously booking overlapping slots on OWN-REAL-1...");
    const reqF1_1 = fetch(bookingUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: tokenCustomer1 },
      body: JSON.stringify({
        owner_id: "OWN-REAL-1",
        service_id: "SRV-REAL-1",
        date: "2026-12-05",
        slot: "10:00 AM – 12:00 PM"
      })
    });

    const reqF1_2 = fetch(bookingUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: tokenCustomer2 },
      body: JSON.stringify({
        owner_id: "OWN-REAL-1",
        service_id: "SRV-REAL-1",
        date: "2026-12-05",
        slot: "11:00 AM – 01:00 PM"
      })
    });

    const [resF1_1, resF1_2] = await Promise.all([reqF1_1, reqF1_2]);
    const bodyF1_1 = await resF1_1.json();
    const bodyF1_2 = await resF1_2.json();

    const statusesF1 = [resF1_1.status, resF1_2.status].sort();
    assert(statusesF1[0] === 201 && statusesF1[1] === 409,
      "Test F.1.1: Exactly one booking succeeded (201) and overlapping booking was rejected with 409 Conflict");

    const rejectedBodyF1 = resF1_1.status === 409 ? bodyF1_1 : bodyF1_2;
    assert(rejectedBodyF1.message.includes("already booked for this time slot"),
      "Test F.1.2: Clear 409 conflict explanation returned to the competing customer");

    const checkDbF1 = await testPool.query(`
      SELECT booking_id, customer_id, owner_id, slot_start, slot_end, status 
      FROM booking 
      WHERE owner_id = 'OWN-REAL-1' AND slot_start >= '2026-12-05' AND slot_end <= '2026-12-05 23:59:59';
    `);
    assert(checkDbF1.rows.length === 1, "Test F.1.3: Real PostgreSQL disk state has strictly 1 booking (zero double-booking)");

    console.log("\nScenario F.2: Customer 1 and Customer 2 booking adjacent half-open slots [09:00-11:00) and [11:00-13:00)...");
    const reqF2_1 = fetch(bookingUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: tokenCustomer1 },
      body: JSON.stringify({
        owner_id: "OWN-REAL-1",
        service_id: "SRV-REAL-1",
        date: "2026-12-06",
        slot: "09:00 AM – 11:00 AM"
      })
    });

    const reqF2_2 = fetch(bookingUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: tokenCustomer2 },
      body: JSON.stringify({
        owner_id: "OWN-REAL-1",
        service_id: "SRV-REAL-1",
        date: "2026-12-06",
        slot: "11:00 AM – 01:00 PM"
      })
    });

    const [resF2_1, resF2_2] = await Promise.all([reqF2_1, reqF2_2]);
    assert(resF2_1.status === 201 && resF2_2.status === 201,
      "Test F.2.1: Both adjacent non-overlapping bookings accepted (HTTP 201 Created)");

    const checkDbF2 = await testPool.query(`
      SELECT booking_id FROM booking 
      WHERE owner_id = 'OWN-REAL-1' AND slot_start >= '2026-12-06' AND slot_end <= '2026-12-06 23:59:59';
    `);
    assert(checkDbF2.rows.length === 2, "Test F.2.2: Both adjacent bookings persisted to disk");

    console.log("\nScenario F.3: Simultaneous bookings on DIFFERENT service owners (OWN-REAL-1 vs OWN-REAL-2)...");
    const reqF3_1 = fetch(bookingUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: tokenCustomer1 },
      body: JSON.stringify({
        owner_id: "OWN-REAL-1",
        service_id: "SRV-REAL-1",
        date: "2026-12-07",
        slot: "10:00 AM – 12:00 PM"
      })
    });

    const reqF3_2 = fetch(bookingUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: tokenCustomer2 },
      body: JSON.stringify({
        owner_id: "OWN-REAL-2",
        service_id: "SRV-REAL-2",
        date: "2026-12-07",
        slot: "10:00 AM – 12:00 PM"
      })
    });

    const [resF3_1, resF3_2] = await Promise.all([reqF3_1, reqF3_2]);
    assert(resF3_1.status === 201 && resF3_2.status === 201,
      "Test F.3.1: Different service owners process bookings concurrently with zero blocking");

    console.log("\nScenario F.4: Single Customer simultaneously booking two different owners for overlapping slots...");
    const reqF4_1 = fetch(bookingUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: tokenCustomer1 },
      body: JSON.stringify({
        owner_id: "OWN-REAL-1",
        service_id: "SRV-REAL-1",
        date: "2026-12-08",
        slot: "02:00 PM – 04:00 PM"
      })
    });

    const reqF4_2 = fetch(bookingUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: tokenCustomer1 },
      body: JSON.stringify({
        owner_id: "OWN-REAL-2",
        service_id: "SRV-REAL-2",
        date: "2026-12-08",
        slot: "03:00 PM – 05:00 PM"
      })
    });

    const [resF4_1, resF4_2] = await Promise.all([reqF4_1, reqF4_2]);
    const statusesF4 = [resF4_1.status, resF4_2.status].sort();
    assert(statusesF4[0] === 201 && statusesF4[1] === 400,
      "Test F.4.1: Customer self-overlap across different providers rejected with HTTP 400 Bad Request");

    console.log("\nScenario F.5: Re-using a previously cancelled slot...");
    await testPool.query(`
      INSERT INTO booking (booking_id, customer_id, owner_id, service_id, slot_start, slot_end, status, created_at)
      VALUES ('BKG-CANCELLED-01', 'CUST-REAL-1', 'OWN-REAL-1', 'SRV-REAL-1', '2026-12-09 10:00:00', '2026-12-09 12:00:00', 'Cancelled', NOW());
    `);

    const resF5 = await fetch(bookingUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: tokenCustomer2 },
      body: JSON.stringify({
        owner_id: "OWN-REAL-1",
        service_id: "SRV-REAL-1",
        date: "2026-12-09",
        slot: "10:00 AM – 12:00 PM"
      })
    });
    assert(resF5.status === 201, "Test F.5.1: Cancelled slot is immediately reusable by another customer");

  } finally {
    productionPool.connect = originalConnect;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await testPool.end();
  }

  console.log("\n===============================================================");
  console.log(`REAL POSTGRESQL INTEGRATION TESTS RUN: ${totalTests}`);
  console.log(`PASSED: ${passedTests}`);
  console.log(`FAILED: ${totalTests - passedTests}`);
  console.log("===============================================================");

  if (totalTests !== passedTests) {
    process.exit(1);
  } else {
    process.exitCode = 0;
  }
}

runRealIntegrationSuite().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
