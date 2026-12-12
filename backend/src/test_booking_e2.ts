import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import { pool } from "./config/prisma";
import { generateToken } from "./utils/jwt";
import customerRouter from "./routes/customer.routes";
import express, { Request, Response } from "express";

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

import http from "http";

interface MockQueryLog {
  sql: string;
  params?: any[] | undefined;
}

function createMockPgClient(queryHandler: (sql: string, params?: any[]) => any) {
  const queryLogs: MockQueryLog[] = [];
  let beginCalled = false;
  let commitCalled = false;
  let rollbackCalled = false;
  let releaseCalled = false;

  const client = {
    query: async (sql: string, params?: any[]) => {
      queryLogs.push({ sql: sql.trim(), params });
      const upper = sql.trim().toUpperCase();

      if (upper === "BEGIN") {
        beginCalled = true;
        return { rows: [] };
      }
      if (upper === "COMMIT") {
        commitCalled = true;
        return { rows: [] };
      }
      if (upper === "ROLLBACK") {
        rollbackCalled = true;
        return { rows: [] };
      }

      return queryHandler(sql, params);
    },
    release: () => {
      releaseCalled = true;
    },
    getLogs: () => queryLogs,
    wasBeginCalled: () => beginCalled,
    wasCommitCalled: () => commitCalled,
    wasRollbackCalled: () => rollbackCalled,
    wasReleased: () => releaseCalled
  };

  return client;
}

let bookingEndpointUrl = "";

async function executeBookingRoute(body: any, authHeader?: string): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (authHeader) headers["Authorization"] = authHeader;
  const res = await fetch(bookingEndpointUrl, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, body: data };
}

