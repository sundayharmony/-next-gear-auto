import { test } from "node:test";
import assert from "node:assert/strict";
import { matchClients, nameFit, pickMatch, type MatchClient, type ScannedId } from "../src/lib/customers/id-match";

const client = (id: string, name: string, extra: Partial<MatchClient> = {}): MatchClient => ({ id, name, dob: null, licenseNumber: null, licenseState: null, ...extra });
const scan: ScannedId = { firstName: "Jane", lastName: "Sample", dob: "1990-04-15", licenseNumber: "S1234 56789 01234", licenseState: "NJ" };

test("the license number finds the client even when the name changed", () => {
  const m = matchClients(scan, [client("a", "Jane Married", { licenseNumber: "S12345678901234", licenseState: "NJ", dob: "1990-04-15" }), client("b", "Jane Sample", { dob: "1980-01-01" })]);
  assert.equal(pickMatch(m)?.client.id, "a");
});

test("a renewed license with a new number still matches on name and birthday", () => {
  const m = matchClients({ ...scan, licenseNumber: "X999999999" }, [client("a", "Jane Q. Sample", { licenseNumber: "OLD123456", dob: "1990-04-15" })]);
  assert.equal(pickMatch(m)?.strength, "exact");
});

test("two people with one name are never mixed up", () => {
  const m = matchClients(scan, [client("a", "Jane Sample", { dob: "1975-02-02" })]);
  assert.equal(m[0].strength, "possible");
  assert.equal(pickMatch(m), null);
  const twins = matchClients({ ...scan, licenseNumber: null, dob: null }, [client("a", "Jane Sample"), client("b", "Jane Sample")]);
  assert.equal(twins.length, 2);
  assert.equal(pickMatch(twins), null);
});

test("name alone is enough when the profile has no birthday, and strangers do not match", () => {
  assert.equal(pickMatch(matchClients(scan, [client("a", "jane sample"), client("b", "Bob Marley")]))?.client.id, "a");
  assert.deepEqual(matchClients(scan, [client("b", "Bob Marley"), client("c", "")]), []);
});

test("same digits from another state, or with a different person's name, need a person to decide", () => {
  assert.deepEqual(matchClients(scan, [client("a", "Bob Marley", { licenseNumber: "S12345678901234", licenseState: "FL" })]), []);
  assert.equal(pickMatch(matchClients(scan, [client("a", "Bob Marley", { licenseNumber: "S12345678901234", licenseState: "NJ" })])), null);
});

test("names match through accents, hyphens, suffixes and a one-letter slip", () => {
  assert.equal(nameFit({ firstName: "José", lastName: "Muñoz" }, "Jose Munoz Jr"), "full");
  assert.equal(nameFit({ firstName: "Mary", lastName: "Smith-Jones" }, "Mary Smith Jones"), "full");
  assert.equal(nameFit({ firstName: "Jonathan", lastName: "Everett" }, "Jonathon Everet"), "full");
  assert.equal(nameFit({ firstName: "Mark", lastName: "Lee" }, "Mary Lee"), "last");
  assert.equal(nameFit({ firstName: "Ann", lastName: "Li" }, "Ann Lu"), null);
});
