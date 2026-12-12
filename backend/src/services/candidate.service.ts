// E3 - Workforce Search, Filtering & Allocation Service
// Implements all 5 E3 algorithms:
// 1. Linear Search (service category matching)
// 2. Linear Filtering (eligibility: owner, verified, active, skills, attendance)
// 3. Linear Scan (working days, schedule hours, break duration, conflict intervals)
// 4. Aggregation (active booking count per worker via Prisma groupBy)
// 5. Quick Sort (standalone comparator-based ranking with deterministic tie-breaker)

import { prisma } from "../config/prisma";

export interface CandidateSearchInput {
    owner_id: string;
    service_category: string;
    required_skills: string[];
    slot_start: Date;
    slot_end: Date;
    service_id?: string;
    booking_id?: string;
}

export type ExclusionReason =
    | "unverified"
    | "inactive"
    | "absent"
    | "category_mismatch"
    | "skill_mismatch"
    | "outside_schedule"
    | "overlapping_assignment";

export interface ExcludedWorkerSummary {
    worker_id: string;
    worker_name: string;
    worker_type: string;
    reason: ExclusionReason;
    detail: string;
}

export interface ExclusionSummary {
    total_evaluated: number;
    eligible_count: number;
    excluded_count: number;
    reasons: Record<ExclusionReason, number>;
}

export interface ScheduleFitInfo {
    matched: boolean;
    working_days: string;
    slot_start: string;
    slot_end: string;
    break_duration_minutes: number;
    availability: string;
}

export interface CandidateSearchDetailedResult<T> {
    candidates: T[];
    excluded: ExcludedWorkerSummary[];
    exclusion_summary: ExclusionSummary;
    resolved_category: string;
}

export const ACTIVE_WORKLOAD_BOOKING_STATUSES = [
    "Pending",
    "Assigned",
    "In_Progress",
] as const;

const EXCLUDED_ATTENDANCE_STATUSES = new Set([
    "absent",
    "on_leave",
    "inactive",
]);

function createEmptyExclusionCounts(): Record<ExclusionReason, number> {
    return {
        unverified: 0,
        inactive: 0,
        absent: 0,
        category_mismatch: 0,
        skill_mismatch: 0,
        outside_schedule: 0,
        overlapping_assignment: 0,
    };
}

// -------------------------------------------------------------
// PHASE 1: INPUT VALIDATION & CATEGORY RESOLUTION
// -------------------------------------------------------------

export function validateCandidateSearchInput(input: CandidateSearchInput) {
    if (
        !input.owner_id?.trim() ||
        (!input.service_category?.trim() && !input.service_id?.trim())
    ) {
        throw new Error("Owner ID and service category are required");
    }

    if (!(input.slot_start instanceof Date) || isNaN(input.slot_start.getTime())) {
        throw new Error("Invalid slot start time");
    }

    if (!(input.slot_end instanceof Date) || isNaN(input.slot_end.getTime())) {
        throw new Error("Invalid slot end time");
    }

    if (input.slot_start >= input.slot_end) {
        throw new Error("Slot start time must be before slot end time");
    }

    return true;
}

/**
 * Resolves authoritative service_category from the SERVICE table when service_id is provided.
 * Ensures category matching uses actual database service records when available.
 */
export async function resolveServiceCategory(
    owner_id: string,
    service_category: string,
    service_id?: string
): Promise<string> {
    const trimmedCategory = normalizeCategory(service_category);

    if (!service_id?.trim()) {
        return service_category.trim();
    }

    const serviceRecord = await prisma.service.findUnique({
        where: { service_id: service_id.trim() },
        select: {
            service_id: true,
            owner_id: true,
            service_category: true,
        },
    });

    if (!serviceRecord) {
        throw new Error("Selected service not found");
    }

    if (serviceRecord.owner_id !== owner_id) {
        throw new Error("Selected service does not belong to the specified service owner");
    }

    if (
        trimmedCategory &&
        normalizeCategory(serviceRecord.service_category) !== trimmedCategory
    ) {
        return serviceRecord.service_category;
    }

    return serviceRecord.service_category;
}

/**
 * Retrieves active and verified workers belonging to an owner.
 * Preserved for backward compatibility with existing callers/tests.
 */
export async function fetchEligibleWorkers(owner_id: string) {
    const workers = await prisma.worker.findMany({
        where: {
            owner_id: owner_id,
            is_verified: true,
            is_active: true,
        },
        include: {
            worker_skill: true,
            worker_schedule: true,
        },
    });

    return workers;
}

