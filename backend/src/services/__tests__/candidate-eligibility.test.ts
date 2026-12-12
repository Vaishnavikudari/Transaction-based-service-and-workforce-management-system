import { describe, it, expect, vi } from "vitest";

vi.mock("../../config/prisma", () => ({
    prisma: {
        worker_attendance: {
            findMany: vi.fn(),
        },
    },
    pool: {},
}));

import { prisma } from "../../config/prisma";
import {
    linearFilterWorkersBySkills,
    filterWorkersByAttendance,
    filterWorkersByEligibility,
    fetchWorkerAttendanceMap,
    isAttendanceEligible,
    getMatchedSkills,
} from "../candidate.service";

describe("Engine 3 — DSA 2: Linear Filtering (Skills, Eligibility & Attendance)", () => {
    const baseWorkers = [
        {
            worker_id: "WK-201",
            owner_id: "SO-101",
            name: "Santosh Kumar",
            worker_type: "Electrician",
            is_verified: true,
            is_active: true,
            worker_skill: [{ skill_name: "Wiring" }, { skill_name: "Installation" }],
        },
        {
            worker_id: "WK-202",
            owner_id: "SO-101",
            name: "Ravi Patil",
            worker_type: "Electrician",
            is_verified: false,
            is_active: true,
            worker_skill: [{ skill_name: "Wiring" }, { skill_name: "Installation" }],
        },
        {
            worker_id: "WK-203",
            owner_id: "SO-101",
            name: "Kiran Joshi",
            worker_type: "Electrician",
            is_verified: true,
            is_active: false,
            worker_skill: [{ skill_name: "Wiring" }, { skill_name: "Installation" }],
        },
        {
            worker_id: "WK-204",
            owner_id: "SO-102",
            name: "Prakash Rao",
            worker_type: "Electrician",
            is_verified: true,
            is_active: true,
            worker_skill: [{ skill_name: "Wiring" }, { skill_name: "Installation" }],
        },
        {
            worker_id: "WK-205",
            owner_id: "SO-101",
            name: "Mahesh Kulkarni",
            worker_type: "Electrician",
            is_verified: true,
            is_active: true,
            worker_skill: [{ skill_name: "Wiring" }],
        },
        {
            worker_id: "WK-206",
            owner_id: "SO-101",
            name: "Suresh Naik",
            worker_type: "Plumber",
            is_verified: true,
            is_active: true,
            worker_skill: [{ skill_name: "Pipe Repair" }],
        },
    ];

    it("retains verified, active workers matching owner, category, and skills", () => {
        const { eligible } = filterWorkersByEligibility(baseWorkers, {
            owner_id: "SO-101",
            service_category: "Electrician",
            required_skills: ["Wiring", "Installation"],
        });

        expect(eligible.map(w => w.worker_id)).toEqual(["WK-201"]);
    });

    it("excludes unverified workers and records 'unverified' reason", () => {
        const { eligible, excluded } = filterWorkersByEligibility(baseWorkers, {
            owner_id: "SO-101",
            service_category: "Electrician",
            required_skills: ["Wiring"],
        });

        expect(eligible.map(w => w.worker_id)).not.toContain("WK-202");
        expect(excluded.find(e => e.worker_id === "WK-202")?.reason).toBe("unverified");
    });

    it("excludes inactive workers and records 'inactive' reason", () => {
        const { eligible, excluded } = filterWorkersByEligibility(baseWorkers, {
            owner_id: "SO-101",
            service_category: "Electrician",
            required_skills: ["Wiring"],
        });

        expect(eligible.map(w => w.worker_id)).not.toContain("WK-203");
        expect(excluded.find(e => e.worker_id === "WK-203")?.reason).toBe("inactive");
    });

    it("excludes workers belonging to a different service owner", () => {
        const { eligible } = filterWorkersByEligibility(baseWorkers, {
            owner_id: "SO-101",
            service_category: "Electrician",
            required_skills: ["Wiring"],
        });

        expect(eligible.map(w => w.worker_id)).not.toContain("WK-204");
    });

    it("excludes workers missing any required skill and records 'skill_mismatch'", () => {
        const { eligible, excluded } = filterWorkersByEligibility(baseWorkers, {
            owner_id: "SO-101",
            service_category: "Electrician",
            required_skills: ["Wiring", "Installation"],
        });

        expect(eligible.map(w => w.worker_id)).not.toContain("WK-205");
        expect(excluded.find(e => e.worker_id === "WK-205")?.reason).toBe("skill_mismatch");
    });

    it("supports skill matching with '&', commas, case-insensitivity, and whole-word matching", () => {
        const skilledWorkers = [
            {
                worker_id: "W-1",
                worker_skill: [{ skill_name: "Wiring & Earthing" }],
            },
            {
                worker_id: "W-2",
                worker_skill: [{ skill_name: "Rewiring" }], // should NOT falsely match 'wiring' as whole word
            },
        ];

        const matched = linearFilterWorkersBySkills(skilledWorkers, ["wiring, earthing"]);
        expect(matched.map(w => w.worker_id)).toEqual(["W-1"]);
        expect(getMatchedSkills(skilledWorkers[0]!.worker_skill, ["wiring & earthing"])).toEqual([
            "Wiring & Earthing",
        ]);
    });

    it("excludes workers marked Absent, On_Leave, or Inactive in attendance", () => {
        const attendanceMap = new Map<string, string>([
            ["W-PRESENT", "Present"],
            ["W-ABSENT", "Absent"],
            ["W-LEAVE", "On_Leave"],
            ["W-INACTIVE", "Inactive"],
            // W-MISSING intentionally has no attendance row (e.g., future booking date)
        ]);

        const workers = [
            { worker_id: "W-PRESENT", owner_id: "SO-101", worker_type: "Electrician", is_verified: true, is_active: true, worker_skill: [] },
            { worker_id: "W-ABSENT", owner_id: "SO-101", worker_type: "Electrician", is_verified: true, is_active: true, worker_skill: [] },
            { worker_id: "W-LEAVE", owner_id: "SO-101", worker_type: "Electrician", is_verified: true, is_active: true, worker_skill: [] },
            { worker_id: "W-INACTIVE", owner_id: "SO-101", worker_type: "Electrician", is_verified: true, is_active: true, worker_skill: [] },
            { worker_id: "W-MISSING", owner_id: "SO-101", worker_type: "Electrician", is_verified: true, is_active: true, worker_skill: [] },
        ];

        const filtered = filterWorkersByAttendance(workers, attendanceMap);
        expect(filtered.map(w => w.worker_id)).toEqual(["W-PRESENT", "W-MISSING"]);

        const { eligible, excluded } = filterWorkersByEligibility(workers, {
            owner_id: "SO-101",
            service_category: "Electrician",
            required_skills: [],
            attendanceMap,
        });

        expect(eligible.map(w => w.worker_id)).toEqual(["W-PRESENT", "W-MISSING"]);
        expect(excluded.find(e => e.worker_id === "W-ABSENT")?.reason).toBe("absent");
        expect(excluded.find(e => e.worker_id === "W-LEAVE")?.reason).toBe("absent");
        expect(excluded.find(e => e.worker_id === "W-INACTIVE")?.reason).toBe("absent");
        expect(isAttendanceEligible(undefined)).toBe(true);
        expect(isAttendanceEligible("Present")).toBe(true);
        expect(isAttendanceEligible("Absent")).toBe(false);
    });

    it("retains workers with extra skills, excludes workers with no skills when required, and allows empty required skills", () => {
        const workers = [
            {
                worker_id: "W-EXTRA",
                worker_skill: [
                    { skill_name: "Wiring" },
                    { skill_name: "Installation" },
                    { skill_name: "Earthing" },
                ],
            },
            {
                worker_id: "W-EMPTY-SKILLS",
                worker_skill: [],
            },
        ];

        // Worker with extra skills is retained
        expect(
            linearFilterWorkersBySkills(workers, ["Wiring", "Installation"]).map(
                w => w.worker_id
            )
        ).toEqual(["W-EXTRA"]);

        // Empty required skills retains all workers per project policy
        expect(
            linearFilterWorkersBySkills(workers, []).map(w => w.worker_id)
        ).toEqual(["W-EXTRA", "W-EMPTY-SKILLS"]);
    });

    it("queries attendance using the booking's IST calendar date so different-date attendance does not block", async () => {
        const findManyMock = prisma.worker_attendance.findMany as ReturnType<typeof vi.fn>;
        findManyMock.mockResolvedValueOnce([]);

        // 2026-11-04T19:00:00Z is 2026-11-05 00:30 IST
        const map = await fetchWorkerAttendanceMap(
            ["WK-201"],
            new Date("2026-11-04T19:00:00Z")
        );

        expect(findManyMock).toHaveBeenCalledWith({
            where: {
                worker_id: { in: ["WK-201"] },
                attendance_date: new Date("2026-11-05T00:00:00.000Z"),
            },
            select: { worker_id: true, status: true },
        });
        expect(map.size).toBe(0);
    });
});
