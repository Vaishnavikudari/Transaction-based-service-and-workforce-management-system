import { Request, Response } from "express";
import { prisma } from "../config/prisma";
import { searchCandidatesWithDetails } from "../services/candidate.service";
import { getSingleParam } from "../utils/routeParams";

function parseRequiredSkillsInput(rawSkills: unknown): string[] {
    if (Array.isArray(rawSkills)) {
        return rawSkills.map(s => String(s).trim()).filter(Boolean);
    }
    if (typeof rawSkills === "string") {
        return rawSkills
            .split(",")
            .map(s => s.trim())
            .filter(Boolean);
    }
    return [];
}

export async function searchCandidatesController(
    req: Request,
    res: Response
) {
    try {
        const {
            owner_id,
            service_category,
            required_skills,
            slot_start,
            slot_end,
            service_id,
            booking_id
        } = req.body;

        const authUser = (req as any).user;
        let resolvedOwnerId = authUser?.role === "SERVICE_OWNER" ? authUser.sub : owner_id;
        let resolvedCategory = service_category;
        let resolvedServiceId = service_id;
        let resolvedStart = slot_start ? new Date(slot_start) : new Date(NaN);
        let resolvedEnd = slot_end ? new Date(slot_end) : new Date(NaN);

        if (booking_id) {
            const booking = await prisma.booking.findUnique({
                where: { booking_id: String(booking_id) },
                include: { service: true }
            });

            if (!booking) {
                return res.status(404).json({
                    success: false,
                    message: "Booking record not found"
                });
            }

            if (resolvedOwnerId && booking.owner_id !== resolvedOwnerId) {
                return res.status(403).json({
                    success: false,
                    message: "Booking does not belong to the specified service owner"
                });
            }

            resolvedOwnerId = resolvedOwnerId || booking.owner_id;
            resolvedServiceId = booking.service_id;
            resolvedCategory = booking.service.service_category;
            if (!slot_start) resolvedStart = booking.slot_start;
            if (!slot_end) resolvedEnd = booking.slot_end;
        }

        const result = await searchCandidatesWithDetails({
            owner_id: resolvedOwnerId,
            service_category: resolvedCategory ?? "",
            required_skills: parseRequiredSkillsInput(required_skills),
            slot_start: resolvedStart,
            slot_end: resolvedEnd,
            ...(resolvedServiceId ? { service_id: String(resolvedServiceId) } : {}),
            ...(booking_id ? { booking_id: String(booking_id) } : {})
        });

        return res.status(200).json({
            success: true,
            count: result.candidates.length,
            resolved_category: result.resolved_category,
            candidates: result.candidates,
            excluded: result.excluded,
            exclusion_summary: result.exclusion_summary
        });

    } catch (error: any) {
        console.error("Candidate search error:", error);

        const validationErrors = [
            "Owner ID and service category are required",
            "Invalid slot start time",
            "Invalid slot end time",
            "Slot start time must be before slot end time",
            "Selected service not found",
            "Selected service does not belong to the specified service owner"
        ];

        if (validationErrors.includes(error.message)) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: "Failed to search candidates"
        });
    }
}

export async function getBookingCandidatesController(
    req: Request,
    res: Response
) {
    try {
        const bookingId = getSingleParam(req.params.booking_id);
        if (!bookingId) {
            return res.status(400).json({
                success: false,
                message: "Invalid booking ID"
            });
        }

        const authUser = (req as any).user;
        const requestedOwnerId =
            authUser?.role === "SERVICE_OWNER"
                ? authUser.sub
                : (typeof req.query.owner_id === "string" ? req.query.owner_id.trim() : "");

        const booking = await prisma.booking.findUnique({
            where: { booking_id: bookingId },
            include: { service: true }
        });

        if (!booking) {
            return res.status(404).json({
                success: false,
                message: "Customer request not found."
            });
        }

        if (requestedOwnerId && booking.owner_id !== requestedOwnerId) {
            return res.status(403).json({
                success: false,
                message: "Booking does not belong to the specified service owner"
            });
        }

        const requiredSkills = parseRequiredSkillsInput(req.query.required_skills);

        const result = await searchCandidatesWithDetails({
            owner_id: booking.owner_id,
            service_category: booking.service.service_category,
            service_id: booking.service_id,
            booking_id: booking.booking_id,
            required_skills: requiredSkills,
            slot_start: booking.slot_start,
            slot_end: booking.slot_end
        });

        return res.status(200).json({
            success: true,
            booking_id: booking.booking_id,
            owner_id: booking.owner_id,
            service_category: result.resolved_category,
            count: result.candidates.length,
            candidates: result.candidates,
            excluded: result.excluded,
            exclusion_summary: result.exclusion_summary
        });
    } catch (error: any) {
        console.error("Booking candidate search error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to evaluate Engine 3 candidates for booking"
        });
    }
}