/**
 * Retrieves all workers belonging to an owner so Engine 3 can evaluate
 * verification/active status and report structured exclusion reasons.
 */
export async function fetchOwnerWorkersForEvaluation(owner_id: string) {
    return prisma.worker.findMany({
        where: {
            owner_id: owner_id,
        },
        include: {
            worker_skill: true,
            worker_schedule: true,
        },
        orderBy: {
            worker_id: "asc",
        },
    });
}

// -------------------------------------------------------------
// DSA 1: LINEAR SEARCH — SERVICE CATEGORY MATCHING
// -------------------------------------------------------------

export function normalizeCategory(category: string): string {
    return String(category ?? "")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
}

/**
 * DSA 1: Linear Search
 * Searches workers sequentially for an exact normalized worker_type match.
 */
export function linearSearchWorkersByCategory<T extends { worker_type: string }>(
    workers: T[],
    service_category: string
): T[] {
    const normalizedTarget = normalizeCategory(service_category);
    if (!normalizedTarget) {
        return [];
    }

    const matchingWorkers: T[] = [];

    for (const worker of workers) {
        if (normalizeCategory(worker.worker_type) === normalizedTarget) {
            matchingWorkers.push(worker);
        }
    }

    return matchingWorkers;
}

// -------------------------------------------------------------
// DSA 2: LINEAR FILTERING — SKILLS, ELIGIBILITY & ATTENDANCE
// -------------------------------------------------------------

function normalizeSkill(skill: string): string {
    return String(skill ?? "")
        .toLowerCase()
        .trim()
        .replace(/&/g, " and ")
        .replace(/\s+/g, " ");
}

function splitRequiredSkills(skills: string[]): string[] {
    if (!Array.isArray(skills)) {
        return [];
    }
    return skills
        .flatMap(skill => String(skill ?? "").split(/,|\band\b/i))
        .map(skill => normalizeSkill(skill))
        .filter(skill => skill.length > 0);
}

