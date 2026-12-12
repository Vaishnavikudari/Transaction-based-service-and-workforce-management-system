import { describe, it, expect, vi, beforeEach } from "vitest";

const {
    mockWorkerFindMany,
    mockAttendanceFindMany,
    mockAssignmentFindMany,
    mockAssignmentGroupBy,
    mockServiceFindUnique,
    mockBookingFindUnique,
} = vi.hoisted(() => ({
    mockWorkerFindMany: vi.fn(),
    mockAttendanceFindMany: vi.fn(),
    mockAssignmentFindMany: vi.fn(),
    mockAssignmentGroupBy: vi.fn(),
    mockServiceFindUnique: vi.fn(),
    mockBookingFindUnique: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
    prisma: {
        worker: { findMany: mockWorkerFindMany },
        worker_attendance: { findMany: mockAttendanceFindMany },
        assignment: {
            findMany: mockAssignmentFindMany,
            groupBy: mockAssignmentGroupBy,
        },
        service: { findUnique: mockServiceFindUnique },
        booking: { findUnique: mockBookingFindUnique },
    },
    pool: {},
}));

import {
    validateCandidateSearchInput,
    searchCandidates,
    searchCandidatesWithDetails,
} from "../candidate.service";
import {
    searchCandidatesController,
    getBookingCandidatesController,
} from "../../controllers/owner.controller";

function createMockRes() {
    const res: any = {
        statusCode: 200,
        body: null,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: any) {
            this.body = payload;
            return this;
        },
    };
    return res;
}

