import { describe, it, expect, vi } from "vitest";

vi.mock("../../config/prisma", () => ({
    prisma: {},
    pool: {},
}));

import {
    quickSort,
    defaultCandidateComparator,
    createWorkloadComparator,
} from "../candidate.service";

describe("Engine 3 — DSA 5: Quick Sort (Comparator & Deterministic Tie-Breaking)", () => {
    it("sorts candidates in ascending workload order with deterministic worker_id tie-breaking", () => {
        const input = [
            { worker_id: "WK-203", workload_jobs: 4 },
            { worker_id: "WK-202", workload_jobs: 2 },
            { worker_id: "WK-201", workload_jobs: 2 },
        ];

        const sorted = quickSort(input, defaultCandidateComparator);

        expect(sorted.map(w => w.worker_id)).toEqual(["WK-201", "WK-202", "WK-203"]);
        // Input array is not mutated
        expect(input.map(w => w.worker_id)).toEqual(["WK-203", "WK-202", "WK-201"]);
    });

    it("supports descending workload order with deterministic worker_id tie-breaking", () => {
        const input = [
            { worker_id: "WK-201", workload_jobs: 2 },
            { worker_id: "WK-203", workload_jobs: 4 },
            { worker_id: "WK-202", workload_jobs: 2 },
        ];

        const descComparator = createWorkloadComparator("desc");
        const sorted = quickSort(input, descComparator);

        expect(sorted.map(w => w.worker_id)).toEqual(["WK-203", "WK-201", "WK-202"]);
    });

    it("handles empty and single-element arrays", () => {
        expect(quickSort([], defaultCandidateComparator)).toEqual([]);
        expect(
            quickSort([{ worker_id: "WK-201", workload_jobs: 1 }], defaultCandidateComparator)
        ).toEqual([{ worker_id: "WK-201", workload_jobs: 1 }]);
    });

    it("handles equal workloads and duplicate workload values deterministically", () => {
        const input = [
            { worker_id: "WK-205", workload_jobs: 3 },
            { worker_id: "WK-201", workload_jobs: 3 },
            { worker_id: "WK-204", workload_jobs: 1 },
            { worker_id: "WK-202", workload_jobs: 3 },
            { worker_id: "WK-203", workload_jobs: 1 },
        ];

        const sorted = quickSort(input, defaultCandidateComparator);
        expect(sorted.map(w => w.worker_id)).toEqual([
            "WK-203",
            "WK-204",
            "WK-201",
            "WK-202",
            "WK-205",
        ]);
    });

    it("handles already-sorted and reverse-sorted arrays", () => {
        const alreadySorted = [
            { worker_id: "WK-201", workload_jobs: 0 },
            { worker_id: "WK-202", workload_jobs: 1 },
            { worker_id: "WK-203", workload_jobs: 2 },
            { worker_id: "WK-204", workload_jobs: 5 },
        ];

        const reverseSorted = [...alreadySorted].reverse();

        expect(quickSort(alreadySorted, defaultCandidateComparator)).toEqual(alreadySorted);
        expect(quickSort(reverseSorted, defaultCandidateComparator)).toEqual(alreadySorted);
    });

    it("handles large arrays efficiently and accurately", () => {
        const largeInput = Array.from({ length: 1000 }, (_, i) => ({
            worker_id: `WK-${String(1000 - i).padStart(4, "0")}`,
            workload_jobs: (999 - i) % 15,
        }));

        const sorted = quickSort(largeInput, defaultCandidateComparator);
        expect(sorted).toHaveLength(1000);

        for (let i = 1; i < sorted.length; i++) {
            expect(defaultCandidateComparator(sorted[i - 1]!, sorted[i]!)).toBeLessThanOrEqual(0);
        }
    });

    it("produces identical deterministic order across repeated executions and large workload values", () => {
        const input = [
            { worker_id: "WK-204", workload_jobs: 10000 },
            { worker_id: "WK-203", workload_jobs: 1 },
            { worker_id: "WK-202", workload_jobs: 1 },
            { worker_id: "WK-201", workload_jobs: 0 },
        ];

        const first = quickSort(input, defaultCandidateComparator);
        const second = quickSort(input, defaultCandidateComparator);
        const third = quickSort(input, defaultCandidateComparator);

        expect(first.map(w => w.worker_id)).toEqual(["WK-201", "WK-202", "WK-203", "WK-204"]);
        expect(second).toEqual(first);
        expect(third).toEqual(first);
    });
});
