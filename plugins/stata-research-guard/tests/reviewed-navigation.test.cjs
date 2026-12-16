"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { deliverHelp } = require("../mcp/help-sections.cjs");
const { buildCommandEvidence } = require("../mcp/server.cjs");

const data = path.join(__dirname, "../data");
const read = (name) => fs.readFileSync(path.join(data, name), "utf8");
const hash = (text) => crypto.createHash("sha256").update(text).digest("hex");

test("every bundled catalog partitions its reviewed text and names valid dependencies", () => {
  for (const file of ["command_help_sections.json", "expanded_help_sections.json"]) {
    for (const navigation of JSON.parse(read(file)).guides) {
      const content = read(navigation.content_file);
      assert.equal(hash(content), navigation.content_sha256, navigation.command);
      const catalog = deliverHelp({ content }, navigation, undefined, "catalog");
      const sections = catalog.section_catalog;
      const ids = sections.map((s) => s.id);
      const lines = content.match(/[^\n]*\n|[^\n]+$/g);
      let start = 1;
      for (const section of sections) {
        assert.equal(section.start, start, navigation.command);
        assert.ok(section.end >= start && section.end <= lines.length);
        assert.equal(section.characters, Array.from(lines.slice(start - 1, section.end).join("")).length);
        start = section.end + 1;
        for (const id of section.required_sections || catalog.required_sections) assert.ok(ids.includes(id), id);
      }
      assert.equal(start, lines.length + 1);
      assert.equal(new Set(ids).size, ids.length);
      assert.equal(deliverHelp({ content }, navigation, [...ids].reverse()).content, content);
      assert.equal(deliverHelp({ content }, navigation, ["whole-source"]).content, content);
      for (const [parent, children] of Object.entries(catalog.section_groups || {})) {
        const old = navigation.sections.find((s) => s.id === parent);
        assert.deepEqual(sections.filter((s) => s.start >= old.start && s.end <= old.end).map((s) => s.id), children);
      }
    }
  }
});

test("option lookup returns bounded exact navigation, never an implicit selection", async () => {
  for (const [command, query, expected] of [
    ["regress", "robust", "vce"], ["regress", "e(sample)", "stored-results"],
    ["putexcel", "nformat()", "numeric-format"], ["etable", "mstat", "model-options"],
    ["collect_export", "sheet", "excel-options"], ["estimates_save", "number", "options"],
  ]) {
    const args = { request: "Locate option", selected_commands: [command], include_paper_flow: false };
    const get = async extra => (await buildCommandEvidence({ ...args, ...extra })).command_evidence[0].command_help;
    const hit = await get({ help_find: query });
    assert.equal(hit.content, null);
    assert.equal(hit.delivery, "catalog_only");
    assert.equal(hit.section_catalog[0].id, expected);
    assert.ok(hit.section_catalog.length <= 5);
    assert.equal(hit.section_groups, undefined);
    const body = await get({ help_sections: { [command]: [expected] } });
    assert.ok(body.content.toLowerCase().includes(query.replace("()", "").toLowerCase()));
    const all = await get({ help_view: "catalog" });
    assert.ok(all.section_catalog.filter(row => row.names).length <= 3);
    assert.ok(JSON.stringify(hit.section_catalog).length < JSON.stringify(all.section_catalog).length);
  }
});

test("lookup distinguishes related methods and reports misses without returning text", () => {
  const content = "B.set_column_width(x)\nB.fmtid_set_column_width(y)\n";
  const nav = { content_sha256: hash(content), sections: [
    { id: "direct", title: "Direct", start: 1, end: 1 },
    { id: "shared", title: "Shared", start: 2, end: 2 },
  ] };
  const find = query => deliverHelp({ content }, nav, undefined, "catalog", undefined, query);
  assert.deepEqual(find("B.set_column_width()").section_catalog.map(row => row.id), ["direct"]);
  assert.equal(find("fmtid_set_column_width").section_catalog[0].match_line, 2);
  assert.equal(find("column_width").matching_sections, 0);
  assert.equal(find("column_width").content, null);
});

