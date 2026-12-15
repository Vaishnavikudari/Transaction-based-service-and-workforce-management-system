import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockAssignmentGroupBy } = vi.hoisted(() => ({
    mockAssignmentGroupBy: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
    prisma: {
        assignment: {
            groupBy: mockAssignmentGroupBy,
        },
    },
    pool: {},
}));

import {
    aggregateWorkerWorkloads,
    calculateAndRankWorkers,
    ACTIVE_WORKLOAD_BOOKING_STATUSES,
} from "../candidate.service";

interface MockAssignmentRecord {
    worker_id: string;
    booking_status: "Pending" | "Assigned" | "In_Progress" | "Completed" | "Cancelled";
}

function simulatePrismaGroupBy(records: MockAssignmentRecord[], where: any) {
    const workerIds: string[] = where.worker_id.in;
    const allowedStatuses: string[] = where.booking.status.in;
    const counts = new Map<string, number>();

    for (const r of records) {
        if (workerIds.includes(r.worker_id) && allowedStatuses.includes(r.booking_status)) {
            counts.set(r.worker_id, (counts.get(r.worker_id) ?? 0) + 1);
        }
    }

    return Array.from(counts.entries()).map(([worker_id, count]) => ({
        worker_id,
        _count: { _all: count },
    }));
}

describe("Engine 3 — DSA 4: Aggregation (Active Assignment Workload)", () => {
    beforeEach(() => {
        mockAssignmentGroupBy.mockReset();
    });

    it("counts zero, one, and multiple active jobs accurately across workers", async () => {
        const dbAssignments: MockAssignmentRecord[] = [
            { worker_id: "WK-201", booking_status: "Assigned" },
            { worker_id: "WK-202", booking_status: "Pending" },
            { worker_id: "WK-202", booking_status: "Assigned" },
            { worker_id: "WK-202", booking_status: "In_Progress" },
        ];

        mockAssignmentGroupBy.mockImplementation(async ({ where }: any) => {
            expect(where.booking.status.in).toEqual([...ACTIVE_WORKLOAD_BOOKING_STATUSES]);
            return simulatePrismaGroupBy(dbAssignments, where);
        });

        const workers = [
            { worker_id: "WK-201" },
            { worker_id: "WK-202" },
            { worker_id: "WK-203" }, // 0 assignments
        ];

        const ranked = await calculateAndRankWorkers(workers);

        const byId = new Map(ranked.map(w => [w.worker_id, w.workload_jobs]));
        expect(byId.get("WK-203")).toBe(0);
        expect(byId.get("WK-201")).toBe(1);
        expect(byId.get("WK-202")).toBe(3);
    });

    it("excludes Completed and Cancelled bookings while retaining zero-job workers", async () => {
        const dbAssignments: MockAssignmentRecord[] = [
            { worker_id: "WK-201", booking_status: "Completed" },
            { worker_id: "WK-201", booking_status: "Cancelled" },
            { worker_id: "WK-202", booking_status: "Completed" },
            { worker_id: "WK-202", booking_status: "In_Progress" },
        ];

        mockAssignmentGroupBy.mockImplementation(async ({ where }: any) => {
            expect(where.booking.status.in).not.toContain("Completed");
            expect(where.booking.status.in).not.toContain("Cancelled");
            return simulatePrismaGroupBy(dbAssignments, where);
        });

        const workloadMap = await aggregateWorkerWorkloads(["WK-201", "WK-202", "WK-203"]);

        expect(workloadMap.get("WK-201") ?? 0).toBe(0);
        expect(workloadMap.get("WK-202") ?? 0).toBe(1);
        expect(workloadMap.get("WK-203") ?? 0).toBe(0);

        const ranked = await calculateAndRankWorkers([
            { worker_id: "WK-202" },
            { worker_id: "WK-201" },
            { worker_id: "WK-203" },
        ]);

        expect(ranked.map(w => ({ id: w.worker_id, jobs: w.workload_jobs }))).toEqual([
            { id: "WK-201", jobs: 0 },
            { id: "WK-203", jobs: 0 },
            { id: "WK-202", jobs: 1 },
        ]);
    });

    it("handles an empty worker array without calling Prisma", async () => {
        const ranked = await calculateAndRankWorkers([]);
        expect(ranked).toEqual([]);
        expect(mockAssignmentGroupBy).not.toHaveBeenCalled();
    });
});
