"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");
const test = require("node:test");

const ROOT = path.resolve(__dirname, "..");
const SERVER_PATH = path.join(ROOT, "mcp", "server.cjs");
const {
  PHASE_INPUT_SCHEMAS,
  TOOL_DEFINITIONS,
  buildCommandEvidence,
  dispatch,
  lookupLiveStataHelp,
} = require(SERVER_PATH);

test("command evidence delivers the complete rules linked by the writing skill", async () => {
  const dir = path.join(ROOT, "skills", "stata-replication-workflow");
  const skill = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
  const { main_rules } = await buildCommandEvidence({ request: "Fit the new specification", selected_commands: ["regress"] });
  const commonPath = "references/general-rules.md";
  assert.ok(skill.includes("(" + commonPath + ")"));
  const rules = fs.readFileSync(path.join(dir, commonPath), "utf8");
  assert.equal(main_rules.content, rules);
  assert.equal(main_rules.sha256, require("node:crypto").createHash("sha256").update(rules).digest("hex"));
  for (const file of ["INSTRUCTIONS.md", "skills/stata-peer-audit/SKILL.md",
      "skills/stata-replication-workflow/SKILL.md", "skills/stata-replication-workflow/references/after-editing.md"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), "utf8"), /--checks-only/, file);
  }
});

test("the outcome list diagnostic distinguishes the two published examples", () => {
  const dir = path.join(ROOT, "skills", "stata-replication-workflow");
  const examples = fs.readFileSync(path.join(dir, "references", "code-examples.md"), "utf8");
  const groupExample = examples.split("## Name each outcome group")[1].split("\n## ")[0];
  const code = [...groupExample.matchAll(/```stata\r?\n([\s\S]*?)```/g)].map(m => m[1]);
  const { writingFindings } = require("../hooks/stata-repeats.cjs");
  assert.ok(writingFindings(code[0]).some(f => f.kind === "outcome list"));
  assert.match(code[1], /foreach \w+ of global \w+/);
  assert.match(code[1], /estimates save /);
  assert.deepEqual(writingFindings(code[1]), []);
});

test("the writer shows one complete outcome-to-table path with visible fits", () => {
  const section = fs.readFileSync(path.join(ROOT, "skills/stata-replication-workflow/SKILL.md"), "utf8");
  const example = section?.match(/```stata\r?\n([\s\S]*?)```/)?.[1];
  assert.ok(example);
  assert.match(example, /foreach \w+ of global \w+/);
  const names = [...example.matchAll(/^\s*estimates store (\w+)/gm)].map(m => m[1]);
  assert.equal(names.length, 2);
  assert.notEqual(names[0], names[1]);
  const fits = example.split(/^\s*regress /m).slice(1);
  assert.equal(fits.length, 2);
  const formulas = fits.map(fit => fit.split(",")[0].trim().split(/\s+/));
  assert.equal(formulas[0].length, 2);
  assert.deepEqual(formulas[1].slice(0, 2), formulas[0]);
  assert.ok(formulas[1].length > formulas[0].length);
  for (const [index, fit] of fits.entries()) {
    assert.ok(fit.includes("estimates title: " + names[index]));
    assert.ok(fit.includes("estimates store " + names[index]));
    assert.match(fit, /vce\(robust\)/);
    assert.match(fit, /estimates save /);
  }
  const saves = [...example.matchAll(/estimates save "([^"]+)", (replace|append)/g)];
  assert.deepEqual(saves.map(m => m[2]), ["replace", "append"]);
  assert.equal(saves[0][1], saves[1][1]);
  assert.ok(example.includes("etable, estimates(" + names.join(" ") + ")"));
  assert.ok(example.includes("coefplot " + names.join(" ") + ","));
  for (const stat of ["_r_b", "_r_se"]) assert.ok(example.includes("cstat(" + stat + ", nformat("));
  assert.doesNotMatch(example, /(?:postfile|frame post|putexcel|matrix |mata\s*:|\bxl\s*\(|python\s*:|estimates use )/i);
  const { writingFindings, findRepeats } = require("../hooks/stata-repeats.cjs");
  const { alignContinuations } = require("../hooks/stata-align.cjs");
  assert.deepEqual(writingFindings(example), []);
  assert.deepEqual(findRepeats(example).filter(f => !f.advisory), []);
  const alignment = alignContinuations(example);
  assert.deepEqual(alignment.changed, []);
  assert.deepEqual(alignment.review, []);
});

function readJsonl(name) {
  return fs.readFileSync(path.join(ROOT, "data", name), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map(JSON.parse);
}

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "data", name), "utf8"));
}

function deepKeys(value, keys = new Set()) {
  if (Array.isArray(value)) {
    for (const row of value) deepKeys(row, keys);
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      keys.add(key);
      deepKeys(child, keys);
    }
  }
  return keys;
}

const PAPER_PROFILES = readJsonl("paper_example_profiles.jsonl");
const PAPER_BLOCKS = readJsonl("high_quality_paper_blocks.jsonl");
const PAPER_EXECUTION_CONTEXTS = readJsonl("paper_execution_contexts.jsonl");
const COMMAND_HELP_INDEX = readJson("command_help_guides.json");
const EXPANDED_GUIDE_INDEX = readJson("expanded_command_guides.json");
const COMMAND_SOURCE_CATALOG = readJson("command_source_catalog.json");

test("each paper flow points into a selectable original block, in source order", () => {
  const flows = readJson("paper_flows.json");
  for (const [command, flow] of Object.entries(flows)) {
    const profile = PAPER_PROFILES.find(row => row.block_id === flow.block_id);
    const block = PAPER_BLOCKS.find(row => row.block_id === flow.block_id);
    assert.equal(profile.focus_command, command);
    assert.equal(block.focus_command, command);
    assert.equal(profile.source_block_sha256, block.block_code_sha256);
    const lines = block.block_code.split(/\r?\n/);
    let previous = block.block_span_start - 1;
    for (const [line, name, fragment] of flow.steps) {
      assert.ok(line > previous && line <= block.block_span_end, command);
      const source = lines[line - block.block_span_start];
      const offset = source.toLowerCase().indexOf(name.toLowerCase());
      assert.ok(offset >= 0, command + " at line " + line);
      if (fragment !== undefined) {
        assert.ok(fragment.trim() && source.includes(fragment, offset + name.length), command + " at line " + line);
      }
      assert.doesNotMatch(source.trimStart(), /^(?:\*|\/\/)/);
      previous = line;
    }
    assert.ok(flow.steps.some(([line]) => block.target_spans.some(span =>
      line >= span.span_start && line <= span.span_end)), command);
  }
});

test("ordinary help reveals one expandable source flow and callers can skip it on a follow-up", async () => {
  const args = { request: "Find a school-level randomization example", selected_commands: ["ritest", "count"], help_view: "catalog" };
  const result = await callTool(args);
  const [ritest, count] = result.command_evidence;
  assert.deepEqual(ritest.paper_flow, {
    block_id: "ritest_school_permutation_figure_a6", steps: "keep → ritest → graph export",
  });
  assert.equal("paper_example_catalog" in ritest, false);
  assert.equal("paper_flow" in count, false);
  const hidden = await callTool({ ...args, include_paper_flow: false });
  assert.equal("paper_flow" in hidden.command_evidence[0], false);
  assert.deepEqual(hidden.command_evidence[0].command_help, ritest.command_help);
  const original = await callTool({ request: "Read the source options and the chosen figure",
    selected_commands: ["ritest"], expanded: true, selected_block_ids: [ritest.paper_flow.block_id] });
  assert.match(original.paper_usage_cards[0].paper_code, /reps\(1000\) cluster\(school_id\)/);
  assert.match(original.paper_usage_cards[0].paper_code, /AF6Permutation_graph\.pdf/);
  await assert.rejects(buildCommandEvidence({ ...args, include_paper_flow: "false" }), /must be boolean/);
});

