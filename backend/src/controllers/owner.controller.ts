import { Request, Response } from "express";
import { searchCandidates } from "../services/candidate.service";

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
            slot_end
        } = req.body;

        const candidates = await searchCandidates({
            owner_id,
            service_category,
            required_skills: required_skills ?? [],
            slot_start: new Date(slot_start),
            slot_end: new Date(slot_end)
        });

        return res.status(200).json({
            success: true,
            count: candidates.length,
            candidates
        });

    } catch (error: any) {
        console.error("Candidate search error:", error);

        const validationErrors = [
            "Owner ID and service category are required",
            "Invalid slot start time",
            "Invalid slot end time",
            "Slot start time must be before slot end time"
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