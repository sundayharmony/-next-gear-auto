import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOTS = [
  "src/app/admin",
  "src/app/manager",
  "src/app/owner",
  "src/components/admin",
  "src/components/staff",
  "src/components/owner",
  "src/components/ui",
  "src/lib/utils",
];

const HUES =
  "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";

/** Pale backgrounds and dark text: readable on white, unreadable on the dark staff theme. */
const LIGHT_ONLY = new RegExp(
  `(?<![\\w:/-])((?:hover:)?(?:bg-(?:${HUES})-(?:50|100|200)|text-(?:${HUES})-(?:600|700|800|900|950))(?:/\\d+)?)(?![\\w/])`,
  "g"
);

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

test("every coloured tint used in the staff panels has a dark theme value", () => {
  const css = fs.readFileSync("src/app/styles/admin-dark.css", "utf8");
  const defined = new Set(
    [...css.matchAll(/\.((?:[\w-]|\\[:/])+)/g)].map((m) => m[1].replace(/\\/g, ""))
  );
  const missing = new Map<string, string>();
  for (const file of ROOTS.flatMap(sourceFiles)) {
    for (const [, cls] of fs.readFileSync(file, "utf8").matchAll(LIGHT_ONLY)) {
      if (!defined.has(cls) && !missing.has(cls)) missing.set(cls, file);
    }
  }
  assert.deepEqual([...missing], [], "add these to src/app/styles/admin-dark.css");
});
