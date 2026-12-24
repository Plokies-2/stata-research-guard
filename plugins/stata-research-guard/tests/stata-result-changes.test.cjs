"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { findResultChanges, formatResultChanges } = require("../hooks/stata-result-changes.cjs");

const hooks = path.join(__dirname, "..", "hooks");

function project(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "stata-results-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const model = path.join(cwd, "model.do");
  const transcript = path.join(cwd, "turn.jsonl");
  const run = (event) => JSON.parse(execFileSync(process.execPath, [path.join(hooks, "stata-diff.cjs")], {
    input: JSON.stringify({ session_id: "session", turn_id: "turn", cwd, transcript_path: transcript, ...event }),
    env: { ...process.env, PLUGIN_DATA: cwd, CLAUDE_PLUGIN_DATA: cwd },
  }));
  return { cwd, model, transcript, run };
}

test("fixed effects are distinct from clustering and nested or quoted text", () => {
  const fit = "quietly reghdfe y x, absorb(id year) vce(cluster id)";
  const changed = findResultChanges(fit, fit.replace("id year", "id"));
  assert.deepEqual(changed[0].differences, [
    { category: "fixed effects", before: "absorb ( id year )", after: "absorb ( id )" },
  ]);
  assert.equal(findResultChanges(fit, fit.replace("absorb(id year)", ""))[0].differences[0].after, "");
  assert.deepEqual(findResultChanges("", 'display "absorb(id)"\nplot y, note(absorb(id))'), []);
});

test("an explicit foreach list retains a literal in and its order", () => {
  const loop = "foreach m in a in b {";
  const diff = next => findResultChanges(loop, next);
  assert.deepEqual(diff("foreach m in a b {")[0].differences, [
    { category: "foreach list", before: "a in b", after: "a b" },
  ]);
  assert.equal(diff("foreach m in b in a {").length, 1);
  assert.equal(diff("foreach m of global items {").length, 1);
  assert.deepEqual(diff("foreach z in a ///\n in b {"), []);
  assert.deepEqual(findResultChanges("foreach m of global x {", "foreach m of global y {")[0].differences, [
    { category: "foreach list", before: "global x", after: "global y (an empty list skips all iterations)" },
  ]);
});

test("sample conditions retain observation subscripts and end at a weight or option", () => {
  const rule = "by id: keep if year == year[_n-1] + 10";
  assert.deepEqual(findResultChanges(rule, rule.replace("+ 10", "+ 5"))[0].differences, [
    { category: "sample", before: "keep if year == year [ _n - 1 ] + 10", after: "keep if year == year [ _n - 1 ] + 5" },
  ]);
  const model = "reg y x if age[1] > 25 [pw=w], vce(robust)";
  assert.deepEqual(findResultChanges(model, model.replace("[1]", "[2]"))[0].differences, [
    { category: "sample", before: "if age [ 1 ] > 25", after: "if age [ 2 ] > 25" },
  ]);
  assert.deepEqual(findResultChanges(model, model.replace("pw=w", "aw=q"))[0].differences, [
    { category: "weights", before: "[ pw = w ]", after: "[ aw = q ]" },
  ]);
  const plot = "twoway (scatter y x if x > x[_n-1] in 2/8, msymbol(none))";
  assert.equal(findResultChanges(plot, plot.replace("_n-1", "_n-2"))[0].differences[0].after,
    "if x > x [ _n - 2 ] / in 2 / 8");
});

test("swapping samples between inline branches is a change", () => {
  const before = "if a==1 reg y x if s==1\nelse reg y x if s==2";
  const after = "if a==1 reg y x if s==2\nelse reg y x if s==1";
  assert.ok(findResultChanges(before, after).length);
});

test("commands on the same line as if or else report their own changes", () => {
  for (const prefix of ["if `k' == 1", "if (`k' == 1)", 'if "`s\'" == "a"', "else", "else if `k' == 2"]) {
    const source = `${prefix} reg y x if a == 1`;
    const [change] = findResultChanges(source, source.replace("a == 1", "a == 2"));
    assert.deepEqual(change.differences.map(d => d.category), ["sample"], prefix);
    assert.deepEqual(findResultChanges(source, source.replace("reg", "regress")), [], prefix);
  }
});

test("collapse compares statistic assignments on each logical command", () => {
  const before = "* note\ncollapse (mean) pay ///\n (first) load, by(day)";
  const after = "* note\n\ncollapse (median) pay (firstnm) load, by(day)";
  assert.deepEqual(findResultChanges(before, after), [{ oldLine: 2, newLine: 3, differences: [
    { category: "collapse statistic", before: "(mean) pay / (first) load", after: "(median) pay / (firstnm) load" },
  ] }]);
  assert.deepEqual(findResultChanges("collapse a (mean) b, by(g)", "collapse (mean) a b, by(g)"), []);
});

