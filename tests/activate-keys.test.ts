import { test } from "node:test";
import assert from "node:assert/strict";
import type { KeyboardEvent } from "react";
import { onActivateKeys } from "../src/lib/utils/activate-keys";

function fakeEvent(key: string, onSelf = true) {
  const el = {};
  let prevented = false;
  const e = {
    key,
    target: onSelf ? el : {},
    currentTarget: el,
    preventDefault: () => {
      prevented = true;
    },
  } as unknown as KeyboardEvent<HTMLElement>;
  return { e, prevented: () => prevented };
}

test("Enter and Space activate and prevent scrolling", () => {
  for (const key of ["Enter", " "]) {
    let calls = 0;
    const ev = fakeEvent(key);
    onActivateKeys(() => calls++)(ev.e);
    assert.equal(calls, 1);
    assert.equal(ev.prevented(), true);
  }
});

test("other keys and keys from child controls are ignored", () => {
  let calls = 0;
  const handler = onActivateKeys(() => calls++);
  handler(fakeEvent("a").e);
  handler(fakeEvent("Tab").e);
  const child = fakeEvent("Enter", false);
  handler(child.e);
  assert.equal(calls, 0);
  assert.equal(child.prevented(), false);
});
