import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockAssignmentFindMany } = vi.hoisted(() => ({
    mockAssignmentFindMany: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
    prisma: {
        assignment: {
            findMany: mockAssignmentFindMany,
        },
    },
    pool: {},
}));

import {
    filterWorkersByBookingConflicts,
    hasIntervalOverlap,
    ACTIVE_WORKLOAD_BOOKING_STATUSES,
} from "../candidate.service";

interface MockBookingRow {
    worker_id: string;
    booking: {
        slot_start: Date;
        slot_end: Date;
        status: string;
    };
}

function simulatePrismaConflictQuery(
    storedAssignments: MockBookingRow[],
    where: any
) {
    const workerIds: string[] = where.worker_id.in;
    const reqEnd: Date = where.booking.slot_start.lt;
    const reqStart: Date = where.booking.slot_end.gt;
    const allowedStatuses: string[] = where.booking.status.in;

    return storedAssignments
        .filter(
            a =>
                workerIds.includes(a.worker_id) &&
                allowedStatuses.includes(a.booking.status) &&
                a.booking.slot_start < reqEnd &&
                a.booking.slot_end > reqStart
        )
        .map(a => ({ worker_id: a.worker_id }));
}

describe("Engine 3 — Booking Conflict Detection [start, end)", () => {
    beforeEach(() => {
        mockAssignmentFindMany.mockReset();
    });

    it("implements exact half-open [start, end) interval overlap semantics", () => {
        const aStart = new Date("2026-11-03T10:00:00Z");
        const aEnd = new Date("2026-11-03T11:00:00Z");

        // 1. Exact same interval -> overlap
        expect(
            hasIntervalOverlap(
                aStart,
                aEnd,
                new Date("2026-11-03T10:00:00Z"),
                new Date("2026-11-03T11:00:00Z")
            )
        ).toBe(true);

        // 2. Partial overlap -> overlap
        expect(
            hasIntervalOverlap(
                aStart,
                aEnd,
                new Date("2026-11-03T10:30:00Z"),
                new Date("2026-11-03T11:30:00Z")
            )
        ).toBe(true);

        // 3. Contained interval -> overlap
        expect(
            hasIntervalOverlap(
                aStart,
                aEnd,
                new Date("2026-11-03T10:15:00Z"),
                new Date("2026-11-03T10:45:00Z")
            )
        ).toBe(true);

        // 4. Adjacent intervals -> NO overlap
        expect(
            hasIntervalOverlap(
                aStart,
                aEnd,
                new Date("2026-11-03T11:00:00Z"),
                new Date("2026-11-03T12:00:00Z")
            )
        ).toBe(false);
        expect(
            hasIntervalOverlap(
                aStart,
                aEnd,
                new Date("2026-11-03T09:00:00Z"),
                new Date("2026-11-03T10:00:00Z")
            )
        ).toBe(false);
    });

    it("detects conflicts for exact, partial, and contained intervals while allowing adjacent, completed, cancelled, and different-date bookings", async () => {
        const storedAssignments: MockBookingRow[] = [
            // Exact same interval (Assigned) -> conflict
            {
                worker_id: "WK-EXACT",
                booking: {
                    slot_start: new Date("2026-11-03T10:00:00Z"),
                    slot_end: new Date("2026-11-03T11:00:00Z"),
                    status: "Assigned",
                },
            },
            // Partial overlap (In_Progress) -> conflict
            {
                worker_id: "WK-PARTIAL",
                booking: {
                    slot_start: new Date("2026-11-03T09:30:00Z"),
                    slot_end: new Date("2026-11-03T10:30:00Z"),
                    status: "In_Progress",
                },
            },
            // Contained interval (Pending) -> conflict
            {
                worker_id: "WK-CONTAINED",
                booking: {
                    slot_start: new Date("2026-11-03T10:15:00Z"),
                    slot_end: new Date("2026-11-03T10:45:00Z"),
                    status: "Pending",
                },
            },
            // Adjacent interval (09:00–10:00) -> NO conflict
            {
                worker_id: "WK-ADJACENT",
                booking: {
                    slot_start: new Date("2026-11-03T09:00:00Z"),
                    slot_end: new Date("2026-11-03T10:00:00Z"),
                    status: "Assigned",
                },
            },
            // Completed booking overlapping -> NO conflict
            {
                worker_id: "WK-COMPLETED",
                booking: {
                    slot_start: new Date("2026-11-03T10:00:00Z"),
                    slot_end: new Date("2026-11-03T11:00:00Z"),
                    status: "Completed",
                },
            },
            // Cancelled booking overlapping -> NO conflict
            {
                worker_id: "WK-CANCELLED",
                booking: {
                    slot_start: new Date("2026-11-03T10:00:00Z"),
                    slot_end: new Date("2026-11-03T11:00:00Z"),
                    status: "Cancelled",
                },
            },
            // Different date -> NO conflict
            {
                worker_id: "WK-DIFF-DATE",
                booking: {
                    slot_start: new Date("2026-11-04T10:00:00Z"),
                    slot_end: new Date("2026-11-04T11:00:00Z"),
                    status: "Assigned",
                },
            },
        ];

        mockAssignmentFindMany.mockImplementation(async ({ where }: any) => {
            expect(where.booking.status.in).toEqual([...ACTIVE_WORKLOAD_BOOKING_STATUSES]);
            return simulatePrismaConflictQuery(storedAssignments, where);
        });

        const workers = [
            { worker_id: "WK-EXACT" },
            { worker_id: "WK-PARTIAL" },
            { worker_id: "WK-CONTAINED" },
            { worker_id: "WK-ADJACENT" },
            { worker_id: "WK-COMPLETED" },
            { worker_id: "WK-CANCELLED" },
            { worker_id: "WK-DIFF-DATE" },
            { worker_id: "WK-FREE" },
        ];

        const result = await filterWorkersByBookingConflicts(
            workers,
            new Date("2026-11-03T10:00:00Z"),
            new Date("2026-11-03T11:00:00Z")
        );

        expect(result.map(w => w.worker_id)).toEqual([
            "WK-ADJACENT",
            "WK-COMPLETED",
            "WK-CANCELLED",
            "WK-DIFF-DATE",
            "WK-FREE",
        ]);
    });

    it("returns empty array immediately when input worker list is empty", async () => {
        const result = await filterWorkersByBookingConflicts(
            [],
            new Date("2026-11-03T10:00:00Z"),
            new Date("2026-11-03T11:00:00Z")
        );

        expect(result).toEqual([]);
        expect(mockAssignmentFindMany).not.toHaveBeenCalled();
    });
});