test("flow distinguishes residual prediction and full panel filling on the first call", async () => {
  const { command_evidence: [prediction, panel] } = await callTool({
    request: "Fix my prediction and panel filling code", selected_commands: ["predict", "tsfill"],
  });
  assert.match(prediction.paper_flow.steps, /predict …, residuals → reg → predict …, residuals/);
  assert.match(panel.paper_flow.steps, /gen ADP=1 → xtset → tsfill, full → replace ADP=0 if ADP==\./);
});

test("a paper can remain discoverable without being presented as a default workflow", async () => {
  const args = { request: "How did the authors pass event-study variances to the plot?",
    selected_commands: ["eventstudyinteract"], help_view: "catalog" };
  const [entry] = (await callTool({ ...args, include_paper_catalog: "brief" })).command_evidence;
  assert.equal("paper_flow" in entry, false);
  const candidate = entry.paper_example_catalog.find(row => row.block_id === "manual-block-054");
  assert.ok(candidate);
  assert.equal("guard_reading_note" in candidate, false);
  const [card] = (await callTool({ request: args.request, selected_commands: args.selected_commands,
    expanded: true, selected_block_ids: [candidate.block_id] })).paper_usage_cards;
  const block = PAPER_BLOCKS.find(row => row.block_id === candidate.block_id);
  assert.equal(card.paper_code, block.block_code);
  assert.match(card.guard_reading_note, /covariances with the first coefficient/);
  const originalPath = card.source_provenance[0].original_path;
  assert.equal(originalPath, "corpus/packages/175582/Code/Analysis/Figures_MainText/Figures_MainText.do");
  const archived = readJson("source_archive/index.json").sources[originalPath];
  const lines = fs.readFileSync(path.join(ROOT, archived.archive_path), "utf8").split(/\r?\n/);
  assert.equal(lines.slice(card.source_line_span.start - 1, card.source_line_span.end).join("\n"), card.paper_code);
});

test("paper catalogs are opt-in and omitting them leaves help and rules unchanged", async () => {
  const args = { request: "Read outreg2 syntax", selected_commands: ["outreg2"] };
  const full = await buildCommandEvidence({ ...args, include_paper_catalog: true });
  const compact = await buildCommandEvidence({ ...args, include_paper_catalog: false });
  const expected = structuredClone(full);
  delete expected.command_evidence[0].paper_example_catalog;
  expected.command_evidence[0].paper_example_catalog_omitted = true;
  assert.deepEqual(compact, expected);
  assert.deepEqual(await buildCommandEvidence(args), compact);
});

test("brief catalogs preserve each selectable ID and label and open a different original block", async () => {
  const args = { request: "Choose another append example", selected_commands: ["append", "count", "postfile"], help_view: "catalog" };
  const full = (await callTool({ ...args, include_paper_catalog: true })).command_evidence;
  const brief = (await callTool({ ...args, include_paper_catalog: "brief" })).command_evidence;
  const expected = full[0].paper_example_catalog.map(({ block_id, variant_label }) => ({ block_id, variant_label }));
  assert.deepEqual(brief.map(row => row.paper_example_catalog), [expected, [], []]);
  const other = brief[0].paper_example_catalog.find(row => row.block_id !== brief[0].paper_flow.block_id);
  const source = await callTool({ request: "Read the selected original", selected_commands: ["append"],
    expanded: true, selected_block_ids: [other.block_id] });
  const block = PAPER_BLOCKS.find(row => row.block_id === other.block_id);
  assert.equal(source.paper_usage_cards[0].paper_code, block.block_code);

  const installed = await buildCommandEvidence({ ...args, help_source: "installed", include_paper_catalog: "brief" }, {
    liveHelpLookup: async () => ({ status: "unavailable", help: null, limitations: [] }),
  });
  assert.deepEqual(installed.command_evidence.map(row => row.paper_example_catalog), [expected, [], []]);
});

test("duplicate help references restore the exact default response in both help phases", async () => {
  for (const expanded of [false, true]) {
    const args = { request: "Read shared encode help", selected_commands: ["encode", "decode"], help_view: "full",
      ...(expanded ? { expanded: true, expanded_commands: ["encode", "decode"] } : {}) };
    const full = await buildCommandEvidence(args);
    const compact = await buildCommandEvidence({ ...args, deduplicate_help: true });
    const rowsKey = expanded ? "expanded_command_evidence" : "command_evidence";
    const helpKey = expanded ? "expanded_documentation" : "command_help";
    const first = compact[rowsKey][0][helpKey];
    const second = compact[rowsKey][1][helpKey];
    assert.equal(typeof first.content, "string");
    assert.equal(second.content, null);
    assert.equal(second.content_ref, `#/${rowsKey}/0/${helpKey}/content`);
    second.content = first.content;
    delete second.content_ref;
    assert.deepEqual(compact, full);
    assert.deepEqual(await buildCommandEvidence({ ...args, deduplicate_help: false }), full);
  }
});

test("help deduplication preserves distinct delivered bodies and unavailable live help", async () => {
  let call = 0;
  const result = await buildCommandEvidence({ request: "Read exact topics", selected_commands: ["alpha", "beta", "gamma"],
    include_paper_catalog: false, deduplicate_help: true }, {
    liveHelpLookup: async () => ++call < 3
      ? { status: "available", limitations: [], help: { content: `Different section ${call}`, content_sha256: "same-source-hash" } }
      : { status: "unavailable", limitations: ["Missing help"], help: null },
  });
  assert.equal(result.command_evidence[0].command_help.content, "Different section 1");
  assert.equal(result.command_evidence[1].command_help.content, "Different section 2");
  assert.equal(result.command_evidence[2].command_help, null);
  assert.deepEqual(result.command_evidence[2].limitations, ["Missing help"]);
  assert.ok(result.command_evidence.every(row => row.paper_example_catalog_omitted === true));
});

test("compact help controls reject invalid types and unsupported phases", async () => {
  const args = { request: "Read count", selected_commands: ["count"] };
  for (const option of ["include_paper_catalog", "deduplicate_help"]) {
    await assert.rejects(buildCommandEvidence({ ...args, [option]: "false" }), /must be boolean/);
    await assert.rejects(buildCommandEvidence({ request: "Discover", [option]: true }), /does not allow/);
  }
  for (const value of ["full", "", null, 1, {}]) {
    await assert.rejects(buildCommandEvidence({ ...args, include_paper_catalog: value }), /include_paper_catalog must be boolean or "brief"/);
  }
  await assert.rejects(buildCommandEvidence({ request: "Discover", include_paper_catalog: "brief" }), /does not allow/);
  await assert.rejects(buildCommandEvidence({ ...args, expanded: true, expanded_commands: ["count"], include_paper_catalog: "brief" }), /does not allow/);
  await assert.rejects(buildCommandEvidence({ ...args, expanded: true, expanded_commands: ["count"], include_paper_catalog: false }), /does not allow/);
});

