import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readJsonObject, invalidJsonResponse } from "../src/lib/utils/read-json-body";

const req = (body: string) => new Request("http://localhost/api/x", { method: "POST", body });

describe("readJsonObject", () => {
  it("returns the parsed object", async () => {
    assert.deepEqual(await readJsonObject(req('{"a":1}')), { a: 1 });
  });

  it("returns null for malformed, empty and non-object bodies", async () => {
    for (const body of ["{bad", "", "null", "[1,2]", '"text"', "42"]) {
      assert.equal(await readJsonObject(req(body)), null, body);
    }
  });

  it("invalidJsonResponse is a 400 with success false", async () => {
    const res = invalidJsonResponse();
    assert.equal(res.status, 400);
    assert.equal((await res.json()).success, false);
  });
});