async function runE2BookingTests() {
  console.log("===============================================================");
  console.log("E2 REAL BOOKING TRANSACTION VERIFICATION SUITE");
  console.log("Scope: Vaishnavi — E2 Database & Transaction Management");
  console.log("Classification: Mocked Transaction Boundary Tests (Safe Mode)");
  console.log("===============================================================\n");

  const app = express();
  app.use(express.json());
  app.use("/api/customer", customerRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as any).port;
  bookingEndpointUrl = `http://127.0.0.1:${port}/api/customer/bookings`;

  const validCustomerToken = `Bearer ${generateToken({ sub: "CUST-001", role: "CUSTOMER" })}`;
  const originalConnect = pool.connect;

  try {
    console.log("--- TEST A: Successful Booking Workflow ---");
    let testAClient: any = null;

    pool.connect = (async () => {
      testAClient = createMockPgClient((sql, params) => {
        if (sql.includes("pg_advisory_xact_lock")) {
          return { rows: [] };
        }
        if (sql.includes("FROM customer")) {
          return { rows: [{ customer_id: "CUST-001", name: "Ramesh Patil" }] };
        }
        if (sql.includes("FROM service_owner")) {
          return { rows: [{ owner_id: "OWN-001", business_name: "Apex Electrical", is_verified: true }] };
        }
        if (sql.includes("FROM service WHERE service_id = $1 AND owner_id = $2")) {
          return { rows: [{ service_id: "SRV-001" }] };
        }
        if (sql.includes("FROM booking WHERE customer_id = $1")) {
          return { rows: [] };
        }
        if (sql.includes("INSERT INTO booking")) {
          return { rows: [] };
        }
        return { rows: [] };
      });
      return testAClient;
    }) as any;

    const resA = await executeBookingRoute({
      owner_id: "OWN-001",
      service_id: "SRV-001",
      service_name: "Electrical Wiring",
      category: "Electrician",
      date: "2026-11-26",
      slot: "09:00 AM – 11:00 AM"
    }, validCustomerToken);

    assert(resA.status === 201, "Test A.1: Successful booking returns HTTP 201 Created");
    assert(resA.body.success === true, "Test A.2: Response body indicates success");
    assert(resA.body.data.customer_id === "CUST-001", "Test A.3: Correct customer ID bound from authenticated JWT");
    assert(resA.body.data.owner_name === "Apex Electrical", "Test A.4: Service owner business name returned");
    assert(resA.body.data.status === "Pending", "Test A.5: Booking initialized with 'Pending' status");
    assert(typeof resA.body.data.booking_id === "string" && /^BK-[A-F0-9]{14}$/.test(resA.body.data.booking_id),
      "Test A.5b: Collision-safe UUID-based booking_id generated");
    assert(testAClient?.wasBeginCalled() === true, "Test A.6: Transaction BEGIN called");
    assert(testAClient?.wasCommitCalled() === true, "Test A.7: Transaction COMMIT called on success");
    assert(testAClient?.wasRollbackCalled() === false, "Test A.8: Transaction ROLLBACK was NOT called");
    assert(testAClient?.wasReleased() === true, "Test A.9: Pooled client was released in finally block");

    const insertLog = testAClient?.getLogs().find((l: any) => l.sql.includes("INSERT INTO booking"));
    assert(!!insertLog, "Test A.10: INSERT INTO booking query executed");
    assert(insertLog?.params[1] === "CUST-001" && insertLog?.params[2] === "OWN-001" && insertLog?.params[3] === "SRV-001",
      "Test A.11: Insert query used correct customer, owner, and service IDs");

    console.log("\n--- TEST B: Invalid Time Interval Validation ---");

    let clientB1Called = false;
    pool.connect = (async () => {
      clientB1Called = true;
      return createMockPgClient(() => ({ rows: [] }));
    }) as any;

    const resB1 = await executeBookingRoute({
      owner_id: "OWN-001",
      service_id: "SRV-001",
      date: "2026-11-26",
      slot: "10:00 AM – 10:00 AM"
    }, validCustomerToken);

    assert(resB1.status === 400, "Test B.1: Zero-duration slot (10:00 AM – 10:00 AM) returns HTTP 400");
    assert(resB1.body.message.includes("Slot start time must be before slot end time"), "Test B.2: Clear interval error message returned");
    assert(!clientB1Called, "Test B.3: Rejected before database connection or transaction was opened");

    let clientB2Called = false;
    pool.connect = (async () => {
      clientB2Called = true;
      return createMockPgClient(() => ({ rows: [] }));
    }) as any;

    const resB2 = await executeBookingRoute({
      owner_id: "OWN-001",
      service_id: "SRV-001",
      date: "2026-11-26",
      slot: "11:00 AM – 09:00 AM"
    }, validCustomerToken);

    assert(resB2.status === 400, "Test B.4: Inverted slot (11:00 AM – 09:00 AM) returns HTTP 400");
    assert(!clientB2Called, "Test B.5: Inverted interval rejected before database transaction opened");

    console.log("\n--- TEST C: Service/Owner Relational Mismatch ---");
    let testCClient: any = null;

    pool.connect = (async () => {
      testCClient = createMockPgClient((sql, params) => {
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
        if (sql.includes("FROM customer")) return { rows: [{ customer_id: "CUST-001" }] };
        if (sql.includes("FROM service_owner")) return { rows: [{ owner_id: "OWN-001", business_name: "Apex Electrical", is_verified: true }] };
        if (sql.includes("FROM service WHERE service_id = $1 AND owner_id = $2")) {
          return { rows: [] };
        }
        return { rows: [] };
      });
      return testCClient;
    }) as any;

    const resC = await executeBookingRoute({
      owner_id: "OWN-001",
      service_id: "SRV-999",
      date: "2026-11-26",
      slot: "09:00 AM – 11:00 AM"
    }, validCustomerToken);

    assert(resC.status === 400, "Test C.1: Mismatched service/owner returns HTTP 400");
    assert(resC.body.message.includes("Selected service does not belong to this service owner"),
      "Test C.2: Correct mismatch error message returned");
    assert(testCClient?.wasBeginCalled() === true, "Test C.3: Transaction BEGIN was initiated");
    assert(testCClient?.wasRollbackCalled() === true, "Test C.4: Transaction ROLLBACK called on mismatch");
    assert(testCClient?.wasCommitCalled() === false, "Test C.5: Transaction COMMIT was NOT called");
    assert(testCClient?.wasReleased() === true, "Test C.6: Client released cleanly back to pool");
    const insertLogC = testCClient?.getLogs().find((l: any) => l.sql.includes("INSERT INTO booking"));
    assert(!insertLogC, "Test C.7: No booking insert query was executed");

    console.log("\n--- TEST C2: Unverified Service Owner Rejection ---");
    let testC2Client: any = null;
    pool.connect = (async () => {
      testC2Client = createMockPgClient((sql) => {
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
        if (sql.includes("FROM customer")) return { rows: [{ customer_id: "CUST-001" }] };
        if (sql.includes("FROM service_owner")) return { rows: [{ owner_id: "OWN-UNVERIFIED", business_name: "Unverified Shop", is_verified: false }] };
        return { rows: [] };
      });
      return testC2Client;
    }) as any;

    const resC2 = await executeBookingRoute({
      owner_id: "OWN-UNVERIFIED",
      service_id: "SRV-001",
      date: "2026-11-26",
      slot: "09:00 AM – 11:00 AM"
    }, validCustomerToken);

    assert(resC2.status === 403, "Test C2.1: Unverified service owner booking returns HTTP 403 Forbidden");
    assert(resC2.body.message.includes("not verified"), "Test C2.2: Clear unverified owner error message returned");
    assert(testC2Client?.wasRollbackCalled() === true, "Test C2.3: Transaction rolled back for unverified owner");
    assert(testC2Client?.wasCommitCalled() === false, "Test C2.4: Transaction COMMIT was NOT called");
    assert(testC2Client?.wasReleased() === true, "Test C2.5: Client released cleanly back to pool");

    console.log("\n--- TEST D: Half-Open Interval Overlap Predicate Verification ---");

    function evaluatePostgresOverlapPredicate(
      existingStart: string,
      existingEnd: string,
      requestedStart: string,
      requestedEnd: string
    ): boolean {
      const eStart = new Date(`2026-11-26T${existingStart}:00`).getTime();
      const eEnd = new Date(`2026-11-26T${existingEnd}:00`).getTime();
      const rStart = new Date(`2026-11-26T${requestedStart}:00`).getTime();
      const rEnd = new Date(`2026-11-26T${requestedEnd}:00`).getTime();

      return eStart < rEnd && eEnd > rStart;
    }

    const existingS = "10:00";
    const existingE = "11:00";

    const overlapTestMatrix = [
      { reqS: "10:30", reqE: "11:30", expectedOverlap: true, label: "10:30–11:30 (Partial overlap right)" },
      { reqS: "09:30", reqE: "10:30", expectedOverlap: true, label: "09:30–10:30 (Partial overlap left)" },
      { reqS: "10:00", reqE: "11:00", expectedOverlap: true, label: "10:00–11:00 (Exact duplicate slot)" },
      { reqS: "11:00", reqE: "12:00", expectedOverlap: false, label: "11:00–12:00 (Touching adjacent right boundary)" },
      { reqS: "09:00", reqE: "10:00", expectedOverlap: false, label: "09:00–10:00 (Touching adjacent left boundary)" },
      { reqS: "11:30", reqE: "12:30", expectedOverlap: false, label: "11:30–12:30 (Completely disjoint right)" }
    ];

    overlapTestMatrix.forEach((item, idx) => {
      const actualOverlap = evaluatePostgresOverlapPredicate(existingS, existingE, item.reqS, item.reqE);
      const expectedText = item.expectedOverlap ? "REJECT (Overlap)" : "ALLOW (No Overlap)";
      assert(actualOverlap === item.expectedOverlap,
        `Test D.${idx + 1}: Slot ${item.label} -> ${expectedText}`);
    });

    let testDClient: any = null;
    pool.connect = (async () => {
      testDClient = createMockPgClient((sql) => {
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
        if (sql.includes("FROM customer")) return { rows: [{ customer_id: "CUST-001" }] };
        if (sql.includes("FROM service_owner")) return { rows: [{ owner_id: "OWN-001", business_name: "Apex", is_verified: true }] };
        if (sql.includes("FROM service WHERE service_id = $1 AND owner_id = $2")) return { rows: [{ service_id: "SRV-001" }] };
        if (sql.includes("booking_id FROM booking") || (sql.includes("FROM booking") && sql.includes("customer_id = $1"))) {
          return { rows: [{ booking_id: "BK-EXISTING" }] };
        }
        return { rows: [] };
      });
      return testDClient;
    }) as any;

    const resD = await executeBookingRoute({
      owner_id: "OWN-001",
      service_id: "SRV-001",
      date: "2026-11-26",
      slot: "10:00 AM – 11:00 AM"
    }, validCustomerToken);

    assert(resD.status === 400, "Test D.7: Active overlapping booking in DB returns HTTP 400");
    assert(resD.body.message.includes("You already have an active booking overlapping with this time slot"),
      "Test D.8: Correct duplicate booking collision message returned");
    assert(testDClient?.wasRollbackCalled() === true, "Test D.9: Transaction rolled back upon overlap detection");
    assert(testDClient?.wasReleased() === true, "Test D.10: Client released after overlap rollback");

    let testD2Client: any = null;
    pool.connect = (async () => {
      testD2Client = createMockPgClient((sql) => {
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
        if (sql.includes("FROM customer")) return { rows: [{ customer_id: "CUST-001" }] };
        if (sql.includes("FROM service_owner")) return { rows: [{ owner_id: "OWN-001", business_name: "Apex", is_verified: true }] };
        if (sql.includes("FROM service WHERE service_id = $1 AND owner_id = $2")) return { rows: [{ service_id: "SRV-001" }] };
        if (sql.includes("customer_id = $1")) return { rows: [] };
        if (sql.includes("owner_id = $1")) {
          return { rows: [{ booking_id: "BK-OWNER-CONFLICT" }] };
        }
        return { rows: [] };
      });
      return testD2Client;
    }) as any;

    const resD2 = await executeBookingRoute({
      owner_id: "OWN-001",
      service_id: "SRV-001",
      date: "2026-11-26",
      slot: "10:00 AM – 11:00 AM"
    }, validCustomerToken);

    assert(resD2.status === 409, "Test D.11: Overlapping booking on same service owner returns HTTP 409 Conflict");
    assert(resD2.body.message.includes("Selected service owner is already booked for this time slot"),
      "Test D.12: Correct owner collision explanation returned");
    assert(testD2Client?.wasRollbackCalled() === true, "Test D.13: Transaction rolled back upon owner conflict");
    assert(testD2Client?.wasReleased() === true, "Test D.14: Client released cleanly back to pool after 409");

    console.log("\n--- TEST E: Rollback & No Partial Records on Unexpected Failure ---");
    let testEClient: any = null;

    pool.connect = (async () => {
      testEClient = createMockPgClient((sql) => {
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
        if (sql.includes("FROM customer")) return { rows: [{ customer_id: "CUST-001" }] };
        if (sql.includes("FROM service_owner")) return { rows: [{ owner_id: "OWN-001", business_name: "Apex", is_verified: true }] };
        if (sql.includes("FROM service WHERE service_id = $1 AND owner_id = $2")) return { rows: [{ service_id: "SRV-001" }] };
        if (sql.includes("FROM booking WHERE customer_id = $1")) return { rows: [] };
        if (sql.includes("INSERT INTO booking")) {
          throw new Error("Simulated database disk or network failure during INSERT");
        }
        return { rows: [] };
      });
      return testEClient;
    }) as any;

    const resE = await executeBookingRoute({
      owner_id: "OWN-001",
      service_id: "SRV-001",
      date: "2026-11-26",
      slot: "09:00 AM – 11:00 AM"
    }, validCustomerToken);

    assert(resE.status === 500, "Test E.1: Uncaught transaction failure returns HTTP 500");
    assert(resE.body.message.includes("Simulated database disk or network failure"),
      "Test E.2: Error message propagated cleanly");
    assert(testEClient?.wasBeginCalled() === true, "Test E.3: Transaction BEGIN was called");
    assert(testEClient?.wasRollbackCalled() === true, "Test E.4: ROLLBACK was called in catch block");
    assert(testEClient?.wasCommitCalled() === false, "Test E.5: Transaction COMMIT was NOT called");
    assert(testEClient?.wasReleased() === true, "Test E.6: Client was released in finally block despite error");

  } finally {
    pool.connect = originalConnect;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log("\n===============================================================");
  console.log(`TOTAL TESTS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${totalTests - passedTests}`);
  console.log("===============================================================");

  if (passedTests === totalTests) {
    console.log("\x1b[32mALL E2 BOOKING TRANSACTION TESTS PASSED CLEANLY!\x1b[0m\n");
    process.exitCode = 0;
  } else {
    console.error("\x1b[31mSOME TESTS FAILED!\x1b[0m\n");
    process.exitCode = 1;
  }
}

runE2BookingTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exitCode = 1;
});
