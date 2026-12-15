import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import { prisma, pool } from "./config/prisma";
import { generateToken } from "./utils/jwt";
import { hashPassword } from "./utils/password";
import jwt from "jsonwebtoken";
import fs from "fs";
import adminRouter from "./routes/admin.routes";
import ownerRouter from "./routes/owner.routes";
import workerRouter from "./routes/worker.routes";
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

let baseUrl = "";

async function makeRequest(
  method: string,
  pathStr: string,
  body?: any,
  token?: string
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = token.startsWith("Bearer ") ? token : `Bearer ${token}`;

  const options: RequestInit = {
    method,
    headers
  };
  if (body) {
    options.body = JSON.stringify(body);
  }

  const res = await fetch(`${baseUrl}${pathStr}`, options);

  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
  }
  return { status: res.status, body: data };
}

async function runOnboardingAuthTests() {
  console.log("===============================================================");
  console.log("E1+E2 REAL ONBOARDING, AUTH & OWNERSHIP VERIFICATION SUITE");
  console.log("Scope: Vaishnavi — E2 Database & Transaction Management + shared E1");
  console.log("Classification: Mocked Transaction Boundary Tests (Safe Mode)");
  console.log("Database writes to Neon: STRICTLY ZERO (Mocked Boundary)");
  console.log("===============================================================\n");

  const app = express();
  app.use(express.json());
  app.use("/api/admin", adminRouter);
  app.use("/api/owner", ownerRouter);
  app.use("/api/worker", workerRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as any).port;
  baseUrl = `http://127.0.0.1:${port}`;

  const adminToken = generateToken({ sub: "ADM-001", role: "ADMIN" });
  const ownerToken = generateToken({ sub: "OWN-001", role: "SERVICE_OWNER" });
  const otherOwnerToken = generateToken({ sub: "OWN-999", role: "SERVICE_OWNER" });
  const workerToken = generateToken({ sub: "WRK-001", role: "WORKER" });
  const otherWorkerToken = generateToken({ sub: "WRK-999", role: "WORKER" });
  const customerToken = generateToken({ sub: "CUST-001", role: "CUSTOMER" });

  const originalFindUnique = prisma.worker_registration_request.findUnique;
  const originalWorkerFindUnique = prisma.worker.findUnique;
  const originalWorkerFindFirst = prisma.worker.findFirst;
  const originalWorkerFindMany = prisma.worker.findMany;
  const originalBookingFindUnique = prisma.booking.findUnique;
  const originalAssignmentFindUnique = prisma.assignment.findUnique;
  const originalCredentialFindUnique = prisma.auth_credential.findUnique;
  const originalCredentialUpsert = prisma.auth_credential.upsert;
  const originalAdminFindFirst = prisma.admin.findFirst;
  const originalOwnerFindUnique = prisma.service_owner.findUnique;
  const originalOwnerFindMany = prisma.service_owner.findMany;
  const originalRegFindMany = prisma.worker_registration_request.findMany;
  const originalTx = prisma.$transaction;
  const originalWorkerDocFindMany = prisma.worker_document.findMany;
  const originalPoolQuery = pool.query;
  const originalPoolConnect = pool.connect;

  try {
    console.log("--- 1. Admin RBAC Authorization Guards ---");

    const noAuth = await makeRequest("POST", "/api/admin/requests/REQ-001/accept");
    assert(noAuth.status === 401, "Test 1.1: Request without Authorization header returns HTTP 401 Unauthorized");

    const custAuth = await makeRequest("POST", "/api/admin/requests/REQ-001/accept", {}, customerToken);
    assert(custAuth.status === 403, "Test 1.2: Customer role attempting admin action returns HTTP 403 Forbidden");

    const workerAuth = await makeRequest("POST", "/api/admin/requests/REQ-001/accept", {}, workerToken);
    assert(workerAuth.status === 403, "Test 1.3: Worker role attempting admin action returns HTTP 403 Forbidden");

    const ownerAuth = await makeRequest("POST", "/api/admin/requests/REQ-001/accept", {}, ownerToken);
    assert(ownerAuth.status === 403, "Test 1.4: Service Owner attempting admin action returns HTTP 403 Forbidden");

    console.log("\n--- 2. Worker Registration Approval & Atomic Workflow ---");

    let approvalTxStarted: any = false;
    let workerCreatedData: any = null;

    (prisma.worker_registration_request.findUnique as any) = async (args: any) => {
      if (args.where.request_id === "REQ-PENDING") {
        return {
          request_id: "REQ-PENDING",
          owner_id: "OWN-001",
          applicant_name: "Sunil Joshi",
          applicant_phone: "9876543210",
          proposed_worker_type: "Electrician",
          status: "Pending",
          worker_id: null,
          worker_document: [{ doc_type: "Aadhaar_KYC", verification_status: "Pending" }]
        };
      }
      if (args.where.request_id === "REQ-ALREADY-APPROVED") {
        return {
          request_id: "REQ-ALREADY-APPROVED",
          owner_id: "OWN-001",
          applicant_name: "Amit Shinde",
          status: "Approved",
          worker_id: "WRK-ALREADY-EXISTS"
        };
      }
      return null;
    };

    (prisma.$transaction as any) = async (callback: any) => {
      approvalTxStarted = true;
      const mockTx = {
        worker: {
          create: async (args: any) => {
            workerCreatedData = args.data;
            return { ...args.data };
          }
        },
        worker_registration_request: {
          updateMany: async (args: any) => {
            if (args.where.status === "Pending") {
              return { count: 1 };
            }
            return { count: 0 };
          }
        },
        worker_document: {
          updateMany: async () => ({ count: 1 })
        }
      };
      return await callback(mockTx);
    };

    const resApprove = await makeRequest("POST", "/api/admin/requests/REQ-PENDING/accept", {}, adminToken);
    assert(resApprove.status === 200, "Test 2.1: First-time pending registration approved with HTTP 200 OK");
    assert(resApprove.body.success === true, "Test 2.2: Approval response indicates success");
    assert(approvalTxStarted === true, "Test 2.3: Approval executed inside an atomic database transaction");
    assert(workerCreatedData !== null && workerCreatedData.owner_id === "OWN-001",
      "Test 2.4: Worker created and bound to the requesting service owner");
    assert(workerCreatedData.is_verified === true && workerCreatedData.is_active === true,
      "Test 2.5: Worker initialized with verified and active status");

    const resDuplicate = await makeRequest("POST", "/api/admin/requests/REQ-ALREADY-APPROVED/accept", {}, adminToken);
    assert(resDuplicate.status === 409, "Test 2.6: Duplicate approval returns HTTP 409 Conflict");
    assert(resDuplicate.body.message.includes("already been approved"), "Test 2.7: Clear message explaining registration was already processed");

    console.log("\n--- 3. Worker Registration Rejection Workflow ---");

    let rejectionUpdated: any = false;
    let workerCreatedOnRejection: any = false;

    (prisma.$transaction as any) = async (callback: any) => {
      const mockTx = {
        worker: {
          create: async () => {
            workerCreatedOnRejection = true;
          }
        },
        worker_registration_request: {
          updateMany: async (args: any) => {
            if (args.data?.status === "Rejected") {
              rejectionUpdated = true;
            }
            return { count: 1 };
          }
        },
        worker_document: {
          updateMany: async () => ({ count: 1 })
        }
      };
      return await callback(mockTx);
    };

    const resReject = await makeRequest("POST", "/api/admin/requests/REQ-PENDING/reject", {
      category: "KYC Incomplete",
      remarks: "Photo on Aadhaar is unreadable"
    }, adminToken);

    assert(resReject.status === 200, "Test 3.1: Admin rejection succeeds with HTTP 200");
    assert(resReject.body.success === true, "Test 3.2: Response indicates rejection recorded");
    assert(rejectionUpdated === true, "Test 3.3: Registration request status updated to Rejected");
    assert(workerCreatedOnRejection === false, "Test 3.4: Rejection strictly NEVER creates a Worker record");

    console.log("\n--- 4. Admin Worker Password Setup (E1) ---");

    let credentialUpserted: any = false;
    let storedPasswordHash: string = "";

    (prisma.worker.findUnique as any) = async (args: any) => {
      if (args.where.worker_id === "WRK-TARGET") {
        return { worker_id: "WRK-TARGET", name: "Deepak More", owner_id: "OWN-001", is_verified: true };
      }
      return null;
    };

    (prisma.auth_credential.upsert as any) = async (args: any) => {
      credentialUpserted = true;
      storedPasswordHash = args.create.password_hash;
      return { credential_id: "CRED-001", ...args.create };
    };

    const nonAdminPasswordSet = await makeRequest("POST", "/api/admin/workers/WRK-TARGET/set-password", {
      password: "NewSecurePassword@123"
    }, workerToken);
    assert(nonAdminPasswordSet.status === 403, "Test 4.1: Non-admin prevented from setting passwords (HTTP 403)");

    const adminPasswordSet = await makeRequest("POST", "/api/admin/workers/WRK-TARGET/set-password", {
      password: "NewSecurePassword@123"
    }, adminToken);
    assert(adminPasswordSet.status === 200, "Test 4.2: Admin sets worker password with HTTP 200 OK");
    assert(credentialUpserted === true, "Test 4.3: auth_credential record created or updated");
    assert(storedPasswordHash.startsWith("$2b$") || storedPasswordHash.startsWith("$2a$"),
      "Test 4.4: Password hashed with bcrypt before persistence (no plaintext)");

    console.log("\n--- 5. Cross-Tenant Service Owner Isolation ---");

    (prisma.booking.findUnique as any) = async (args: any) => {
      if (args.where.booking_id === "BKG-OWNER-A") {
        return { booking_id: "BKG-OWNER-A", owner_id: "OWN-001", status: "Pending" };
      }
      return null;
    };

    (prisma.worker.findUnique as any) = async (args: any) => {
      if (args.where.worker_id === "WRK-OWNER-A") {
        return { worker_id: "WRK-OWNER-A", owner_id: "OWN-001", name: "Worker A" };
      }
      if (args.where.worker_id === "WRK-OWNER-B") {
        return { worker_id: "WRK-OWNER-B", owner_id: "OWN-999", name: "Worker B" };
      }
      return null;
    };

    (prisma.$transaction as any) = async (fn: any) => {
      const mockTx: any = {
        $executeRawUnsafe: async () => 0,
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

    const resSpoofBooking = await makeRequest("POST", "/api/owner/requests/BKG-OWNER-A/assign", {
      worker_id: "WRK-OWNER-B"
    }, otherOwnerToken);
    assert(resSpoofBooking.status === 403, "Test 5.1: Owner assigning another owner's booking returns HTTP 403 Forbidden");
    assert(resSpoofBooking.body.message.includes("Booking belongs to another service owner"),
      "Test 5.2: Error message explicitly rejects cross-tenant booking tampering");

    const resSpoofWorker = await makeRequest("POST", "/api/owner/requests/BKG-OWNER-A/assign", {
      worker_id: "WRK-OWNER-B"
    }, ownerToken);
    assert(resSpoofWorker.status === 403, "Test 5.3: Owner assigning another owner's worker returns HTTP 403 Forbidden");
    assert(resSpoofWorker.body.message.includes("Worker belongs to another service owner"),
      "Test 5.4: Error message explicitly rejects cross-tenant worker theft");

    console.log("\n--- 6. Worker Assignment Isolation ---");

    (prisma.assignment.findUnique as any) = async (args: any) => {
      if (args.where.booking_id === "BKG-ASSIGNED-WRK1") {
        return {
          assignment_id: "ASG-1",
          booking_id: "BKG-ASSIGNED-WRK1",
          worker_id: "WRK-001",
          work_status: "In_Progress"
        };
      }
      return null;
    };

    const resWorkerSpoof = await makeRequest("POST", "/api/worker/assignments/BKG-ASSIGNED-WRK1/status", {
      status: "Completed"
    }, otherWorkerToken);
    assert(resWorkerSpoof.status === 403, "Test 6.1: Worker updating another worker's assignment returns HTTP 403 Forbidden");
    assert(resWorkerSpoof.body.message.includes("You are not assigned to this service request"),
      "Test 6.2: Error message prevents cross-worker impersonation");

    console.log("\n--- 7. Authentication, Unverified/Inactive Blocks & Expired JWT (E1) ---");

    const adminHash = await hashPassword("StrongAdminPass#1");
    (prisma.admin.findFirst as any) = async (args: any) => {
      const queriedEmail = args?.where?.email?.equals;
      if (queriedEmail === "admin@portal.com") {
        return { admin_id: "ADM-001", name: "System Admin", email: "admin@portal.com", password_hash: adminHash };
      }
      return null;
    };

    const resAdminValid = await makeRequest("POST", "/api/admin/auth/login", {
      email: "admin@portal.com",
      password: "StrongAdminPass#1"
    });
    assert(resAdminValid.status === 200 && !!resAdminValid.body?.data?.token,
      "Test 7.1: Valid admin login returns HTTP 200 and JWT");

    const resAdminBadPass = await makeRequest("POST", "/api/admin/auth/login", {
      email: "admin@portal.com",
      password: "WrongPassword"
    });
    assert(resAdminBadPass.status === 401, "Test 7.2: Invalid admin password rejected with HTTP 401");

    const resAdminOtherEmail = await makeRequest("POST", "/api/admin/auth/login", {
      email: "admin@kle.edu",
      password: "StrongAdminPass#1"
    });
    assert(resAdminOtherEmail.status === 401,
      "Test 7.3: Exact normalized email match blocks non-matching email (no unsafe OR fallback)");

    const expiredJwt = jwt.sign(
      { sub: "ADM-001", role: "ADMIN" },
      process.env.JWT_SECRET!,
      { expiresIn: -10, issuer: "service-workforce-api" }
    );
    const resExpiredJwt = await makeRequest("POST", "/api/admin/requests/REQ-001/accept", {}, expiredJwt);
    assert(resExpiredJwt.status === 401, "Test 7.4: Expired JWT rejected with HTTP 401 Unauthorized");

    const ownerPassHash = await hashPassword("OwnerSecret#1");
    (prisma.service_owner.findUnique as any) = async () => ({
      owner_id: "OWN-UNV-1",
      business_name: "Pending Owner Co",
      email: "pending@owner.test",
      phone: "9876500001",
      operating_area: "Hubballi",
      is_verified: false
    });
    (prisma.auth_credential.findUnique as any) = async () => ({
      role: "SERVICE_OWNER",
      user_id: "OWN-UNV-1",
      password_hash: ownerPassHash
    });

    const resUnvOwnerLogin = await makeRequest("POST", "/api/owner/login", {
      owner_id: "OWN-UNV-1",
      password: "OwnerSecret#1"
    });
    assert(resUnvOwnerLogin.status === 403 && !resUnvOwnerLogin.body?.data?.token,
      "Test 7.5: Unverified service owner login blocked with HTTP 403 and zero token issued");

    const workerPassHash = await hashPassword("WorkerPin#1");
    (prisma.worker.findUnique as any) = async () => ({
      worker_id: "WRK-UNV-1",
      name: "Unverified Worker",
      phone: "9876500002",
      owner_id: "OWN-001",
      is_verified: false,
      is_active: true,
      service_owner: { business_name: "Apex", phone: "9000000000", operating_area: "Hubballi" },
      worker_skill: []
    });
    (prisma.auth_credential.findUnique as any) = async () => ({
      role: "WORKER",
      user_id: "WRK-UNV-1",
      password_hash: workerPassHash
    });

    const resUnvWorkerLogin = await makeRequest("POST", "/api/worker/login", {
      worker_id: "WRK-UNV-1",
      password: "WorkerPin#1"
    });
    assert(resUnvWorkerLogin.status === 403 && !resUnvWorkerLogin.body?.data?.token,
      "Test 7.6: Unverified worker login blocked with HTTP 403");

    (prisma.worker.findUnique as any) = async () => ({
      worker_id: "WRK-INACT-1",
      name: "Decommissioned Worker",
      phone: "9876500003",
      owner_id: "OWN-001",
      is_verified: true,
      is_active: false,
      service_owner: { business_name: "Apex", phone: "9000000000", operating_area: "Hubballi" },
      worker_skill: []
    });
    (prisma.auth_credential.findUnique as any) = async () => ({
      role: "WORKER",
      user_id: "WRK-INACT-1",
      password_hash: workerPassHash
    });

    const resInactiveWorkerLogin = await makeRequest("POST", "/api/worker/login", {
      worker_id: "WRK-INACT-1",
      password: "WorkerPin#1"
    });
    assert(resInactiveWorkerLogin.status === 403 && !resInactiveWorkerLogin.body?.data?.token,
      "Test 7.7: Inactive worker login blocked with HTTP 403");

    const adminApiJs = fs.readFileSync(path.resolve(__dirname, "../../frontend/admin/js/api.js"), "utf-8");
    assert(!adminApiJs.includes("admin123") && !adminApiJs.includes("admin@portal.com"),
      "Test 7.8: frontend/admin/js/api.js contains no hardcoded admin credentials or silent auto-login");

    console.log("\n--- 8. Worker Document Association, 6-Worker Cap & Real Docs ---");

    (prisma.admin.findFirst as any) = async () => ({ admin_id: "ADM-001" });
    (pool.connect as any) = async () => ({
      query: async (sql: string) => {
        if (sql.includes("FROM worker WHERE owner_id")) return { rows: [{ count: 4 }] };
        if (sql.includes("FROM worker_registration_request WHERE owner_id")) return { rows: [{ count: 2 }] };
        return { rows: [] };
      },
      release: () => {}
    });

    const resReqCap = await makeRequest("POST", "/api/owner/workers/request-add", {
      worker_name: "Kiran Patil",
      phone: "9876543210",
      address: "Vidyanagar, Hubballi",
      skills: ["Wiring"],
      start_time: "09:00:00",
      end_time: "17:00:00",
      working_hours: 8
    }, ownerToken);
    assert(resReqCap.status === 409,
      "Test 8.1: POST /workers/request-add enforces 6-worker limit across active + pending (HTTP 409)");

    let insertedReqParams: any[] = [];
    (pool.connect as any) = async () => ({
      query: async (sql: string, params?: any[]) => {
        if (sql.includes("FROM worker WHERE owner_id")) return { rows: [{ count: 2 }] };
        if (sql.includes("FROM worker_registration_request WHERE owner_id")) return { rows: [{ count: 1 }] };
        if (sql.includes("INSERT INTO worker_registration_request")) {
          insertedReqParams = params || [];
          return { rows: [] };
        }
        return { rows: [] };
      },
      release: () => {}
    });

    const resReqOk = await makeRequest("POST", "/api/owner/workers/request-add", {
      worker_name: "Kiran Patil",
      phone: "9876543210",
      address: "Vidyanagar, Hubballi",
      skills: ["Wiring"],
      start_time: "09:00:00",
      end_time: "17:00:00",
      working_hours: 8
    }, ownerToken);
    assert(resReqOk.status === 200 && insertedReqParams.length > 0,
      "Test 8.2: POST /workers/request-add creates request when under 6-worker cap");

    (prisma.worker.findFirst as any) = async () => ({ worker_id: "WRK-NO-REQ", owner_id: "OWN-001", name: "Seeded Worker" });
    (pool.query as any) = async (sql: string) => {
      if (sql.includes("WHERE worker_id = $1 AND owner_id = $2")) {
        return { rows: [] };
      }
      return { rows: [] };
    };

    const resDocNoReq = await makeRequest("POST", "/api/owner/workers/submit-document", {
      worker_id: "WRK-NO-REQ",
      doc_type: "Aadhaar KYC"
    }, ownerToken);
    assert(resDocNoReq.status === 400,
      "Test 8.3: submit-document rejects worker with no linked registration request (never falls back to another request)");

    let docInsertParams: any[] = [];
    (pool.query as any) = async (sql: string, params?: any[]) => {
      if (sql.includes("WHERE worker_id = $1 AND owner_id = $2")) {
        return { rows: [{ request_id: "REQ-EXACT-1" }] };
      }
      if (sql.includes("INSERT INTO worker_document")) {
        docInsertParams = params || [];
        return { rows: [] };
      }
      return { rows: [] };
    };

    const resDocOk = await makeRequest("POST", "/api/owner/workers/submit-document", {
      worker_id: "WRK-NO-REQ",
      doc_type: "Aadhaar KYC",
      file_name: "aadhaar.pdf"
    }, ownerToken);
    assert(resDocOk.status === 200 && docInsertParams[1] === "REQ-EXACT-1" && docInsertParams[2] === "WRK-NO-REQ",
      "Test 8.4: submit-document links document strictly to the target worker's exact request_id");

    (prisma.worker.findUnique as any) = async () => ({
      worker_id: "WRK-NODOC",
      owner_id: "OWN-001",
      name: "No Doc Worker"
    });
    (prisma.worker_document.findMany as any) = async () => [];

    const resApproveNoDocW = await makeRequest("POST", "/api/admin/requests/REQ-W-WRK-NODOC/accept", {}, adminToken);
    assert(resApproveNoDocW.status === 400,
      "Test 8.5: Admin REQ-W-* approval blocked when mandatory documents are missing (HTTP 400)");

    (prisma.worker_registration_request.findUnique as any) = async () => ({
      request_id: "REQ-NODOC",
      owner_id: "OWN-001",
      applicant_name: "No Doc Applicant",
      applicant_phone: "9876543210",
      proposed_worker_type: "Electrician",
      status: "Pending",
      worker_id: null,
      worker_document: []
    });
    const resApproveNoDocReq = await makeRequest("POST", "/api/admin/requests/REQ-NODOC/accept", {}, adminToken);
    assert(resApproveNoDocReq.status === 400,
      "Test 8.6: Admin registration request approval blocked when worker_document is empty (HTTP 400)");

    (prisma.service_owner.findMany as any) = async () => ([
      {
        owner_id: "SO-UNV-1",
        business_name: "Test Electricals",
        operating_area: "Hubballi",
        phone: "9876500009",
        email: "test@elec.in",
        is_verified: false
      }
    ]);
    (prisma.worker.findMany as any) = async () => ([]);
    (prisma.worker_registration_request.findMany as any) = async () => ([
      {
        request_id: "REQ-EMPTY-DOC",
        owner_id: "SO-UNV-1",
        applicant_name: "Fresh Applicant",
        applicant_phone: "9876500010",
        proposed_worker_type: "Electrician",
        status: "Pending",
        skills: ["Wiring"],
        worker_document: [],
        service_owner: { business_name: "Test Electricals" }
      }
    ]);

    const resGetReqs = await makeRequest("GET", "/api/admin/requests", undefined, adminToken);
    const ownerReqItem = resGetReqs.body?.data?.find((r: any) => r.request_id === "REQ-O-SO-UNV-1");
    const emptyDocReqItem = resGetReqs.body?.data?.find((r: any) => r.request_id === "REQ-EMPTY-DOC");
    assert(resGetReqs.status === 200 && ownerReqItem?.verification_doc === null && Array.isArray(ownerReqItem?.documents) && ownerReqItem.documents.length === 0,
      "Test 8.7: GET /admin/requests returns null verification_doc and empty documents for owners (no fabricated GSTIN/license)");
    assert(emptyDocReqItem?.verification_doc === null && Array.isArray(emptyDocReqItem?.documents) && emptyDocReqItem.documents.length === 0,
      "Test 8.8: GET /admin/requests returns null verification_doc when registration request has no uploaded documents");

  } finally {
    prisma.worker_registration_request.findUnique = originalFindUnique;
    prisma.worker.findUnique = originalWorkerFindUnique;
    prisma.worker.findFirst = originalWorkerFindFirst;
    prisma.worker.findMany = originalWorkerFindMany;
    prisma.booking.findUnique = originalBookingFindUnique;
    prisma.assignment.findUnique = originalAssignmentFindUnique;
    prisma.auth_credential.findUnique = originalCredentialFindUnique;
    prisma.auth_credential.upsert = originalCredentialUpsert;
    prisma.admin.findFirst = originalAdminFindFirst;
    prisma.service_owner.findUnique = originalOwnerFindUnique;
    prisma.service_owner.findMany = originalOwnerFindMany;
    prisma.worker_registration_request.findMany = originalRegFindMany;
    prisma.$transaction = originalTx;
    prisma.worker_document.findMany = originalWorkerDocFindMany;
    pool.query = originalPoolQuery;
    pool.connect = originalPoolConnect;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end().catch(() => {});
  }

  console.log("\n===============================================================");
  console.log(`TOTAL ONBOARDING & AUTH TESTS: ${totalTests}`);
  console.log(`PASSED: ${passedTests}`);
  console.log(`FAILED: ${totalTests - passedTests}`);
  console.log("===============================================================");

  if (totalTests !== passedTests) {
    process.exit(1);
  } else {
    process.exitCode = 0;
  }
}

runOnboardingAuthTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
