-- Trip check-in / check-out photos: table, waiver flags, private storage bucket.
-- Reversible: see DOWN at the bottom.
create table if not exists public.trip_photos (
  id uuid primary key default gen_random_uuid(),
  booking_id text not null references public.bookings(id) on delete cascade,
  phase text not null check (phase in ('before','after')),
  slot text not null,
  storage_path text not null,
  file_name text,
  content_type text not null,
  size_bytes integer,
  uploaded_by text not null default 'client',
  created_at timestamptz not null default now(),
  unique (booking_id, phase, slot)
);
create index if not exists trip_photos_booking_idx on public.trip_photos (booking_id);
alter table public.trip_photos enable row level security; -- no policies: service role only
alter table public.bookings
  add column if not exists trip_photos_before_waived boolean not null default false,
  add column if not exists trip_photos_after_waived boolean not null default false;
-- Trips already underway can't take "before" photos now.
update public.bookings set trip_photos_before_waived = true where status = 'active';
insert into storage.buckets (id, name, public) values ('trip-photos', 'trip-photos', false) on conflict (id) do nothing;

-- DOWN (manual): drop table public.trip_photos; alter table public.bookings drop column trip_photos_before_waived, drop column trip_photos_after_waived; delete from storage.buckets where id='trip-photos' (empty it first).
