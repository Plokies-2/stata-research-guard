"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { installedTest } = require("./fixtures/installed.cjs");
const { deliverHelp } = require("../mcp/help-sections.cjs");
const { buildCommandEvidence } = require("../mcp/server.cjs");

const data = path.join(__dirname, "../data");
const read = (name) => fs.readFileSync(path.join(data, name), "utf8");
const hash = (text) => crypto.createHash("sha256").update(text).digest("hex");

test("all reviewed maps, fine sections and prerequisites cover every line without embedding help", () => {
  const base = JSON.parse(read("command_help_sections.json")).guides;
  for (const [file, index] of [
    ["command_help_sections", "command_help_guides"],
    ["expanded_help_sections", "expanded_command_guides"],
    ["live_help_sections", null],
  ]) {
    const guides = index && JSON.parse(read(index + ".json")).guides;
    for (const navigation of JSON.parse(read(file + ".json")).guides) {
      const name = navigation.command || navigation.topic;
      if (guides) assert.equal(navigation.content_sha256, guides.find(g => g.command === name)?.content_sha256, name);
      if (navigation.reference_content_sha256) {
        const link = base.find(g => g.command === (navigation.reference_command || name));
        assert.equal(link?.content_sha256, navigation.reference_content_sha256, name);
        continue;
      }
      const last = navigation.sections.at(-1).end;
      const content = Array.from({ length: last }, (_, i) => `fixture ${i + 1}\n`).join("");
      for (const map of [navigation, navigation.detail].filter(Boolean)) {
        const ids = map.sections.map(s => s.id);
        assert.equal(new Set(ids).size, ids.length);
        let start = 1;
        for (const section of map.sections) {
          assert.equal(section.start, start, name);
          assert.ok(section.end >= start && section.end <= last);
          start = section.end + 1;
        }
        assert.equal(start, last + 1, name);
        for (const id of map.required_sections || []) assert.ok(ids.includes(id), id);
        for (const [id, needs] of Object.entries(map.required_sections_by_selection || {})) {
          assert.ok(ids.includes(id) && needs.every(n => ids.includes(n)), name);
        }
        for (const [parent, children] of Object.entries(map.section_groups || {})) {
          const old = navigation.sections.find(s => s.id === parent);
          assert.deepEqual(map.sections.filter(s => s.start >= old.start && s.end <= old.end).map(s => s.id), children);
        }
        const fixture = { ...navigation, content_sha256: hash(content) };
        assert.equal(deliverHelp({ content }, fixture, ids.reverse()).content, content, name);
        assert.equal(deliverHelp({ content }, fixture, ["whole-source"]).content, content);
      }
    }
  }
});

installedTest("option lookup returns bounded exact navigation, never an implicit selection", ["regress", "putexcel", "etable", "collect_export", "estimates_save"], async (t) => {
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

test("multi-file help follows actual boundaries and never borrows an absent component", async () => {
  const args = { request: "Compare two help families", selected_commands: ["gstats", "collect style"], include_paper_flow: false };
  const get = async (extra, missing) => (await buildCommandEvidence({ ...args, ...extra }, {
    liveHelpLookup: async topic => topic === missing
      ? { status: "unavailable", help: null, limitations: ["absent"] }
      : { status: "available", limitations: [], help: {
        help_topics: [topic], content: topic + "\n" + "line\n".repeat(topic.length),
        source_kind: "live_installed_help", source_files: [{ source_path: topic, source_sha256: hash(topic) }],
      } },
  })).command_evidence;
  const catalog = await get({ help_view: "catalog" });
  assert.deepEqual(catalog.map(row => row.command_help.section_catalog.length), [5, 19]);
  const ids = Object.fromEntries(catalog.map(row => [row.command, row.command_help.section_catalog.map(s => s.id)]));
  const sections = await get({ help_sections: ids });
  const full = await get({ help_view: "full" });
  for (const [i, row] of sections.entries()) assert.equal(row.command_help.content, full[i].command_help.content);
  const part = (await get({ help_sections: { gstats: ["winsor"] } }))[0].command_help;
  assert.deepEqual(part.selected_sections.map(s => s.id), ["gstats", "winsor"]);
  assert.ok(part.content.includes("gstats_winsor") && !part.content.includes("gstats_hdfe"));
  const [partial, intact] = await get({ help_view: "catalog" }, "gstats_winsor");
  assert.equal(partial.help_status, "partial");
  assert.match(partial.limitations.join(" "), /gstats_winsor/);
  assert.deepEqual(partial.command_help.section_catalog.map(s => s.id), ["whole-source"]);
  assert.equal(intact.help_status, "available");
});

installedTest("aliases reuse the same installed foundation and keep the requested name", ["macro", "xtreg"], async () => {
  const args = { request: "Check local macros and model options", selected_commands: ["macro", "local", "xtreg"],
    include_paper_flow: false, deduplicate_help: true };
  const [macro, local, xtreg] = (await buildCommandEvidence({
    ...args, help_sections: { macro: ["paths"], local: ["paths"], xtreg: ["fe-options"] },
  })).command_evidence;
  assert.equal(local.command, "local");
  assert.equal(local.command_help.content_ref, "#/command_evidence/0/command_help/content");
  assert.equal(local.command_help.foundation_sha256, macro.command_help.foundation_sha256);
  assert.match(xtreg.limitations.join(" "), /StataNow/);
  const reused = (await buildCommandEvidence({ ...args, selected_commands: ["local"], help_sections: { local: ["paths"] },
    known_help_foundations: { local: macro.command_help.foundation_sha256 } })).command_evidence[0].command_help;
  assert.deepEqual(reused.selected_sections.map(s => s.id), ["paths"]);
});

installedTest("expanded lookups, invalid requests and typo suggestions keep selection explicit", ["regress", "reghdfe", "putexcel"], async (t) => {
  const args = { request: "Locate formatting", selected_commands: ["putexcel"] };
  const res = await buildCommandEvidence({ ...args, expanded: true, expanded_commands: ["putexcel"], help_find: "nformat" });
  const doc = res.expanded_command_evidence[0].expanded_documentation;
  if (doc.content_sha256 && !doc.navigation_note) assert.equal(doc.section_catalog[0].id, "number-options");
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

installedTest("installed regress uses exact rendered text, complete source hashes and successful lookup status", ["regress"], async (t) => {
  const reviewed = JSON.parse(read("live_help_sections.json")).guides.find((r) => r.topic === "regress");
  const full = await buildCommandEvidence({ request: "Read installed source", selected_commands: ["regress"], help_view: "full" });
  const help = full.command_evidence[0].command_help;
  assert.equal(hash(help.content.replace(/\r?\n/g, "\r\n")), reviewed.content_sha256);
  const content = help.content;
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

installedTest("etable accepts old groups, focused options, mixed selections and visible foundations", ["etable"], async (t) => {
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
