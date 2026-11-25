// E3 - Candidate Search Service
// Phase 1: Input Validation

import { prisma } from "../config/prisma";

export interface CandidateSearchInput {
    owner_id: string;
    service_category: string;
    required_skills: string[];
    slot_start: Date;
    slot_end: Date;
}

export function validateCandidateSearchInput(
    input: CandidateSearchInput
) {
    if (!input.owner_id || !input.service_category) {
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


// Phase 1: Retrieve active and verified workers belonging to an owner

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


/// DSA 1: Linear Search
// Search workers one by one for a matching worker category

export function linearSearchWorkersByCategory<T extends { worker_type: string }>(
    workers: T[],
    service_category: string
): T[] {
    const matchingWorkers: T[] = [];

    for (const worker of workers) {
        if (worker.worker_type === service_category) {
            matchingWorkers.push(worker);
        }
    }

    return matchingWorkers;
}

// DSA 2: Linear Filtering
// Filter out workers who are absent, on leave, or inactive on the requested date
// DSA 2: Linear Filtering by required skills
// DSA 2: Linear Filtering by required skills
// DSA 2: Linear Filtering by required skills
export function linearFilterWorkersBySkills<
    T extends { worker_skill: { skill_name: string }[] }
>(
    workers: T[],
    required_skills: string[]
): T[] {

    // Normalize skill names for case-insensitive matching
    const normalizeSkill = (skill: string): string => {
        return skill
            .toLowerCase()
            .trim()
            .replace(/&/g, " and ")
            .replace(/\s+/g, " ");
    };

    // Split search input into individual required skills
    const splitRequiredSkills = (skills: string[]): string[] => {
        return skills
            .flatMap(skill => skill.split(/,|\band\b/i))
            .map(skill => normalizeSkill(skill))
            .filter(skill => skill.length > 0);
    };

    // Check whether a required skill exists within a worker's skill name
    const skillMatches = (
        workerSkill: string,
        requiredSkill: string
    ): boolean => {
        const normalizedWorkerSkill = normalizeSkill(workerSkill);

        // Match whole words or phrases, not arbitrary character fragments
        const escapedSkill = requiredSkill.replace(
            /[.*+?^${}()|[\]\\]/g,
            "\\$&"
        );

        const regex = new RegExp(
            `(^|[^a-z0-9])${escapedSkill}([^a-z0-9]|$)`,
            "i"
        );

        return regex.test(normalizedWorkerSkill);
    };

    const individualRequirements = splitRequiredSkills(required_skills);

    // Every required skill must be satisfied
    return workers.filter(worker => {
        return individualRequirements.every(requiredSkill =>
            worker.worker_skill.some(skill =>
                skillMatches(skill.skill_name, requiredSkill)
            )
        );
    });
}

// -------------------------------------------------------------
// IST TIME HELPERS
// -------------------------------------------------------------

// Convert a booking Date into clock minutes in IST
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

// Convert a database schedule TIME value into clock minutes
export function getScheduleMinutes(time: Date): number {
    return time.getUTCHours() * 60 + time.getUTCMinutes();
}

// -------------------------------------------------------------
// DSA 3: LINEAR SCAN - WORKER SCHEDULE ELIGIBILITY
// -------------------------------------------------------------

export function linearScanWorkersBySchedule<
    T extends {
        worker_schedule: {
            working_days: string;
            slot_start: Date;
            slot_end: Date;
            availability: string | null;
        }[];
    }
>(
    workers: T[],
    bookingStart: Date,
    bookingEnd: Date
): T[] {
    const bookingStartMinutes = getISTMinutes(bookingStart);
    const bookingEndMinutes = getISTMinutes(bookingEnd);

    const bookingDay = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        weekday: "short",
    }).format(bookingStart);

    const matchingWorkers: T[] = [];

    for (const worker of workers) {
        let isEligible = false;

        for (const schedule of worker.worker_schedule) {
            const workingDays = schedule.working_days
                .split(",")
                .map(day => day.trim());

            const scheduleStart = getScheduleMinutes(schedule.slot_start);
            const scheduleEnd = getScheduleMinutes(schedule.slot_end);

            const dayMatches = workingDays.includes(bookingDay);

            const timeMatches =
                scheduleStart <= bookingStartMinutes &&
                bookingEndMinutes <= scheduleEnd;

            const availabilityMatches =
                schedule.availability?.toLowerCase() === "available";

            if (dayMatches && timeMatches && availabilityMatches) {
                isEligible = true;
                break;
            }
        }

        if (isEligible) {
            matchingWorkers.push(worker);
        }
    }

    return matchingWorkers;
}



