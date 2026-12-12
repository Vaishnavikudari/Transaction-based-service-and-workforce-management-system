import { describe, it, expect, vi } from "vitest";

vi.mock("../../config/prisma", () => ({
    prisma: {},
    pool: {},
}));

import {
    getISTMinutes,
    getScheduleMinutes,
    linearScanWorkersBySchedule,
} from "../candidate.service";

describe("Engine 3 — DSA 3: Linear Scan (Schedule, Working Days, Break & Cross-Midnight)", () => {
    it("converts UTC booking Date to IST minutes and DB TIME to schedule minutes", () => {
        const bookingTime = new Date("2026-01-12T03:30:00Z"); // 9:00 AM IST
        const scheduleTime = new Date("1970-01-01T09:00:00Z");
        expect(getISTMinutes(bookingTime)).toBe(540);
        expect(getScheduleMinutes(scheduleTime)).toBe(540);
    });

    it("retains worker when working day and hours cover the booking slot", () => {
        const workers = [
            {
                worker_id: "W1",
                worker_schedule: [{
                    working_days: "Mon,Tue,Wed,Thu,Fri",
                    slot_start: new Date("1970-01-01T09:00:00Z"),
                    slot_end: new Date("1970-01-01T18:00:00Z"),
                    availability: "Available",
                }],
            },
            {
                worker_id: "W2",
                worker_schedule: [{
                    working_days: "Mon,Tue,Wed,Thu,Fri",
                    slot_start: new Date("1970-01-01T12:00:00Z"),
                    slot_end: new Date("1970-01-01T18:00:00Z"),
                    availability: "Available",
                }],
            },
        ];

        const result = linearScanWorkersBySchedule(
            workers,
            new Date("2026-01-12T04:30:00Z"), // Mon 10:00 AM IST
            new Date("2026-01-12T05:30:00Z")  // Mon 11:00 AM IST
        );

        expect(result.map(w => w.worker_id)).toEqual(["W1"]);
    });

    it("excludes workers on a non-working day (e.g., Saturday)", () => {
        const workers = [
            {
                worker_id: "W1",
                worker_schedule: [{
                    working_days: "Mon,Tue,Wed,Thu,Fri",
                    slot_start: new Date("1970-01-01T09:00:00Z"),
                    slot_end: new Date("1970-01-01T18:00:00Z"),
                    availability: "Available",
                }],
            },
        ];

        const result = linearScanWorkersBySchedule(
            workers,
            new Date("2026-01-17T04:30:00Z"), // Sat 10:00 AM IST
            new Date("2026-01-17T05:30:00Z")  // Sat 11:00 AM IST
        );

        expect(result).toEqual([]);
    });

    it("excludes workers outside shift hours and allows exact shift start/end boundaries", () => {
        const workers = [
            {
                worker_id: "W1",
                worker_schedule: [{
                    working_days: "Mon,Tue,Wed,Thu,Fri",
                    slot_start: new Date("1970-01-01T09:00:00Z"),
                    slot_end: new Date("1970-01-01T18:00:00Z"),
                    availability: "Available",
                }],
            },
        ];

        // 08:00–09:00 IST (outside)
        expect(
            linearScanWorkersBySchedule(
                workers,
                new Date("2026-01-12T02:30:00Z"),
                new Date("2026-01-12T03:30:00Z")
            )
        ).toEqual([]);

        // 09:00–10:00 IST (exact shift start)
        expect(
            linearScanWorkersBySchedule(
                workers,
                new Date("2026-01-12T03:30:00Z"),
                new Date("2026-01-12T04:30:00Z")
            ).map(w => w.worker_id)
        ).toEqual(["W1"]);

        // 17:00–18:00 IST (exact shift end)
        expect(
            linearScanWorkersBySchedule(
                workers,
                new Date("2026-01-12T11:30:00Z"),
                new Date("2026-01-12T12:30:00Z")
            ).map(w => w.worker_id)
        ).toEqual(["W1"]);
    });

    it("excludes workers whose schedule availability is not 'Available'", () => {
        const workers = [
            {
                worker_id: "W-UNAVAIL",
                worker_schedule: [{
                    working_days: "Mon,Tue,Wed,Thu,Fri",
                    slot_start: new Date("1970-01-01T09:00:00Z"),
                    slot_end: new Date("1970-01-01T18:00:00Z"),
                    availability: "Unavailable",
                }],
            },
        ];

        expect(
            linearScanWorkersBySchedule(
                workers,
                new Date("2026-01-12T04:30:00Z"),
                new Date("2026-01-12T05:30:00Z")
            )
        ).toEqual([]);
    });

    it("enforces break_duration_minutes net capacity and rejects break-window conflict when break timing is available", () => {
        const workers = [
            {
                worker_id: "W-CAPACITY",
                worker_schedule: [{
                    working_days: "Mon,Tue,Wed,Thu,Fri",
                    slot_start: new Date("1970-01-01T09:00:00Z"),
                    slot_end: new Date("1970-01-01T11:00:00Z"), // 120 mins shift
                    break_duration_minutes: 30, // 90 mins net capacity
                    availability: "Available",
                }],
            },
            {
                worker_id: "W-BREAK-WINDOW",
                worker_schedule: [{
                    working_days: "Mon,Tue,Wed,Thu,Fri",
                    slot_start: new Date("1970-01-01T09:00:00Z"),
                    slot_end: new Date("1970-01-01T18:00:00Z"),
                    break_duration_minutes: 60,
                    break_start: new Date("1970-01-01T13:00:00Z"), // 1:00 PM IST
                    break_end: new Date("1970-01-01T14:00:00Z"),   // 2:00 PM IST
                    availability: "Available",
                }],
            },
        ];

        // 120-min booking exceeds W-CAPACITY's 90-min net shift capacity (09:00–11:00 IST)
        expect(
            linearScanWorkersBySchedule(
                [workers[0]!],
                new Date("2026-01-12T03:30:00Z"), // 09:00 IST
                new Date("2026-01-12T05:30:00Z")  // 11:00 IST
            )
        ).toEqual([]);

        // 13:15–13:45 IST overlaps W-BREAK-WINDOW's explicit break (13:00–14:00 IST)
        expect(
            linearScanWorkersBySchedule(
                [workers[1]!],
                new Date("2026-01-12T07:45:00Z"), // 13:15 IST
                new Date("2026-01-12T08:15:00Z")  // 13:45 IST
            )
        ).toEqual([]);

        // Adjacent 14:00–15:00 IST after break (13:00–14:00 IST) is allowed
        expect(
            linearScanWorkersBySchedule(
                [workers[1]!],
                new Date("2026-01-12T08:30:00Z"), // 14:00 IST
                new Date("2026-01-12T09:30:00Z")  // 15:00 IST
            ).map(w => w.worker_id)
        ).toEqual(["W-BREAK-WINDOW"]);
    });

    it("handles cross-midnight schedules and rejects cross-midnight bookings on daytime shifts", () => {
        const workers = [
            {
                worker_id: "W-DAY",
                worker_schedule: [{
                    working_days: "Mon,Tue,Wed,Thu,Fri",
                    slot_start: new Date("1970-01-01T09:00:00Z"),
                    slot_end: new Date("1970-01-01T23:30:00Z"),
                    availability: "Available",
                }],
            },
            {
                worker_id: "W-NIGHT",
                worker_schedule: [{
                    working_days: "Mon,Tue,Wed,Thu,Fri",
                    slot_start: new Date("1970-01-01T22:00:00Z"), // 10:00 PM IST
                    slot_end: new Date("1970-01-01T06:00:00Z"),   // 06:00 AM IST next day
                    availability: "Available",
                }],
            },
        ];

        // Monday 11:00 PM IST -> Tuesday 01:00 AM IST (cross-midnight)
        // 23:00 IST on Jan 12 = 17:30Z; 01:00 IST on Jan 13 = 19:30Z
        const result = linearScanWorkersBySchedule(
            workers,
            new Date("2026-01-12T17:30:00Z"),
            new Date("2026-01-12T19:30:00Z")
        );

        expect(result.map(w => w.worker_id)).toEqual(["W-NIGHT"]);
    });

    it("rejects zero-length shifts, multi-day intervals, and cross-midnight break overlaps", () => {
        const zeroLengthWorker = {
            worker_id: "W-ZERO",
            worker_schedule: [{
                working_days: "Mon,Tue,Wed,Thu,Fri",
                slot_start: new Date("1970-01-01T09:00:00Z"),
                slot_end: new Date("1970-01-01T09:00:00Z"),
                availability: "Available",
            }],
        };

        expect(
            linearScanWorkersBySchedule(
                [zeroLengthWorker],
                new Date("2026-01-12T04:30:00Z"),
                new Date("2026-01-12T05:30:00Z")
            )
        ).toEqual([]);

        const nightWorkerWithBreak = {
            worker_id: "W-NIGHT-BRK",
            worker_schedule: [{
                working_days: "Mon,Tue,Wed,Thu,Fri",
                slot_start: new Date("1970-01-01T22:00:00Z"),
                slot_end: new Date("1970-01-01T06:00:00Z"),
                break_duration_minutes: 30,
                break_start: new Date("1970-01-01T00:00:00Z"),
                break_end: new Date("1970-01-01T00:30:00Z"),
                availability: "Available",
            }],
        };

        // Cross-midnight booking 23:00 IST Jan 12 -> 01:00 IST Jan 13 overlaps 00:00–00:30 IST break
        expect(
            linearScanWorkersBySchedule(
                [nightWorkerWithBreak],
                new Date("2026-01-12T17:30:00Z"),
                new Date("2026-01-12T19:30:00Z")
            )
        ).toEqual([]);

        // Multi-day interval (> 24h) rejected even with matching clock times
        const dayWorker = {
            worker_id: "W-DAY",
            worker_schedule: [{
                working_days: "Mon,Tue,Wed,Thu,Fri",
                slot_start: new Date("1970-01-01T09:00:00Z"),
                slot_end: new Date("1970-01-01T18:00:00Z"),
                availability: "Available",
            }],
        };
        expect(
            linearScanWorkersBySchedule(
                [dayWorker],
                new Date("2026-01-12T04:30:00Z"),
                new Date("2026-01-13T05:30:00Z")
            )
        ).toEqual([]);
    });
});
