import { describe, it, expect, vi } from "vitest";

vi.mock("../../config/prisma", () => ({
    prisma: {},
    pool: {},
}));

import { linearSearchWorkersByCategory } from "../candidate.service";

describe("Engine 3 — DSA 1: Linear Search (Service Category)", () => {
    const workers = [
        { worker_id: "WK-201", worker_type: "Electrician" },
        { worker_id: "WK-202", worker_type: "Plumber" },
        { worker_id: "WK-203", worker_type: "Electrician" },
        { worker_id: "WK-204", worker_type: "Technician" },
    ];

    it("returns all workers matching the requested service category", () => {
        const result = linearSearchWorkersByCategory(workers, "Electrician");
        expect(result.map(w => w.worker_id)).toEqual(["WK-201", "WK-203"]);
    });

    it("excludes workers with a different service category", () => {
        const result = linearSearchWorkersByCategory(workers, "Plumber");
        expect(result.map(w => w.worker_id)).toEqual(["WK-202"]);
    });

    it("performs case-insensitive category matching", () => {
        const result = linearSearchWorkersByCategory(workers, "eLeCtRiCiAn");
        expect(result.map(w => w.worker_id)).toEqual(["WK-201", "WK-203"]);
    });

    it("normalizes leading, trailing, and repeated whitespace", () => {
        const messyWorkers = [
            { worker_id: "WK-301", worker_type: "  Electrician  " },
            { worker_id: "WK-302", worker_type: "Plumber" },
        ];
        const result = linearSearchWorkersByCategory(messyWorkers, "   electrician   ");
        expect(result.map(w => w.worker_id)).toEqual(["WK-301"]);
    });

    it("returns an empty array when no workers match the category", () => {
        const result = linearSearchWorkersByCategory(workers, "Carpenter");
        expect(result).toEqual([]);
    });

    it("returns an empty array for empty or whitespace-only category input", () => {
        expect(linearSearchWorkersByCategory(workers, "")).toEqual([]);
        expect(linearSearchWorkersByCategory(workers, "   ")).toEqual([]);
    });

    it("does not produce false partial-string category matches", () => {
        const extendedWorkers = [
            { worker_id: "WK-401", worker_type: "Electrician" },
            { worker_id: "WK-402", worker_type: "Electrician Helper" },
        ];
        const result = linearSearchWorkersByCategory(extendedWorkers, "Electrician");
        expect(result.map(w => w.worker_id)).toEqual(["WK-401"]);
    });
});