// -------------------------------------------------------------
// E3: BOOKING CONFLICT CHECK
// -------------------------------------------------------------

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

    // Find workers who already have overlapping active bookings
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
                    in: ["Pending", "Assigned", "In_Progress"],
                },
            },
        },
        select: {
            worker_id: true,
        },
    });

    // Store conflicting worker IDs for fast lookup
    const conflictingWorkerIds = new Set(
        conflictingAssignments.map(assignment => assignment.worker_id)
    );

    // Return only workers without overlapping bookings
    return workers.filter(
        worker => !conflictingWorkerIds.has(worker.worker_id)
    );
}



/**
 * PHASE 4: Dynamic Workload Calculation & Ranking
 * Recalculates workload from current database assignments on every search.
 */

/**
 * PHASE 4: Dynamic Workload Calculation & Ranking
 * Workload is based on active booking count, not working hours.
 * Recalculated from the database on every candidate search.
 */

/**
 * PHASE 4: Dynamic Workload Calculation & Ranking
 * 1. Aggregation: Counts active assignments per worker.
 * 2. Quick Sort: Ranks all workers by workload in ascending order.
 * Workload is recalculated on every candidate search.
 */
export async function calculateAndRankWorkers<
    T extends { worker_id: string }
>(
    workers: T[]
): Promise<(T & { workload_jobs: number })[]> {
    if (workers.length === 0) {
        return [];
    }

    const workerIds = workers.map(worker => worker.worker_id);

    // DSA 1: Aggregation - count active assignments per worker
    const workloadCounts = await prisma.assignment.groupBy({
        by: ["worker_id"],
        where: {
            worker_id: {
                in: workerIds,
            },
            booking: {
                status: {
                    in: ["Pending", "Assigned", "In_Progress"],
                },
            },
        },
        _count: {
            _all: true,
        },
    });

    // Store aggregated workload counts
    const workloadMap = new Map<string, number>();

    workloadCounts.forEach(record => {
        workloadMap.set(
            record.worker_id,
            record._count._all
        );
    });

    // Attach workload count to every eligible worker
    const rankedWorkers = workers.map(worker => ({
        ...worker,
        workload_jobs: workloadMap.get(worker.worker_id) ?? 0,
    }));

    // DSA 2: Quick Sort - ascending order by workload
    // DSA 2: Quick Sort - ascending order by workload
    function quickSort(
        arr: typeof rankedWorkers,
        low: number,
        high: number
    ): void {
        if (low >= high) {
            return;
        }

        const pivot = arr[Math.floor((low + high) / 2)]!.workload_jobs;
        let i = low;
        let j = high;

        while (i <= j) {
            while (arr[i]!.workload_jobs < pivot) {
                i++;
            }

            while (arr[j]!.workload_jobs > pivot) {
                j--;
            }

            if (i <= j) {
                const temp = arr[i]!;
                arr[i] = arr[j]!;
                arr[j] = temp;

                i++;
                j--;
            }
        }

        if (low < j) {
            quickSort(arr, low, j);
        }

        if (i < high) {
            quickSort(arr, i, high);
        }
    }

    // Sort the complete worker list
    quickSort(rankedWorkers, 0, rankedWorkers.length - 1);

    return rankedWorkers;
}





// -------------------------------------------------------------
// E3: CANDIDATE SEARCH PIPELINE - PHASE 1
// -------------------------------------------------------------

// E3 Phase 1 candidate pipeline
// E3 Phase 1 candidate pipeline
export async function searchCandidates(input: CandidateSearchInput) {
    validateCandidateSearchInput(input);

    const workers = await fetchEligibleWorkers(input.owner_id);

    // DSA 1: Linear Search by service category
    const categoryMatched = linearSearchWorkersByCategory(
        workers,
        input.service_category
    );

    // DSA 2: Linear Filtering by required skills
    const skillMatched = linearFilterWorkersBySkills(
        categoryMatched,
        input.required_skills
    );

    // DSA 3: Linear Scan for requested schedule availability
    const scheduleMatched = linearScanWorkersBySchedule(
        skillMatched,
        input.slot_start,
        input.slot_end
    );

    // Step 4: Remove workers with conflicting bookings
    const conflictFreeWorkers = await filterWorkersByBookingConflicts(
        scheduleMatched,
        input.slot_start,
        input.slot_end
    );

    return await calculateAndRankWorkers(conflictFreeWorkers);
}