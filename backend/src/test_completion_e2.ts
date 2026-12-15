import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import { prisma, pool } from "./config/prisma";
import { generateToken } from "./utils/jwt";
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

let completionEndpointUrl = "";

async function executeStatusRoute(
  bookingId: string,
  body: any,
  authHeader?: string
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (authHeader) headers["Authorization"] = authHeader;
  const res = await fetch(`${completionEndpointUrl}/${bookingId}/status`, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    console.error(`Response was not JSON (HTTP ${res.status}): ${text}`);
  }
  return { status: res.status, body: data };
}

async function runCompletionTransactionTests() {
  console.log("===============================================================");
  console.log("E2 COMPLETION TRANSACTION ATOMICITY VERIFICATION SUITE");
  console.log("Scope: Vaishnavi — E2 Database & Transaction Management");
  console.log("Classification: Mocked Transaction Boundary Tests (Safe Mode)");
  console.log("Database writes to Neon: STRICTLY ZERO (Mocked Boundary)");
  console.log("===============================================================\n");

  const app = express();
  app.use(express.json());
  app.use("/api/worker", workerRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as any).port;
  completionEndpointUrl = `http://127.0.0.1:${port}/api/worker/assignments`;

  const validWorkerToken = `Bearer ${generateToken({ sub: "WRK-001", role: "WORKER" })}`;
  const unauthorizedWorkerToken = `Bearer ${generateToken({ sub: "WRK-999", role: "WORKER" })}`;

  const originalFindUnique = prisma.assignment.findUnique;
  const originalTransaction = prisma.$transaction;
  const originalUpdateMany = prisma.worker_schedule.updateMany;
  const originalPoolQuery = pool.query;

  try {
    console.log("--- SCENARIO A: Successful Atomic Completion ---");

    let scenarioAEvents: string[] = [];
    let scenarioABegin: any = false;
    let scenarioACommit: any = false;
    let scenarioARollback: any = false;
    let scenarioAAssignmentArgs: any = null;
    let scenarioABookingArgs: any = null;
    let scenarioATrackingQuery: string = "";
    let scenarioATrackingParams: any[] = [];

    (prisma.assignment.findUnique as any) = async (args: any) => {
      return {
        assignment_id: "ASG-1001",
        booking_id: "BKG-2001",
        worker_id: "WRK-001",
        work_status: "In_Progress",
        booking: { booking_id: "BKG-2001", status: "In_Progress" }
      };
    };

    (prisma.$transaction as any) = async (callback: (tx: any) => Promise<any>) => {
      scenarioABegin = true;
      scenarioAEvents.push("TX_BEGIN");

      const mockTx = {
        assignment: {
          update: async (args: any) => {
            scenarioAEvents.push("ASSIGNMENT_UPDATE");
            scenarioAAssignmentArgs = args;
            return { assignment_id: "ASG-1001", work_status: args.data.work_status };
          }
        },
        booking: {
          update: async (args: any) => {
            scenarioAEvents.push("BOOKING_UPDATE");
            scenarioABookingArgs = args;
            return { booking_id: "BKG-2001", status: args.data.status };
          }
        },
        $executeRawUnsafe: async (sql: string, ...params: any[]) => {
          scenarioAEvents.push("TRACKING_DEACTIVATE");
          scenarioATrackingQuery = sql;
          scenarioATrackingParams = params;
          return 1;
        }
      };

      try {
        const result = await callback(mockTx);
        scenarioACommit = true;
        scenarioAEvents.push("TX_COMMIT");
        return result;
      } catch (err) {
        scenarioARollback = true;
        scenarioAEvents.push("TX_ROLLBACK");
        throw err;
      }
    };

    (prisma.worker_schedule.updateMany as any) = async () => ({ count: 1 });

    const resA = await executeStatusRoute("BKG-2001", { status: "Completed" }, validWorkerToken);

    assert(resA.status === 200, "Scenario A.1: Successful completion returns HTTP 200 OK");
    assert(resA.body.success === true, "Scenario A.2: Response indicates success");
    assert(resA.body.data.work_status === "Completed", "Scenario A.3: Response confirms work_status is Completed");
    assert(resA.body.data.is_tracking_active === false, "Scenario A.4: Response confirms location tracking stopped");
    assert(scenarioABegin === true, "Scenario A.5: Interactive transaction initiated");
    assert(scenarioACommit === true, "Scenario A.6: Transaction committed successfully");
    assert(scenarioARollback === false, "Scenario A.7: No transaction rollback occurred");
    assert(scenarioAEvents.indexOf("ASSIGNMENT_UPDATE") < scenarioAEvents.indexOf("BOOKING_UPDATE"),
      "Scenario A.8: Assignment update executed before booking update");
    assert(scenarioAEvents.indexOf("BOOKING_UPDATE") < scenarioAEvents.indexOf("TRACKING_DEACTIVATE"),
      "Scenario A.9: Booking update executed before tracking deactivation");
    assert(scenarioAEvents.indexOf("TRACKING_DEACTIVATE") < scenarioAEvents.indexOf("TX_COMMIT"),
      "Scenario A.10: All 3 writes occurred BEFORE transaction commit");
    assert(scenarioAAssignmentArgs.where.booking_id === "BKG-2001" && scenarioAAssignmentArgs.data.work_status === "Completed",
      "Scenario A.11: Assignment updated with correct booking_id and Completed status");
    assert(scenarioABookingArgs.where.booking_id === "BKG-2001" && scenarioABookingArgs.data.status === "Completed",
      "Scenario A.12: Booking updated with correct booking_id and Completed status");
    assert(scenarioATrackingQuery.includes("is_active = FALSE") && scenarioATrackingQuery.includes("tracking_status = 'Completed'"),
      "Scenario A.13: Tracking query deactivates tracking and marks tracking_status Completed");
    assert(scenarioATrackingParams[0] === "BKG-2001" && scenarioATrackingParams[1] === "ASG-1001",
      "Scenario A.14: Tracking deactivation targeted correct booking_id and assignment_id");

    console.log("\n--- SCENARIO B: Assignment Update Failure ---");

    let scenarioBBookingCalled: any = false;
    let scenarioBTrackingCalled: any = false;
    let scenarioBRollback: any = false;

    (prisma.$transaction as any) = async (callback: (tx: any) => Promise<any>) => {
      const mockTx = {
        assignment: {
          update: async () => {
            throw new Error("Database error: assignment row locked by concurrent transaction");
          }
        },
        booking: {
          update: async () => {
            scenarioBBookingCalled = true;
          }
        },
        $executeRawUnsafe: async () => {
          scenarioBTrackingCalled = true;
        }
      };

      try {
        return await callback(mockTx);
      } catch (err) {
        scenarioBRollback = true;
        throw err;
      }
    };

    const resB = await executeStatusRoute("BKG-2001", { status: "Completed" }, validWorkerToken);

    assert(resB.status === 500, "Scenario B.1: Failure returns HTTP 500 error");
    assert(resB.body.success === false, "Scenario B.2: Response indicates failure");
    assert(resB.body.message.includes("assignment row locked"), "Scenario B.3: Error message reflects database failure");
    assert(scenarioBRollback === true, "Scenario B.4: Transaction rolled back");
    assert(scenarioBBookingCalled === false, "Scenario B.5: Booking update was never attempted");
    assert(scenarioBTrackingCalled === false, "Scenario B.6: Tracking deactivation was never attempted");

    console.log("\n--- SCENARIO C: Booking Update Failure ---");

    let scenarioCAssignmentCalled: any = false;
    let scenarioCTrackingCalled: any = false;
    let scenarioCRollback: any = false;

    (prisma.$transaction as any) = async (callback: (tx: any) => Promise<any>) => {
      const mockTx = {
        assignment: {
          update: async () => {
            scenarioCAssignmentCalled = true;
            return { assignment_id: "ASG-1001", work_status: "Completed" };
          }
        },
        booking: {
          update: async () => {
            throw new Error("Foreign key constraint violation during booking update");
          }
        },
        $executeRawUnsafe: async () => {
          scenarioCTrackingCalled = true;
        }
      };

      try {
        return await callback(mockTx);
      } catch (err) {
        scenarioCRollback = true;
        throw err;
      }
    };

    const resC = await executeStatusRoute("BKG-2001", { status: "Completed" }, validWorkerToken);

    assert(resC.status === 500, "Scenario C.1: Failure returns HTTP 500 error");
    assert(resC.body.success === false, "Scenario C.2: Response indicates failure");
    assert(scenarioCAssignmentCalled === true, "Scenario C.3: Assignment update was attempted first");
    assert(scenarioCRollback === true, "Scenario C.4: Transaction rolled back when booking update threw");
    assert(scenarioCTrackingCalled === false, "Scenario C.5: Tracking deactivation was never called");

    console.log("\n--- SCENARIO D: Tracking Deactivation Failure ---");

    let scenarioDAssignmentCalled: any = false;
    let scenarioDBookingCalled: any = false;
    let scenarioDRollback: any = false;

    (prisma.$transaction as any) = async (callback: (tx: any) => Promise<any>) => {
      const mockTx = {
        assignment: {
          update: async () => {
            scenarioDAssignmentCalled = true;
            return { assignment_id: "ASG-1001", work_status: "Completed" };
          }
        },
        booking: {
          update: async () => {
            scenarioDBookingCalled = true;
            return { booking_id: "BKG-2001", status: "Completed" };
          }
        },
        $executeRawUnsafe: async () => {
          throw new Error("Connection dropped during live tracking update");
        }
      };

      try {
        return await callback(mockTx);
      } catch (err) {
        scenarioDRollback = true;
        throw err;
      }
    };

    const resD = await executeStatusRoute("BKG-2001", { status: "Completed" }, validWorkerToken);

    assert(resD.status === 500, "Scenario D.1: Failure returns HTTP 500 error");
    assert(resD.body.success === false, "Scenario D.2: Response indicates failure");
    assert(scenarioDAssignmentCalled === true, "Scenario D.3: Assignment update was attempted");
    assert(scenarioDBookingCalled === true, "Scenario D.4: Booking update was attempted");
    assert(scenarioDRollback === true, "Scenario D.5: Transaction rolled back when tracking deactivation threw");

    console.log("\n--- SCENARIO E: Unauthorized Worker Rejection ---");

    let scenarioETxCalled: any = false;
    (prisma.$transaction as any) = async () => {
      scenarioETxCalled = true;
    };

    const resE = await executeStatusRoute("BKG-2001", { status: "Completed" }, unauthorizedWorkerToken);

    assert(resE.status === 403, "Scenario E.1: Unauthorized worker returns HTTP 403 Forbidden");
    assert(resE.body.success === false, "Scenario E.2: Response indicates forbidden");
    assert(resE.body.message.includes("Unauthorized"), "Scenario E.3: Error message indicates unauthorized assignment access");
    assert(scenarioETxCalled === false, "Scenario E.4: Transaction was NEVER initiated");

    console.log("\n--- SCENARIO F: Invalid Status Request Rejection ---");

    let scenarioFTxCalled: any = false;
    (prisma.$transaction as any) = async () => {
      scenarioFTxCalled = true;
    };

    const resF = await executeStatusRoute("BKG-2001", { status: "Finished" }, validWorkerToken);

    assert(resF.status === 400, "Scenario F.1: Invalid status returns HTTP 400 Bad Request");
    assert(resF.body.success === false, "Scenario F.2: Response indicates failure");
    assert(resF.body.message.includes("Invalid status 'Finished'"), "Scenario F.3: Error specifies invalid status name");
    assert(scenarioFTxCalled === false, "Scenario F.4: Transaction was NEVER initiated");

    console.log("\n--- SCENARIO G: Non-completion Status Transition Isolation ---");

    let scenarioGTxCalled: any = false;
    let scenarioGAssignmentUpdated: any = false;
    let scenarioGBookingUpdated: any = false;

    (prisma.assignment.findUnique as any) = async () => ({
      assignment_id: "ASG-1001",
      booking_id: "BKG-2001",
      worker_id: "WRK-001",
      work_status: "Scheduled",
      booking: { booking_id: "BKG-2001", status: "Assigned" }
    });

    (prisma.$transaction as any) = async () => {
      scenarioGTxCalled = true;
    };

    (prisma.assignment.update as any) = async (args: any) => {
      scenarioGAssignmentUpdated = true;
      return { assignment_id: "ASG-1001", work_status: args.data.work_status };
    };

    (prisma.booking.update as any) = async (args: any) => {
      scenarioGBookingUpdated = true;
      return { booking_id: "BKG-2001", status: args.data.status };
    };

    const resG = await executeStatusRoute("BKG-2001", { status: "Travelling" }, validWorkerToken);

    assert(resG.status === 200, "Scenario G.1: Status transition to Travelling succeeds with HTTP 200");
    assert(resG.body.data.work_status === "Travelling", "Scenario G.2: Response confirms Travelling status");
    assert(scenarioGTxCalled === false, "Scenario G.3: Completion transaction was NOT invoked for Travelling");
    assert(scenarioGAssignmentUpdated === true, "Scenario G.4: Existing assignment update logic preserved");
    assert(scenarioGBookingUpdated === true, "Scenario G.5: Existing booking update logic preserved");

  } finally {
    prisma.assignment.findUnique = originalFindUnique;
    prisma.$transaction = originalTransaction;
    prisma.worker_schedule.updateMany = originalUpdateMany;
    pool.query = originalPoolQuery;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end().catch(() => {});
  }

  console.log("\n===============================================================");
  console.log(`TOTAL COMPLETION TRANSACTION TESTS: ${totalTests}`);
  console.log(`PASSED: ${passedTests}`);
  console.log(`FAILED: ${totalTests - passedTests}`);
  console.log("===============================================================");

  if (totalTests !== passedTests) {
    process.exit(1);
  } else {
    process.exitCode = 0;
  }
}

runCompletionTransactionTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