test("observation qualifiers, missing rules, weights and VCE show old and new forms", () => {
  const before = ["drop if x == .a", "gen byte flag = score < .", "mvdecode y, mv(-1 = .a)",
    "reg y x if study != 0 in 1/8 [aw=w], vce(cluster id)", "merge 1:1 id using data"].join("\n");
  const after = ["keep if !missing(x)", "gen byte flag = score <= .", "mvdecode y, mv(-1 = .)",
    "reg y x if study == 1 in 1/4 [pw=w], vce(robust)", "merge 1:1 id using data, keep(match)"].join("\n");
  const findings = findResultChanges(before, after);
  assert.deepEqual(findings.map(({ oldLine, newLine, differences }) =>
    [oldLine, newLine, differences.map(({ category }) => category)]), [
    [1, 1, ["sample", "missing-value handling"]],
    [2, 2, ["missing-value handling"]],
    [3, 3, ["missing-value handling"]],
    [4, 4, ["sample", "weights", "VCE"]],
    [5, 5, ["sample"]],
  ]);
  assert.deepEqual(findings[3].differences, [
    { category: "sample", before: "if study != 0 / in 1 / 8", after: "if study == 1 / in 1 / 4" },
    { category: "weights", before: "[ aw = w ]", after: "[ pw = w ]" },
    { category: "VCE", before: "vce ( cluster id )", after: "vce ( robust )" },
  ]);
});

test("layout, comments, display strings and graph titles do not trigger the result notice", () => {
  const before = ["* collapse (first) y", "/* drop if x == .a", "   vce(cluster id) */",
    'twoway (scatter y x if x < .), title("keep if old")',
    'display "[aw=w] vce(robust) .a"', "qui reg y i.a ///", " if s, vce(robust) // old"].join("\n");
  const after = ["* collapse (median) y", "/* drop if x == .", "   vce(robust) */",
    'twoway (scatter y x if x < .), title("keep if new // or missing(y)")',
    'display "[pw=w] vce(cluster id) ."', "  quietly reg y i.a if s, vce(robust) // new"].join("\n");
  assert.deepEqual(findResultChanges(before, after), []);
  const actual = findResultChanges('scatter y x if label == "primary"', 'scatter y x if label == "all"');
  assert.equal(actual[0].differences[0].category, "sample");
  assert.equal(actual[0].differences[0].after, 'if label == "all"');
});

test("review newly caller-supplied loop lists even when the loop body did not change", () => {
  const loop = "foreach outcome of local metrics {\n    summarize `outcome'\n}";
  const privateList = "local metrics wage hours\n" + loop;
  const caller = "args metrics\n" + loop;
  const shared = loop.replace("local metrics", "global metrics");
  for (const [source, line] of [[caller, 2], [shared, 1]]) {
    const changes = findResultChanges(privateList, source);
    assert.deepEqual(changes.map(item => item.newLine), [line]);
    assert.match(formatResultChanges([{ file: "stage.do", findings: changes }]), /empty list skips/);
    assert.deepEqual(findResultChanges(source, "* stage\n" + source), []);
  }
  assert.deepEqual(findResultChanges(privateList, "global metrics wage hours\n" + shared), []);
  const fallback = "args metrics\nif \"\`metrics'\" == \"\" local metrics wage hours\n" + loop;
  assert.deepEqual(findResultChanges(privateList, fallback), []);
  const explicit = loop.replace("of local metrics", "in a b");
  assert.match(findResultChanges(explicit, caller)[0].differences[0].after, /empty list/);
  assert.doesNotMatch(findResultChanges(explicit, fallback)[0].differences[0].after, /empty list/);
  assert.deepEqual(findResultChanges("local other a b", "local other a b\n" + shared), []);
  const indexed = "local names a b\nforvalues i = 1/2 {\n}";
  assert.equal(findResultChanges(indexed, shared)[0].differences[0].category, "caller contract");
  assert.deepEqual(findResultChanges(indexed, indexed + "\n" + shared), []);
  assert.deepEqual(findResultChanges("", caller), []);
});

function project(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "stata-results-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const model = path.join(cwd, "model.do");
  const transcript = path.join(cwd, "turn.jsonl");
  const run = (event) => JSON.parse(execFileSync(process.execPath, [path.join(hooks, "stata-diff.cjs")], {
    input: JSON.stringify({ session_id: "session", turn_id: "turn", cwd, transcript_path: transcript, ...event }),
    env: { ...process.env, PLUGIN_DATA: cwd, CLAUDE_PLUGIN_DATA: cwd },
  }));
  return { cwd, model, transcript, run };
}

test("caller notices cover new setup, a removed directory change and a narrowed log close", () => {
  const before = [
    '* use "analysis.dta", clear', 'capture cd "paper"', 'cap log close', 'display "ready"',
  ].join("\n");
  const after = [
    'use "analysis.dta", clear', 'quietly run setup/profile.do ready', 'cap log close analysis', 'display "ready"',
  ].join("\n");
  const findings = findResultChanges(before, after);
  assert.deepEqual(findings.map(({ oldLine, newLine, differences }) => [oldLine, newLine, differences[0].category]), [
    [2, undefined, "caller contract"],
    [3, 3, "caller contract"],
    [undefined, 1, "caller contract"],
    [undefined, 2, "caller contract"],
  ]);
  assert.match(formatResultChanges([{ file: "model.do", findings }]), /Prepare test-only setup in the verification run/);
});