test("MCP exposes one simple exact-key three-phase lookup tool", async () => {
  assert.equal(TOOL_DEFINITIONS.length, 1);
  assert.equal(TOOL_DEFINITIONS[0].name, "get_stata_command_evidence");
  assert.equal(PHASE_INPUT_SCHEMAS.length, 3);
  assert.equal(PHASE_INPUT_SCHEMAS[2].anyOf.length, 2);
  const phaseKeys = new Set(PHASE_INPUT_SCHEMAS.flatMap((phase) => Object.keys(phase.properties)));
  assert.deepEqual(Object.keys(TOOL_DEFINITIONS[0].inputSchema.properties).sort(), [...phaseKeys].sort());
  assert.equal("outputSchema" in TOOL_DEFINITIONS[0], false);
  assert.doesNotMatch(JSON.stringify(TOOL_DEFINITIONS), /project_path|target_files|known_constraints/);
});

test("every tool advertises one top-level object schema that Claude Code accepts", () => {
  for (const tool of TOOL_DEFINITIONS) {
    assert.equal(tool.inputSchema.type, "object", tool.name);
    for (const key of ["oneOf", "anyOf", "allOf"]) assert.equal(key in tool.inputSchema, false, `${tool.name} has top-level ${key}`);
  }
});

test("Phase 1 returns common main rules and a compact neutral index of every registered command", async () => {
  const result = await buildCommandEvidence({ request: "Choose Stata commands" });
  assert.deepEqual(Object.keys(result), ["phase", "main_rules", "command_dictionary"]);
  assert.equal(result.phase, "discovery");
  assert.equal(result.main_rules.content, fs.readFileSync(path.join(ROOT, "skills/stata-replication-workflow/references/general-rules.md"), "utf8"));
  assert.deepEqual(result.command_dictionary.map((row) => row.command), COMMAND_SOURCE_CATALOG.commands.map((row) => row.command));

  const directPhase2 = await buildCommandEvidence({ request: "Use count", selected_commands: ["count"] });
  const directPhase3 = await buildCommandEvidence({
    request: "Expand count",
    selected_commands: ["count"],
    expanded: true,
    expanded_commands: ["count"],
  });
  assert.deepEqual(directPhase2.main_rules, result.main_rules);
  assert.deepEqual(directPhase3.main_rules, result.main_rules);
  assert.equal("command_dictionary" in directPhase2, false);

  for (const command of result.command_dictionary) {
    for (const field of [
      "command",
      "family_id",
      "stages",
      "role",
    ]) {
      assert.ok(Object.hasOwn(command, field), `${command.command} lacks ${field}`);
    }
    for (const omitted of [
      "capabilities",
      "required_input_state",
      "output_interface",
      "tradeoffs_and_incompatibilities",
    ]) {
      assert.equal(Object.hasOwn(command, omitted), false, `${command.command} retained ${omitted}`);
    }
  }
  const keys = deepKeys(result);
  for (const key of [
    "full_command_guides",
    "paper_example_catalog",
    "paper_usage_cards",
    "score",
    "rank",
    "winner",
    "promotion_status",
  ]) {
    assert.equal(keys.has(key), false);
  }
});

test("Phase 2 returns official help for the six core data-inspection commands", async () => {
  const commands = ["count", "describe", "ds", "levelsof", "list", "lookfor"];
  const result = await buildCommandEvidence({
    request: "Inspect data structure, variables, values, levels, and sample size",
    selected_commands: commands,
    help_view: "full",
  });
  assert.deepEqual(result.command_evidence.map((row) => row.command), commands);
  assert.deepEqual(result.command_evidence.map((row) => row.help_status), commands.map(() => "available"));
  for (const evidence of result.command_evidence) {
    assert.equal(evidence.command_help.authority, "StataCorp official");
    assert.equal(evidence.expanded_documentation.status, "available");
  }
  assert.match(result.command_evidence[0].command_help.content, /count observations/i);
  assert.match(result.command_evidence[1].command_help.content, /describe data in memory/i);
  assert.match(result.command_evidence[2].command_help.content, /r\(varlist\)/);
  assert.match(result.command_evidence[3].command_help.content, /distinct levels/i);
  assert.match(result.command_evidence[4].command_help.content, /displays the values of variables/i);
  assert.match(result.command_evidence[5].command_help.content, /variable names and labels/i);
});

