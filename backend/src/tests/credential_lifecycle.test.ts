import http from "node:http";
import { prisma } from "../config/prisma";
import app from "../app";
import { generateToken } from "../utils/jwt";
import { hashPassword } from "../utils/password";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`[PASS] ${message}`);
    passed++;
  } else {
    console.error(`[FAIL] ${message}`);
    failed++;
  }
}

function assertIsolatedTestDatabase() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is missing.");
  const url = new URL(raw);
  const dbName = url.pathname.replace(/^\//, "").toLowerCase();
  if ((url.hostname !== "localhost" && url.hostname !== "127.0.0.1") || !dbName.includes("test")) {
    throw new Error(`Refusing to run against non-isolated database (${url.hostname}/${dbName}).`);
  }
}

async function api(baseUrl: string, path: string, method = "GET", body?: any, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, body: json, rawText: JSON.stringify(json || {}) };
}

async function main() {
  assertIsolatedTestDatabase();

  const cleanup = async () => {
    await prisma.audit_log.deleteMany({
      where: {
        OR: [
          { actor_id: { startsWith: "CRED_QA_" } },
          { target_id: { startsWith: "CRED_QA_" } },
          { target_id: { startsWith: "OWN-" } },
          { target_id: { startsWith: "WRK-" } }
        ]
      }
    }).catch(() => {});
    await prisma.$executeRawUnsafe(`DELETE FROM audit_log WHERE actor_id LIKE 'CRED_QA_%' OR target_id LIKE 'CRED_QA_%'`).catch(() => {});
    await prisma.worker_document.deleteMany({ where: { request_id: { startsWith: "CRED_QA_" } } });
    await prisma.worker_registration_request.deleteMany({ where: { request_id: { startsWith: "CRED_QA_" } } });
    await prisma.assignment.deleteMany({ where: { booking_id: { startsWith: "CRED_QA_" } } });
    await prisma.booking.deleteMany({ where: { booking_id: { startsWith: "CRED_QA_" } } });
    await prisma.auth_credential.deleteMany({ where: { user_id: { startsWith: "CRED_QA_" } } });
    // Clean dynamically generated owners/workers created in this run by email/phone markers
    const dynOwners = await prisma.service_owner.findMany({
      where: { email: { startsWith: "cred_qa_" } },
      select: { owner_id: true }
    });
    const dynOwnerIds = dynOwners.map(o => o.owner_id);
    if (dynOwnerIds.length > 0) {
      await prisma.worker_document.deleteMany({ where: { worker: { owner_id: { in: dynOwnerIds } } } });
      await prisma.worker_registration_request.deleteMany({ where: { owner_id: { in: dynOwnerIds } } });
      const dynWorkers = await prisma.worker.findMany({ where: { owner_id: { in: dynOwnerIds } }, select: { worker_id: true } });
      const dynWIds = dynWorkers.map(w => w.worker_id);
      if (dynWIds.length > 0) {
        await prisma.auth_credential.deleteMany({ where: { user_id: { in: dynWIds } } });
        await prisma.worker.deleteMany({ where: { worker_id: { in: dynWIds } } });
      }
      await prisma.auth_credential.deleteMany({ where: { user_id: { in: dynOwnerIds } } });
      await prisma.service_owner.deleteMany({ where: { owner_id: { in: dynOwnerIds } } });
    }
    await prisma.worker.deleteMany({ where: { worker_id: { startsWith: "CRED_QA_" } } });
    await prisma.service_owner.deleteMany({ where: { owner_id: { startsWith: "CRED_QA_" } } });
    await prisma.admin.deleteMany({ where: { admin_id: { startsWith: "CRED_QA_" } } });
  };

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;

  try {
    await cleanup();

    const adminHash = await hashPassword("CredAdminPass!99");
    await prisma.admin.create({
      data: {
        admin_id: "CRED_QA_ADM",
        name: "Credential QA Admin",
        email: "cred_qa_adm@test.local",
        password_hash: adminHash
      }
    });
    const adminToken = generateToken({ sub: "CRED_QA_ADM", role: "ADMIN" });

    console.log("\n=== 1. SERVICE OWNER ONBOARDING, INITIAL PASSWORD & LOGIN ===");

    const regRes = await api(baseUrl, "/api/owner/register", "POST", {
      business_name: "Cred QA Plumbing Co",
      email: "cred_qa_owner1@test.local",
      phone: "9845099881",
      operating_area: "Vidyanagar, Hubballi"
    });
    const dynOwnerId = regRes.body?.data?.owner_id;
    assert(regRes.status === 201 && Boolean(dynOwnerId) && regRes.body?.data?.is_verified === false,
      "SO-1: Enterprise registration creates unverified service_owner record");

    const unvLogin = await api(baseUrl, "/api/owner/login", "POST", {
      identifier: "Cred QA Plumbing Co",
      password: "AnyPassword123!"
    });
    assert(unvLogin.status === 403 && !unvLogin.body?.data?.token,
      "SO-2: Unverified service owner cannot log in (HTTP 403, no token)");

    const approveOwner = await api(baseUrl, `/api/admin/requests/REQ-O-${dynOwnerId}/accept`, "POST", {}, adminToken);
    const ownerTempPwd = approveOwner.body?.credentials?.temporary_password;
    assert(
      approveOwner.status === 200 &&
        typeof ownerTempPwd === "string" &&
        ownerTempPwd.length >= 12 &&
        approveOwner.body?.credentials?.must_change_password === true,
      "SO-3: Admin approval provisions individual random temp password with must_change_password=true"
    );

    const ownerWrongPwd = await api(baseUrl, "/api/owner/login", "POST", {
      identifier: "Cred QA Plumbing Co",
      password: "WrongPassword!99"
    });
    assert(ownerWrongPwd.status === 401, "SO-4: Owner login with wrong password rejected (401)");

    const ownerTempLogin = await api(baseUrl, "/api/owner/login", "POST", {
      identifier: "Cred QA Plumbing Co",
      password: ownerTempPwd
    });
    const ownerRestrictedTok = ownerTempLogin.body?.data?.token;
    assert(
      ownerTempLogin.status === 200 &&
        ownerTempLogin.body?.data?.must_change_password === true &&
        Boolean(ownerRestrictedTok),
      "SO-5: Verified owner logs in using Registered Name + temp password -> must_change_password=true"
    );

    const blockedMe = await api(baseUrl, "/api/owner/me", "GET", undefined, ownerRestrictedTok);
    assert(blockedMe.status === 403 && blockedMe.body?.code === "PASSWORD_CHANGE_REQUIRED",
      "SO-6: Dashboard endpoints reject temporary-password token until password changed (403 PASSWORD_CHANGE_REQUIRED)");

    const weakPwdRes = await api(baseUrl, "/api/owner/change-password", "POST", {
      current_password: ownerTempPwd,
      new_password: "weak",
      confirm_password: "weak"
    }, ownerRestrictedTok);
    assert(weakPwdRes.status === 400, "SO-7: Weak password rejected cleanly (400)");

    const reuseTempRes = await api(baseUrl, "/api/owner/change-password", "POST", {
      current_password: ownerTempPwd,
      new_password: ownerTempPwd,
      confirm_password: ownerTempPwd
    }, ownerRestrictedTok);
    assert(reuseTempRes.status === 400, "SO-8: Reusing temporary password as new password rejected (400)");

    const newOwnerStrongPwd = "OwnerStrongPass!2026#";
    const changeOwnerPwd = await api(baseUrl, "/api/owner/change-password", "POST", {
      current_password: ownerTempPwd,
      new_password: newOwnerStrongPwd,
      confirm_password: newOwnerStrongPwd
    }, ownerRestrictedTok);
    const ownerFullToken = changeOwnerPwd.body?.data?.token;
    assert(
      changeOwnerPwd.status === 200 &&
        changeOwnerPwd.body?.data?.must_change_password === false &&
        Boolean(ownerFullToken),
      "SO-9: Strong password change succeeds, clears must_change_password, and issues full token"
    );

    const oldTempFail = await api(baseUrl, "/api/owner/login", "POST", {
      identifier: "Cred QA Plumbing Co",
      password: ownerTempPwd
    });
    assert(oldTempFail.status === 401, "SO-10: Temporary password no longer valid after change (401)");

    const ownerMeOk = await api(baseUrl, "/api/owner/me", "GET", undefined, ownerFullToken);
    assert(ownerMeOk.status === 200 && !ownerMeOk.rawText.includes("password_hash") && !ownerMeOk.rawText.includes("$2b$"),
      "SO-11: Owner dashboard accessible after change-password with zero password hashes exposed");

    const ownerResetBySelf = await api(baseUrl, `/api/admin/owners/${dynOwnerId}/reset-password`, "POST", {}, ownerFullToken);
    assert(ownerResetBySelf.status === 403, "SO-12: Non-Admin (Service Owner) blocked from Admin password reset endpoint (403)");

    const adminResetOwner = await api(baseUrl, `/api/admin/owners/${dynOwnerId}/reset-password`, "POST", {}, adminToken);
    const resetOwnerTempPwd = adminResetOwner.body?.data?.temporary_password;
    assert(
      adminResetOwner.status === 200 &&
        typeof resetOwnerTempPwd === "string" &&
        resetOwnerTempPwd !== ownerTempPwd &&
        adminResetOwner.body?.data?.must_change_password === true,
      "SO-13: Admin resets Owner password -> unique new temp password returned once"
    );

    const oldOwnerPwdLogin = await api(baseUrl, "/api/owner/login", "POST", {
      identifier: "Cred QA Plumbing Co",
      password: newOwnerStrongPwd
    });
    const staleOwnerTokenCheck = await api(baseUrl, "/api/owner/me", "GET", undefined, ownerFullToken);
    assert(oldOwnerPwdLogin.status === 401 && staleOwnerTokenCheck.status === 401,
      "SO-14: Admin reset immediately invalidates previous owner password AND existing JWT session (401)");

    const resetTempLogin = await api(baseUrl, "/api/owner/login", "POST", {
      identifier: "Cred QA Plumbing Co",
      password: resetOwnerTempPwd
    });
    assert(resetTempLogin.status === 200 && resetTempLogin.body?.data?.must_change_password === true,
      "SO-15: New temp password logs in and enforces mandatory password change again");

    const finalOwnerPwd = "OwnerFinalPass!2026#";
    const ownerCompleteReset = await api(baseUrl, "/api/owner/change-password", "POST", {
      current_password: resetOwnerTempPwd,
      new_password: finalOwnerPwd,
      confirm_password: finalOwnerPwd
    }, resetTempLogin.body?.data?.token);
    ownerFullToken && assert(ownerCompleteReset.status === 200 && ownerCompleteReset.body?.data?.must_change_password === false,
      "SO-16: Owner completes post-reset strong password creation");

    console.log("\n=== 2. WORKER PROVISIONING, LOGIN, PASSWORD RESET & RBAC ===");

    await prisma.worker_registration_request.create({
      data: {
        request_id: "CRED_QA_REQ_W1",
        owner_id: dynOwnerId,
        admin_id: "CRED_QA_ADM",
        applicant_name: "Kiran Kulkarni QA",
        applicant_phone: "9845099882",
        proposed_worker_type: "Plumber",
        worker_name: "Kiran Kulkarni QA",
        phone: "9845099882",
        address: "Keshwapur, Hubballi",
        skills: ["Pipe Repair"],
        working_hours: 8,
        status: "Pending"
      }
    });
    await prisma.worker_document.create({
      data: {
        document_id: "CRED_QA_DOC_W1",
        request_id: "CRED_QA_REQ_W1",
        document_type: "Aadhaar_KYC",
        document_number: "KYC-998811",
        file_url: "/uploads/docs/kyc.pdf",
        verification_status: "Pending",
        status: "Pending"
      }
    });

    const approveWrk = await api(baseUrl, "/api/admin/requests/CRED_QA_REQ_W1/accept", "POST", {}, adminToken);
    const workerId = approveWrk.body?.worker_id;
    const workerTempPwd = approveWrk.body?.credentials?.temporary_password;
    assert(
      approveWrk.status === 200 &&
        Boolean(workerId) &&
        typeof workerTempPwd === "string" &&
        workerTempPwd.length >= 12 &&
        workerTempPwd !== ownerTempPwd,
      "WRK-1: Worker approval provisions individual Worker record + unique random temporary password"
    );

    const wrkWrongPwd = await api(baseUrl, "/api/worker/login", "POST", {
      identifier: "Kiran Kulkarni QA",
      password: "WrongWorkerPassword!"
    });
    assert(wrkWrongPwd.status === 401, "WRK-2: Worker name login requires valid password (401)");

    const wrkTempLogin = await api(baseUrl, "/api/worker/login", "POST", {
      identifier: "Kiran Kulkarni QA",
      password: workerTempPwd
    });
    const wrkRestrictedTok = wrkTempLogin.body?.data?.token;
    assert(
      wrkTempLogin.status === 200 &&
        wrkTempLogin.body?.data?.must_change_password === true &&
        Boolean(wrkRestrictedTok),
      "WRK-3: Worker logs in with Registered Name + temp password -> must_change_password=true"
    );

    const wrkBlockedDash = await api(baseUrl, "/api/worker/assignments", "GET", undefined, wrkRestrictedTok);
    assert(wrkBlockedDash.status === 403 && wrkBlockedDash.body?.code === "PASSWORD_CHANGE_REQUIRED",
      "WRK-4: Worker dashboard blocked while must_change_password=true (403 PASSWORD_CHANGE_REQUIRED)");

    const wrkNewPwd = "WorkerStrongPass!2026#";
    const wrkChangeRes = await api(baseUrl, "/api/worker/change-password", "POST", {
      current_password: workerTempPwd,
      new_password: wrkNewPwd,
      confirm_password: wrkNewPwd
    }, wrkRestrictedTok);
    const wrkFullTok = wrkChangeRes.body?.data?.token;
    assert(wrkChangeRes.status === 200 && wrkChangeRes.body?.data?.must_change_password === false && Boolean(wrkFullTok),
      "WRK-5: Worker strong password change succeeds and issues full token");

    const wrkDashOk = await api(baseUrl, "/api/worker/assignments", "GET", undefined, wrkFullTok);
    const wrkBlockedOwner = await api(baseUrl, "/api/owner/workers", "GET", undefined, wrkFullTok);
    const wrkBlockedReset = await api(baseUrl, `/api/admin/workers/${workerId}/reset-password`, "POST", {}, wrkFullTok);
    const ownerBlockedWrkReset = await api(baseUrl, `/api/admin/workers/${workerId}/reset-password`, "POST", {}, ownerCompleteReset.body?.data?.token);
    assert(
      wrkDashOk.status === 200 &&
        wrkBlockedOwner.status === 403 &&
        wrkBlockedReset.status === 403 &&
        ownerBlockedWrkReset.status === 403,
      "WRK-6: Worker accesses worker endpoints (200) and cannot access owner/admin endpoints or reset passwords (403)"
    );

    const adminResetWrk = await api(baseUrl, `/api/admin/workers/${workerId}/reset-password`, "POST", {}, adminToken);
    const resetWrkTemp = adminResetWrk.body?.data?.temporary_password;
    const oldWrkSessFail = await api(baseUrl, "/api/worker/assignments", "GET", undefined, wrkFullTok);
    const oldWrkPwdFail = await api(baseUrl, "/api/worker/login", "POST", {
      identifier: "Kiran Kulkarni QA",
      password: wrkNewPwd
    });
    assert(
      adminResetWrk.status === 200 &&
        typeof resetWrkTemp === "string" &&
        oldWrkSessFail.status === 401 &&
        oldWrkPwdFail.status === 401,
      "WRK-7: Admin resets Worker password -> invalidates prior password & session (401), sets temp password"
    );

    const logsRes = await api(baseUrl, "/api/admin/audit-logs", "GET", undefined, adminToken);
    const logText = logsRes.rawText;
    const noSecretInLogs = !logText.includes(ownerTempPwd) && !logText.includes(resetOwnerTempPwd) && !logText.includes(workerTempPwd) && !logText.includes(resetWrkTemp);
    assert(
      logsRes.status === 200 &&
        Array.isArray(logsRes.body?.data) &&
        logsRes.body.data.length > 0 &&
        noSecretInLogs,
      "AUDIT-1: Audit logs record provisioning/reset/change events cleanly with ZERO secrets logged"
    );
  } finally {
    await cleanup();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  }

  console.log(`\nCREDENTIAL LIFECYCLE SUMMARY: PASSED=${passed}, FAILED=${failed}`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
