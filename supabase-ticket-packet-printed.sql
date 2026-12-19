-- Ticket court packets: remember when staff printed the packet.
-- Reversible: alter table public.tickets drop column if exists packet_printed_at;
alter table public.tickets add column if not exists packet_printed_at timestamptz;
