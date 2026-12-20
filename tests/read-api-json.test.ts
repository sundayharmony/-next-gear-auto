import assert from "node:assert/strict";
import { test } from "node:test";
import { readApiJson } from "../src/lib/utils/read-api-json";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("readApiJson keeps the server message on 4xx", async () => {
  const data = await readApiJson(json({ success: false, message: "Code already exists" }, 409));
  assert.equal(data.success, false);
  assert.equal(data.message, "Code already exists");
});

test("readApiJson marks non-2xx as failed even without success flag and maps error key", async () => {
  const data = await readApiJson(json({ error: "id is required" }, 400));
  assert.equal(data.success, false);
  assert.equal(data.message, "id is required");
});

test("readApiJson passes successful bodies through", async () => {
  const data = await readApiJson(json({ success: true, data: [1] }));
  assert.equal(data.success, true);
  assert.deepEqual(data.data, [1]);
});

test("readApiJson throws on non-JSON bodies", async () => {
  await assert.rejects(readApiJson(new Response("<html>", { status: 502 })), /HTTP 502/);
});
