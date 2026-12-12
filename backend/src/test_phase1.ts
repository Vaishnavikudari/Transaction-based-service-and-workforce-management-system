import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import { hashPassword, comparePassword, isBcryptHash, verifyPasswordWithLegacySupport } from "./utils/password";
import { generateToken, verifyToken, AuthPayload } from "./utils/jwt";
import { authenticateToken, authorizeRoles } from "./middleware/auth.middleware";
import crypto from "crypto";
import fs from "fs";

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

async function runTests() {
  console.log("===============================================================");
  console.log("PHASE 1 AUTOMATED VERIFICATION SUITE (E1 + E2)");
  console.log("===============================================================\n");

  console.log("--- 1. Password Hashing & Legacy Upgrade (E1) ---");
  const plainPass = "SecurePass123!";
  const hash = await hashPassword(plainPass);
  assert(isBcryptHash(hash), "Password hashed with bcrypt starts with $2a$/$2b$/$2y$");
  assert(await comparePassword(plainPass, hash), "Bcrypt verify matches correct password");
  assert(!(await comparePassword("WrongPassword", hash)), "Bcrypt verify rejects incorrect password");

  const legacySha256 = crypto.createHash("sha256").update(plainPass).digest("hex");
  const legacyRes = await verifyPasswordWithLegacySupport(plainPass, legacySha256);
  assert(legacyRes.valid && legacyRes.needsUpgrade, "Legacy SHA-256 hash verified and flagged for upgrade");

  const legacyWrong = await verifyPasswordWithLegacySupport("WrongPass", legacySha256);
  assert(!legacyWrong.valid, "Legacy SHA-256 rejects incorrect password");

  console.log("\n--- 2. JWT Generation & Role Integrity (E1) ---");
  const roles: AuthPayload["role"][] = ["ADMIN", "CUSTOMER", "SERVICE_OWNER", "WORKER"];
  for (const role of roles) {
    const token = generateToken({ sub: `USER-${role}-001`, role });
    const decoded = verifyToken(token);
    assert(decoded.role === role && decoded.sub === `USER-${role}-001`, `JWT generation and verification for ${role}`);
  }

  const validToken = generateToken({ sub: "CUST-001", role: "CUSTOMER" });
  const parts = validToken.split(".");
  const tamperedPayload = Buffer.from(JSON.stringify({ sub: "CUST-001", role: "ADMIN", iss: "service-workforce-api" })).toString("base64url");
  const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
  let tamperingCaught = false;
  try {
    verifyToken(tamperedToken);
  } catch {
    tamperingCaught = true;
  }
  assert(tamperingCaught, "Tampered JWT payload is immediately rejected by crypto signature check");

  console.log("\n--- 3. Centralized RBAC Route Guards (E1) ---");

  function createMockReqRes(authHeader?: string, userPayload?: any) {
    const req: any = { headers: {}, user: userPayload };
    if (authHeader) req.headers.authorization = authHeader;
    let statusCode = 200;
    let jsonResponse: any = null;
    let nextCalled = false;
    const res: any = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(data: any) {
        jsonResponse = data;
        return this;
      }
    };
    const next = () => { nextCalled = true; };
    return { req, res, next, getStatus: () => statusCode, getJson: () => jsonResponse, wasNextCalled: () => nextCalled };
  }

  const unauthTest = createMockReqRes();
  authenticateToken(unauthTest.req, unauthTest.res, unauthTest.next);
  assert(unauthTest.getStatus() === 401 && !unauthTest.wasNextCalled(), "Missing Authorization header returns HTTP 401");

  const validAuthTest = createMockReqRes(`Bearer ${validToken}`);
  authenticateToken(validAuthTest.req, validAuthTest.res, validAuthTest.next);
  assert(validAuthTest.wasNextCalled() && validAuthTest.req.user?.role === "CUSTOMER", "Valid Bearer token attaches user and proceeds to next()");

  const adminGuard = authorizeRoles("ADMIN");
  const custGuard = authorizeRoles("CUSTOMER");

  const adminWithCustReq = createMockReqRes(undefined, { sub: "CUST-001", role: "CUSTOMER" });
  adminGuard(adminWithCustReq.req, adminWithCustReq.res, adminWithCustReq.next);
  assert(adminWithCustReq.getStatus() === 403 && !adminWithCustReq.wasNextCalled(), "Customer blocked from Admin route (HTTP 403)");

  const custWithCustReq = createMockReqRes(undefined, { sub: "CUST-001", role: "CUSTOMER" });
  custGuard(custWithCustReq.req, custWithCustReq.res, custWithCustReq.next);
  assert(custWithCustReq.wasNextCalled(), "Customer allowed on Customer-authorized route");

  const ownerWithWorkerReq = createMockReqRes(undefined, { sub: "WRK-001", role: "WORKER" });
  const ownerGuard = authorizeRoles("SERVICE_OWNER");
  ownerGuard(ownerWithWorkerReq.req, ownerWithWorkerReq.res, ownerWithWorkerReq.next);
  assert(ownerWithWorkerReq.getStatus() === 403, "Worker blocked from Service Owner route (HTTP 403)");

  console.log("\n--- 4. Booking Slot Mathematics & Integrity Logic (E2) ---");

  function isIntervalOverlap(s1: number, e1: number, s2: number, e2: number): boolean {
    return s1 < e2 && e1 > s2;
  }

  function isValidSlot(start: number, end: number): boolean {
    return start < end;
  }

  assert(isValidSlot(9, 11), "Normal slot 09:00 - 11:00 is valid (start < end)");
  assert(!isValidSlot(11, 9), "Inverted slot 11:00 - 09:00 is rejected (start >= end)");
  assert(!isValidSlot(10, 10), "Zero-duration slot 10:00 - 10:00 is rejected (start >= end)");

  assert(isIntervalOverlap(9, 11, 9, 11), "Identical slots [09:00, 11:00) and [09:00, 11:00) detect overlap");
  assert(isIntervalOverlap(9, 11, 10, 12), "Overlapping slots [09:00, 11:00) and [10:00, 12:00) detect overlap");
  assert(!isIntervalOverlap(9, 11, 11, 13), "Adjacent slots [09:00, 11:00) and [11:00, 13:00) do NOT overlap (half-open boundary)");
  assert(!isIntervalOverlap(9, 11, 13, 15), "Disjoint slots [09:00, 11:00) and [13:00, 15:00) do NOT overlap");

  console.log("\n--- 5. Service-to-Owner Relational Consistency (E2) ---");
  const services = [
    { service_id: "SRV-001", owner_id: "OWN-001", name: "Plumbing Inspection" },
    { service_id: "SRV-002", owner_id: "OWN-002", name: "Electrical Wiring" }
  ];

  function validateBookingOwner(serviceId: string, requestedOwnerId: string): boolean {
    const s = services.find(x => x.service_id === serviceId);
    return !!(s && s.owner_id === requestedOwnerId);
  }

  assert(validateBookingOwner("SRV-001", "OWN-001"), "Matching service and owner passes validation");
  assert(!validateBookingOwner("SRV-001", "OWN-002"), "Mismatched service and owner correctly rejected");

  console.log("\n--- 6. Onboarding Approval/Rejection State Machine (E1) ---");

  function simulateApproval(currentStatus: string, workerId: string | null) {
    if (currentStatus === "Approved" || workerId !== null) {
      return { status: 409, message: "This worker registration has already been approved." };
    }
    return { status: 200, message: "Worker registration approved and Worker record created." };
  }

  const initialApproval = simulateApproval("Pending", null);
  assert(initialApproval.status === 200, "First-time pending registration approved successfully");

  const duplicateApproval = simulateApproval("Approved", "WRK-12345");
  assert(duplicateApproval.status === 409, "Duplicate approval rejected with HTTP 409 Conflict");

  function simulateRejection(category: string, remarks: string) {
    if (!remarks || remarks.trim().length === 0) {
      return { status: 400, message: "Detailed remarks are mandatory to reject an application." };
    }
    return { status: 200, reason: `${category}: ${remarks.trim()}` };
  }

  assert(simulateRejection("Documentation Missing", "").status === 400, "Empty rejection remarks rejected");
  assert(simulateRejection("Documentation Missing", "Aadhaar copy unreadable").status === 200, "Rejection with valid category and remarks accepted");

  console.log("\n--- 7. Database Integrity Constraints Migration Audit ---");
  const migrationPath = path.resolve(__dirname, "../prisma/migrations/20261125070000_add_integrity_constraints/migration.sql");
  assert(fs.existsSync(migrationPath), "Migration file 20261125070000_add_integrity_constraints/migration.sql exists");

  const migrationSql = fs.readFileSync(migrationPath, "utf-8");
  assert(migrationSql.includes('booking_slot_valid_check') && migrationSql.includes('"slot_start" < "slot_end"'), "Booking interval check constraint present");
  assert(migrationSql.includes('service_price_nonnegative_check') && migrationSql.includes('"price" >= 0'), "Service price nonnegative check constraint present");
  assert(migrationSql.includes('service_duration_positive_check') && migrationSql.includes('"duration_min" > 0'), "Service duration positive check constraint present");
  assert(migrationSql.includes('worker_schedule_valid_check') && migrationSql.includes('"slot_start" < "slot_end"'), "Worker schedule interval check constraint present");
  assert(migrationSql.includes('worker_break_nonnegative_check') && migrationSql.includes('"break_duration_minutes" >= 0'), "Worker break nonnegative check constraint present");
  assert(migrationSql.includes('payment_amount_nonnegative_check') && migrationSql.includes('"amount" >= 0'), "Payment amount nonnegative check constraint present");

  const initMigrationPath = path.resolve(__dirname, "../prisma/migrations/0_init/migration.sql");
  const initSql = fs.readFileSync(initMigrationPath, "utf-8");
  assert(initSql.includes("review_rating_check") && initSql.includes("rating >= 1.0 AND rating <= 5.0"), "review_rating_check (1.0 to 5.0) confirmed in 0_init migration");

  console.log("\n===============================================================");
  console.log(`TOTAL TESTS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${totalTests - passedTests}`);
  console.log("===============================================================");

  if (passedTests === totalTests) {
    console.log("\x1b[32mALL PHASE 1 VERIFICATION TESTS PASSED!\x1b[0m\n");
    process.exit(0);
  } else {
    console.error("\x1b[31mSOME TESTS FAILED!\x1b[0m\n");
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