test("caller notices ignore new files, comments, equivalent spellings and other script arguments", () => {
  const before = ['chdir "paper"', 'use "analysis.dta", clear', 'do profile.do', 'capture log close _all'];
  const after = ['quietly cd "paper"', 'qui use "analysis.dta", clear', 'run "profile.do"', 'cap log close _all',
    'do loader.do profile.do', 'do profile . do', '* run profile.do', 'display "use other, clear"'];
  assert.deepEqual(findResultChanges(before.join("\n"), after.join("\n")), []);
  assert.deepEqual(findResultChanges("display 1", 'do loader.do profile.do\ndo profile . do'), []);
  assert.deepEqual(findResultChanges("", 'use "analysis.dta", clear\nrun "profile.do"'), []);
  assert.deepEqual(findResultChanges('clear\nuse "analysis.dta"', 'use "analysis.dta", clear'), []);
  assert.deepEqual(findResultChanges('do profile.do\ndo loader.do', 'do loader.do inputs\nrun "profile.do"'), []);
});

test("explicit storage changes require the same literal target", () => {
  const before = ["generate float share = x/y", "recast float value count", "gen unchanged = x"];
  const after = ["gen double share = x/y", "recast double value count", "gen double unchanged = x", "gen double newvar = y"];
  assert.deepEqual(findResultChanges(before.join("\n"), after.join("\n")).flatMap(({ differences }) => differences), [
    { category: "storage type", before: "float share", after: "double share" },
    { category: "storage type", before: "float value count", after: "double value count" },
  ]);
  assert.deepEqual(findResultChanges("gen float x = 1", "gen double y = 1"), []);
});

test("removing a variable projection in favor of an export varlist checks the target return", (t) => {
  const { cwd, model } = project(t);
  const beforeFile = path.join(cwd, "before.do");
  const before = 'keep if s == 1\nkeep id x z\ndrop z\nexport delimited using "summary.csv", replace\n';
  const after = 'keep if s == 1\nkeep id x z\nexport delimited id x using "summary.csv", replace\n';
  fs.writeFileSync(beforeFile, before);
  fs.writeFileSync(model, after);
  assert.deepEqual(findResultChanges(before, after), [{ oldLine: 3, newLine: undefined, differences: [
    { category: "data projection", before: "drop z", after: "" },
  ] }]);
  assert.deepEqual(findResultChanges("keep id x z", "quietly keep id x"), [{ oldLine: 1, newLine: 1, differences: [
    { category: "data projection", before: "keep id x z", after: "keep id x" },
  ] }]);
  const output = execFileSync(process.execPath, [path.join(hooks, "stata-result-changes.cjs"), beforeFile, model], { encoding: "utf8" });
  assert.match(output, /before 3, after –\) data projection drop z → \(none\)/);
  assert.match(output, /returned data, column order and r\(k_drop\) immediately.*caller loads another file/);
  assert.match(output, /intended projection is ambiguous, keep the original projection and give the proposed change, reason and expected effect in one line under Points to confirm/);
  assert.match(output, /single intended projection.*report the evidence and the change in returned data/);
  assert.doesNotMatch(output, /For a general repair|sample /);
});

test("row filters, reset commands, labels, strings and variable-list wrapping stay separate", () => {
  const before = ['keep if x > 0', 'keep id x ///', '  y', 'drop z', 'capture drop _all', 'program drop helper',
    'label drop units', 'display "drop x"', 'scatter y x, title("keep x")'].join("\n");
  const after = ['keep if x > 1', ' keep id x y', 'drop z', 'cap drop _all', 'program drop another',
    'label drop revised', 'display "drop y"', 'scatter y x, title("keep y")'].join("\n");
  assert.deepEqual(findResultChanges(before, after), [{ oldLine: 1, newLine: 1, differences: [
    { category: "sample", before: "keep if x > 0", after: "keep if x > 1" },
  ] }]);
});

test("summary commands and returned statistics detect actual mean-to-median edits", () => {
  const before = ['tabstat x, stat(mean) format(%6.2f)', 'bysort id: quietly egen z = mean(x)',
    'local center = r(mean)', 'twoway scatter y x, title("Reported mean")'].join("\n");
  const after = ['tabstat x, statistics(median) format(%8.3f)', 'bysort id: quietly egen z = median(x)',
    'local center = r(p50)', 'twoway scatter y x, title("Reported median")'].join("\n");
  assert.deepEqual(findResultChanges(before, after).map(({ oldLine, differences }) => [oldLine, differences]), [
    [1, [{ category: "summary statistic", before: "mean", after: "median" }]],
    [2, [{ category: "summary statistic", before: "mean ( x )", after: "median ( x )" }]],
    [3, [{ category: "summary statistic", before: "r(mean)", after: "r(p50)" }]],
  ]);
});

test("collapse grouping and casewise deletion are separate from display options", () => {
  const before = "collapse (mean) pay strike, by(year) fast";
  const after = "collapse (mean) pay strike, by(year region) cw";
  assert.deepEqual(findResultChanges(before, after)[0].differences, [
    { category: "collapse groups", before: "by ( year )", after: "by ( year region )" },
    { category: "missing-value handling", before: "", after: "cw" },
  ]);
});

test("semicolon-delimited commands and parenthesized plot qualifiers retain source rows", () => {
  const before = '#delimit ;\ntwoway (scatter y x\n if keep == 1), title("A; B");\n#delimit cr\nkeep in 1/4';
  const after = before.replace("keep == 1", "keep == 0").replace("1/4", "1/5");
  assert.deepEqual(findResultChanges(before, after), [
    { oldLine: 2, newLine: 2, differences: [{ category: "sample", before: "if keep == 1", after: "if keep == 0" }] },
    { oldLine: 5, newLine: 5, differences: [{ category: "sample", before: "keep in 1 / 4", after: "keep in 1 / 5" }] },
  ]);
});

