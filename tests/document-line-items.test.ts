import test from "node:test";
import assert from "node:assert/strict";
import {
  lineItemAmount,
  sumDocumentLineItems,
  validateDocumentLineItems,
} from "../src/lib/documents/document-line-items";

test("lineItemAmount multiplies price and quantity", () => {
  assert.equal(lineItemAmount({ title: "Toll", unitPrice: 12.5, quantity: 2 }), 25);
});

test("validateDocumentLineItems rejects missing title", () => {
  const result = validateDocumentLineItems([{ title: "", unitPrice: 1, quantity: 1 }]);
  assert.equal(result.ok, false);
});

test("sumDocumentLineItems totals lines", () => {
  const total = sumDocumentLineItems([
    { title: "A", unitPrice: 10, quantity: 1 },
    { title: "B", unitPrice: 5, quantity: 2 },
  ]);
  assert.equal(total, 20);
});

test("validateDocumentLineItems rejects prices and quantities past the caps", () => {
  assert.equal(validateDocumentLineItems([{ title: "Engine", unitPrice: 1000000, quantity: 10000 }]).ok, true);
  const price = validateDocumentLineItems([{ title: "Engine", unitPrice: 1000000.01, quantity: 1 }]);
  assert.equal(price.ok, false);
  if (!price.ok) assert.match(price.message, /price is over \$1,000,000/);
  const qty = validateDocumentLineItems([{ title: "Bolts", unitPrice: 1, quantity: 10001 }]);
  assert.equal(qty.ok, false);
  if (!qty.ok) assert.match(qty.message, /quantity is over 10,000/);
});
