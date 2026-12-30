-- Shared views and operations (Task 2): when a booking was accepted.
--
-- `DriverProfile.reliability` is the share of accepted bookings the driver did not cancel
-- (docs/BACKEND_PLAN.md §4: "Affects driver reliability if the driver cancels a confirmed one"). A cancelled
-- booking keeps no trace of having been confirmed, so `confirmBooking` (backend/src/ops/bookings.ts) records
-- the instant here and `refreshDriverReliability` counts the bookings that have one. Additive only.

alter table app.bookings add column if not exists confirmed_at timestamptz;

-- Bookings that already hold seats were accepted at some point (only matters for databases older than this file).
update app.bookings
set confirmed_at = updated_at
where confirmed_at is null and status in ('confirmed', 'completed', 'no_show');
