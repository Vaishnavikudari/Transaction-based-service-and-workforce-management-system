BEGIN;

-- 1. Booking must have a valid time interval
ALTER TABLE "booking"
ADD CONSTRAINT "booking_slot_valid_check"
CHECK ("slot_start" < "slot_end");

-- 2. Service price cannot be negative
ALTER TABLE "service"
ADD CONSTRAINT "service_price_nonnegative_check"
CHECK ("price" >= 0);

-- 3. Service duration must be positive
ALTER TABLE "service"
ADD CONSTRAINT "service_duration_positive_check"
CHECK ("duration_min" > 0);

-- 4. Worker schedule must have a valid time interval
ALTER TABLE "worker_schedule"
ADD CONSTRAINT "worker_schedule_valid_check"
CHECK ("slot_start" < "slot_end");

-- 5. Break duration cannot be negative
ALTER TABLE "worker_schedule"
ADD CONSTRAINT "worker_break_nonnegative_check"
CHECK ("break_duration_minutes" >= 0);

-- 6. Payment amount cannot be negative
ALTER TABLE "payment"
ADD CONSTRAINT "payment_amount_nonnegative_check"
CHECK ("amount" >= 0);

COMMIT;
