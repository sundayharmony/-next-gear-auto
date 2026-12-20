import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Input } from "../src/components/ui/input";
import { Textarea } from "../src/components/ui/textarea";

function attr(html: string, tag: string, name: string): string | undefined {
  const m = html.match(new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`));
  return m?.[1];
}

for (const [name, Comp, tag] of [
  ["Input", Input, "input"],
  ["Textarea", Textarea, "textarea"],
] as const) {
  test(`${name} links its label and hint without an explicit id`, () => {
    const html = renderToStaticMarkup(createElement(Comp as typeof Input, { label: "Phone", hint: "Optional" }));
    const id = attr(html, tag, "id");
    assert.ok(id, "field gets a generated id");
    assert.equal(attr(html, "label", "for"), id);
    assert.equal(attr(html, tag, "aria-describedby"), `${id}-hint`);
    assert.match(html, new RegExp(`<p id="${id}-hint"`));
  });

  test(`${name} keeps an explicit id`, () => {
    const html = renderToStaticMarkup(createElement(Comp as typeof Input, { id: "phone", label: "Phone", error: "Required" }));
    assert.equal(attr(html, tag, "id"), "phone");
    assert.equal(attr(html, "label", "for"), "phone");
    assert.equal(attr(html, tag, "aria-describedby"), "phone-error");
  });
}
