-- Vehicle registrations: expiry date per registration document.
-- Registration files already live in ticket_evidence_documents (kind 'registration', vehicle_id set)
-- and the private 'ticket-evidence' bucket. This adds the expiry date used by Admin > Vehicles
-- (expiring/expired flags) and by court packets (registration valid on the ticket date).
-- Run once in the Supabase SQL Editor. Safe to re-run.
alter table public.ticket_evidence_documents
  add column if not exists expires_on date;

create index if not exists ticket_evidence_registration_idx
  on public.ticket_evidence_documents (vehicle_id, expires_on)
  where kind = 'registration';

-- DOWN (manual): drop index if exists ticket_evidence_registration_idx;
--                alter table public.ticket_evidence_documents drop column if exists expires_on;
