"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { findEntries, renderEntries, manualReader } = require("../mcp/local-manual.cjs");
const { buildCommandEvidence } = require("../mcp/server.cjs");

test("manual entry matching rejects nearby names, missing pages and discontinuous matches", () => {
  const titles = [{ entry_title: "a test" }, { entry_title: "a test post" }];
  const pages = ["Index", "a test post — More\nA", "a  test — Overview\nB", "a test – Overview  4\nC"];
  const entries = findEntries(pages, titles);
  assert.deepEqual(entries.map(e => e.physical_pdf_pages), [[3, 4], [2, 2]]);
  const body = renderEntries(pages.slice(1), 2, entries, "Stata");
  assert.ok(body.includes("B\n\nC"));
  assert.ok(body.indexOf("B\n") < body.indexOf("\nA\n"));
  assert.throws(() => findEntries(pages.slice(2), titles), /contiguous/);
  assert.throws(() => findEntries([...pages, "Gap", pages[2]], titles), /contiguous/);
  assert.throws(() => renderEntries(pages.slice(0, 3), 1, entries, "Stata"), /Unexpected header/);
  assert.throws(() => renderEntries([...pages.slice(0, 3), "a test — Heading"], 1, entries, "Stata"), /Missing PDF text/);
});

test("reviewed PDF cleanup distinguishes page numbers, data, syntax and equation symbols", () => {
  const group = [{ entry_title: "demo", physical_pdf_pages: [30, 31] }];
  const pages = ["demo — Title\n\x03   Options\n\x03\n. display ”‘value’”\nThe author’s note\n" + " ".repeat(40) + "19\n",
    "demo — Title 20\n. matrix result = e(b)’\n. display ”Don’t”\nResidual + \x0f\n" + " ".repeat(40) + "20\n"];
  const read = book => renderEntries(pages, 30, group, "Stata", book);
  const cleaned = read("r.pdf");
  assert.ok(cleaned.includes(". display \"\`value'\""));
  assert.ok(cleaned.includes("The author’s note"));
  assert.ok(cleaned.includes("e(b)'\n. display \"Don’t\""));
  assert.match(cleaned, /Residual \+ ϵ\n +20\n$/);
  assert.doesNotMatch(cleaned, /19|[\x01-\x03]/);
  assert.match(read("d.pdf"), /19/);
  assert.match(read(), /19[\s\S]*�/);
});

test("manual lookup never substitutes an old range when the book is missing or changed", async t => {
  const previous = process.env.STATA_DOCS;
  t.after(() => { if (previous === undefined) delete process.env.STATA_DOCS; else process.env.STATA_DOCS = previous; });
  process.env.STATA_DOCS = __dirname;
  const args = { request: "Read local PDF", selected_commands: ["regress"], expanded: true, expanded_commands: ["regress"] };
  const get = async options => (await buildCommandEvidence(args, options)).expanded_command_evidence[0].expanded_documentation;
  const missing = await get({ readManual: manualReader() });
  assert.equal(missing.expanded_documentation_status, "unavailable");
  assert.equal(missing.content, null);
  assert.match(missing.limitations[0], /Missing r.pdf/);
  const changed = await get({ readManual: async g => ({ command: g.command, source_sha256: "changed", content: "x\n".repeat(12500) }) });
  assert.deepEqual(changed.section_catalog.map(row => row.id), ["whole-source"]);
});
