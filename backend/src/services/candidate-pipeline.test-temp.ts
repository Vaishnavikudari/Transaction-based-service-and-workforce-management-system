import { prisma } from "../config/prisma";
import { searchCandidates } from "./candidate.service";

async function testFullCandidatePipeline() {
    console.log("----- FULL CANDIDATE SEARCH PIPELINE TEST -----");

    const input = {
        owner_id: "SO-101",
        service_category: "Electrician",
        required_skills: ["Wiring & Earthing"],
        slot_start: new Date("2026-11-25T04:30:00Z"), // 10:00 AM IST
        slot_end: new Date("2026-11-25T05:30:00Z"),    // 11:00 AM IST
    };

    console.log("Search input:", input);

    const result = await searchCandidates(input);

    console.log("Candidate workers:", result.map(w => w.worker_id));
    console.log("Expected candidate: WK-201");
    console.log("Candidate count:", result.length);

    console.log("----- PIPELINE TEST COMPLETE -----");
}

testFullCandidatePipeline()
    .catch(console.error)
    .finally(async () => {
        await prisma.$disconnect();
    });

//-------------------------------------------------------------------
// import { prisma } from "../config/prisma";

// async function inspectPipelineTestData() {
//     const workers = await prisma.worker.findMany({
//         where: {
//             is_active: true,
//             is_verified: true,
//         },
//         select: {
//             worker_id: true,
//             owner_id: true,
//             worker_type: true,
//             worker_skill: {
//                 select: {
//                     skill_name: true,
//                 },
//             },
//             worker_schedule: {
//                 select: {
//                     working_days: true,
//                     slot_start: true,
//                     slot_end: true,
//                     availability: true,
//                 },
//             },
//         },
//         take: 10,
//     });

//     console.log("----- PIPELINE TEST DATA -----");
//     console.dir(workers, { depth: null });
//     console.log("Workers found:", workers.length);
// }

// inspectPipelineTestData()
//     .catch(console.error)
//     .finally(async () => {
//         await prisma.$disconnect();
//     });