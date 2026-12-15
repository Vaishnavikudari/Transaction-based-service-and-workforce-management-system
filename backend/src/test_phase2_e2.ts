import { prisma, pool } from "./config/prisma";
import customerRouter from "./routes/customer.routes";
import ownerRouter from "./routes/owner.routes";
import workerRouter from "./routes/worker.routes";
import adminRouter from "./routes/admin.routes";
import { generateToken } from "./utils/jwt";
import { mapDatabaseError, withTransactionRetry } from "./utils/db_errors";
import express from "express";
import http from "http";

const PASS = "\x1b[32m[PASS]\x1b[0m";
const FAIL = "\x1b[31m[FAIL]\x1b[0m";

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

function createMockPgClient(queryHandler: (sql: string, params?: any[]) => any) {
  let inTransaction = false;
  let beginCalled = false;
  let commitCalled = false;
  let rollbackCalled = false;
  let released = false;
  const logs: Array<{ sql: string; params?: any[] }> = [];

  return {
    query: async (sql: string, params?: any[]) => {
      logs.push(params !== undefined ? { sql, params } : { sql });
      const trimmed = sql.trim().toUpperCase();
      if (trimmed.startsWith("BEGIN")) {
        inTransaction = true;
        beginCalled = true;
        return { rows: [] };
      }
      if (trimmed.startsWith("COMMIT")) {
        inTransaction = false;
        commitCalled = true;
        return { rows: [] };
      }
      if (trimmed.startsWith("ROLLBACK")) {
        inTransaction = false;
        rollbackCalled = true;
        return { rows: [] };
      }
      return queryHandler(sql, params);
    },
    release: () => {
      released = true;
    },
    wasBeginCalled: () => beginCalled,
    wasCommitCalled: () => commitCalled,
    wasRollbackCalled: () => rollbackCalled,
    wasReleased: () => released,
    getLogs: () => logs
  };
}