test("the standalone CLI shows changes without assigning a failure exit", (t) => {
  const { cwd, model } = project(t);
  const before = path.join(cwd, "before.do");
  fs.writeFileSync(before, "collapse (first) x, by(g)\n");
  fs.writeFileSync(model, "collapse (firstnm) x, by(g)\n");
  const output = execFileSync(process.execPath, [path.join(hooks, "stata-result-changes.cjs"), before, model], { encoding: "utf8" });
  assert.match(output, /collapse statistic \(first\) x → \(firstnm\) x/);
  assert.doesNotMatch(output, /Settings → Hooks/);
  const findings = findResultChanges("collapse (first) x, by(g)", "collapse (firstnm) x, by(g)");
  assert.equal(output.trim(), formatResultChanges([{ file: model, findings }]).trim());
  assert.match(output, /For a general repair/);
  fs.writeFileSync(model, "* comment\ncollapse (first) x, by(g)\n");
  const same = execFileSync(process.execPath, [path.join(hooks, "stata-result-changes.cjs"), before, model], { encoding: "utf8" });
  assert.match(same, /No tracked Stata result changes found/);
  assert.doesNotMatch(same, /Settings → Hooks/);
});

test("a literal-to-local file open asks for actual caller evidence separately from numeric changes", (t) => {
  const { cwd, model } = project(t);
  const beforeFile = path.join(cwd, "before.do");
  const before = 'quietly file open report using "results.txt", write text replace';
  const after = "quietly file open `report' using \"results.txt\", write text replace";
  fs.writeFileSync(beforeFile, `${before}\nfile close report\n`);
  fs.writeFileSync(model, `tempname report\n${after}\nfile close \`report'\n`);
  const output = execFileSync(process.execPath, [path.join(hooks, "stata-result-changes.cjs"), beforeFile, model], { encoding: "utf8" });
  assert.match(output, /Check the scope of these Stata file-handle edits/);
  assert.match(output, /before 1, after 2\) file-handle scope file open report .* → file open `report'/);
  assert.match(output, /supplied caller.*r\(110\).*reproduced handle collision/);
  assert.match(output, /caller you created for the test, restore the original behavior and propose the change/);
  assert.doesNotMatch(output, /requested results|result change/);
});

test("the literal outputs match a shared open inside a visible foreach loop", () => {
  const before = ['file open report using "unadjusted.txt", write replace', 'file close report',
    'file open report using "adjusted.txt", write replace', 'file close report'].join("\n");
  const after = ["tempname report", "foreach model in unadjusted adjusted {", '    if "a" == "a" {', "    }",
    '    file open `report\' using "`model\'.txt", write replace', "    file close `report'", "}"].join("\n");
  const findings = findResultChanges(before, after);
  assert.deepEqual(findings.map(({ oldLine, newLine, differences }) => [oldLine, newLine, differences[0].category]), [
    [1, 5, "file-handle scope"], [3, 5, "file-handle scope"],
  ]);
  assert.match(findings[0].differences[0].before, /unadjusted\.txt/);
  assert.match(findings[1].differences[0].before, /adjusted\.txt/);
  assert.match(findings[1].differences[0].after, /`model'\.txt/);
  const outside = ["tempname report", "foreach model in unadjusted adjusted {", "    display \"report\"", "}",
    'file open `report\' using "`model\'.txt", write replace'].join("\n");
  assert.deepEqual(findResultChanges(before, outside), []);
});

test("already-dynamic, retained or unrelated file opens and layout edits stay quiet", () => {
  const before = ['file open report using "main.txt", write replace', "file close report",
    'file open `out\' using "extra.txt", write replace', 'display "file open literal using nested.txt"',
    'scatter y x, title("file open label")'].join("\n");
  const after = ['      file open report using "main.txt", write replace // plain handle stays', "file close report",
    'file open `another\' using "extra.txt", write replace', 'display "file open `handle\' using nested.txt"',
    'scatter y x, title("file open title")', '* file open literal using "main.txt"',
    'file open `scratch\' using "unrelated.txt", write replace'].join("\n");
  assert.deepEqual(findResultChanges(before, after), []);
  assert.deepEqual(findResultChanges('file open report using "main.txt", write replace',
    'file open another using "main.txt", write replace'), []);
  assert.deepEqual(findResultChanges('file open report using "main.txt", write replace',
    'file open `other\' using "different.txt", write replace'), []);
});

test("native Codex patch callbacks report more than one edit without blocking Stop", (t) => {
  const { model, run } = project(t);
  for (const [before, after] of [["collapse (first) x, by(g)", "collapse (firstnm) x, by(g)"],
    ["collapse (firstnm) x, by(g)", "collapse (median) x, by(g)"]]) {
    fs.writeFileSync(model, `version 18\n${after}\n`);
    const patch = `*** Begin Patch\n*** Update File: model.do\n@@\n-${before}\n+${after}\n*** End Patch`;
    const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: { command: patch },
      tool_response: "Success. Updated the following files:\nM model.do\n" });
    assert.match(post.hookSpecificOutput.additionalContext, /model\.do \(before 2, after 2\) collapse statistic/);
    assert.ok(post.hookSpecificOutput.additionalContext.includes(before.match(/\(.*?\)/)[0] + " x → " + after.match(/\(.*?\)/)[0] + " x"));
  }
  const stopped = run({ hook_event_name: "Stop" });
  assert.equal(stopped.decision, undefined);
  assert.match(stopped.systemMessage, /\(first\) x → \(median\) x/);
  assert.doesNotMatch(stopped.systemMessage, /firstnm/);
});

