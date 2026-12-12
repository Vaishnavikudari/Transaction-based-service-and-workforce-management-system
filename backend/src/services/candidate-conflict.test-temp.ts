//---------------actual Edge case 2 testing
import { prisma } from "../config/prisma";
import { filterWorkersByBookingConflicts } from "./candidate.service";

async function testCompletedBookingsDoNotBlock() {
    console.log("----- COMPLETED BOOKING EXCLUSION TEST -----");

    // WK-206 has a Completed booking from 10:00 to 10:45 UTC
    const worker206 = [{ worker_id: "WK-206" }];

    const result206 = await filterWorkersByBookingConflicts(
        worker206,
        new Date("2026-11-03T10:15:00Z"),
        new Date("2026-11-03T10:30:00Z")
    );

    console.log("WK-206 result:", result206.map(w => w.worker_id));
    console.log("Expected: WK-206 retained");

    // WK-212 has a Completed booking from 14:00 to 14:40 UTC
    const worker212 = [{ worker_id: "WK-212" }];

    const result212 = await filterWorkersByBookingConflicts(
        worker212,
        new Date("2026-11-03T14:10:00Z"),
        new Date("2026-11-03T14:20:00Z")
    );

    console.log("WK-212 result:", result212.map(w => w.worker_id));
    console.log("Expected: WK-212 retained");

    console.log("----- TEST COMPLETE -----");
}

testCompletedBookingsDoNotBlock()
    .catch(console.error)
    .finally(async () => {
        await prisma.$disconnect();
    });
























//--------------------Edge Case 2 — Cancelled and Completed bookings should not block workers.
// import { prisma } from "../config/prisma";

// async function testCancelledAndCompletedBookings() {
//     console.log("----- CANCELLED & COMPLETED BOOKING TEST -----");

//     const assignments = await prisma.assignment.findMany({
//         where: {
//             booking: {
//                 status: {
//                     in: ["Cancelled", "Completed"],
//                 },
//             },
//         },
//         select: {
//             worker_id: true,
//             booking: {
//                 select: {
//                     status: true,
//                     slot_start: true,
//                     slot_end: true,
//                 },
//             },
//         },
//         take: 20,
//     });

//     console.log("Cancelled/Completed assignments found:", assignments.length);

//     for (const assignment of assignments) {
//         console.log({
//             worker_id: assignment.worker_id,
//             status: assignment.booking.status,
//             slot_start: assignment.booking.slot_start,
//             slot_end: assignment.booking.slot_end,
//         });
//     }

//     console.log("----- TEST COMPLETE -----");
// }

// testCancelledAndCompletedBookings()
//     .catch(console.error)
//     .finally(async () => {
//         await prisma.$disconnect();
//     });

//-------------------Edge case testing
// import { prisma } from "../config/prisma";
// import { filterWorkersByBookingConflicts } from "./candidate.service";

// async function testBookingConflictFilter() {
//     console.log("----- BOOKING CONFLICT FILTER TEST -----");

//     // Worker with an existing booking ending at 11:00 UTC
//     const testWorkers = [
//         { worker_id: "WK-202" },
//     ];

//     // New booking starts exactly when the existing booking ends
//     const bookingStart = new Date("2026-11-03T11:00:00Z");
//     const bookingEnd = new Date("2026-11-03T12:00:00Z");

//     const result = await filterWorkersByBookingConflicts(
//         testWorkers,
//         bookingStart,
//         bookingEnd
//     );

//     console.log("Remaining workers:", result.map(w => w.worker_id));
//     console.log("Expected: WK-202");

//     console.log("----- TEST COMPLETE -----");
// }

// testBookingConflictFilter()
//     .catch(console.error)
//     .finally(async () => {
//         await prisma.$disconnect();
//     });









//---------------verify the real Prisma conflict query against your database.------------------------
// import { prisma } from "../config/prisma";

// async function testBookingConflictData() {
//     console.log("----- DATABASE CONFLICT TEST -----");

//     const assignments = await prisma.assignment.findMany({
//         where: {
//             booking: {
//                 status: {
//                     in: ["Pending", "Assigned", "In_Progress"],
//                 },
//             },
//         },
//         select: {
//             worker_id: true,
//             booking: {
//                 select: {
//                     slot_start: true,
//                     slot_end: true,
//                     status: true,
//                 },
//             },
//         },
//         take: 10,
//     });

//     console.log("Active assignments found:", assignments.length);

//     for (const assignment of assignments) {
//         console.log({
//             worker_id: assignment.worker_id,
//             booking_start: assignment.booking.slot_start,
//             booking_end: assignment.booking.slot_end,
//             status: assignment.booking.status,
//         });
//     }

//     console.log("----- TEST COMPLETE -----");
// }

// testBookingConflictData()
//     .catch(console.error)
//     .finally(async () => {
//         await prisma.$disconnect();
//     });



//-------------------overlapping worker is removed----------------------------------------
// import { prisma } from "../config/prisma";
// import { filterWorkersByBookingConflicts } from "./candidate.service";

// async function testBookingConflictFilter() {
//     console.log("----- BOOKING CONFLICT FILTER TEST -----");

//     // WK-202 has an existing booking on Nov 3, 09:30–11:00 UTC
//     const testWorkers = [
//         { worker_id: "WK-202" }, // Should be excluded (overlap)
//         { worker_id: "WK-203" }, // Should remain (different date)
//         { worker_id: "WK-TEST" }, // Should remain (no assignment)
//     ];

//     // Request: Nov 3, 10:00–10:30 UTC
//     const bookingStart = new Date("2026-11-03T10:00:00Z");
//     const bookingEnd = new Date("2026-11-03T10:30:00Z");

//     const result = await filterWorkersByBookingConflicts(
//         testWorkers,
//         bookingStart,
//         bookingEnd
//     );

//     console.log("Remaining workers:", result.map(w => w.worker_id));

//     console.log("Expected: WK-203, WK-TEST");
//     console.log("----- TEST COMPLETE -----");
// }

// testBookingConflictFilter()
//     .catch(console.error)
//     .finally(async () => {
//         await prisma.$disconnect();
//     });