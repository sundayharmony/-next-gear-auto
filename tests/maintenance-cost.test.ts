import test from "node:test";
import assert from "node:assert/strict";
import {
  lineItemsForEditing,
  resolveMaintenanceCost,
} from "../src/app/admin/maintenance/maintenance-cost";

test("cost is the total of the line items and blank lines are dropped", () => {
  const result = resolveMaintenanceCost([
    { title: "Bumper paint", unitPrice: 350, quantity: 1 },
    { title: "Labor", unitPrice: 85.5, quantity: 2 },
    { title: "", description: "", unitPrice: 0, quantity: 1 },
  ]);
  assert.ok(result.ok);
  assert.equal(result.cost, 521);
  assert.equal(result.lineItems.length, 2);
});

test("no filled lines means no cost", () => {
  assert.deepEqual(resolveMaintenanceCost([{ title: " ", unitPrice: 0, quantity: 1 }]), {
    ok: true,
    lineItems: [],
    cost: null,
  });
});

test("a priced line without a name is an error, not silently dropped", () => {
  assert.equal(resolveMaintenanceCost([{ title: "", unitPrice: 40, quantity: 1 }]).ok, false);
});

test("negative prices are rejected", () => {
  assert.equal(resolveMaintenanceCost([{ title: "Tire", unitPrice: -5, quantity: 1 }]).ok, false);
});

test("a cleared quantity counts as one", () => {
  const result = resolveMaintenanceCost([{ title: "Tire", unitPrice: 90, quantity: 0 }]);
  assert.ok(result.ok);
  assert.equal(result.cost, 90);
});

test("older records keep their cost as a single line when edited", () => {
  const lines = lineItemsForEditing({ title: "Oil change", cost: 75, lineItems: [] });
  const result = resolveMaintenanceCost(lines);
  assert.ok(result.ok);
  assert.equal(result.cost, 75);
  assert.deepEqual(lineItemsForEditing({ title: "Oil change", cost: null, lineItems: [] }), []);
});