test("native Codex sends the file-handle scope advisory through PostToolUse and Stop", (t) => {
  const { model, run } = project(t);
  const before = 'file open report using "table.txt", write replace';
  const after = 'file open `handle\' using "table.txt", write replace';
  fs.writeFileSync(model, `tempname handle\n${after}\n`);
  const patch = ["*** Begin Patch", "*** Update File: model.do", "@@", `-${before}`, `+${after}`, "*** End Patch"].join("\n");
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: { command: patch },
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  assert.match(post.hookSpecificOutput.additionalContext, /file-handle scope file open report .* → file open `handle'/);
  assert.match(post.hookSpecificOutput.additionalContext, /supplied caller/);
  assert.equal(post.decision, undefined);
  const stopped = run({ hook_event_name: "Stop" });
  assert.match(stopped.systemMessage, /file-handle scope/);
  assert.equal(stopped.decision, undefined);
});

test("native patch context covers continuations and suppresses a change inside a block comment", (t) => {
  const { model, run } = project(t);
  fs.writeFileSync(model, "/*\ncollapse (median) bogus\n*/\ncollapse (mean) x ///\n    (firstnm) y, by(g)\n");
  const patch = ["*** Begin Patch", "*** Update File: model.do", "@@", "-collapse (first) bogus", "+collapse (median) bogus",
    "@@", "-    (first) y, by(g)", "+    (firstnm) y, by(g)", "*** End Patch"].join("\n");
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: patch,
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  const message = post.hookSpecificOutput.additionalContext;
  assert.match(message, /before 4, after 4\) collapse statistic \(mean\) x \/ \(first\) y → \(mean\) x \/ \(firstnm\) y/);
  assert.doesNotMatch(message, /bogus/);
});

test("native patch notices keep quoted filter values intact", (t) => {
  const { model, run } = project(t);
  const before = 'keep if folder == "C:\\new"';
  const after = 'keep if folder == "C:\\newer"';
  fs.writeFileSync(model, `${after}\n`);
  const patch = ["*** Begin Patch", "*** Update File: model.do", "@@", `-${before}`, `+${after}`, "*** End Patch"].join("\n");
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: { command: patch },
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  assert.ok(post.hookSpecificOutput.additionalContext.includes(`sample ${before} → ${after}`));
});

test("Codex shell snapshots compare the immediate prior call and the final turn", (t) => {
  const { model, transcript, run } = project(t);
  const command = { tool_name: "exec_command", tool_input: { cmd: "python update.py model.do" } };
  fs.writeFileSync(model, "quietly regress y x if sample == 1, vce(robust)\n");
  run({ hook_event_name: "PreToolUse", ...command });
  fs.writeFileSync(model, "quietly regress y x if sample == 0, vce(robust)\n");
  let posted = run({ hook_event_name: "PostToolUse", ...command });
  assert.match(posted.hookSpecificOutput.additionalContext, /sample if sample == 1 → if sample == 0/);
  run({ hook_event_name: "PreToolUse", ...command });
  fs.writeFileSync(model, "quietly regress y x if sample == 0, vce(cluster area)\n");
  posted = run({ hook_event_name: "PostToolUse", ...command });
  assert.match(posted.hookSpecificOutput.additionalContext, /VCE vce \( robust \) → vce \( cluster area \)/);
  assert.doesNotMatch(posted.hookSpecificOutput.additionalContext, /sample if/);
  const records = [
    { type: "event_msg", payload: { type: "task_started", turn_id: "turn", started_at: Math.floor(Date.now() / 1000) } },
    { type: "response_item", payload: { type: "function_call", arguments: JSON.stringify(command.tool_input) } },
  ];
  fs.writeFileSync(transcript, records.map((record) => JSON.stringify(record)).join("\n") + "\n");
  const stopped = run({ hook_event_name: "Stop" });
  assert.equal(stopped.decision, undefined);
  assert.match(stopped.systemMessage, /sample if sample == 1 → if sample == 0/);
  assert.match(stopped.systemMessage, /VCE vce \( robust \) → vce \( cluster area \)/);
});

test("Stop retains shell evidence when a successful patch also edited the same file", (t) => {
  const { model, run } = project(t);
  const before = "collapse (first) x, by(g)";
  const after = "collapse (firstnm) x, by(g)";
  fs.writeFileSync(model, `${after}\n`);
  const patch = ["*** Begin Patch", "*** Update File: model.do", "@@", `-${before}`, `+${after}`, "*** End Patch"].join("\n");
  run({ hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: { command: patch },
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  run({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "python update.py model.do" } });
  fs.writeFileSync(model, "collapse (firstnm) x if study1 != 0, by(g)\n");
  const stopped = run({ hook_event_name: "Stop" });
  assert.equal(stopped.decision, undefined);
  assert.match(stopped.systemMessage, /collapse statistic \(first\) x → \(firstnm\) x/);
  assert.match(stopped.systemMessage, /sample \(none\) → if study1 != 0/);
});

test("Claude Edit fragments are interpreted in the actual command at their file rows", (t) => {
  const { model, run } = project(t);
  fs.writeFileSync(model, "clear\n\ncollapse (firstnm) load, by(shift_day)\n");
  const post = run({ turn_id: undefined, hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: model, old_string: "first", new_string: "firstnm" } });
  assert.match(post.hookSpecificOutput.additionalContext, /before 3, after 3\) collapse statistic \(first\) load → \(firstnm\) load/);
  const stopped = run({ turn_id: undefined, hook_event_name: "Stop" });
  assert.equal(stopped.decision, undefined);
  assert.match(stopped.systemMessage, /collapse statistic/);
});

test("review model, control list, grouping, merge and expression edits", () => {
  for (const [before, after, category] of [
    ["regress y x i.strata", "regress y x", "model"],
    ["global controls age edu", "global controls age", "global list"],
    ["regress y x", "logit y x", "model"],
    ["xtreg y x, fe", "xtreg y x, re", "panel model"],
    ["regress y x, r", "regress y x", "VCE"],
    ["reg y x, cl(id)", "reg y x, cl(zone)", "VCE"],
    ["reghdfe y x, a(fe)", "reghdfe y x, a(year)", "fixed effects"],
    ["bysort id (year): gen z = x[_n-1]", "bysort id: gen z = x[_n-1]", "by group/order"],
    ["merge 1:1 id using d", "merge m:1 id using d", "merge keys"],
    ["gen z = a*b", "gen z = a+b", "expression"],
    ["g float z = x", "g double z = x", "storage type"],
  ]) {
    const changes = findResultChanges(before, after);
    assert.deepEqual(changes.map(c => [c.oldLine, c.newLine, ...c.differences.map(d => d.category)]),
      [[1, 1, category]], before);
  }
});

test("equivalent command, prefix and option spellings and unrelated text stay quiet", () => {
  for (const [before, after] of [
    ["capt quie reg y x if s, r", "capture quietly regress y x if s, robust"],
    ["reg y x, cl(id)", "regress y x, cluster(id)"],
    ["bys id (t): g double z = a*b", "bysort id (t): generate double z=a * b"],
    ["by id (t), sort: gen z = x", "bysort id (t): gen z = x"],
    ["areg y x, a(id)", "areg y x, absorb(id)"],
    ["reghdfe y x, a(id) cl(g)", "reghdfe y x, absorb(id) cluster(g)"],
    ["reg y x, r", "regress y x, vce(robust)"],
    ["reg y x, cl(id)", "regress y x, vce(cluster id)"],
    ["reg y x, vce(r)", "regress y x, vce(robust)"],
    ["reghdfe y x, vce(cl g)", "reghdfe y x, vce(cluster g)"],
    ["reghdfe y x, r", "reghdfe y x"],
    ["reg y r cl a, r(foo)", "regress y r cl a, r(bar)"],
    ['scatter y x, a(id) cl(id) title("reg y, r")', "scatter y x, r"],
    ["local label old\nlocal n = r(foo)", "local label new\nlocal n = r(k)"],
    ["* reg y, r", 'display "reg y, cl(x)"'],
  ]) assert.deepEqual(findResultChanges(before, after), [], before);
});

test("pair unique outcomes or stored fits after matching relocated aliases", () => {
  const lines = (a, b) => findResultChanges(a, b).map(c => [c.oldLine, c.newLine]);
  assert.deepEqual(lines("reg y x if s\nreg z t", "reg u v\nregress z t\nreg y x if q"),
    [[1, 3], [undefined, 1]]);
  assert.deepEqual(lines("eststo a: reg y x\neststo b: reg y t", "eststo b: reg y u\neststo a: reg y v"),
    [[1, 2], [2, 1]]);
  assert.deepEqual(lines("reg y x\nreg y t", "reg y u\nreg y v"),
    [[1, undefined], [2, undefined], [undefined, 1], [undefined, 2]]);
});

test("shell snapshots require a visible target", t => {
  const { model, run } = project(t);
  const command = { tool_name: "exec_command", tool_input: { cmd: "python fix.py" } };
  fs.writeFileSync(model, "reg y x if s\n");
  run({ hook_event_name: "PreToolUse", ...command });
  fs.writeFileSync(model, "reg y x if q\n");
  const posted = run({ hook_event_name: "PostToolUse", ...command });
  assert.doesNotMatch(JSON.stringify(posted), /sample if/);
});

test("literal control lists, estimator arguments and specification options", () => {
  for (const [before, after, category] of [
    ["local controls age edu", "local controls age", "local list"],
    ['global controls "age edu"', 'global controls "age"', "global list"],
    ["regress y x, noconstant", "regress y x", "model options"],
    ["stcox x i.g", "stcox x", "model"],
    ["didregress (y x) (treat), group(id) time(year)", "didregress (y) (treat), group(id) time(year)", "model"],
    ["xtdidregress (y) (d), group(id) time(t)", "xtdidregress (y) (d), group(g) time(t)", "model options"],
    ["glm y x, family(binomial) link(logit)", "glm y x, family(binomial) link(probit)", "model options"],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(c => c.differences.map(d => d.category)), [category], before);

  for (const [before, after] of [
    ['local controls "age  i.edu"', "local controls age i.edu"],
    ['global controls "age edu"', "global controls age edu"],
    ['local title "Old results"', 'local title "New results"'],
    ["global controls $base age", "global controls $base edu"],
    ["reg y x, nocons noheader", "regress y x, coeflegend noconstant"],
    ["glm y x, link(logit) family(binomial)", "glm y x, family(binomial) link(logit) nolog"],
  ]) assert.deepEqual(findResultChanges(before, after), [], before);
  assert.deepEqual(findResultChanges("reg y x if s, r noconstant", "reg y x if t, cl(id)")
    [0].differences.map(d => d.category).sort(), ["VCE", "model options", "sample"]);
});

test("model prefixes, inputs, loop ranges and literal definitions retain their meaning", () => {
  for (const [before, after, category] of [
    ...["areg y x, a(g)", "logit y x,", "probit y x,", "glm y x,", "ivregress 2sls y (x=z),"]
      .map(f => [f + " r", f.replace(/,$/, ""), "VCE"]),
    ["reg y x, noc", "reg y x", "model options"],
    ["ivreg2 y (x=z), gmm2s", "ivreg2 y (x=z)", "model options"],
    ["svy: reg y x z", "svy: reg y x", "model"],
    ["mi estimate: reg y x z", "mi estimate: reg y x", "model"],
    ["bootstrap, reps(20): reg y x z", "bootstrap, reps(20): reg y x", "model"],
    ["svy, subpop(a): reg y x", "svy, subpop(b): reg y x", "estimation prefix"],
    ["use a.dta, clear", "u b.dta, clear", "input data"],
    ['use x if s using "a.dta"', 'use x if s using "b.dta"', "input data"],
    ["merge m:1 id using a", "mer m:1 id using b", "input data"],
    ["append using a b", "append using a c", "input data"],
    ["joinby id year using d", "joinby id using d", "join keys"],
    ["loc cutoff 20", "local cutoff 30", "local list"],
    ["loc cutoff = 20", "local cutoff = 30", "local list"],
    ["global controls age edu", 'gl controls ""', "global list"],
    ["local controls age edu", "loc controls", "local list"],
    ["foreach v of varlist a b {", "foreach v of varlist a {", "foreach list"],
    ["forv i=1/3 {", "forvalues i=1/4 {", "forvalues range"],
    ["g byte v = x", "gen int v=x", "storage type"],
    ["recast int x", "recast long x", "storage type"],
    ["replace v = x", "", "expression"],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(c => c.differences.map(d => d.category)), [category], before);
  const seq = ["replace v = v+1", "replace v = v*2"];
  assert.equal(findResultChanges(seq.join("\n"), seq.reverse().join("\n")).length, 2);
});

test("command and option aliases stay in their verified positions", () => {
  for (const [a, b] of [
    ["logi y x, vce(cl id)", "logit y x, vce(cluster id)"],
    ["xtreg y x, fe vce(r)", "xtreg y x, fe vce(robust)"],
    ["reg y x if s != 1 [aw=w], noc", "regress y x if s ~= 1 [aweight=w], noconstant"],
    ["bs: prob y x, r", "bootstrap: probit y x, robust"],
    ["loc cutoff 20", "local cutoff 20"],
    ["forv i=1/5 {", "forvalues i = 1 / 5 {"],
    ["u a.dta", 'use "a.dta"'],
    ["tobit y x, r", "tobit y x"],
    ["areg y x, a(id) nocons", "areg y x, absorb(id)"],
    ["areg y x, a(id) noconstant", "areg y x, absorb(id)"],
    ["rep v = x", "rep v = y"],
    ["display 1", "di 1"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
  assert.equal(findResultChanges('replace x = "!="', 'replace x = "~="').length, 1);
});

test("native patch reports changed prefixed model and input data", t => {
  const { run, model } = project(t);
  fs.writeFileSync(model, "use b.dta\nsvy: reg y x\n");
  const patch = "*** Begin Patch\n*** Update File: model.do\n@@\n-use a.dta\n-svy: reg y x z\n+use b.dta\n+svy: reg y x\n*** End Patch";
  const post = run({hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: patch,
    tool_response: "Success. Updated the following files:\nM model.do\n"});
  assert.match(post.hookSpecificOutput.additionalContext, /input data a\.dta → b\.dta/);
  assert.match(post.hookSpecificOutput.additionalContext, /model regress y x z → regress y x/);
});

test("fallbacks are limited to command names and supported option contexts", () => {
  const { commandName, estimators, spellings } = require("../hooks/stata-statements.cjs");
  for (const word of spellings(estimators)) {
    const full = commandName(word);
    const method = full === "ivregress" ? " 2sls" : "";
    assert.deepEqual(findResultChanges(word + method + " y x if a", full + method + " y x if a"), [], word);
    assert.equal(findResultChanges(word + method + " y x", full + method + " y z").length, 1, word);
  }
  for (const [short, full] of Object.entries({
    ap: "append", merg: "merge", loc: "local", gl: "global", est: "estimates", xtpois: "xtpoisson",
    didreg: "didregress", xtdidreg: "xtdidregress", sc: "scatter", sca: "scalar", tw: "twoway",
    two: "twoway", bs: "bootstrap", n: "noisily", forv: "forvalues", tempfil: "tempfile",
  })) assert.equal(commandName(short), full);
  for (const word of ["boot", "rep", "gra", "scat", "twow", "xtpoi", "didre", "reghdf", "myreg"]) {
    assert.equal(commandName(word), word);
  }
  for (const kind of ["xtivreg", "tobit", "xtlogit", "xtprobit", "didreg", "xtdidreg"]) {
    assert.deepEqual(findResultChanges(kind + " y x, r", kind + " y x"), []);
    assert.deepEqual(findResultChanges(kind + " y x, vce(cl g)", kind + " y x, vce(cluster g)"), []);
  }
  for (const letter of "afip") {
    const full = letter + "weight";
    for (let i = 2; i < full.length; i++) {
      assert.deepEqual(findResultChanges("reg y x [" + full.slice(0, i) + "=w]", "reg y x [" + full + "=w]"), []);
    }
  }
  assert.deepEqual(findResultChanges("ap using a", "append using a"), []);
  assert.equal(findResultChanges("reg y logi", "reg y logit").length, 1);
  assert.equal(findResultChanges("gen x = cl(id)", "gen x = cluster(id)").length, 1);
});

test("verified option prefixes compare as their full spelling only in the documented context", () => {
  for (const [fit, short, full, category = "model options"] of [
    ["reg y x", "h", "hascons"], ["ivregress 2sls y (x=z)", "h", "hascons"],
    ["glm y x", "f(binomial) l(logit)", "family(binomial) link(logit)"],
    ["glm y x", "exp(e)", "exposure(e)"], ["xtreg y x", "off(o)", "offset(o)"],
    ["stcox x", "bre sh(g)", "breslow shared(g)"], ["stcox x", "efr", "efron"],
    ["heckman y x", "sel(s=z) two", "select(s=z) twostep"],
    ["qreg y x", "q(.7)", "quantile(.7)"],
    ["qreg y x", "vce(r, ker(biweight))", "vce(robust, kernel(biweight))", "VCE"],
    ["xtlogit y x", "const(1)", "constraints(1)"],
    ["xtpoisson y x", "exp(n)", "exposure(n)"],
    ["didreg (y) (d)", "g(id) t(year)", "group(id) time(year)"],
    ["xtdidreg (y) (d)", "g(id) t(year)", "group(id) time(year)"],
    ["joinby id using d", "unm(master)", "unmatched(master)", "sample"],
    ["tabstat x y", "s(mean)", "statistics(mean)", "summary statistic"],
    ["tabstat x y", "case", "casewise", "missing-value handling"],
  ]) {
    const a = fit + ", " + short;
    assert.deepEqual(findResultChanges(a, fit + ", " + full), [], a);
    assert.deepEqual(findResultChanges(a, fit).flatMap(c => c.differences.map(d => d.category)), [category], a);
  }
  for (const fit of ["logit", "logistic", "probit", "ologit", "oprobit", "tobit", "poisson", "nbreg", "xtprobit"]) {
    assert.deepEqual(findResultChanges(fit + " y x, off(a)", fit + " y x, offset(a)"), []);
  }
  assert.deepEqual(findResultChanges("svy, sub(dom): reg y x", "svy, subpop(dom): reg y x"), []);
  assert.equal(findResultChanges("svy, sub(dom): reg y x", "svy, subpop(other): reg y x").length, 1);
  assert.deepEqual(findResultChanges("bs, str(g): reg y x", "bootstrap, strata(g): reg y x"), []);
  assert.deepEqual(findResultChanges("reg y x, f(binomial) l(logit)", "reg y x"), []);
  assert.deepEqual(findResultChanges("qreg y x, ker(biweight)", "qreg y x"), []);
  assert.deepEqual(findResultChanges("qreg y x, kernel(biweight)", "qreg y x"), []);
  assert.equal(findResultChanges("rdrobust y x, q(2)", "rdrobust y x, q(3)").length, 1);
  assert.deepEqual(findResultChanges("glm y x, f(binomial) l(logit)", "glm y x, f(binomial) l(probit)")[0]
    .differences.map(d => d.category), ["model options"]);
});

test("a change of foreach scope needs matching explicit definitions", () => {
  const a = "foreach y of local outcomes {", b = "foreach y of global outcomes {";
  assert.equal(findResultChanges(a,b)[0].differences[0].category, "foreach list");
  assert.deepEqual(findResultChanges("loc outcomes a b\n" + a, 'global outcomes "a b"\n' + b), []);
  assert.equal(findResultChanges("loc outcomes a b\n" + a, "global outcomes c d\n" + b).length, 1);
});

test("foreach scope aliases and abbreviated delimiters preserve comparison and caller evidence", () => {
  for (const [short, full] of [["loc","local"], ["glo","global"], ["var","varlist"]]) {
    assert.deepEqual(findResultChanges("foreach y of " + short + " xs {", "foreach y of " + full + " xs {"), []);
  }
  assert.deepEqual(findResultChanges("reg y x [aw=w], noc", "regress y x [aweight=w], noconst"), []);
  assert.deepEqual(findResultChanges("* ignore ///\nreg y x\n* note /*\nreg z q\n*/", ""), []);
  const result = findResultChanges("#d ;\nreg a b; reg y x;\n#d cr", "#delim ;\nreg a b; reg y z;\n#delim cr");
  assert.deepEqual(result.map(c => [c.oldLine, c.newLine]), [[2,2]]);
  const caller = findResultChanges("loc outcomes y z\nforeach y of loc outcomes {", "args outcomes\nforeach y of loc outcomes {");
  assert.equal(caller[0].differences[0].category, "caller contract");
});
