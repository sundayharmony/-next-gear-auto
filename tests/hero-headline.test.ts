import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { heroHeadline } from "../src/lib/vehicles/hero-headline";

describe("heroHeadline", () => {
  it("names up to three listed makes, first one first, without repeats", () => {
    assert.equal(
      heroHeadline(["Audi", "Mercedes", "Audi", "JEEP", "Tesla"]),
      "Rent an Audi, Mercedes or Jeep in Jersey City."
    );
  });
  it("handles one make, two makes and none", () => {
    assert.equal(heroHeadline(["BMW"]), "Rent a BMW in Jersey City.");
    assert.equal(heroHeadline(["Tesla", "Audi"]), "Rent a Tesla or Audi in Jersey City.");
    assert.equal(heroHeadline(["", " "]), "Rent a car in Jersey City.");
  });
});
