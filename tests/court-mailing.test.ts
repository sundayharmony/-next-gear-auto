import test from "node:test";
import assert from "node:assert/strict";
import { courtMailingFor } from "../src/lib/disputes/court-mailing";

test("letterhead municipality picks the court mailing address", () => {
  assert.match(courtMailingFor("Jersey City")!.lines.join(" "), /365 Summit Avenue.*07306/);
  assert.match(courtMailingFor("East Orange Municipal Court")!.lines.join(" "), /221 Freeway Drive East.*07018/);
  assert.match(courtMailingFor("Orange City")!.lines.join(" "), /29 Park Street.*07050/);
  assert.match(courtMailingFor("Bayonne, NJ")!.lines.join(" "), /630 Avenue C.*07002/);
  assert.match(courtMailingFor("Newark")!.lines.join(" "), /31 Green Street.*07102/);
});

test("Orange never matches East or West Orange", () => {
  assert.equal(courtMailingFor("East Orange")!.court, "East Orange Municipal Court");
  assert.equal(courtMailingFor("West Orange"), null);
});

test("court code is only a fallback when the municipality is blank", () => {
  assert.equal(courtMailingFor("", "0906")!.court, "Jersey City Municipal Court");
  assert.equal(courtMailingFor(null, "0714")!.court, "Newark Municipal Court");
  // 0706 is East Orange on real notices but Essex Fells in the code table: no guess.
  assert.equal(courtMailingFor("", "0706"), null);
  assert.equal(courtMailingFor("Hoboken", "0906"), null);
  assert.equal(courtMailingFor("", ""), null);
});