function skillMatches(workerSkill: string, requiredSkill: string): boolean {
    const normalizedWorkerSkill = normalizeSkill(workerSkill);
    const escapedSkill = requiredSkill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(^|[^a-z0-9])${escapedSkill}([^a-z0-9]|$)`, "i");
    return regex.test(normalizedWorkerSkill);
}

/**
 * Returns the worker's skill names that match the requested skills,
 * or all listed worker skills when no specific skill filter was requested.
 */
export function getMatchedSkills(
    workerSkills: { skill_name: string }[],
    required_skills: string[]
): string[] {
    const individualRequirements = splitRequiredSkills(required_skills);
    if (individualRequirements.length === 0) {
        return workerSkills.map(s => s.skill_name);
    }

    const matched: string[] = [];
    for (const skill of workerSkills) {
        if (
            individualRequirements.some(req =>
                skillMatches(skill.skill_name, req)
            )
        ) {
            matched.push(skill.skill_name);
        }
    }
    return matched;
}

/**
 * DSA 2: Linear Filtering by required skills
 * Every required skill must be satisfied by at least one worker_skill entry.
 */
export function linearFilterWorkersBySkills<
    T extends { worker_skill: { skill_name: string }[] }
>(
    workers: T[],
    required_skills: string[]
): T[] {
    const individualRequirements = splitRequiredSkills(required_skills);
    if (individualRequirements.length === 0) {
        return [...workers];
    }

    return workers.filter(worker => {
        return individualRequirements.every(requiredSkill =>
            worker.worker_skill.some(skill =>
                skillMatches(skill.skill_name, requiredSkill)
            )
        );
    });
}

/**
 * Attendance policy:
 * - Retrieve WORKER_ATTENDANCE rows for the booking's IST calendar date.
 * - Exclude workers explicitly marked Absent, On_Leave, or Inactive.
 * - Missing attendance rows (e.g., future booking dates or unmarked days)
 *   do NOT reject the worker; schedule & booking conflict checks still govern availability.
 */
export function normalizeAttendanceStatus(status: string | null | undefined): string {
    return String(status ?? "")
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, "_");
}

export function isAttendanceEligible(status: string | null | undefined): boolean {
    if (!status) {
        return true;
    }
    const normalized = normalizeAttendanceStatus(status);
    if (!normalized) {
        return true;
    }
    return !EXCLUDED_ATTENDANCE_STATUSES.has(normalized);
}

export async function fetchWorkerAttendanceMap(
    workerIds: string[],
    bookingStart: Date
): Promise<Map<string, string>> {
    const attendanceMap = new Map<string, string>();
    if (workerIds.length === 0) {
        return attendanceMap;
    }

    const istDateStr = getISTDateString(bookingStart);
    const targetDate = new Date(`${istDateStr}T00:00:00.000Z`);

    const records = await prisma.worker_attendance.findMany({
        where: {
            worker_id: {
                in: workerIds,
            },
            attendance_date: targetDate,
        },
        select: {
            worker_id: true,
            status: true,
        },
    });

    for (const record of records) {
        attendanceMap.set(record.worker_id, record.status);
    }

    return attendanceMap;
}

export function filterWorkersByAttendance<T extends { worker_id: string }>(
    workers: T[],
    attendanceMap: Map<string, string>
): T[] {
    const eligible: T[] = [];
    for (const worker of workers) {
        const status = attendanceMap.get(worker.worker_id);
        if (isAttendanceEligible(status)) {
            eligible.push(worker);
        }
    }
    return eligible;
}

export interface EligibilityFilterOptions {
    owner_id?: string;
    service_category: string;
    required_skills: string[];
    attendanceMap?: Map<string, string>;
}

/**
 * Evaluates full Phase 1/2 eligibility predicates in linear pass and captures
 * structured exclusion reasons instead of silently discarding workers.
 */
export function filterWorkersByEligibility<
    T extends {
        worker_id: string;
        owner_id?: string;
        name?: string;
        worker_type: string;
        is_verified?: boolean | null;
        is_active?: boolean | null;
        worker_skill: { skill_name: string }[];
    }
>(
    workers: T[],
    options: EligibilityFilterOptions
): { eligible: T[]; excluded: ExcludedWorkerSummary[] } {
    const eligible: T[] = [];
    const excluded: ExcludedWorkerSummary[] = [];
    const normalizedCategory = normalizeCategory(options.service_category);
    const individualRequirements = splitRequiredSkills(options.required_skills);

    for (const worker of workers) {
        const workerName = worker.name ?? worker.worker_id;

        if (options.owner_id && worker.owner_id && worker.owner_id !== options.owner_id) {
            continue;
        }

        if (worker.is_active === false) {
            excluded.push({
                worker_id: worker.worker_id,
                worker_name: workerName,
                worker_type: worker.worker_type,
                reason: "inactive",
                detail: "Worker account is marked inactive.",
            });
            continue;
        }

        if (worker.is_verified !== true) {
            excluded.push({
                worker_id: worker.worker_id,
                worker_name: workerName,
                worker_type: worker.worker_type,
                reason: "unverified",
                detail: "Worker verification is pending or incomplete.",
            });
            continue;
        }

        if (normalizeCategory(worker.worker_type) !== normalizedCategory) {
            excluded.push({
                worker_id: worker.worker_id,
                worker_name: workerName,
                worker_type: worker.worker_type,
                reason: "category_mismatch",
                detail: `Worker category '${worker.worker_type}' does not match '${options.service_category}'.`,
            });
            continue;
        }

        if (individualRequirements.length > 0) {
            const hasAllSkills = individualRequirements.every(reqSkill =>
                worker.worker_skill.some(skill =>
                    skillMatches(skill.skill_name, reqSkill)
                )
            );
            if (!hasAllSkills) {
                excluded.push({
                    worker_id: worker.worker_id,
                    worker_name: workerName,
                    worker_type: worker.worker_type,
                    reason: "skill_mismatch",
                    detail: `Missing required skill(s): ${individualRequirements.join(", ")}.`,
                });
                continue;
            }
        }

        const attendanceStatus = options.attendanceMap?.get(worker.worker_id);
        if (!isAttendanceEligible(attendanceStatus)) {
            excluded.push({
                worker_id: worker.worker_id,
                worker_name: workerName,
                worker_type: worker.worker_type,
                reason: "absent",
                detail: `Attendance status on requested date is '${attendanceStatus}'.`,
            });
            continue;
        }

        eligible.push(worker);
    }

    return { eligible, excluded };
}

// -------------------------------------------------------------
// IST TIME & DATE HELPERS
// -------------------------------------------------------------

const WEEKDAY_ORDER = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function getISTMinutes(date: Date): number {
    const timeParts = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).formatToParts(date);

    const hour = Number(timeParts.find(p => p.type === "hour")?.value);
    const minute = Number(timeParts.find(p => p.type === "minute")?.value);

    return hour * 60 + minute;
}

export function getISTDateString(date: Date): string {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(date);
}

export function getISTWeekday(date: Date): string {
    return new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        weekday: "short",
    }).format(date);
}

function getPreviousWeekday(weekday: string): string {
    const idx = WEEKDAY_ORDER.indexOf(weekday as (typeof WEEKDAY_ORDER)[number]);
    if (idx === -1) return weekday;
    return WEEKDAY_ORDER[(idx + 6) % 7]!;
}

function formatMinutes12Hour(totalMinutes: number): string {
    const normalized = ((totalMinutes % 1440) + 1440) % 1440;
    const hours24 = Math.floor(normalized / 60);
    const minutes = normalized % 60;
    const period = hours24 >= 12 ? "PM" : "AM";
    const hours12 = hours24 % 12 || 12;
    return `${String(hours12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function getScheduleMinutes(time: Date): number {
    return time.getUTCHours() * 60 + time.getUTCMinutes();
}

// -------------------------------------------------------------
// DSA 3: LINEAR SCAN — WORKER SCHEDULE ELIGIBILITY
// -------------------------------------------------------------

export interface WorkerScheduleEntry {
    working_days: string;
    slot_start: Date;
    slot_end: Date;
    break_duration_minutes?: number | null;
    break_start?: Date | null;
    break_end?: Date | null;
    availability: string | null;
}

function isNextCalendarDate(startDateStr: string, endDateStr: string): boolean {
    const startUtc = new Date(`${startDateStr}T00:00:00.000Z`).getTime();
    const endUtc = new Date(`${endDateStr}T00:00:00.000Z`).getTime();
    return endUtc - startUtc === 24 * 60 * 60 * 1000;
}

function doesScheduleCoverBooking(
    schedule: WorkerScheduleEntry,
    bookingStart: Date,
    bookingEnd: Date
): boolean {
    if (schedule.availability?.trim().toLowerCase() !== "available") {
        return false;
    }

    const bookingDurationMinutes =
        (bookingEnd.getTime() - bookingStart.getTime()) / 60000;
    if (bookingDurationMinutes <= 0 || bookingDurationMinutes > 24 * 60) {
        return false;
    }

    const workingDays = schedule.working_days
        .split(",")
        .map(day => day.trim());

    const scheduleStart = getScheduleMinutes(schedule.slot_start);
    const scheduleEnd = getScheduleMinutes(schedule.slot_end);
    if (scheduleStart === scheduleEnd) {
        return false;
    }

    const isOvernightShift = scheduleEnd < scheduleStart;
    const shiftLengthMinutes = isOvernightShift
        ? 1440 - scheduleStart + scheduleEnd
        : scheduleEnd - scheduleStart;

    // Respect break_duration_minutes without inventing a break start timestamp.
    // Only check explicit break window overlap when break_start and break_end are provided.
    const breakDuration = Math.max(0, schedule.break_duration_minutes ?? 0);
    const netShiftCapacity = shiftLengthMinutes - breakDuration;
    if (netShiftCapacity <= 0 || bookingDurationMinutes > netShiftCapacity) {
        return false;
    }

    const startDateStr = getISTDateString(bookingStart);
    const endDateStr = getISTDateString(bookingEnd);
    const bookingStartMinutes = getISTMinutes(bookingStart);
    const bookingEndMinutes = getISTMinutes(bookingEnd);
    const startDay = getISTWeekday(bookingStart);

    // Optional explicit break timing overlap check [breakStart, breakEnd)
    if (schedule.break_start instanceof Date && schedule.break_end instanceof Date) {
        const breakStart = getScheduleMinutes(schedule.break_start);
        const breakEnd = getScheduleMinutes(schedule.break_end);
        const bookingRelEnd =
            startDateStr === endDateStr
                ? bookingEndMinutes
                : bookingEndMinutes + 1440;

        if (breakStart < breakEnd) {
            const overlapsSameDayBreak =
                breakStart < bookingRelEnd && bookingStartMinutes < breakEnd;
            const overlapsNextDayBreak =
                startDateStr !== endDateStr &&
                breakStart + 1440 < bookingRelEnd &&
                bookingStartMinutes < breakEnd + 1440;

            if (overlapsSameDayBreak || overlapsNextDayBreak) {
                return false;
            }
        }
    }

    if (startDateStr === endDateStr) {
        if (!isOvernightShift) {
            return (
                workingDays.includes(startDay) &&
                scheduleStart <= bookingStartMinutes &&
                bookingEndMinutes <= scheduleEnd
            );
        }

        // Same-date booking inside an overnight shift (e.g., 22:00–06:00):
        // either late evening on startDay or early morning continuing from previous working day.
        const fitsEveningPart =
            workingDays.includes(startDay) && bookingStartMinutes >= scheduleStart;
        const fitsMorningPart =
            workingDays.includes(getPreviousWeekday(startDay)) &&
            bookingEndMinutes <= scheduleEnd;

        return fitsEveningPart || fitsMorningPart;
    }

    // Cross-midnight booking interval: validate consecutive date boundary
    if (!isNextCalendarDate(startDateStr, endDateStr)) {
        return false;
    }

    if (isOvernightShift) {
        return (
            workingDays.includes(startDay) &&
            bookingStartMinutes >= scheduleStart &&
            bookingEndMinutes <= scheduleEnd
        );
    }

    // Standard daytime shift cannot span midnight unless it covers full 24h on both days
    const endDay = getISTWeekday(bookingEnd);
    return (
        scheduleStart === 0 &&
        scheduleEnd === 1440 &&
        workingDays.includes(startDay) &&
        workingDays.includes(endDay)
    );
}

export function findMatchingSchedule(
    schedules: WorkerScheduleEntry[],
    bookingStart: Date,
    bookingEnd: Date
): WorkerScheduleEntry | null {
    for (const schedule of schedules) {
        if (doesScheduleCoverBooking(schedule, bookingStart, bookingEnd)) {
            return schedule;
        }
    }
    return null;
}

export function linearScanWorkersBySchedule<
    T extends {
        worker_schedule: WorkerScheduleEntry[];
    }
>(
    workers: T[],
    bookingStart: Date,
    bookingEnd: Date
): T[] {
    const matchingWorkers: T[] = [];

    for (const worker of workers) {
        if (findMatchingSchedule(worker.worker_schedule, bookingStart, bookingEnd)) {
            matchingWorkers.push(worker);
        }
    }

    return matchingWorkers;
}

// -------------------------------------------------------------
// E3: BOOKING CONFLICT CHECK — HALF-OPEN [start, end)
// -------------------------------------------------------------

/**
 * Half-open interval overlap check [aStart, aEnd) vs [bStart, bEnd).
 * Adjacent intervals (e.g., 10:00–11:00 and 11:00–12:00) return false.
 */
export function hasIntervalOverlap(
    aStart: Date,
    aEnd: Date,
    bStart: Date,
    bEnd: Date
): boolean {
    return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

export async function filterWorkersByBookingConflicts<
    T extends { worker_id: string }
>(
    workers: T[],
    bookingStart: Date,
    bookingEnd: Date
): Promise<T[]> {
    if (workers.length === 0) {
        return [];
    }

    const workerIds = workers.map(worker => worker.worker_id);

    const conflictingAssignments = await prisma.assignment.findMany({
        where: {
            worker_id: {
                in: workerIds,
            },
            booking: {
                slot_start: {
                    lt: bookingEnd,
                },
                slot_end: {
                    gt: bookingStart,
                },
                status: {
                    in: [...ACTIVE_WORKLOAD_BOOKING_STATUSES],
                },
            },
        },
        select: {
            worker_id: true,
        },
    });

    const conflictingWorkerIds = new Set(
        conflictingAssignments.map(assignment => assignment.worker_id)
    );

    return workers.filter(
        worker => !conflictingWorkerIds.has(worker.worker_id)
    );
}

// -------------------------------------------------------------
// DSA 4: AGGREGATION — ACTIVE ASSIGNMENT WORKLOAD COUNT
// -------------------------------------------------------------

/**
 * Workload Policy:
 * Workload (`workload_jobs`) is the count of active assignments per worker
 * linked to bookings in status `Pending`, `Assigned`, or `In_Progress`.
 * Completed and Cancelled bookings are excluded. Every worker receives an
 * exact count (including 0) derived from database records.
 */
export async function aggregateWorkerWorkloads(
    workerIds: string[]
): Promise<Map<string, number>> {
    const workloadMap = new Map<string, number>();
    if (workerIds.length === 0) {
        return workloadMap;
    }

    const workloadCounts = await prisma.assignment.groupBy({
        by: ["worker_id"],
        where: {
            worker_id: {
                in: workerIds,
            },
            booking: {
                status: {
                    in: [...ACTIVE_WORKLOAD_BOOKING_STATUSES],
                },
            },
        },
        _count: {
            _all: true,
        },
    });

    for (const record of workloadCounts) {
        workloadMap.set(record.worker_id, record._count._all);
    }

    return workloadMap;
}

// -------------------------------------------------------------
// DSA 5: QUICK SORT — STANDALONE COMPARATOR-BASED RANKING
// -------------------------------------------------------------

export type CandidateComparator<T> = (a: T, b: T) => number;

/**
 * Default ranking policy comparator:
 * 1. Primary: `workload_jobs` ascending (least-loaded eligible worker first).
 * 2. Tie-breaker: `worker_id` ascending alphabetically (deterministic order).
 */
export function defaultCandidateComparator<
    T extends { workload_jobs: number; worker_id: string }
>(a: T, b: T): number {
    if (a.workload_jobs !== b.workload_jobs) {
        return a.workload_jobs - b.workload_jobs;
    }
    return a.worker_id.localeCompare(b.worker_id);
}

/**
 * Creates a comparator for ascending or descending workload sorting,
 * always keeping a deterministic alphabetical `worker_id` tie-breaker.
 */
export function createWorkloadComparator<
    T extends { workload_jobs: number; worker_id: string }
>(direction: "asc" | "desc" = "asc"): CandidateComparator<T> {
    return (a: T, b: T): number => {
        if (a.workload_jobs !== b.workload_jobs) {
            return direction === "asc"
                ? a.workload_jobs - b.workload_jobs
                : b.workload_jobs - a.workload_jobs;
        }
        return a.worker_id.localeCompare(b.worker_id);
    };
}

/**
 * DSA 5: Standalone exported Quick Sort using an explicit comparator.
 * Uses median-of-three pivot selection and recurses into the smaller partition
 * first to guarantee O(log n) stack depth on sorted, reverse-sorted, and large arrays.
 */
export function quickSort<T>(
    items: readonly T[],
    comparator: CandidateComparator<T>
): T[] {
    const arr = [...items];
    if (arr.length <= 1) {
        return arr;
    }

    function swap(i: number, j: number): void {
        const temp = arr[i]!;
        arr[i] = arr[j]!;
        arr[j] = temp;
    }

    function medianOfThreePivot(low: number, high: number): T {
        const mid = Math.floor((low + high) / 2);
        if (comparator(arr[mid]!, arr[low]!) < 0) swap(low, mid);
        if (comparator(arr[high]!, arr[low]!) < 0) swap(low, high);
        if (comparator(arr[mid]!, arr[high]!) < 0) swap(mid, high);
        return arr[high]!;
    }

    function sortRange(left: number, right: number): void {
        let low = left;
        let high = right;

        while (low < high) {
            const pivot = medianOfThreePivot(low, high);
            let i = low - 1;

            for (let j = low; j < high; j++) {
                if (comparator(arr[j]!, pivot) <= 0) {
                    i++;
                    swap(i, j);
                }
            }

            const pivotIndex = i + 1;
            swap(pivotIndex, high);

            // Recurse on smaller side first, iterate on larger side
            if (pivotIndex - low < high - pivotIndex) {
                if (low < pivotIndex - 1) {
                    sortRange(low, pivotIndex - 1);
                }
                low = pivotIndex + 1;
            } else {
                if (pivotIndex + 1 < high) {
                    sortRange(pivotIndex + 1, high);
                }
                high = pivotIndex - 1;
            }
        }
    }

    sortRange(0, arr.length - 1);
    return arr;
}

export async function calculateAndRankWorkers<
    T extends { worker_id: string }
>(
    workers: T[],
    comparator: CandidateComparator<T & { workload_jobs: number }> = defaultCandidateComparator
): Promise<(T & { workload_jobs: number; rank: number })[]> {
    if (workers.length === 0) {
        return [];
    }

    const workerIds = workers.map(worker => worker.worker_id);
    const workloadMap = await aggregateWorkerWorkloads(workerIds);

    const workersWithWorkload = workers.map(worker => ({
        ...worker,
        workload_jobs: workloadMap.get(worker.worker_id) ?? 0,
    }));

    const sorted = quickSort(workersWithWorkload, comparator);

    return sorted.map((worker, index) => ({
        ...worker,
        rank: index + 1,
    }));
}

// -------------------------------------------------------------
// E3: COMPLETE CANDIDATE SEARCH PIPELINE
// -------------------------------------------------------------

/**
 * Full Engine 3 pipeline with structured exclusion reasons and metadata.
 */
export async function searchCandidatesWithDetails(input: CandidateSearchInput) {
    validateCandidateSearchInput(input);

    const normalizedOwnerId = input.owner_id.trim();

    const resolvedCategory = await resolveServiceCategory(
        normalizedOwnerId,
        input.service_category,
        input.service_id
    );

    const allOwnerWorkers = await fetchOwnerWorkersForEvaluation(normalizedOwnerId);

    const attendanceMap = await fetchWorkerAttendanceMap(
        allOwnerWorkers.map(w => w.worker_id),
        input.slot_start
    );

    const excluded: ExcludedWorkerSummary[] = [];
    const reasonCounts = createEmptyExclusionCounts();

    const recordExclusion = (item: ExcludedWorkerSummary) => {
        excluded.push(item);
        reasonCounts[item.reason]++;
    };

    // Phase 1 & 2: Linear Search + Linear Filtering (active, verified, category, skills, attendance)
    const { eligible: preScheduleWorkers, excluded: eligibilityExcluded } =
        filterWorkersByEligibility(allOwnerWorkers, {
            owner_id: normalizedOwnerId,
            service_category: resolvedCategory,
            required_skills: input.required_skills,
            attendanceMap,
        });

    for (const item of eligibilityExcluded) {
        recordExclusion(item);
    }

    // DSA 3: Linear Scan for schedule coverage
    const scheduleMatched: ((typeof preScheduleWorkers)[number] & {
        schedule_fit: ScheduleFitInfo;
    })[] = [];

    for (const worker of preScheduleWorkers) {
        const matchedSchedule = findMatchingSchedule(
            worker.worker_schedule,
            input.slot_start,
            input.slot_end
        );

        if (!matchedSchedule) {
            recordExclusion({
                worker_id: worker.worker_id,
                worker_name: worker.name,
                worker_type: worker.worker_type,
                reason: "outside_schedule",
                detail: "Worker schedule does not cover the requested day/time slot or break capacity.",
            });
            continue;
        }

        scheduleMatched.push({
            ...worker,
            schedule_fit: {
                matched: true,
                working_days: matchedSchedule.working_days,
                slot_start: formatMinutes12Hour(
                    getScheduleMinutes(matchedSchedule.slot_start)
                ),
                slot_end: formatMinutes12Hour(
                    getScheduleMinutes(matchedSchedule.slot_end)
                ),
                break_duration_minutes: matchedSchedule.break_duration_minutes ?? 0,
                availability: matchedSchedule.availability ?? "Available",
            },
        });
    }

    // Half-open [start, end) active booking conflict check
    const conflictFreeWorkers = await filterWorkersByBookingConflicts(
        scheduleMatched,
        input.slot_start,
        input.slot_end
    );

    const conflictFreeIds = new Set(conflictFreeWorkers.map(w => w.worker_id));
    for (const worker of scheduleMatched) {
        if (!conflictFreeIds.has(worker.worker_id)) {
            recordExclusion({
                worker_id: worker.worker_id,
                worker_name: worker.name,
                worker_type: worker.worker_type,
                reason: "overlapping_assignment",
                detail: "Worker already has an active overlapping booking in the requested time slot.",
            });
        }
    }

    // DSA 4 + DSA 5: Aggregation + Quick Sort ranking
    const ranked = await calculateAndRankWorkers(conflictFreeWorkers);

    const candidates = ranked.map(worker => ({
        ...worker,
        worker_name: worker.name,
        matched_skills: getMatchedSkills(
            worker.worker_skill,
            input.required_skills
        ),
    }));

    return {
        candidates,
        excluded,
        exclusion_summary: {
            total_evaluated: allOwnerWorkers.length,
            eligible_count: candidates.length,
            excluded_count: excluded.length,
            reasons: reasonCounts,
        },
        resolved_category: resolvedCategory,
    };
}

/**
 * Backward-compatible Engine 3 search pipeline returning the ranked candidate array.
 */
export async function searchCandidates(input: CandidateSearchInput) {
    const result = await searchCandidatesWithDetails(input);
    return result.candidates;
}