test("Phase 2 returns Stata-rendered xtreg help without a default paper catalog", async () => {
  const result = await buildCommandEvidence({ request: "Use xtreg", selected_commands: ["xtreg"], help_view: "full" });
  assert.deepEqual(Object.keys(result), [
    "phase",
    "main_rules",
    "selected_commands",
    "command_evidence",
  ]);
  assert.match(result.main_rules.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(result.selected_commands, ["xtreg"]);
  assert.equal(result.command_evidence.length, 1);
  const evidence = result.command_evidence[0];
  assert.equal(evidence.command, "xtreg");
  assert.equal(evidence.help_status, "available");
  assert.equal(evidence.command_help.command, "xtreg");
  assert.equal(evidence.command_help.source_version, "Stata 18 installation with explicitly marked StataNow features");
  assert.match(evidence.command_help.content, /xtreg depvar/);
  assert.match(evidence.command_help.content, /Syntax/);
  assert.match(evidence.command_help.limitations.join(" "), /StataNow-only/);
  assert.equal("full_manual_available" in evidence.command_help, false);
  assert.equal("paper_example_count" in evidence.command_help, false);
  assert.equal(evidence.expanded_documentation.status, "available");
  assert.equal(evidence.expanded_documentation.source_version, "Stata 18 installation with explicitly marked StataNow features");
  assert.match(evidence.expanded_documentation.limitations.join(" "), /StataNow-only/);
  assert.equal(evidence.paper_example_catalog_omitted, true);
  assert.equal(deepKeys(evidence).has("full_command_guide"), false);
});

test("Phase 2 resolves multiple selected commands independently in request order", async () => {
  const result = await buildCommandEvidence({
    request: "Use several commands",
    selected_commands: ["duplicates", "cgmreg", "xtivreg", "jwdidstacked"],
    help_view: "full",
  });
  assert.deepEqual(
    result.command_evidence.map((row) => row.command),
    ["duplicates", "cgmreg", "xtivreg", "jwdidstacked"],
  );
  assert.deepEqual(
    result.command_evidence.map((row) => row.help_status),
    ["available", "available", "available", "unavailable"],
  );

  const [duplicates, cgmreg, xtivreg, jwdidstacked] = result.command_evidence;
  assert.equal(duplicates.command_help.command, "duplicates");
  assert.match(cgmreg.command_help.content, /cluster\(varlist\)/);
  assert.equal(cgmreg.expanded_documentation.status, "same_source_as_help");
  assert.equal(xtivreg.command_help.command, "xtivreg");
  assert.equal(jwdidstacked.command_help, null);
  assert.equal(jwdidstacked.expanded_documentation.status, "unavailable");
});

test("every registered command has a help entry and an expanded-documentation entry", async () => {
  assert.doesNotMatch(JSON.stringify(COMMAND_SOURCE_CATALOG), /full_command_guides/);
  const statuses = new Set(["available", "unavailable"]);
  const helpByCommand = new Map(COMMAND_HELP_INDEX.guides.map((row) => [row.command, row]));
  const expandedByCommand = new Map(EXPANDED_GUIDE_INDEX.guides.map((row) => [row.command, row]));
  for (const { command } of COMMAND_SOURCE_CATALOG.commands) {
    assert.ok(helpByCommand.has(command), `${command} lacks help`);
    assert.ok(expandedByCommand.has(command), `${command} lacks expanded documentation status`);
  }
  for (const row of COMMAND_HELP_INDEX.guides) {
    assert.ok(statuses.has(row.help_status), `${row.command}: ${row.help_status}`);
    if (row.help_status === "available") {
      assert.ok(row.help_topics.length > 0, row.command);
      assert.ok(fs.existsSync(path.join(ROOT, "data", row.content_file)), row.content_file);
    }
  }
  const expandedStatuses = new Set(["available", "same_source_as_help", "supplemental", "unavailable"]);
  assert.ok(EXPANDED_GUIDE_INDEX.guides.every((row) => expandedStatuses.has(row.expanded_documentation_status)));

  const collectStyle = helpByCommand.get("collect_style");
  assert.match(collectStyle.limitations.join(" "), /Stata 18 scope excludes/);
  assert.match(fs.readFileSync(path.join(ROOT, "data", collectStyle.content_file), "utf8"), /collect style _cons/);
});

test("Phase 3 expands only the exact requested command subset without requiring a paper block", async () => {
  const result = await buildCommandEvidence({
    request: "Read more about regress",
    help_view: "full",
    selected_commands: ["regress", "margins", "marginsplot", "outreg2"],
    expanded: true,
    expanded_commands: ["regress"],
  });
  assert.equal(result.phase, "expanded_context");
  assert.deepEqual(result.expanded_commands, ["regress"]);
  assert.deepEqual(result.selected_block_ids, []);
  assert.deepEqual(result.paper_usage_cards, []);
  assert.equal(result.expanded_command_evidence.length, 1);
  assert.equal(result.expanded_command_evidence[0].command, "regress");
  const documentation = result.expanded_command_evidence[0].expanded_documentation;
  assert.equal(documentation.expanded_documentation_status, "available");
  assert.equal(documentation.source_version, "Stata 18 installation");
  assert.match(documentation.content, /^regress — Linear regression/m);
  assert.match(documentation.content, /regress depvar/);
});

test("Phase 3 returns the original paper code without the archived editorial rewrite", async () => {
  const result = await buildCommandEvidence({
    request: "Read an attributed editorial example",
    selected_commands: ["ivregress"],
    expanded: true,
    selected_block_ids: ["manual-block-085"],
  });
  const card = result.paper_usage_cards[0];
  const stored = PAPER_BLOCKS.find((row) => row.block_id === card.block_id);
  assert.equal(card.paper_code, stored.block_code);
  assert.ok(stored.editorial_adaptation.code);
  assert.equal("editorial_adaptation" in card, false);
  assert.equal(card.source_provenance[0].code_license, "CC-BY-4.0");
  assert.ok(card.source_provenance[0].paper_authors.length > 0);
});

test("Phase 3 delivers the original code-specific license notice", async () => {
  const result = await buildCommandEvidence({
    request: "Read a paper example with its MIT notice",
    selected_commands: ["graph"],
    expanded: true,
    selected_block_ids: ["manual-block-069"],
  });
  const provenance = result.paper_usage_cards[0].source_provenance[0];
  assert.equal(provenance.code_license, "MIT");
  assert.equal(provenance.license_notices[0].content,
    fs.readFileSync(path.join(ROOT, "LICENSES", "MIT-185943.txt"), "utf8"));
});

test("out-of-dictionary exact topics use live help without a separate help tool", async () => {
  const result = await buildCommandEvidence(
    { request: "Use anova", selected_commands: ["anova"] },
    {
      liveHelpLookup: (command) => ({
        status: "available",
        help: {
          command,
          authority: "StataCorp official help from active Stata 18 installation",
          source_kind: "live_installed_help",
          content: "anova depvar termlist",
          limitations: [],
        },
        limitations: [],
      }),
    },
  );
  const evidence = result.command_evidence[0];
  assert.equal(evidence.command, "anova");
  assert.equal(evidence.registry_status, "outside_dictionary");
  assert.equal(evidence.help_status, "available");
  assert.equal(evidence.command_help.source_kind, "live_installed_help");
  assert.match(evidence.command_help.content, /anova depvar/);
  assert.equal(evidence.expanded_documentation.status, "unavailable");
  assert.equal(evidence.paper_example_catalog_omitted, true);

  await assert.rejects(
    () => buildCommandEvidence({ request: "Unsafe topic", selected_commands: ["anova;erase"] }),
    /invalid_argument: invalid_help_topic/,
  );

  for (const command of ["jregress", "jwdidstacked"]) {
    const result = await buildCommandEvidence({ request: `Use ${command}`, selected_commands: [command] });
    const evidence = result.command_evidence[0];
    assert.equal(evidence.command, command);
    assert.equal(evidence.help_status, "unavailable");
    assert.equal(evidence.command_help, null);
  }
});

test("supplemental basic topics and aliases deliver the bundled originals without live lookup", async () => {
  const commands = ["estimates_save", "post", "macro", "estimates", "estimates_store",
    "estimates_use", "estimates_esample", "estimates_restore", "estimates_query", "estimates_dir", "estimates_drop", "estimates_clear",
    "postfile", "postclose", "postutil", "global", "local", "tempfile", "tempname"];
  const result = await buildCommandEvidence({ request: "Read the selected basic help", selected_commands: commands,
    help_view: "full", include_paper_catalog: false }, {
    liveHelpLookup: () => { throw new Error("Bundled basic help must not launch Stata"); },
  });
  assert.deepEqual(result.command_evidence.map((row) => row.command), commands);
  for (const row of result.command_evidence) {
    assert.equal(row.help_status, "available");
    assert.equal(row.registry_status, "outside_dictionary");
    assert.equal(row.command_help.content,
      fs.readFileSync(path.join(ROOT, "data/command_help_guides", `${row.help_topic}.txt`), "utf8"));
    assert.equal(row.command_help.source_version, "Stata 18");
  }
  const installed = await buildCommandEvidence({ request: "Read the selected installation", selected_commands: ["postfile"],
    help_source: "installed" }, {
    liveHelpLookup: () => ({ status: "unavailable", help: null, limitations: ["No installed source"] }),
  });
  assert.equal(installed.command_evidence[0].help_status, "unavailable");
  assert.equal(installed.command_evidence[0].command_help, null);
});

test("macro aliases retain the source section map and explicit foundation reuse", async () => {
  const args = { request: "Read selected macro sections", selected_commands: ["local"], include_paper_catalog: false };
  const catalog = (await buildCommandEvidence(args)).command_evidence[0].command_help;
  assert.ok(catalog.section_groups.remarks.includes("paths"));
  assert.deepEqual(catalog.section_catalog.map((section) => section.id),
    ["syntax", "description", ...catalog.section_groups.remarks]);
  const first = (await buildCommandEvidence({ ...args, help_sections: { local: ["syntax"] } })).command_evidence[0].command_help;
  const next = (await buildCommandEvidence({ ...args, help_sections: { local: ["remarks"] },
    known_help_foundations: { local: first.foundation_sha256 } })).command_evidence[0].command_help;
  assert.deepEqual(next.selected_sections.map((section) => section.id), ["remarks"]);
  const lines = fs.readFileSync(path.join(ROOT, "data/command_help_guides/macro.txt"), "utf8").match(/[^\n]*\n|[^\n]+$/g);
  assert.equal(next.content, lines.slice(219, 668).join(""));
});

function recordingLookup(lookedUp, content = (topic) => `source for ${topic}`) {
  return {
    liveHelpLookup: async (topic) => {
      lookedUp.push(topic);
      return { status: "available", help: { command: topic, source_kind: "live_installed_help", content: content(topic) }, limitations: [] };
    },
  };
}

test("spaced, underscore and multiword spellings normalize to exact topics", async () => {
  const registered = await buildCommandEvidence({ request: "Export the workbook", selected_commands: ["export excel", "import excel"] });
  assert.deepEqual(registered.selected_commands, ["export_excel", "import_excel"]);
  assert.deepEqual(registered.topic_normalizations.map((row) => [row.requested, row.resolved, row.reason]), [
    ["export excel", "export_excel", "registered_multiword_command"],
    ["import excel", "import_excel", "registered_multiword_command"],
  ]);
  assert.ok(registered.command_evidence.every((row) => row.help_status === "available"));

  const lookedUp = [];
  const live = await buildCommandEvidence({ request: "Read exact help topics",
    selected_commands: ["graph export", "matrix rownames", "_ms_omit_info", "estimates table"] }, recordingLookup(lookedUp));
  assert.deepEqual(lookedUp, ["graph_export", "matrix_rownames", "_ms_omit_info", "estimates_table"]);
  assert.deepEqual(live.selected_commands, lookedUp);

  await assert.rejects(buildCommandEvidence({ request: "Wrong field names", phase: 2, commands: ["estout"] }),
    /Use request and selected_commands; the phase is inferred/);
  await assert.rejects(
    () => buildCommandEvidence({ request: "Duplicate spelling", selected_commands: ["estimates use", "estimates_use"] }),
    /invalid_argument: duplicate_selected_command/,
  );
  for (const command of ["estimates use; erase", "estimates unknown", "estimates ../save"]) {
    await assert.rejects(
      () => buildCommandEvidence({ request: "Invalid topic", selected_commands: [command] }),
      /invalid_argument: invalid_help_topic/,
    );
  }
});

test("exact function and multiword topics preserve identity and never accept arguments", async () => {
  const request = "Check coding and display syntax";
  const lookedUp = [];
  const selected_commands = ["inrange()", "missing()", "inlist()", "graph combine", "graph save",
    "tabulate oneway", "tabulate twoway"];
  const result = await buildCommandEvidence({ request, selected_commands }, recordingLookup(lookedUp));
  assert.deepEqual(lookedUp, ["f_inrange", "f_missing", "f_inlist", "graph_combine", "graph_save",
    "tabulate_oneway", "tabulate_twoway"]);
  assert.deepEqual(result.topic_normalizations.map(t => t.requested), selected_commands);
  assert.equal(result.topic_normalizations[0].reason, "function_help_topic");
  await assert.rejects(buildCommandEvidence({ request, selected_commands: ["inlist()", "f_inlist"] }),
    /duplicate_selected_command/);
  for (const name of ["inrange(x,1,3)", "inlist() if x", "inlist();", "../inlist()", "tabulate income"]) {
    await assert.rejects(buildCommandEvidence({ request, selected_commands: [name] }), /invalid_help_topic/);
  }
});

test("frame operations resolve exact Stata help names without accepting a frame name", async () => {
  const request = "Read and update a results frame";
  const selected_commands = ["frame prefix", "frame create", "frame post", "frames describe", "frame put"];
  const lookedUp = [];
  const result = await buildCommandEvidence({ request, selected_commands }, recordingLookup(lookedUp));
  assert.deepEqual(lookedUp, ["frame_prefix", "frame_create", "frame_post", "frames_describe", "frame_put"]);
  assert.deepEqual(result.topic_normalizations.map(t => t.requested), selected_commands);
  for (const topic of ["frame results", "frame create panel", "frame data:", "frames list"]) {
    await assert.rejects(buildCommandEvidence({ request, selected_commands: [topic] }), /invalid_help_topic/);
  }
});

test("graph option headings and the Mata Excel class use exact installed topics", async () => {
  const request = "Inspect graph headings and Excel cell formats";
  const selected_commands = ["putexcel", "xl()", "axis label options", "axis scale options",
    "axis title options", "axis choice options", "legend options", "title options", "region options",
    "twoway options"];
  const expected = ["putexcel", "mf_xl", ...selected_commands.slice(2).map(s => s.replaceAll(" ", "_"))];
  const lookedUp = [];
  const result = await buildCommandEvidence({ request, selected_commands, help_source: "installed" }, recordingLookup(lookedUp));
  assert.deepEqual(lookedUp, expected);
  assert.deepEqual(result.command_evidence.map(row => row.help_topic), expected);
  assert.deepEqual(result.topic_normalizations[0], {
    requested: "xl()", resolved: "mf_xl", reason: "mata_class_help_topic",
  });
  const retry = await buildCommandEvidence({ request, selected_commands: ["xl", "axis_label_options"] },
    recordingLookup([]));
  assert.deepEqual(retry.selected_commands, ["xl", "axis_label_options"]);
  assert.deepEqual(retry.command_evidence.map(row => row.help_topic), ["mf_xl", "axis_label_options"]);
  await assert.rejects(buildCommandEvidence({ request, selected_commands: ["xl()", "mf_xl"] }),
    /duplicate_selected_command/);
  for (const topic of ["axis sample options", "axis label options 1", "title the results", "xl(book)",
    "collect label levels result", "collect label unknown"]) {
    await assert.rejects(buildCommandEvidence({ request, selected_commands: [topic] }), /invalid_help_topic/);
  }
});

test("plot names and commands sharing a help file preserve requested keys", async () => {
  const commands = ["twoway line", "twoway scatter", "twoway area", "twoway connected", "twoway rcap",
    "twoway rarea", "twoway lfit", "keep", "restore", "cond", "floor", "inlist", "inrange", "missing"];
  const expected = ["line", "scatter", "twoway_area", "twoway_connected", "twoway_rcap", "twoway_rarea",
    "twoway_lfit", "drop", "preserve", "f_cond", "f_floor", "f_inlist", "f_inrange", "f_missing"];
  const lookedUp = [];
  const request = "Check how the plots and their sample are made";
  const result = await buildCommandEvidence({ request, selected_commands: commands }, recordingLookup(lookedUp));
  assert.deepEqual(lookedUp, expected);
  assert.deepEqual(result.command_evidence.map(row => row.help_topic), expected);
  assert.deepEqual(result.selected_commands, commands.map(s => s.replaceAll(" ", "_")));
  for (const topic of ["twoway unknown", "twoway line y x", "keep var", "restore preserve"]) {
    await assert.rejects(buildCommandEvidence({ request, selected_commands: [topic] }), /invalid_help_topic/);
  }
});

test("estimator postestimation is one exact help topic, without arguments", async () => {
  const lookedUp = [];
  const request = "Find the predict options";
  const result = await buildCommandEvidence({
    request, selected_commands: ["pca postestimation", "regress postestimation"],
  }, recordingLookup(lookedUp));
  assert.deepEqual(lookedUp, ["pca_postestimation", "regress_postestimation"]);
  assert.deepEqual(result.selected_commands, lookedUp);
  assert.equal(result.topic_normalizations[0].requested, "pca postestimation");
  await assert.rejects(buildCommandEvidence({
    request, selected_commands: ["pca_postestimation", "pca postestimation"],
  }), /duplicate_selected_command/);
  for (const command of ["pca x postestimation", "pca postestimation predict", "pca, postestimation"]) {
    await assert.rejects(buildCommandEvidence({ request, selected_commands: [command] }), /invalid_help_topic/);
  }
});

test("verified IV estimators and estat subcommands keep their exact help topics", async () => {
  const request = "Compare excluded-instrument tests and fitted samples";
  const methods = ["ivregress 2sls", "ivregress gmm", "ivregress liml"];
  const post = ["firststage", "endogenous", "overid", "weakrobust", "ic", "vif", "hettest",
    "summarize", "ovtest", "ptrends", "trendplots"].map(name => "estat " + name);
  const selected_commands = [...methods, ...post];
  const topics = selected_commands.map(s => s.replace(" ", "_"));
  const calls = [];
  const r = await buildCommandEvidence({ request, selected_commands, help_source: "installed" }, recordingLookup(calls));
  assert.deepEqual(r.selected_commands, topics);
  assert.deepEqual(r.topic_normalizations.map(row => row.requested), selected_commands);
  assert.deepEqual(r.command_evidence.map(row => row.command), topics);
  assert.deepEqual(new Set(calls), new Set(["ivregress", ...topics.slice(methods.length)]));
  for (const command of ["estat firststage, all", "estat arbitrary", "ivregress 2sls y", "ivregress 2", "estat ./file"]) {
    await assert.rejects(buildCommandEvidence({ request, selected_commands: [command] }), /invalid_help_topic/);
  }
  await assert.rejects(buildCommandEvidence({ request, selected_commands: ["estat_firststage", "estat firststage"] }),
    /duplicate_selected_command/);
});

test("installed package lookup uses command names, never bundle provenance labels", async () => {
  const packages = COMMAND_HELP_INDEX.guides.filter(row => row.authority !== "StataCorp official")
    .map(row => row.command);
  const lookedUp = [];
  const result = await buildCommandEvidence({
    request: "Check installed model and output commands together",
    selected_commands: [...packages, "replace", "export excel", "twoway rcap"],
    help_source: "installed", include_paper_flow: false,
  }, recordingLookup(lookedUp));
  assert.deepEqual(lookedUp, [...packages, "generate", "import_excel", "twoway_rcap"]);
  assert.ok(result.command_evidence.every(row => row.command_help.content === "source for " + row.help_topic));

  // Asking for the bundled evidence must still return its original source and version.
  const bundled = await buildCommandEvidence({ request: "Check the distributed plot command", selected_commands: ["coefplot"] });
  assert.equal(bundled.command_evidence[0].command_help.help_topics[0], "coefplot-github");
});

test("help selections accept the requested spelling without merging distinct topics", async () => {
  const selected_commands = ["lincom", "etable", "estimates save", "coefplot"];
  const request = "Read the documentation for the selected commands";
  const options = recordingLookup([]);
  const help_sections = Object.freeze({ "estimates save": ["whole-source"] });
  const result = await buildCommandEvidence(Object.freeze({ request, selected_commands, help_sections,
    known_help_foundations: { "estimates save": "0".repeat(64) } }), options);
  assert.equal(result.command_evidence[2].command, "estimates_save");
  const canonical = await buildCommandEvidence({ request, selected_commands: ["estimates_save"],
    help_sections: { estimates_save: ["whole-source"] } }, options);
  assert.match(result.command_evidence[2].command_help.content, /estimates save/);
  assert.equal(result.command_evidence[2].command_help.content, canonical.command_evidence[0].command_help.content);
  const expanded = await buildCommandEvidence({ request, selected_commands: ["graph bar"],
    expanded: true, expanded_commands: ["graph_bar"], expanded_sections: { "graph bar": ["reference"] } });
  assert.ok(expanded.expanded_command_evidence[0].expanded_documentation.content.length > 0);
  await assert.rejects(buildCommandEvidence({ request, selected_commands,
    help_sections: { ...help_sections, estimates_save: ["whole-source"] } }, options), /duplicate help_sections/);
  await assert.rejects(buildCommandEvidence({ request, selected_commands: ["estimates use"], help_sections }, options),
    /unavailable for selected command/);
  await assert.rejects(buildCommandEvidence({ request, selected_commands,
    help_sections: { "estimates save report": ["whole-source"] } }, options), /invalid_help_topic/);
});

test("table headers, list operations and graph topics in mixed requests resolve without arguments", async () => {
  const requested = [
    "collect create", "collect set", "collect dims", "collect levelsof", "collect stars",
    "collect preview", "collect get", "collect recode", "collect notes", "collect export",
    "collect style clear", "collect style column", "collect style row", "collect style header",
    "collect style showbase", "collect style showempty", "collect style showomit",
    "matrix define", "matrix functions", "macro lists", "set scheme", "by option",
    "graph by", "graph bar", "twoway bar", "rcap",
  ];
  const topics = requested.map(name => name.replaceAll(" ", "_"));
  const lookedUp = [];
  const request = "Check the actual coefficient and SE headings in a table of interactions";
  const result = await buildCommandEvidence({ request, selected_commands: requested, help_source: "installed" },
    recordingLookup(lookedUp));
  assert.deepEqual(result.selected_commands, topics);
  assert.deepEqual(lookedUp, [...topics.slice(0, -1), "twoway_rcap"]);
  assert.deepEqual(result.command_evidence.map(row => row.help_topic), lookedUp);
  assert.deepEqual(result.command_evidence.map(row => row.command_help.content),
    lookedUp.map(topic => `source for ${topic}`));
  for (const name of ["collect dims results", "collect style header colname", "collect style widget",
    "matrix define A", "matrix functions A", "macro lists x", "set scheme stcolor", "set arbitrary",
    "graph by sector", "twoway bar y x", "rcap lower upper x"]) {
    await assert.rejects(buildCommandEvidence({ request, selected_commands: [name] }), /invalid_help_topic/);
  }
});

test("commands sharing an installed help topic keep their own labels", async () => {
  const cases = [
    [["estimates save", "estimates use", "estimates esample", "estimates store", "estimates restore"],
      ["estimates_save", "estimates_use", "estimates_esample", "estimates_store", "estimates_restore"],
      ["estimates_save", "estimates_save", "estimates_save", "estimates_store", "estimates_store"]],
    [["estimates title", "estimates describe", "estimates notes", "estimates replay", "collect layout", "collect style cell"],
      ["estimates_title", "estimates_describe", "estimates_notes", "estimates_replay", "collect_layout", "collect_style_cell"],
      ["estimates_title", "estimates_describe", "estimates_notes", "estimates_replay", "collect_layout", "collect_style_cell"]],
    [["collect label", "collect label dim", "collect label levels", "collect label save",
      "collect label use", "collect label drop", "collect label list"],
      ["collect_label", "collect_label_dim", "collect_label_levels", "collect_label_save",
        "collect_label_use", "collect_label_drop", "collect_label_list"],
      Array(7).fill("collect_label")],
    [["estimates query", "estimates dir", "estimates drop", "estimates clear"],
      ["estimates_query", "estimates_dir", "estimates_drop", "estimates_clear"],
      Array(4).fill("estimates_store")],
    [["global", "local", "tempfile", "tempname"], ["global", "local", "tempfile", "tempname"], ["macro", "macro", "macro", "macro"]],
    [["postfile", "postclose", "postutil"], ["postfile", "postclose", "postutil"], ["post", "post", "post"]],
    [["mvdecode", "mvencode"], ["mvdecode", "mvencode"], ["mvencode", "mvencode"]],
    [["confirm variable", "confirm_numeric_variable", "confirm string variable", "confirm file", "_rc"],
      ["confirm_variable", "confirm_numeric_variable", "confirm_string_variable", "confirm_file", "_rc"],
      ["confirm", "confirm", "confirm", "confirm", "capture"]],
  ];
  for (const [requested, commands, topics] of cases) {
    const lookedUp = [];
    const result = await buildCommandEvidence({ request: "Read shared help", selected_commands: requested, help_source: "installed" },
      recordingLookup(lookedUp));
    assert.deepEqual(lookedUp, topics);
    assert.deepEqual(result.command_evidence.map((row) => row.command), commands);
    assert.deepEqual(result.command_evidence.map((row) => row.help_topic), topics);
    assert.deepEqual(result.command_evidence.map((row) => row.command_help.content), topics.map((topic) => `source for ${topic}`));
  }
});

test("empty optional Phase 3 arrays are equivalent to omission", async () => {
  const documentationOnly = await buildCommandEvidence({
    request: "Expand putexcel only",
    selected_commands: ["putexcel"],
    expanded: true,
    expanded_commands: ["putexcel"],
    selected_block_ids: [],
  });
  assert.deepEqual(documentationOnly.selected_block_ids, []);
  assert.equal(documentationOnly.expanded_command_evidence.length, 1);

  const paperOnly = await buildCommandEvidence({
    request: "Read one paper block only",
    selected_commands: ["xtreg"],
    help_view: "full",
    expanded: true,
    expanded_commands: [],
    selected_block_ids: ["block-139-184-033"],
  });
  assert.deepEqual(paperOnly.expanded_commands, []);
  assert.equal(paperOnly.paper_usage_cards.length, 1);
});

test("an unavailable live-help topic stops only that evidence branch", async () => {
  const result = await buildCommandEvidence(
    { request: "Inspect two topics", selected_commands: ["regress", "notarealstatatopic"] },
    {
      liveHelpLookup: () => ({
        status: "unavailable",
        help: null,
        limitations: ["No matching installed Stata help file was found."],
      }),
    },
  );
  assert.equal(result.command_evidence[0].command, "regress");
  assert.match(result.command_evidence[0].command_help.authority, /StataCorp official/);
  assert.equal(result.command_evidence[1].registry_status, "outside_dictionary");
  assert.equal(result.command_evidence[1].help_status, "unavailable");
  assert.deepEqual(result.command_evidence[1].limitations, ["No matching installed Stata help file was found."]);
});

test("live Stata exact-help fallback renders an unregistered official topic when Stata 18 is installed", async (t) => {
  const stata = process.env.STATA_PATH || "C:\\Program Files\\Stata18\\StataMP-64.exe";
  if (!fs.existsSync(stata)) return t.skip("Stata 18 is unavailable");
  const result = await lookupLiveStataHelp("anova");
  assert.equal(result.status, "available");
  assert.equal(result.help.source_kind, "live_installed_help");
  assert.match(result.help.authority, /StataCorp official/);
  assert.match(result.help.content, /Analysis of variance and covariance/i);
});

test("Phase 3 reports duplicate maintainer help and the limited jregress supplement honestly", async () => {
  const result = await buildCommandEvidence({
    request: "Read the available expansion",
    selected_commands: ["cgmreg", "jregress", "jwdidstacked"],
    expanded: true,
    expanded_commands: ["cgmreg", "jregress", "jwdidstacked"],
  });
  const rows = result.expanded_command_evidence.map((row) => row.expanded_documentation);
  assert.deepEqual(rows.map((row) => row.expanded_documentation_status), [
    "same_source_as_help",
    "supplemental",
    "unavailable",
  ]);
  assert.equal(rows[0].content, null);
  assert.match(rows[1].content, /jackknife standard errors/);
  assert.match(rows[1].limitations.join(" "), /does not replace missing authoritative syntax help/);
  assert.equal(rows[2].content, null);
});

test("phase arguments and exact IDs fail closed", async () => {
  await assert.rejects(
    () => buildCommandEvidence({ request: "Scan", selected_commands: ["xtreg"],
    help_view: "full", project_path: "." }),
    /invalid_argument: invalid_phase_arguments/,
  );
  await assert.rejects(
    () => buildCommandEvidence({ request: "Duplicate", selected_commands: ["xtreg", "xtreg"] }),
    /invalid_argument: duplicate_selected_command/,
  );
  await assert.rejects(
    () => buildCommandEvidence({
      request: "Wrong command",
      selected_commands: ["xtreg"],
    help_view: "full",
      expanded: true,
      selected_block_ids: ["block-139-184-032"],
    }),
    /invalid_argument: paper_block_not_selected_command/,
  );
  await assert.rejects(
    () => buildCommandEvidence({
      request: "Missing expanded flag",
      selected_commands: ["xtreg"],
    help_view: "full",
      selected_block_ids: ["block-139-184-033"],
    }),
    /invalid_argument: invalid_phase_arguments/,
  );
  await assert.rejects(
    () => buildCommandEvidence({
      request: "Empty expanded context",
      selected_commands: ["xtreg"],
    help_view: "full",
      expanded: true,
    }),
    /invalid_argument: empty_expanded_context/,
  );
  await assert.rejects(
    () => buildCommandEvidence({
      request: "Expansion outside selected boundary",
      selected_commands: ["xtreg"],
    help_view: "full",
      expanded: true,
      expanded_commands: ["regress"],
    }),
    /invalid_argument: expanded_command_not_selected/,
  );
  await assert.rejects(
    () => buildCommandEvidence({
      request: "Expand a live-only topic",
      selected_commands: ["anova"],
      expanded: true,
      expanded_commands: ["anova"],
    }),
    /invalid_argument: expanded_command_not_registered/,
  );
});

test("JSON-RPC transport lists and calls the lookup tool", async () => {
  const list = await dispatch({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(list.result.tools.length, 1);
  const schema = JSON.parse(JSON.stringify(list.result.tools[0].inputSchema));
  const knownRules = schema.properties.known_rules_sha256;
  assert.equal(knownRules.type, "string");
  assert.equal(knownRules.pattern, "^[a-f0-9]{64}$");
  assert.match(knownRules.description, /complete rules still visible in this context/);
  assert.equal(schema.required.includes("known_rules_sha256"), false);
  for (const phase of PHASE_INPUT_SCHEMAS) {
    assert.deepEqual(phase.properties.known_rules_sha256, knownRules);
  }

  const call = await dispatch({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "get_stata_command_evidence", arguments: { request: "Discover" } },
  });
  assert.equal(call.result.isError, undefined);
  const dictionary = JSON.parse(call.result.content[0].text).command_dictionary;
  assert.deepEqual(dictionary.map(row => row.command), COMMAND_SOURCE_CATALOG.commands.map(row => row.command));
  assert.equal(await dispatch({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
});

test("complete rules are the default and caller hash reuse never suppresses changed rules", async () => {
  const first = await buildCommandEvidence({ request: "Read rules", selected_commands: ["count"] });
  const reused = await buildCommandEvidence({ request: "Use same visible rules", selected_commands: ["count"], known_rules_sha256: first.main_rules.sha256 });
  assert.equal(reused.main_rules.unchanged, true);
  assert.equal("content" in reused.main_rules, false);
  const changed = await buildCommandEvidence({ request: "Old hash", known_rules_sha256: "0".repeat(64) });
  assert.equal(changed.main_rules.content, first.main_rules.content);
  const fresh = await buildCommandEvidence({ request: "Fresh context" });
  assert.equal(fresh.main_rules.content, first.main_rules.content);
});

test("help section navigation preserves exact selected source ranges and explicit full help", async () => {
  const catalog = await buildCommandEvidence({ request: "Navigate help", selected_commands: ["outreg2", "regress"], help_view: "catalog" });
  assert.equal(catalog.command_evidence[0].command_help.content, null);
  assert.equal(catalog.command_evidence[0].command_help.delivery, "catalog_only");
  assert.equal(catalog.command_evidence[1].command_help.content, null);
  const full = await buildCommandEvidence({ request: "Full source", selected_commands: ["outreg2"], help_view: "full" });
  const raw = fs.readFileSync(path.join(ROOT, "data/command_help_guides/outreg2.txt"), "utf8");
  assert.equal(full.command_evidence[0].command_help.content, raw);
  const result = await buildCommandEvidence({ request: "Selected original sections", selected_commands: ["outreg2"], help_sections: { outreg2: ["example-12", "reference-basics", "example-3"] } });
  const help = result.command_evidence[0].command_help;
  const lines = raw.match(/[^\n]*\n|[^\n]+$/g);
  assert.deepEqual(help.selected_sections.map((row) => row.id), ["reference-basics", "options-main", "example-0", "example-3", "example-12"]);
  assert.equal(help.content, help.selected_sections.map((row) => lines.slice(row.start - 1, row.end).join("")).join("\n"));
  await assert.rejects(() => buildCommandEvidence({ request: "Unknown ID", selected_commands: ["outreg2"], help_sections: { outreg2: ["invented"] } }), /invalid exact help section/);
  await assert.rejects(() => buildCommandEvidence({ request: "Wrong command", selected_commands: ["regress"], help_sections: { outreg2: ["reference"] } }), /unavailable for selected command/);
});

test("a pending live topic does not block bundled evidence and refresh is forwarded", async () => {
  let release;
  const waiting = new Promise((resolve) => { release = resolve; });
  let refresh;
  const delayed = buildCommandEvidence({ request: "Slow live help", selected_commands: ["anova"], refresh_live_help: true }, { liveHelpLookup: async (_topic, options) => { refresh = options.refresh; await waiting; return { status: "unavailable", help: null, limitations: ["fixture"] }; } });
  const bundled = await buildCommandEvidence({ request: "Independent bundled request", selected_commands: ["regress"], help_view: "full" });
  assert.ok(bundled.command_evidence[0].command_help.content);
  assert.equal(refresh, true);
  release();
  assert.equal((await delayed).command_evidence[0].help_status, "unavailable");
});

async function callTool(arguments_) {
  const response = await dispatch({ jsonrpc: "2.0", id: 1, method: "tools/call",
    params: { name: "get_stata_command_evidence", arguments: arguments_ } });
  assert.notEqual(response.result.isError, true, response.result.content?.[0]?.text);
  return JSON.parse(response.result.content[0].text);
}

test("MCP sends the complete rules once per session and again on include_rules", async () => {
  const args = { request: "Read count help", selected_commands: ["count"], include_paper_catalog: false };
  const rules = fs.readFileSync(path.join(ROOT, "skills/stata-replication-workflow/references/general-rules.md"), "utf8");
  const first = (await callTool({ ...args, include_rules: true })).main_rules;
  assert.equal(first.content, rules);
  const later = (await callTool(args)).main_rules;
  assert.equal(later.unchanged, true);
  assert.equal("content" in later, false);
  assert.match(later.note, /include_rules: true/);
  for (const phaseArgs of [
    { request: "Discover a command" },
    args,
    { request: "Expand count", selected_commands: ["count"], expanded: true, expanded_commands: ["count"] },
  ]) {
    const reuseArgs = { ...phaseArgs, known_rules_sha256: first.sha256 };
    const reused = (await callTool(reuseArgs)).main_rules;
    assert.equal(reused.unchanged, true);
    assert.equal("content" in reused, false);
    assert.equal((await callTool({ ...reuseArgs, include_rules: true })).main_rules.content, rules);
  }
  assert.equal((await callTool({ ...args, known_rules_sha256: "0".repeat(64) })).main_rules.content, rules);

  const invalid = await dispatch({ jsonrpc: "2.0", id: 1, method: "tools/call",
    params: { name: "get_stata_command_evidence", arguments: { ...args, include_rules: true, known_rules_sha256: "invalid" } } });
  assert.equal(invalid.result.isError, true);
  assert.match(invalid.result.content[0].text, /known_rules_sha256 must be the SHA-256/);
});

test("concurrent MCP callers can reuse or request rules independently", async () => {
  const first = (await buildCommandEvidence({ request: "Read rules" })).main_rules;
  const calls = [
    { request: "Read count with visible rules", selected_commands: ["count"], known_rules_sha256: first.sha256 },
    { request: "Read predict in a fresh context", selected_commands: ["predict"] },
    { request: "Recover lost rules and read estimates", selected_commands: ["estimates"], known_rules_sha256: first.sha256, include_rules: true },
    { request: "Read regress in another fresh context", selected_commands: ["regress"] },
  ];
  const messages = calls.map((arguments_, id) => JSON.stringify({
    jsonrpc: "2.0", id, method: "tools/call", params: { name: "get_stata_command_evidence", arguments: arguments_ },
  }));
  const client = childProcess.spawnSync(process.execPath, [SERVER_PATH], {
    input: messages.join("\n") + "\n", encoding: "utf8",
  });
  assert.equal(client.status, 0, client.error?.message || client.stderr);
  const responses = new Map(client.stdout.trim().split("\n").map((line) => {
    const { id, result } = JSON.parse(line);
    assert.equal(result.isError, undefined, result.content[0].text);
    return [id, JSON.parse(result.content[0].text)];
  }));
  assert.equal(responses.size, calls.length);
  const reused = responses.get(0).main_rules;
  assert.equal(reused.unchanged, true);
  assert.equal("content" in reused, false);
  for (const id of [1, 2, 3]) {
    assert.equal(responses.get(id).main_rules.content, first.content);
  }
  for (const [id, { selected_commands: selected }] of calls.entries()) {
    assert.deepEqual(responses.get(id).selected_commands, selected);
    assert.equal(typeof responses.get(id).command_evidence[0].command_help.content, "string");
  }
});

test("MCP responses omit provenance and do not count rules toward the help threshold", async () => {
  const result = await callTool({ request: "Read regress options", selected_commands: ["regress"], include_rules: true, include_paper_catalog: true });
  assert.equal(typeof result.main_rules.content, "string");
  assert.equal("response_navigation" in result, false);
  assert.equal(typeof result.command_evidence[0].command_help.content, "string");
  assert.doesNotMatch(JSON.stringify(result), /"(source_files|content_sha256|source_content_sha256|renderer_options|license_notices|code_license)"/);

  const papers = await callTool({ request: "Read one paper block", selected_commands: ["regress"], expanded: true,
    selected_block_ids: [result.command_evidence[0].paper_example_catalog[0].block_id] });
  const provenance = papers.paper_usage_cards[0].source_provenance[0];
  assert.ok(provenance.title || provenance.article_doi || provenance.repository_doi);
  assert.doesNotMatch(JSON.stringify(papers), /"(license_notices|paper_code_sha256|source_file_sha256|log_provenance)"/);
});