describe("Engine 3 — Full Pipeline & Controller API Tests", () => {
    const mondaySchedule = [
        {
            working_days: "Mon,Tue,Wed,Thu,Fri",
            slot_start: new Date("1970-01-01T09:00:00Z"),
            slot_end: new Date("1970-01-01T18:00:00Z"),
            break_duration_minutes: 30,
            availability: "Available",
        },
    ];

    const sampleWorkers = [
        {
            worker_id: "WK-201",
            owner_id: "SO-101",
            name: "Santosh Kumar",
            phone: "+91 98450 11111",
            worker_type: "Electrician",
            is_verified: true,
            is_active: true,
            worker_skill: [{ skill_name: "Wiring & Earthing" }],
            worker_schedule: mondaySchedule,
        },
        {
            worker_id: "WK-202",
            owner_id: "SO-101",
            name: "Ravi Patil",
            phone: "+91 98450 22222",
            worker_type: "Electrician",
            is_verified: true,
            is_active: true,
            worker_skill: [{ skill_name: "Wiring & Earthing" }],
            worker_schedule: mondaySchedule,
        },
        {
            worker_id: "WK-203",
            owner_id: "SO-101",
            name: "Kiran Absent",
            phone: "+91 98450 33333",
            worker_type: "Electrician",
            is_verified: true,
            is_active: true,
            worker_skill: [{ skill_name: "Wiring & Earthing" }],
            worker_schedule: mondaySchedule,
        },
        {
            worker_id: "WK-204",
            owner_id: "SO-101",
            name: "Unverified Worker",
            phone: "+91 98450 44444",
            worker_type: "Electrician",
            is_verified: false,
            is_active: true,
            worker_skill: [{ skill_name: "Wiring & Earthing" }],
            worker_schedule: mondaySchedule,
        },
        {
            worker_id: "WK-205",
            owner_id: "SO-101",
            name: "Plumber Worker",
            phone: "+91 98450 55555",
            worker_type: "Plumber",
            is_verified: true,
            is_active: true,
            worker_skill: [{ skill_name: "Pipe Repair" }],
            worker_schedule: mondaySchedule,
        },
    ];

    beforeEach(() => {
        mockWorkerFindMany.mockReset();
        mockAttendanceFindMany.mockReset();
        mockAssignmentFindMany.mockReset();
        mockAssignmentGroupBy.mockReset();
        mockServiceFindUnique.mockReset();
        mockBookingFindUnique.mockReset();
    });

    it("validates candidate search inputs and rejects missing/invalid fields", () => {
        const valid = {
            owner_id: "SO-101",
            service_category: "Electrician",
            required_skills: ["Wiring"],
            slot_start: new Date("2026-01-12T03:30:00Z"),
            slot_end: new Date("2026-01-12T04:30:00Z"),
        };

        expect(validateCandidateSearchInput(valid)).toBe(true);
        expect(() => validateCandidateSearchInput({ ...valid, owner_id: "" })).toThrow(
            "Owner ID and service category are required"
        );
        expect(() => validateCandidateSearchInput({ ...valid, owner_id: "   " })).toThrow(
            "Owner ID and service category are required"
        );
        expect(() =>
            validateCandidateSearchInput({ ...valid, slot_start: new Date("invalid") })
        ).toThrow("Invalid slot start time");
        expect(() =>
            validateCandidateSearchInput({ ...valid, slot_end: new Date("invalid") })
        ).toThrow("Invalid slot end time");
        expect(() =>
            validateCandidateSearchInput({
                ...valid,
                slot_start: new Date("2026-01-12T05:30:00Z"),
                slot_end: new Date("2026-01-12T04:30:00Z"),
            })
        ).toThrow("Slot start time must be before slot end time");
        expect(() =>
            validateCandidateSearchInput({
                ...valid,
                slot_start: new Date("2026-01-12T04:30:00Z"),
                slot_end: new Date("2026-01-12T04:30:00Z"),
            })
        ).toThrow("Slot start time must be before slot end time");
    });

    it("returns multiple ranked eligible candidates and structured exclusion summary", async () => {
        mockWorkerFindMany.mockResolvedValue(sampleWorkers);
        mockAttendanceFindMany.mockResolvedValue([
            { worker_id: "WK-201", status: "Present" },
            { worker_id: "WK-203", status: "Absent" },
        ]);
        mockAssignmentFindMany.mockResolvedValue([]); // no conflicts
        mockAssignmentGroupBy.mockResolvedValue([
            { worker_id: "WK-201", _count: { _all: 3 } },
            { worker_id: "WK-202", _count: { _all: 1 } },
        ]);

        const req: any = {
            body: {
                owner_id: "SO-101",
                service_category: "Electrician",
                required_skills: ["Wiring & Earthing"],
                slot_start: "2026-11-25T04:30:00Z", // Wed 10:00 AM IST
                slot_end: "2026-11-25T05:30:00Z",   // Wed 11:00 AM IST
            },
        };
        const res = createMockRes();

        await searchCandidatesController(req, res);

        expect(res.statusCode).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.count).toBe(2);
        // Ascending workload: WK-202 (1 job) then WK-201 (3 jobs)
        expect(res.body.candidates.map((c: any) => c.worker_id)).toEqual([
            "WK-202",
            "WK-201",
        ]);
        expect(res.body.candidates[0]).toMatchObject({
            worker_id: "WK-202",
            worker_name: "Ravi Patil",
            workload_jobs: 1,
            rank: 1,
            matched_skills: ["Wiring & Earthing"],
        });
        expect(res.body.candidates[0].schedule_fit.matched).toBe(true);

        expect(res.body.exclusion_summary).toEqual({
            total_evaluated: 5,
            eligible_count: 2,
            excluded_count: 3,
            reasons: {
                unverified: 1,
                inactive: 0,
                absent: 1,
                category_mismatch: 1,
                skill_mismatch: 0,
                outside_schedule: 0,
                overlapping_assignment: 0,
            },
        });
        // Ensure sensitive phone field is not exposed in excluded summary
        expect(res.body.excluded[0].phone).toBeUndefined();
    });

    it("handles zero eligible candidates and single eligible candidate cleanly", async () => {
        mockWorkerFindMany.mockResolvedValue([sampleWorkers[0]]);
        mockAttendanceFindMany.mockResolvedValue([]);
        mockAssignmentFindMany.mockResolvedValue([]);
        mockAssignmentGroupBy.mockResolvedValue([]);

        const singleResult = await searchCandidates({
            owner_id: "SO-101",
            service_category: "Electrician",
            required_skills: ["Wiring"],
            slot_start: new Date("2026-11-25T04:30:00Z"),
            slot_end: new Date("2026-11-25T05:30:00Z"),
        });

        expect(singleResult).toHaveLength(1);
        expect(singleResult[0]!.workload_jobs).toBe(0);

        const emptyResult = await searchCandidatesWithDetails({
            owner_id: "SO-101",
            service_category: "Plumber",
            required_skills: [],
            slot_start: new Date("2026-11-25T04:30:00Z"),
            slot_end: new Date("2026-11-25T05:30:00Z"),
        });

        expect(emptyResult.candidates).toEqual([]);
        expect(emptyResult.exclusion_summary.excluded_count).toBe(1);
        expect(emptyResult.exclusion_summary.reasons.category_mismatch).toBe(1);
    });

    it("resolves category from SERVICE record when service_id is passed and rejects invalid input with 400", async () => {
        const badReq: any = {
            body: {
                owner_id: "",
                service_category: "Electrician",
                slot_start: "2026-11-25T04:30:00Z",
                slot_end: "2026-11-25T05:30:00Z",
            },
        };
        const badRes = createMockRes();
        await searchCandidatesController(badReq, badRes);
        expect(badRes.statusCode).toBe(400);
        expect(badRes.body.success).toBe(false);

        mockServiceFindUnique.mockResolvedValue({
            service_id: "SRV-301",
            owner_id: "SO-101",
            service_category: "Electrician",
        });
        mockWorkerFindMany.mockResolvedValue([sampleWorkers[0]]);
        mockAttendanceFindMany.mockResolvedValue([]);
        mockAssignmentFindMany.mockResolvedValue([]);
        mockAssignmentGroupBy.mockResolvedValue([]);

        const srvReq: any = {
            body: {
                owner_id: "SO-101",
                service_id: "SRV-301",
                required_skills: [],
                slot_start: "2026-11-25T04:30:00Z",
                slot_end: "2026-11-25T05:30:00Z",
            },
        };
        const srvRes = createMockRes();
        await searchCandidatesController(srvReq, srvRes);
        expect(srvRes.statusCode).toBe(200);
        expect(srvRes.body.resolved_category).toBe("Electrician");
        expect(srvRes.body.count).toBe(1);
    });

    it("evaluates candidates for a booking via getBookingCandidatesController", async () => {
        mockBookingFindUnique.mockResolvedValue({
            booking_id: "BK-806",
            owner_id: "SO-101",
            service_id: "SRV-301",
            slot_start: new Date("2026-11-25T04:30:00Z"),
            slot_end: new Date("2026-11-25T05:30:00Z"),
            service: { service_category: "Electrician" },
        });
        mockServiceFindUnique.mockResolvedValue({
            service_id: "SRV-301",
            owner_id: "SO-101",
            service_category: "Electrician",
        });
        mockWorkerFindMany.mockResolvedValue([sampleWorkers[0], sampleWorkers[1]]);
        mockAttendanceFindMany.mockResolvedValue([]);
        mockAssignmentFindMany.mockResolvedValue([]);
        mockAssignmentGroupBy.mockResolvedValue([
            { worker_id: "WK-201", _count: { _all: 2 } },
            { worker_id: "WK-202", _count: { _all: 2 } },
        ]);

        const req: any = {
            params: { booking_id: "BK-806" },
            query: { owner_id: "SO-101" },
        };
        const res = createMockRes();

        await getBookingCandidatesController(req, res);

        expect(res.statusCode).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.booking_id).toBe("BK-806");
        // Deterministic tie-breaker: WK-201 before WK-202 when both have 2 jobs
        expect(res.body.candidates.map((c: any) => c.worker_id)).toEqual([
            "WK-201",
            "WK-202",
        ]);
    });

    it("handles database errors cleanly with 500 response", async () => {
        mockWorkerFindMany.mockRejectedValue(new Error("DB connection lost"));

        const req: any = {
            body: {
                owner_id: "SO-101",
                service_category: "Electrician",
                required_skills: [],
                slot_start: "2026-11-25T04:30:00Z",
                slot_end: "2026-11-25T05:30:00Z",
            },
        };
        const res = createMockRes();

        await searchCandidatesController(req, res);

        expect(res.statusCode).toBe(500);
        expect(res.body).toEqual({
            success: false,
            message: "Failed to search candidates",
        });
    });

    it("enforces owner-level authorization and handles missing/invalid booking IDs", async () => {
        // Missing booking on GET /requests/:booking_id/candidates -> 404
        mockBookingFindUnique.mockResolvedValueOnce(null);
        const notFoundRes = createMockRes();
        await getBookingCandidatesController(
            { params: { booking_id: "BK-MISSING" }, query: { owner_id: "SO-101" } } as any,
            notFoundRes
        );
        expect(notFoundRes.statusCode).toBe(404);

        // Invalid empty booking_id -> 400
        const badIdRes = createMockRes();
        await getBookingCandidatesController(
            { params: {}, query: { owner_id: "SO-101" } } as any,
            badIdRes
        );
        expect(badIdRes.statusCode).toBe(400);

        // Wrong owner attempting to read another owner's booking candidates -> 403
        mockBookingFindUnique.mockResolvedValueOnce({
            booking_id: "BK-999",
            owner_id: "SO-102",
            service_id: "SRV-302",
            slot_start: new Date("2026-11-25T04:30:00Z"),
            slot_end: new Date("2026-11-25T05:30:00Z"),
            service: { service_category: "Electrician" },
        });
        const forbiddenRes = createMockRes();
        await getBookingCandidatesController(
            { params: { booking_id: "BK-999" }, query: { owner_id: "SO-101" } } as any,
            forbiddenRes
        );
        expect(forbiddenRes.statusCode).toBe(403);
        expect(forbiddenRes.body.success).toBe(false);
    });
});