async function runPhase2Suite() {
  console.log("===============================================================");
  console.log("PHASE 2 AUTOMATED VERIFICATION SUITE (E2 + SHARED E1)");
  console.log("Scope: Vaishnavi — E2 Database & Transaction Management");
  console.log("Classification: Mocked & Unit Verification Suite");
  console.log("Database writes to Neon: STRICTLY ZERO (Safety Preserved)");
  console.log("===============================================================\n");

  const app = express();
  app.use(express.json());
  app.use("/api/customer", customerRouter);
  app.use("/api/owner", ownerRouter);
  app.use("/api/worker", workerRouter);
  app.use("/api/admin", adminRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const customerToken = `Bearer ${generateToken({ sub: "CUST-001", role: "CUSTOMER" })}`;
  const otherCustomerToken = `Bearer ${generateToken({ sub: "CUST-999", role: "CUSTOMER" })}`;
  const ownerToken = `Bearer ${generateToken({ sub: "OWN-001", role: "SERVICE_OWNER" })}`;
  const workerToken = `Bearer ${generateToken({ sub: "WRK-001", role: "WORKER" })}`;
  const adminToken = `Bearer ${generateToken({ sub: "ADM-001", role: "ADMIN" })}`;

  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  const originalBookingFindUnique = prisma.booking.findUnique;
  const originalWorkerFindUnique = prisma.worker.findUnique;
  const originalAssignmentFindUnique = prisma.assignment.findUnique;
  const originalPrismaTransaction = prisma.$transaction;
  const originalRegFindUnique = prisma.worker_registration_request.findUnique;
  const originalScheduleUpdateMany = prisma.worker_schedule.updateMany;
  pool.query = (async (sql: string, params?: any[]) => {
    const c = await pool.connect();
    try {
      return await c.query(sql, params);
    } finally {
      c.release();
    }
  }) as any;

  try {
    console.log("--- 1. Task 21: Payment Transaction Correctness & Idempotency ---");

    let clientPay1: any = null;
    pool.connect = (async () => {
      clientPay1 = createMockPgClient((sql, params) => {
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
        if (sql.includes("SET LOCAL lock_timeout")) return { rows: [] };
        if (sql.includes("FROM booking b")) {
          return {
            rows: [{
              booking_id: "BK-001",
              customer_id: "CUST-001",
              owner_id: "OWN-001",
              service_id: "SRV-001",
              status: "Pending",
              price: "299.00"
            }]
          };
        }
        if (sql.includes("FROM payment WHERE booking_id = $1")) {
          return { rows: [] };
        }
        if (sql.includes("INSERT INTO payment")) {
          return {
            rows: [{
              payment_id: "PMT-001",
              booking_id: "BK-001",
              amount: 299.00,
              method: "UPI",
              payment_status: "Completed",
              created_at: new Date()
            }]
          };
        }
        return { rows: [] };
      });
      return clientPay1;
    }) as any;

    const resPay1 = await fetch(`${baseUrl}/api/customer/bookings/BK-001/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({ amount: 299.00, method: "UPI" })
    });
    const bodyPay1 = await resPay1.json();

    assert(resPay1.status === 201, "Test 1.1: Valid payment returns HTTP 201 Created");
    assert(bodyPay1.success === true, "Test 1.2: Response indicates success");
    assert(bodyPay1.data.amount === 299, "Test 1.3: Correct payment amount confirmed");
    assert(clientPay1?.wasBeginCalled() === true, "Test 1.4: Payment executed within atomic transaction (BEGIN)");
    assert(clientPay1?.wasCommitCalled() === true, "Test 1.5: Payment committed (COMMIT)");
    assert(clientPay1?.wasReleased() === true, "Test 1.6: Client released cleanly back to pool");

    const resPay2 = await fetch(`${baseUrl}/api/customer/bookings/BK-001/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({ amount: -50, method: "UPI" })
    });
    assert(resPay2.status === 400, "Test 1.7: Negative payment amount rejected with HTTP 400");

    const resPay3 = await fetch(`${baseUrl}/api/customer/bookings/BK-001/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({ amount: 0, method: "UPI" })
    });
    assert(resPay3.status === 400, "Test 1.8: Zero payment amount rejected with HTTP 400");

    pool.connect = (async () => {
      return createMockPgClient((sql) => {
        if (sql.includes("FROM booking b")) return { rows: [] };
        return { rows: [] };
      });
    }) as any;

    const resPay4 = await fetch(`${baseUrl}/api/customer/bookings/BK-NONEXISTENT/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({ amount: 299.00, method: "UPI" })
    });
    assert(resPay4.status === 404, "Test 1.9: Payment for non-existent booking returns HTTP 404");

    pool.connect = (async () => {
      return createMockPgClient((sql) => {
        if (sql.includes("FROM booking b")) {
          return { rows: [{ booking_id: "BK-001", customer_id: "CUST-OTHER", status: "Pending", price: "299.00" }] };
        }
        return { rows: [] };
      });
    }) as any;

    const resPay5 = await fetch(`${baseUrl}/api/customer/bookings/BK-001/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: otherCustomerToken },
      body: JSON.stringify({ amount: 299.00, method: "UPI" })
    });
    assert(resPay5.status === 403, "Test 1.10: Customer cannot pay for another customer's booking (HTTP 403)");

    pool.connect = (async () => {
      return createMockPgClient((sql) => {
        if (sql.includes("FROM booking b")) {
          return { rows: [{ booking_id: "BK-001", customer_id: "CUST-001", status: "Cancelled", price: "299.00" }] };
        }
        return { rows: [] };
      });
    }) as any;

    const resPay6 = await fetch(`${baseUrl}/api/customer/bookings/BK-001/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({ amount: 299.00, method: "UPI" })
    });
    assert(resPay6.status === 400, "Test 1.11: Payment for cancelled booking rejected with HTTP 400");

    let clientPayDup: any = null;
    pool.connect = (async () => {
      clientPayDup = createMockPgClient((sql) => {
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
        if (sql.includes("FROM booking b")) {
          return { rows: [{ booking_id: "BK-001", customer_id: "CUST-001", status: "Completed", price: "299.00" }] };
        }
        if (sql.includes("FROM payment WHERE booking_id = $1")) {
          return {
            rows: [{
              payment_id: "PMT-EXISTING",
              booking_id: "BK-001",
              amount: 299.00,
              payment_status: "Completed",
              method: "UPI",
              created_at: new Date()
            }]
          };
        }
        return { rows: [] };
      });
      return clientPayDup;
    }) as any;

    const resPay7 = await fetch(`${baseUrl}/api/customer/bookings/BK-001/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({ amount: 299.00, method: "UPI" })
    });
    const bodyPay7 = await resPay7.json();

    assert(resPay7.status === 409, "Test 1.12: Duplicate payment on same booking returns HTTP 409 Conflict");
    assert(bodyPay7.message.includes("already been processed"), "Test 1.13: Clear duplicate explanation returned");
    assert(clientPayDup?.wasRollbackCalled() === true, "Test 1.14: Transaction rolled back upon duplicate detection");

    let clientPayMismatch: any = null;
    pool.connect = (async () => {
      clientPayMismatch = createMockPgClient((sql) => {
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
        if (sql.includes("FROM booking b")) {
          return { rows: [{ booking_id: "BK-001", customer_id: "CUST-001", status: "Pending", price: "299.00" }] };
        }
        if (sql.includes("FROM payment WHERE booking_id = $1")) return { rows: [] };
        return { rows: [] };
      });
      return clientPayMismatch;
    }) as any;

    const resPayMismatch = await fetch(`${baseUrl}/api/customer/bookings/BK-001/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({ amount: 150.00, method: "UPI" })
    });
    const bodyPayMismatch = await resPayMismatch.json();
    assert(resPayMismatch.status === 400, "Test 1.14b: Underpaying/mismatching service tariff returns HTTP 400");
    assert(bodyPayMismatch.message.includes("does not match the authoritative booking amount due"),
      "Test 1.14c: Clear authoritative amount mismatch message returned");
    assert(clientPayMismatch?.wasRollbackCalled() === true && clientPayMismatch?.wasReleased() === true,
      "Test 1.14d: Mismatch transaction rolled back and connection released");

    let clientPayFail: any = null;
    pool.connect = (async () => {
      clientPayFail = createMockPgClient((sql) => {
        if (sql.includes("FROM booking b")) {
          return { rows: [{ booking_id: "BK-001", customer_id: "CUST-001", status: "Pending", price: "299.00" }] };
        }
        if (sql.includes("FROM payment WHERE booking_id = $1")) return { rows: [] };
        if (sql.includes("INSERT INTO payment")) {
          throw new Error("Simulated database failure during payment insert");
        }
        return { rows: [] };
      });
      return clientPayFail;
    }) as any;

    const resPay8 = await fetch(`${baseUrl}/api/customer/bookings/BK-001/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({ amount: 299.00, method: "UPI" })
    });
    assert(resPay8.status === 500, "Test 1.15: Uncaught database error during payment returns HTTP 500");
    assert(clientPayFail?.wasRollbackCalled() === true, "Test 1.16: Transaction rolled back on error (zero partial payment)");

    console.log("\n--- 2. Task 24: Deadlocks, Retries & Safe Error Mapping ---");

    const errFK = mapDatabaseError({ code: "23503" });
    assert(errFK.statusCode === 400 && errFK.isRetryable === false, "Test 2.1: Code 23503 (FK) maps to 400 (non-retryable)");

    const errUnique = mapDatabaseError({ code: "23505" });
    assert(errUnique.statusCode === 409 && errUnique.isRetryable === false, "Test 2.2: Code 23505 (Unique) maps to 409 (non-retryable)");

    const errCheck = mapDatabaseError({ code: "23514" });
    assert(errCheck.statusCode === 400 && errCheck.isRetryable === false, "Test 2.3: Code 23514 (Check) maps to 400 (non-retryable)");

    const errSerial = mapDatabaseError({ code: "40001" });
    assert(errSerial.statusCode === 503 && errSerial.isRetryable === true, "Test 2.4: Code 40001 (Serialization) maps to 503 (retryable)");

    const errDeadlock = mapDatabaseError({ code: "40P01" });
    assert(errDeadlock.statusCode === 503 && errDeadlock.isRetryable === true, "Test 2.5: Code 40P01 (Deadlock) maps to 503 (retryable)");

    const errLockTimeout = mapDatabaseError({ code: "55P03" });
    assert(errLockTimeout.statusCode === 408 && errLockTimeout.isRetryable === true, "Test 2.6: Code 55P03 (Lock Timeout) maps to 408 (retryable)");

    let attemptCount = 0;
    const retryResult = await withTransactionRetry(async (attempt) => {
      attemptCount++;
      if (attempt < 3) {
        const fakeErr: any = new Error("Deadlock");
        fakeErr.code = "40P01";
        throw fakeErr;
      }
      return "SUCCESS_ON_ATTEMPT_3";
    }, { maxRetries: 3, initialDelayMs: 10, jitter: false });

    assert(attemptCount === 3, "Test 2.7: withTransactionRetry retried exactly 2 transient failures");
    assert(retryResult === "SUCCESS_ON_ATTEMPT_3", "Test 2.8: withTransactionRetry succeeded on 3rd attempt");

    let nonRetryAttempts = 0;
    let nonRetryCaught = false;
    try {
      await withTransactionRetry(async () => {
        nonRetryAttempts++;
        const fakeErr: any = new Error("Unique constraint violation");
        fakeErr.code = "23505";
        throw fakeErr;
      }, { maxRetries: 3, initialDelayMs: 10 });
    } catch {
      nonRetryCaught = true;
    }
    assert(nonRetryAttempts === 1, "Test 2.9: withTransactionRetry does NOT retry non-retryable 23505");
    assert(nonRetryCaught === true, "Test 2.10: Non-retryable error propagated immediately");

    console.log("\n--- 3. Task 25: Authorization & Ownership Boundaries ---");

    const resAuth1 = await fetch(`${baseUrl}/api/customer/bookings`, { method: "POST", headers: { "Content-Type": "application/json" } });
    assert(resAuth1.status === 401, "Test 3.1: Missing token returns HTTP 401 Unauthorized");

    const tamperedToken = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJDVVNULTAwMSJ9.invalidSignature";
    const resAuth2 = await fetch(`${baseUrl}/api/customer/bookings`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: tamperedToken } });
    assert(resAuth2.status === 401, "Test 3.2: Tampered token signature returns HTTP 401 Unauthorized");

    const resAuth3 = await fetch(`${baseUrl}/api/admin/workers/REQ-1/accept`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: customerToken } });
    assert(resAuth3.status === 403, "Test 3.3: Customer blocked from Admin endpoint (HTTP 403 Forbidden)");

    const resAuth4 = await fetch(`${baseUrl}/api/owner/workers`, { headers: { Authorization: workerToken } });
    assert(resAuth4.status === 403, "Test 3.4: Worker blocked from Service Owner endpoint (HTTP 403 Forbidden)");

    const resAuth5 = await fetch(`${baseUrl}/api/worker/assignments`, { headers: { Authorization: customerToken } });
    assert(resAuth5.status === 403, "Test 3.5: Customer blocked from Worker endpoint (HTTP 403 Forbidden)");

    pool.connect = (async () => {
      return createMockPgClient((sql) => {
        if (sql.includes("FROM payment p") || sql.includes("p.booking_id = $1")) {
          return { rows: [{ payment_id: "PMT-ADMIN-CHECK", booking_id: "BK-001", amount: 199, method: "UPI", payment_status: "Completed", customer_id: "CUST-001" }] };
        }
        return { rows: [] };
      });
    }) as any;

    const resAuth6 = await fetch(`${baseUrl}/api/customer/bookings/BK-001/payment`, { headers: { Authorization: adminToken } });
    assert(resAuth6.status === 200, "Test 3.6: Admin authorized to view booking payment status (HTTP 200)");

    console.log("\n--- 4. Tasks 19 & 20: State Validation & Boundary Guards ---");

    (prisma.booking.findUnique as any) = async () => ({
      booking_id: "BK-CANC",
      owner_id: "OWN-001",
      customer_id: "CUST-001",
      service_id: "SRV-001",
      status: "Cancelled"
    });
    (prisma.worker.findUnique as any) = async () => ({
      worker_id: "WRK-001",
      owner_id: "OWN-001",
      is_active: true,
      is_verified: true
    });

    (prisma.$transaction as any) = async (fn: any) => {
      const mockTx: any = {
        $executeRawUnsafe: async () => 0,
        $executeRaw: async () => 0,
        $queryRaw: async () => [],
        booking: {
          findUnique: prisma.booking.findUnique,
          update: async (args: any) => ({ ...args.data, booking_id: args.where.booking_id })
        },
        worker: {
          findUnique: prisma.worker.findUnique
        },
        assignment: {
          findUnique: async () => null,
          upsert: async (args: any) => args.create
        }
      };
      return await fn(mockTx);
    };

    const resAssign1 = await fetch(`${baseUrl}/api/owner/requests/BK-CANC/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: ownerToken },
      body: JSON.stringify({ worker_id: "WRK-001" })
    });
    assert(resAssign1.status === 409, "Test 4.1: Assigning worker to Cancelled booking returns HTTP 409");
    const bodyAssign1 = await resAssign1.json();
    assert(bodyAssign1.message.includes("Cancelled"), "Test 4.2: Error message explicitly notes Cancelled status");

    (prisma.booking.findUnique as any) = async () => ({
      booking_id: "BK-COMP",
      owner_id: "OWN-001",
      customer_id: "CUST-001",
      service_id: "SRV-001",
      status: "Completed"
    });

    const resAssign2 = await fetch(`${baseUrl}/api/owner/requests/BK-COMP/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: ownerToken },
      body: JSON.stringify({ worker_id: "WRK-001" })
    });
    assert(resAssign2.status === 409, "Test 4.3: Assigning worker to Completed booking returns HTTP 409");

    (prisma.booking.findUnique as any) = async () => ({
      booking_id: "BK-VALID",
      owner_id: "OWN-001",
      customer_id: "CUST-001",
      service_id: "SRV-001",
      status: "Pending"
    });
    (prisma.worker.findUnique as any) = async () => ({
      worker_id: "WRK-UNV",
      owner_id: "OWN-001",
      is_active: true,
      is_verified: false
    });

    const resAssign3 = await fetch(`${baseUrl}/api/owner/requests/BK-VALID/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: ownerToken },
      body: JSON.stringify({ worker_id: "WRK-UNV" })
    });
    assert(resAssign3.status === 409, "Test 4.4: Assigning unverified worker returns HTTP 409");

    (prisma.worker.findUnique as any) = async () => ({
      worker_id: "WRK-OTHER",
      owner_id: "OWN-OTHER",
      is_active: true,
      is_verified: true
    });

    const resAssign4 = await fetch(`${baseUrl}/api/owner/requests/BK-VALID/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: ownerToken },
      body: JSON.stringify({ worker_id: "WRK-OTHER" })
    });
    assert(resAssign4.status === 403 || resAssign4.status === 400, "Test 4.5: Assigning worker from another owner rejected (HTTP 403/400)");

    (prisma.assignment.findUnique as any) = async () => ({
      assignment_id: "ASG-001",
      booking_id: "BK-001",
      worker_id: "WRK-001",
      work_status: "Completed",
      booking: { status: "Completed" }
    });

    const resStatus1 = await fetch(`${baseUrl}/api/worker/assignments/BK-001/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: workerToken },
      body: JSON.stringify({ status: "Travelling" })
    });
    assert(resStatus1.status === 409, "Test 4.6: Updating status of already Completed assignment returns HTTP 409");

    (prisma.assignment.findUnique as any) = async () => ({
      assignment_id: "ASG-002",
      booking_id: "BK-002",
      worker_id: "WRK-001",
      work_status: "Assigned",
      booking: { status: "Cancelled" }
    });

    const resStatus2 = await fetch(`${baseUrl}/api/worker/assignments/BK-002/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: workerToken },
      body: JSON.stringify({ status: "Work In Progress" })
    });
    assert(resStatus2.status === 409, "Test 4.7: Updating status of Cancelled booking returns HTTP 409");

    console.log("\n--- 5. Enum Invariant & SQL Conformance Audit ---");

    const fs = await import("fs");
    const path = await import("path");
    const customerRoutesContent = fs.readFileSync(path.resolve(__dirname, "routes/customer.routes.ts"), "utf-8");
    const schemaContent = fs.readFileSync(path.resolve(__dirname, "../prisma/schema.prisma"), "utf-8");

    const enumMatch = schemaContent.match(/enum\s+booking_status_enum\s*\{([^}]+)\}/);
    assert(enumMatch !== null, "Test 5.1: booking_status_enum defined in schema.prisma");
    const enumMembers = (enumMatch && enumMatch[1]) ? enumMatch[1].split("\n").map(s => s.trim().split(" ")[0]).filter(Boolean) : [];
    assert(!enumMembers.includes("Rejected"), "Test 5.2: booking_status_enum strictly DOES NOT contain 'Rejected'");
    assert(enumMembers.includes("Cancelled"), "Test 5.3: booking_status_enum contains valid 'Cancelled' member");

    assert(!customerRoutesContent.includes("status NOT IN ('Cancelled', 'Rejected')"),
      "Test 5.4: customer.routes.ts does not query invalid 'Rejected' enum value in NOT IN clause");
    assert(customerRoutesContent.includes("status != 'Cancelled'"),
      "Test 5.5: customer.routes.ts queries overlap using valid 'status != Cancelled' filter");

    console.log("\n--- 6. Route-Level Retry, 6-Worker Cap, Doc Gate & Escrow Settlement ---");

    let bookingAttempt = 0;
    pool.connect = (async () => {
      bookingAttempt++;
      const currentAttempt = bookingAttempt;
      return createMockPgClient((sql) => {
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
        if (sql.includes("FROM customer")) return { rows: [{ customer_id: "CUST-001", name: "Ramesh" }] };
        if (sql.includes("FROM service_owner")) return { rows: [{ owner_id: "OWN-001", business_name: "Apex", is_verified: true }] };
        if (sql.includes("FROM service WHERE service_id = $1 AND owner_id = $2")) return { rows: [{ service_id: "SRV-001" }] };
        if (sql.includes("INSERT INTO booking") && currentAttempt === 1) {
          const deadlockErr: any = new Error("deadlock detected");
          deadlockErr.code = "40P01";
          throw deadlockErr;
        }
        return { rows: [] };
      });
    }) as any;

    const resRetryBook = await fetch(`${baseUrl}/api/customer/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({
        owner_id: "OWN-001",
        service_id: "SRV-001",
        date: "2026-12-20",
        slot: "09:00 AM – 11:00 AM"
      })
    });
    assert(resRetryBook.status === 201 && bookingAttempt === 2,
      "Test 6.1: POST /bookings transparently retried PG deadlock 40P01 and succeeded on attempt 2");

    pool.connect = (async () => {
      return createMockPgClient((sql) => {
        if (sql.includes("pg_advisory_xact_lock")) {
          const lockErr: any = new Error("canceling statement due to lock timeout on pg_advisory_xact_lock");
          lockErr.code = "55P03";
          throw lockErr;
        }
        return { rows: [] };
      });
    }) as any;

    const resLockTimeout = await fetch(`${baseUrl}/api/customer/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: customerToken },
      body: JSON.stringify({
        owner_id: "OWN-001",
        service_id: "SRV-001",
        date: "2026-12-20",
        slot: "11:00 AM – 01:00 PM"
      })
    });
    const bodyLockTimeout = await resLockTimeout.json();
    assert(resLockTimeout.status === 408, "Test 6.2: Exhausted 55P03 lock timeout maps to HTTP 408");
    assert(!bodyLockTimeout.message.includes("pg_advisory_xact_lock"),
      "Test 6.3: Safe mapped error message hides internal SQL identifiers");

    (prisma.worker_registration_request.findUnique as any) = async () => ({
      request_id: "REQ-CAP-6",
      owner_id: "OWN-FULL",
      applicant_name: "Seventh Worker",
      applicant_phone: "9876500007",
      proposed_worker_type: "Electrician",
      status: "Pending",
      worker_id: null,
      worker_document: [{ verification_status: "Pending" }]
    });
    (prisma.$transaction as any) = async (callback: any) => {
      return callback({
        worker: {
          count: async () => 6,
          create: async () => { throw new Error("Should not create 7th worker"); }
        },
        worker_registration_request: { updateMany: async () => ({ count: 1 }) },
        worker_document: { updateMany: async () => ({ count: 1 }) }
      });
    };

    const resCap6 = await fetch(`${baseUrl}/api/admin/requests/REQ-CAP-6/accept`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: adminToken }
    });
    assert(resCap6.status === 409, "Test 6.4: Admin approval blocks 7th worker when owner already has 6 active workers (HTTP 409)");

    (prisma.worker_registration_request.findUnique as any) = async () => ({
      request_id: "REQ-REJ-DOC",
      owner_id: "OWN-001",
      applicant_name: "Rejected Doc Applicant",
      applicant_phone: "9876500008",
      proposed_worker_type: "Plumber",
      status: "Pending",
      worker_id: null,
      worker_document: [{ verification_status: "Rejected" }]
    });
    let rejDocTxCalled = false;
    (prisma.$transaction as any) = async () => { rejDocTxCalled = true; };

    const resRejDoc = await fetch(`${baseUrl}/api/admin/requests/REQ-REJ-DOC/accept`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: adminToken }
    });
    assert(resRejDoc.status === 400 && rejDocTxCalled === false,
      "Test 6.5: Admin approval rejects request with Rejected KYC document before starting transaction");

    (prisma.assignment.findUnique as any) = async () => ({
      assignment_id: "ASG-ESC-1",
      booking_id: "BK-ESC-1",
      worker_id: "WRK-001",
      work_status: "In_Progress",
      booking: { booking_id: "BK-ESC-1", status: "In_Progress" }
    });
    let escrowSettledParams: any = null;
    (prisma.$transaction as any) = async (callback: any) => {
      return callback({
        assignment: { update: async () => ({}) },
        booking: { update: async () => ({}) },
        $executeRawUnsafe: async () => 1,
        payment: {
          updateMany: async (args: any) => {
            escrowSettledParams = args;
            return { count: 1 };
          }
        }
      });
    };
    (prisma.worker_schedule.updateMany as any) = async () => ({ count: 1 });

    const resEscrowComplete = await fetch(`${baseUrl}/api/worker/assignments/BK-ESC-1/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: workerToken },
      body: JSON.stringify({ status: "Completed" })
    });
    assert(resEscrowComplete.status === 200, "Test 6.6: Completion with escrow settlement returns HTTP 200");
    assert(
      escrowSettledParams?.where?.booking_id === "BK-ESC-1" &&
      escrowSettledParams?.where?.payment_status === "Held_in_Escrow" &&
      escrowSettledParams?.data?.payment_status === "Completed",
      "Test 6.7: Completion transaction settles Held_in_Escrow payment to Completed"
    );

  } finally {
    pool.connect = originalConnect;
    pool.query = originalQuery;
    prisma.booking.findUnique = originalBookingFindUnique;
    prisma.worker.findUnique = originalWorkerFindUnique;
    prisma.assignment.findUnique = originalAssignmentFindUnique;
    prisma.$transaction = originalPrismaTransaction;
    prisma.worker_registration_request.findUnique = originalRegFindUnique;
    prisma.worker_schedule.updateMany = originalScheduleUpdateMany;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log("\n===============================================================");
  console.log(`TOTAL PHASE 2 TESTS RUN: ${totalTests}`);
  console.log(`PASSED: ${passedTests}`);
  console.log(`FAILED: ${totalTests - passedTests}`);
  console.log("===============================================================");

  if (totalTests !== passedTests) {
    process.exit(1);
  } else {
    process.exitCode = 0;
  }
}

runPhase2Suite().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
