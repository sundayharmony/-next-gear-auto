import assert from "node:assert/strict";
import { test } from "node:test";
import { arrayToCSV, escapeCSVValue } from "../src/lib/utils/csv-export";

test("escapeCSVValue neutralises formulas and still quotes separators", () => {
  assert.equal(escapeCSVValue("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`);
  assert.equal(escapeCSVValue("=1+2,3"), `"'=1+2,3"`);
  assert.equal(escapeCSVValue("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(escapeCSVValue("\rcmd"), `"'\rcmd"`);
});

test("escapeCSVValue keeps real numbers numeric", () => {
  assert.equal(escapeCSVValue(-50), "-50");
  assert.equal(escapeCSVValue(12.5), "12.5");
  assert.equal(escapeCSVValue("-50"), "'-50");
});

test("escapeCSVValue quotes commas, quotes and line breaks", () => {
  assert.equal(escapeCSVValue('a "b", c'), '"a ""b"", c"');
  assert.equal(escapeCSVValue("line1\r\nline2"), '"line1\r\nline2"');
  assert.equal(escapeCSVValue(null), "");
});

test("arrayToCSV keeps one column per field", () => {
  const csv = arrayToCSV([{ Name: "=1,2", Amount: -10 }]);
  assert.equal(csv, `Name,Amount\n"'=1,2",-10`);
});
