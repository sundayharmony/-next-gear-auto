import { test } from "node:test";
import assert from "node:assert/strict";
import { findIdPhotosForCustomers, pickIdPhotos, withCustomerIdPhotos } from "../src/lib/customers/id-on-file";

test("customer's stored ID wins over a per-booking photo", () => {
  assert.deepEqual(
    pickIdPhotos({ id_document_url: "booking-front", id_document_back_url: "booking-back" }, { front: "profile-front", back: null }),
    { front: "profile-front", back: "booking-back" },
  );
});

test("booking photo fills in when the customer has nothing on file", () => {
  assert.deepEqual(pickIdPhotos({ id_document_url: " b-front " }, null), { front: "b-front", back: null });
  assert.deepEqual(pickIdPhotos(null, { front: "  ", back: "" }), { front: null, back: null });
});

function fakeSupabase(tables: Record<string, Record<string, unknown>[]>) {
  return {
    from(name: string) {
      let rows = [...(tables[name] ?? [])];
      const q: any = {
        select: () => q,
        in: (col: string, vals: string[]) => ((rows = rows.filter((r) => vals.includes(r[col] as string))), q),
        or: () => q,
        order: (col: string, opts: { ascending: boolean }) => (
          (rows = rows.sort((a, b) => String(a[col]).localeCompare(String(b[col])) * (opts.ascending ? 1 : -1))), q
        ),
        then: (resolve: (v: unknown) => void) => resolve({ data: rows, error: null }),
      };
      return q;
    },
  };
}

test("batch lookup: profile first, then the newest booking per side", async () => {
  const db = fakeSupabase({
    customers: [
      { id: "c1", id_document_url: "profile-front", id_document_back_url: null },
      { id: "c2", id_document_url: null, id_document_back_url: null },
    ],
    bookings: [
      { customer_id: "c1", id_document_url: "old-front", id_document_back_url: "old-back", created_at: "2026-01-01" },
      { customer_id: "c1", id_document_url: null, id_document_back_url: "new-back", created_at: "2026-06-01" },
      { customer_id: "c2", id_document_url: "c2-front", id_document_back_url: null, created_at: "2026-03-01" },
    ],
  });
  const map = await findIdPhotosForCustomers(db, ["c1", "c2", "c1", "c3"]);
  assert.deepEqual(map.get("c1"), { front: "profile-front", back: "new-back" });
  assert.deepEqual(map.get("c2"), { front: "c2-front", back: null });
  assert.equal(map.get("c3"), undefined);
});

test("booking rows get the customer's stored ID, matched by email when customer_id is missing", async () => {
  const db = fakeSupabase({
    customers: [{ id: "c9", email: "n.renter@example.com", id_document_url: "profile-front", id_document_back_url: null }],
    bookings: [],
  });
  const [row] = await withCustomerIdPhotos(db, [
    { id: "b1", customer_id: null, customer_email: "N.Renter@example.com", id_document_url: null },
  ]);
  assert.equal(row.customer_id_on_file, true);
  assert.equal(row.customer_id_front_url, "profile-front");
  assert.equal(row.customer_id_back_url, null);
});
