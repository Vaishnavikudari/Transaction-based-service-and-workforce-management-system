
import {
    getISTMinutes,
    getScheduleMinutes,
    linearSearchWorkersByCategory,
    linearFilterWorkersBySkills,
    linearScanWorkersBySchedule,
} from "./candidate.service";

console.log("----- E3 LOGIC TEST -----");

// Test 1: IST conversion
const bookingTime = new Date("2026-01-12T03:30:00Z"); // 9:00 AM IST
console.log("IST minutes:", getISTMinutes(bookingTime));
console.log("Expected:", 540);

// Test 2: Schedule time conversion
const scheduleTime = new Date("1970-01-01T09:00:00Z");
console.log("Schedule minutes:", getScheduleMinutes(scheduleTime));
console.log("Expected:", 540);

// Test 3: Linear Search by service category
const workers = [
    {
        worker_id: "W1",
        worker_type: "Electrician",
        worker_skill: [
            { skill_name: "Wiring" },
            { skill_name: "Installation" },
        ],
    },
    {
        worker_id: "W2",
        worker_type: "Plumber",
        worker_skill: [
            { skill_name: "Pipe Repair" },
        ],
    },
    {
        worker_id: "W3",
        worker_type: "Electrician",
        worker_skill: [
            { skill_name: "Wiring" },
        ],
    },
];

const categoryResult = linearSearchWorkersByCategory(
    workers,
    "Electrician"
);
 
console.log(
    "Category result:",
    categoryResult.map(w => w.worker_id)
);
console.log("Expected: W1, W3");

// Test 4: Linear Filtering by required skills
const skillResult = linearFilterWorkersBySkills(
    categoryResult,
    ["Wiring", "Installation"]
);

console.log(
    "Skill result:",
    skillResult.map(w => w.worker_id)
);
console.log("Expected: W1");

// Test 5: Worker absent today is not rejected by attendance
// Attendance is intentionally not included in candidate eligibility.
const workersAvailableForFutureBooking = [
    {
        worker_id: "W1",
        worker_type: "Electrician",
        worker_skill: [
            { skill_name: "Wiring" },
            { skill_name: "Installation" },
        ],
        worker_schedule: [{
            working_days: "Mon,Tue,Wed,Thu,Fri",
            slot_start: new Date("1970-01-01T09:00:00Z"),
            slot_end: new Date("1970-01-01T18:00:00Z"),
            availability: "Available",
        }],
    },
];

const futureBookingCategoryResult = linearSearchWorkersByCategory(
    workersAvailableForFutureBooking,
    "Electrician"
);

const futureBookingSkillResult = linearFilterWorkersBySkills(
    futureBookingCategoryResult,
    ["Wiring", "Installation"]
);

console.log(
    "Future booking candidate (attendance ignored):",
    futureBookingSkillResult.map(w => w.worker_id)
);
console.log("Expected: W1");

// Test 6: Linear Scan for schedule availability
const scheduleWorkers = [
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

const scheduleResult = linearScanWorkersBySchedule(
    scheduleWorkers,
    new Date("2026-01-12T04:30:00Z"), // Monday, 10:00 AM IST
    new Date("2026-01-12T05:30:00Z")  // Monday, 11:00 AM IST
);

console.log(
    "Schedule result:",
    scheduleResult.map(w => w.worker_id)
);
console.log("Expected: W1");

// Test 7: Wrong working day (Saturday)
// Workers work Monday-Friday only.
// Booking is on Saturday, January 17, 2026.
const saturdayWorkers = [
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
            slot_start: new Date("1970-01-01T09:00:00Z"),
            slot_end: new Date("1970-01-01T18:00:00Z"),
            availability: "Available",
        }],
    },
];

const saturdayResult = linearScanWorkersBySchedule(
    saturdayWorkers,
    new Date("2026-01-17T04:30:00Z"), // Saturday, 10:00 AM IST
    new Date("2026-01-17T05:30:00Z")  // Saturday, 11:00 AM IST
);

console.log(
    "Wrong working day result:",
    saturdayResult.map(w => w.worker_id)
);
console.log("Expected: []");


// Test 8: Outside shift hours
const outsideShiftWorkers = [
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

const outsideShiftResult = linearScanWorkersBySchedule(
    outsideShiftWorkers,
    new Date("2026-01-12T02:30:00Z"), // 8:00 AM IST
    new Date("2026-01-12T03:30:00Z")  // 9:00 AM IST
);

console.log(
    "Outside shift result:",
    outsideShiftResult.map(w => w.worker_id)
);
console.log("Expected: []");

// Test 9: Exact shift start boundary (9:00 AM IST)
const shiftStartWorkers = [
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

const shiftStartResult = linearScanWorkersBySchedule(
    shiftStartWorkers,
    new Date("2026-01-12T03:30:00Z"), // 9:00 AM IST
    new Date("2026-01-12T04:30:00Z")  // 10:00 AM IST
);

console.log(
    "Exact shift start result:",
    shiftStartResult.map(w => w.worker_id)
);
console.log("Expected: W1");

// Test 10: Exact shift end boundary (booking ends at 6:00 PM IST)
const shiftEndWorkers = [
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

const shiftEndResult = linearScanWorkersBySchedule(
    shiftEndWorkers,
    new Date("2026-01-12T11:30:00Z"), // 5:00 PM IST
    new Date("2026-01-12T12:30:00Z")  // 6:00 PM IST
);

console.log(
    "Exact shift end result:",
    shiftEndResult.map(w => w.worker_id)
);
console.log("Expected: W1");

console.log("----- TESTS COMPLETE -----");


// // A. Core logic tests — 6 passed
// #	Test name	Expected result
// 1	IST Time Conversion-----------9:00 AM IST → 540 minutes
// 2	Schedule Time Conversion---------9:00 AM → 540 minutes
// 3	Linear Search by Service Category-------W1, W3
// 4	Linear Filtering by Required Skills------W1
// 5	Attendance Ignored for Future Bookings-----W1 retained
// 6	Linear Scan for Schedule Availability----------W1 retained

// B. Booking conflict tests
// #	Test name	Expected result
// 7	Database Assignment Read Test----------Existing assignments retrieved
// 8	Overlapping Booking Conflict-------------Conflicting worker excluded
// 9	Different-Date Booking--------------Worker retained
// 10	No Existing Assignment--------------Worker retained
// 11	Back-to-Back Booking Boundary--------------------Worker retained when booking starts at previous booking's end
// 12	Completed Booking Exclusion-----------WK-206 retained
// 13	Completed Booking Exclusion------------------------WK-212 retained

// C. Schedule edge case
// #	Test name	Expected result
// 14	Wrong Working Day (Saturday)-------------No workers returned ([])

// 14 test checks completed successfully so far.