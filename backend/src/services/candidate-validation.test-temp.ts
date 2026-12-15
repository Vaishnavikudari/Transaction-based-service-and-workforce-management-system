import { validateCandidateSearchInput } from "./candidate.service";

console.log("----- INPUT VALIDATION TESTS -----");

const validInput = {
    owner_id: "OWN-001",
    service_category: "Electrician",
    required_skills: ["Wiring"],
    slot_start: new Date("2026-01-12T03:30:00Z"),
    slot_end: new Date("2026-01-12T04:30:00Z"),
};

// Test 1: Valid input
try {
    console.log("Test 1 - Valid input:", validateCandidateSearchInput(validInput));
    console.log("Expected: true");
} catch (error: any) {
    console.log("Test 1 FAILED:", error.message);
}

// Test 2: Missing owner ID
try {
    validateCandidateSearchInput({ ...validInput, owner_id: "" });
    console.log("Test 2 FAILED: Expected error");
} catch (error: any) {
    console.log("Test 2 - Missing owner:", error.message);
    console.log("Expected: Owner ID and service category are required");
}

// Test 3: Invalid start date
try {
    validateCandidateSearchInput({
        ...validInput,
        slot_start: new Date("invalid"),
    });
    console.log("Test 3 FAILED: Expected error");
} catch (error: any) {
    console.log("Test 3 - Invalid start:", error.message);
    console.log("Expected: Invalid slot start time");
}

// Test 4: Invalid end date
try {
    validateCandidateSearchInput({
        ...validInput,
        slot_end: new Date("invalid"),
    });
    console.log("Test 4 FAILED: Expected error");
} catch (error: any) {
    console.log("Test 4 - Invalid end:", error.message);
    console.log("Expected: Invalid slot end time");
}

// Test 5: Start time after end time
try {
    validateCandidateSearchInput({
        ...validInput,
        slot_start: new Date("2026-01-12T05:30:00Z"),
        slot_end: new Date("2026-01-12T04:30:00Z"),
    });
    console.log("Test 5 FAILED: Expected error");
} catch (error: any) {
    console.log("Test 5 - Reversed time:", error.message);
    console.log("Expected: Slot start time must be before slot end time");
}

// Test 6: Start equals end
try {
    validateCandidateSearchInput({
        ...validInput,
        slot_start: new Date("2026-01-12T04:30:00Z"),
        slot_end: new Date("2026-01-12T04:30:00Z"),
    });
    console.log("Test 6 FAILED: Expected error");
} catch (error: any) {
    console.log("Test 6 - Equal time:", error.message);
    console.log("Expected: Slot start time must be before slot end time");
}

console.log("----- VALIDATION TESTS COMPLETE -----");