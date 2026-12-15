-- ID photos are stored once per customer (customers.id_document_url = front,
-- customers.id_document_back_url = back) and reused for every booking.
-- Backfill: copy the newest per-booking ID photo onto customers that have none yet.
-- Optional: the app already falls back to the newest booking photo when the profile is empty.
-- Safe to re-run; it only fills empty columns.
update public.customers c
set id_document_url = b.id_document_url
from (
  select distinct on (customer_id) customer_id, id_document_url
  from public.bookings
  where customer_id is not null and coalesce(trim(id_document_url), '') <> ''
  order by customer_id, created_at desc
) b
where b.customer_id = c.id and coalesce(trim(c.id_document_url), '') = '';

update public.customers c
set id_document_back_url = b.id_document_back_url
from (
  select distinct on (customer_id) customer_id, id_document_back_url
  from public.bookings
  where customer_id is not null and coalesce(trim(id_document_back_url), '') <> ''
  order by customer_id, created_at desc
) b
where b.customer_id = c.id and coalesce(trim(c.id_document_back_url), '') = '';
