-- Maintenance records: itemised costs. `cost` stays the total of these lines.
-- Reversible: alter table public.maintenance_records drop column if exists line_items;
alter table public.maintenance_records
  add column if not exists line_items jsonb not null default '[]'::jsonb;
notify pgrst, 'reload schema';