test("expanded lookups, invalid requests and typo suggestions keep selection explicit", async () => {
  const args = { request: "Locate formatting", selected_commands: ["putexcel"] };
  const res = await buildCommandEvidence({ ...args, expanded: true, expanded_commands: ["putexcel"], help_find: "nformat" });
  assert.equal(res.expanded_command_evidence[0].expanded_documentation.section_catalog[0].id, "number-options");
  for (const extra of [{ help_find: ".*" }, { help_find: "" }, { help_find: "sheet", help_view: "full" },
    { help_find: "sheet", help_sections: { putexcel: ["command"] } }]) {
    await assert.rejects(buildCommandEvidence({ ...args, ...extra }), /help_find/);
  }
  for (const [command, id, expected] of [["putexcel", "numric-format", "numeric-format"],
    ["reghdfe", "options-absorb", "absorb-syntax"], ["regress", "robust", "vce"]]) {
    await assert.rejects(buildCommandEvidence({ ...args, selected_commands: [command], help_sections: { [command]: [id] } }),
      err => {
        const line = err.message.split("\n").find(s => s.startsWith("Suggested IDs"));
        assert.equal(JSON.parse(line.slice(line.indexOf("{")))[id][0], expected);
        assert.match(err.message, /No replacement was selected/);
        return true;
      });
  }
});

test("installed regress uses exact rendered text, complete source hashes and successful lookup status", async () => {
  const reviewed = JSON.parse(read("live_help_sections.json")).guides.find((r) => r.topic === "regress");
  const content = read("command_help_guides/regress.txt").trimEnd().replaceAll("\n", "\r\n");
  assert.equal(hash(content), reviewed.content_sha256);
  const help = { command: "regress", source_kind: "live_installed_help", help_topics: ["regress"],
    content_sha256: hash(content), content, source_path: "regress.sthlp",
    source_files: Object.entries(reviewed.source_files).map(([source_path, source_sha256]) => ({ source_path, source_sha256 })) };
  const args = { request: "Read variance options", selected_commands: ["regress"], help_source: "installed",
    help_sections: { regress: ["vce"] }, include_paper_flow: false };
  const get = async (source, status = "available") => (await buildCommandEvidence(args, {
    liveHelpLookup: async () => ({ status, help: source, limitations: [] }),
  })).command_evidence[0].command_help;
  const narrow = await get(help);
  assert.deepEqual(narrow.selected_sections.map((s) => s.id), ["syntax", "vce"]);
  assert.match(narrow.content, /vce\(hc2/);
  assert.deepEqual(narrow.source_files, help.source_files);
  for (const stale of [await get(help, "partial"), await get({ ...help, content: content + " " }),
    await get({ ...help, source_files: help.source_files.slice(1) }),
    await get({ ...help, source_files: help.source_files.map((f) => ({ ...f, source_sha256: "changed" })) })]) {
    assert.equal(stale.content, null);
    assert.deepEqual(stale.section_catalog.map((s) => s.id), ["whole-source"]);
  }
});

test("etable accepts old groups, focused options, mixed selections and visible foundations", async () => {
  const args = { request: "Read coefficient statistic options", selected_commands: ["etable"], include_paper_flow: false };
  const get = async (ids, extra) => (await buildCommandEvidence({ ...args, help_sections: { etable: ids }, ...extra })).command_evidence[0].command_help;
  const narrow = await get(["coefficient-options"]);
  assert.match(narrow.content, /keep\(coeflist\)/);
  assert.match(narrow.content, /estimates\(namelist\)/);
  const old = await get(["options"]);
  assert.ok(old.content.length > narrow.content.length);
  assert.ok(old.selected_sections.some((s) => s.id === "options"));
  const mixed = await get(["syntax", "coefficient-options"]);
  assert.deepEqual(mixed.requested_sections, ["syntax", "coefficient-options"]);
  assert.equal(new Set(mixed.selected_sections.map((s) => s.id)).size, mixed.selected_sections.length);
  const reused = await get(["coefficient-options"], { known_help_foundations: { etable: narrow.foundation_sha256 } });
  assert.deepEqual(reused.selected_sections.map((s) => s.id), ["coefficient-options"]);
});
