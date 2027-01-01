"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { findResultChanges, formatResultChanges, formatResultSummary, possibleMoves } = require("../hooks/stata-result-changes.cjs");

test("a match on a shared source line cannot hide a lost filter", () => {
  const before = "#delimit ;\nreg y x; drop if lost;\n#delimit cr";
  const note = formatResultSummary([
    { file: "old.do", before, after: "", findings: findResultChanges(before, "") },
    { file: "new.do", before: "", after: "reg y x", findings: [] },
  ]);
  assert.match(note, /sample drop if lost → unmatched/);
  assert.doesNotMatch(note, /commands? matched in/);
});

test("summarize matching commands once per statement and retain line pairs on demand", () => {
  const group = "collapse (mean) y, by(year)";
  for (const before of [group, group + "\nreg y x"]) {
    const entries = [
      { file: "old.do", before, after: "", findings: findResultChanges(before, "") },
      { file: "new.do", before: "", after: "\n" + before, findings: [] },
    ];
    const count = before === group ? "1 command" : "2 commands";
    assert.equal(formatResultSummary(entries), "Stata source changes to check\n" +
      count + " matched in 1 destination file. Check inputs and execution order.");
    assert.deepEqual(possibleMoves(entries).get("old.do:1"), [{ file: "new.do", line: 2 }]);
  }
});

test("a late filter and aggregation take priority over variable lists", () => {
  const before = Array.from({ length: 9 }, (_, i) => "drop x" + i).join("\n") +
    "\nkeep if valid\ncollapse (mean) y, by(year)";
  const after = before.replaceAll("drop x", "drop z").replace("valid", "eligible")
    .replace("mean", "sum").replace("year", "firm");
  const note = formatResultSummary([{ file: "main.do", findings: findResultChanges(before, after) }]);
  assert.match(note.split("\n")[1], /sample keep if valid → keep if eligible/);
  assert.match(note.split("\n")[2], /collapse statistic .* \| collapse groups/);
  assert.match(note, /Other edits by main category: data projection 5/);
  assert.doesNotMatch(note, /k_drop/);
});

test("only actual return or consumption of the dropped count prompts a check", () => {
  const before = "keep x y", findings = findResultChanges(before, "keep x");
  for (const format of [formatResultChanges, formatResultSummary]) {
    const note = code => format([{ file: "a.do", before, after: "keep x\n" + code, findings }]);
    assert.doesNotMatch(note('* return scalar k_drop = 1\ndisplay "r(k_drop)"'), /k_drop/);
    assert.match(note("return scalar k_drop = 1"), /r\(k_drop\)/);
    assert.match(note("local n = r(k_drop)"), /r\(k_drop\)/);
  }
});

test("a relocated aggregation is sensitive to its preceding input and sample", () => {
  const group = "collapse (mean) y, by(year)";
  const source = "use a, clear\nkeep if valid\n" + group;
  assert.deepEqual(findResultChanges(source, "* spacing\n" + source), []);
  for (const after of ["use a, clear\n" + group + "\nkeep if valid", source.replace("use a", "use b")]) {
    assert.ok(findResultChanges(source, after).some(f => f.differences.some(d => d.category === (after.includes("use b") ? "input data" : "sample order"))));
  }
});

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
  // With x before id in memory, drop z exports x,id. The explicit varlist exports id,x.
  assert.deepEqual(findResultChanges(before, after), [{ oldLine: 3, newLine: undefined, differences: [
    { category: "data projection", before: "drop z", after: "" },
  ] }, { oldLine: 4, newLine: 3, differences: [
    { category: "export columns", before: "_all", after: "id x" },
  ] }]);
  assert.deepEqual(findResultChanges("keep id x z", "quietly keep id x"), [{ oldLine: 1, newLine: 1, differences: [
    { category: "data projection", before: "keep id x z", after: "keep id x" },
  ] }]);
  const output = execFileSync(process.execPath, [path.join(hooks, "stata-result-changes.cjs"), beforeFile, model], { encoding: "utf8" });
  assert.match(output, /before 3, after –\) data projection drop z → \(none\)/);
  assert.match(output, /before 4, after 3\) export columns _all → id x/);
  assert.match(output, /downstream uses of the changed variables and column order/);
  assert.doesNotMatch(output, /k_drop/);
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
    ["tabstat x y", "s(sd)", "statistics(sd)", "summary statistic"],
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

test("panel methods, panel keys and time spacing change the fitted question", () => {
  for (const fit of ["xtreg y x", "xtlogit d x", "xtprobit d x", "xtpoisson n x", "xtivreg y (x=z)"]) {
    assert.deepEqual(findResultChanges(fit, fit + ", re"), [], fit);
    const method = fit.startsWith("xtprobit") ? "pa" : "fe";
    const [change] = findResultChanges(fit + ", " + method, fit + ", re");
    assert.deepEqual(change.differences, [{ category: "panel model", before: method, after: "re" }], fit);
  }
  assert.equal(findResultChanges("xtivreg y (x=z), fe", "xtivreg y (x=z), fd")[0].differences[0].after, "fd");
  for (const [a, b] of [["xtset id t", "xtset district t"], ["tsset id t, del(1)", "tsset id t, delta(2)"]]) {
    assert.equal(findResultChanges(a, b)[0].differences[0].category, "panel/time settings");
  }
  assert.deepEqual(findResultChanges("tsset id t, del(1)", "tsset id t, delta(1)"), []);
  assert.deepEqual(findResultChanges("xtset", ""), []);
  assert.deepEqual(findResultChanges("xtprobit d x, fe", "xtprobit d x"), []);
  assert.deepEqual(findResultChanges("xtreg y x, fd", "xtreg y x"), []);
});

test("regress variance options and expression aliases stay in context", () => {
  for (const [a, b] of [["hc", "vce(hc2)"], ["hc3", "vce(hc3)"], ["ms", "mse1"], ["mse", "mse1"]]) {
    assert.deepEqual(findResultChanges("reg y x, " + a, "regress y x, " + b), []);
    assert.equal(findResultChanges("reg y x, " + a, "reg y x")[0].differences[0].category, "VCE");
  }
  assert.deepEqual(findResultChanges("reg y x", "reg y x, vce(ols)"), []);
  assert.deepEqual(findResultChanges("reg y x if !mi(x)", "reg y x if !missing(x)"), []);
  assert.deepEqual(findResultChanges("reg y x, m", "reg y x"), []);
  assert.deepEqual(findResultChanges("scatter y x, hc", "scatter y x"), []);
  assert.equal(findResultChanges("reg y x [pw=w]", "reg y x [pw=w], vce(ols)").length, 1);
  assert.equal(findResultChanges("reg y x if mi", "reg y x if missing").length, 1);
  assert.equal(findResultChanges("reg y x, hc2", "reg y x, hc3").length, 1);
});

test("changing an execution condition alone can select a different fit or filter", () => {
  for (const command of ["reg y x", "keep if selected", "replace x = x / 100"]) {
    const [change] = findResultChanges("if `k' == 1 " + command, "if `k' == 2 " + command);
    assert.deepEqual(change.differences, [{ category: "execution condition", before: "if `k' == 1", after: "if `k' == 2" }]);
  }
  assert.deepEqual(findResultChanges("if day di 1", "if night di 1"), []);
  assert.deepEqual(findResultChanges("qui if day reg y x", "if day regress y x"), []);
});

test("compare changes that overwrite or transform the same data", () => {
  for (const [a, b, category] of [
    ["gen double key = id", "gen key = id", "storage type"],
    ["reg y x", "replace x=x*100\nreg y x", "expression"],
    ["egen t=total(x)", "egen t=total(x), missing", "missing-value handling"],
    ["egen m=mean(x), by(id)", "egen m=mean(x), by(region)", "by group/order"],
    ["egen q=pctile(x), p(10)", "egen q=pctile(x), p(90)", "summary statistic"],
    ["recode x (3=1)", "recode x (3=0)", "recode"],
    ["recode x (3=1), gen(d)", "recode x (3=1)", "recode"],
    ["duplicates drop id, force", "duplicates drop id year, force", "sample"],
    ["sort id year\ngen lag=x[_n-1]", "sort year id\ngen lag=x[_n-1]", "sort order"],
    ["merge 1:1 id using d, update", "merge 1:1 id using d, update replace", "merge options"],
    ["merge 1:1 id using d, keepus(x)", "merge 1:1 id using d, keepus(y)", "merge options"],
    ["merge 1:1 id using d", "merge 1:1 id using d, force", "merge options"],
    ["append using b\nreg y x", "reg y x", "input data"],
    ["use id x using d", "use id y using d", "data projection"],
    ["import delimited using a.csv", "import delim using b.csv", "input data"],
    ["import excel using a.xlsx, sheet(\"old\")", "import exc using a.xlsx, sheet(\"new\")", "input data"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c => c.differences.map(d => d.category)), [category], a);
});

test("spelling, merge option order and unchanged data definitions stay quiet", () => {
  for (const [a,b] of [
    ["gen key=id", "gen double key=id"],
    ["egen t=total(x), m", "egen t=total(x), missing"],
    ["egen q=pctile(x)", "egen q=pctile(x), p(50)"],
    ["recode x (3=1), g(d)", "recode x (3=1), generate(d)"],
    ["so id year", "sort id year"],
    ["mer 1:1 id using d, keepus(x) update replace", "merge 1:1 id using d, replace update keepusing(x)"],
    ["merge 1:1 id using d, keep(match)", "mer 1:1 id using d, keep(3)"],
    ["merge 1:1 id using d, keep(master match)", "mer 1:1 id using d, keep(3 1)"],
    ["import exc \"two words.xlsx\", sheet(\"main\")", "import excel using \"two words.xlsx\", sheet(\"main\")"],
    ["duplicates report x", "duplicates report y"],
    ["display \"replace x=x*100\"", "display \"egen t=total(x), missing\""],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("estimation slots, restore names and reported terms matter independently of formatting", () => {
  for (const [a,b,category] of [
    ["est save fits, append", "estimates save fits, replace", "estimate storage"],
    ["est use fits", "estimates use fits, number(2)", "estimate source"],
    ["est res main", "estimates restore adjusted", "estimate source"],
    ["etable, estimates(a b)", "etable, est(b a)", "reported results"],
    ["esttab base adj, keep(x)", "esttab base adj, keep(z)", "reported results"],
    ["esttab base adj using out.tex", "esttab adj base using out.tex", "reported results"],
    ["lincom x + z", "lincom x - z", "reported results"],
    ["margins, dydx(x)", "margins, dydx(z)", "reported results"],
    ["margins, at(x=1)", "margins, at(x=2)", "reported results"],
    ["reg y x, level(90)", "reg y x, level(99)", "reported results"],
    ["reg y x, beta", "reg y x", "reported results"],
    ["su x\nlocal m=r(mean)", "summarize y\nlocal m=r(mean)", "summary variables"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), [category], a);
  for (const [a,b] of [
    ["est use fits", 'estimates use "fits.ster", number(1)'],
    ["est use fits, num(2)", "estimates use fits, number(2)"],
    ["est res base", "estimates restore base"],
    ["est sto main", "estimates store main"],
    ["etable, est(a b) title(\"new\")", "etable, estimates(a b)"],
    ["esttab a b, keep(x) b(3)", "esttab a b, keep(x) b(4)"],
    ["reg y x, l(90) b", "regress y x, beta level(90)"],
    ["reg y x", "reg y x\nsummarize y"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("a reused estimate name cannot pair unrelated fits or invent changes in an identical file", () => {
  const a = "regress y x\nestimates store a\nregress y z\nestimates store a\n";
  const b = a.replace("regress y z", "regress y z w");
  assert.deepEqual(findResultChanges(a, a), []);
  assert.deepEqual(findResultChanges(a, b), [{
    oldLine: 3, newLine: 3,
    differences: [{ category: "model", before: "regress y z", after: "regress y z w" }],
  }]);
  assert.deepEqual(findResultChanges(b, a).map(x => [x.oldLine, x.newLine]), [[3, 3]]);
  assert.deepEqual(findResultChanges(a, a.replaceAll("estimates store", "est sto")), []);
});

test("moving a fit with its stored name differs from switching the stored results", () => {
  const a = "reg y x\nest sto base", b = "reg y x z\nest sto adj";
  const before = a + "\n" + b;
  assert.deepEqual(findResultChanges(before, b + "\n" + a), []);
  const swapped = "reg y x z\nest sto base\nreg y x\nest sto adj";
  assert.deepEqual(findResultChanges(before, swapped).map(c=>[c.oldLine,c.newLine,c.differences[0].category]),
    [[1,1,"model"],[3,3,"model"]]);
  const renamed = "reg y x\nest sto adj\nreg y x z\nest sto base";
  assert.deepEqual(findResultChanges(before, renamed).map(c=>[c.oldLine,c.newLine]), [[1,3],[3,1]]);
});

test("equivalent spellings across repeated outcomes and renaming one store do not invent fits", () => {
  const a = "reg y x, r\nreg y z, cl(firm)";
  const b = "regress y x, vce(robust)\nregress y z, vce(cluster firm)";
  assert.deepEqual(findResultChanges(a,b), []);
  assert.deepEqual(findResultChanges("reg y x, nocons level(90)\nreg y z, nocons level(90)",
    "reg y x, l(90) noc\nreg y z, l(90) noc"), []);
  assert.deepEqual(findResultChanges(a,b.replace("firm", "area")).map(c=>[c.oldLine,c.newLine,c.differences[0].category]),
    [[2,2,"VCE"]]);
  for (const suffix of ["", "\nestimates store full"]) {
    const changes = findResultChanges("reg y x\nest sto base", "reg y x" + suffix);
    assert.deepEqual(changes.flatMap(c=>c.differences.map(d=>d.category)), ["estimate storage"]);
  }
});

test("visible macro definitions and foreach word boundaries can change a fit", () => {
  for (const [a,b,category] of [
    ["local sample x>=0\nreg y x if `sample'", "local sample x>=1\nreg y x if `sample'", "local list"],
    ["global rhs $basic age\nreg y $rhs", "global rhs $basic income\nreg y $rhs", "global list"],
    ["global rhs $basic age\nreg y ${rhs}", "global rhs $basic income\nreg y ${rhs}", "global list"],
    ["foreach x in high-income low-income {", "foreach x in high - income low - income {", "foreach list"],
    ['foreach x in "a b" c {', "foreach x in a b c {", "foreach list"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), [category], a);
  assert.deepEqual(findResultChanges("global rhs $basic age\ndi 1", "global rhs $basic income\ndi 1"), []);
  assert.deepEqual(findResultChanges("reg y $rhs", "reg y ${rhs}"), []);
  assert.deepEqual(findResultChanges("reg y x if x>0", "reg y c.x if (x>0)"), []);
  assert.equal(findResultChanges("reg y c.x##c.z", "reg y x##c.z").length, 1);
  assert.equal(findResultChanges("reg y x if (x>0 | x<2) & s", "reg y x if x>0 | x<2 & s").length, 1);
});

test("crossing a sample filter or moving e(sample) to a different fit needs review", () => {
  for (const [a,b] of [
    ["reg y x\nkeep if s", "keep if s\nreg y x"],
    ["reg y x\ngen flag=e(sample)\nreg y z", "reg y x\nreg y z\ngen flag=e(sample)"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), ["estimation order"]);
  assert.deepEqual(findResultChanges("reg y x\ndi 1", "di 1\nreg y x"), []);
  assert.deepEqual(findResultChanges("reg y x\nreg z x", "reg z x\nreg y x"), []);
  const guarded = "if `run' == 1 {\nreg y x\n}";
  assert.equal(findResultChanges(guarded,guarded.replace("== 1", "== 2"))[0].differences[0].category, "execution condition");
  assert.deepEqual(findResultChanges("if a {\ndi 1\n}", "if b {\ndi 1\n}"), []);
});

test("macro adjacency, branch ownership and data order survive whitespace normalization", () => {
  for (const [a,b] of [
    ["reg y ${rhs}age", "reg y $rhs age"],
    ["reg y `rhs'age", "reg y `rhs' age"],
    ["reg y pre`rhs'", "reg y pre `rhs'"],
    ["reg y `p'`s'", "reg y `p' `s'"],
    ["reg y `p'$s", "reg y `p' $s"],
    ["reg y ${p}`s'", "reg y $p `s'"],
    ["reg y ${p}${s}", "reg y $p $s"],
    ["reg y ${p}z", "reg y $pz"],
    ["if a {\nreg y x\n}\nif b {\nreg y z\n}", "if a {\nreg y z\n}\nif b {\nreg y x\n}"],
    ["if a {\nreplace x=1\n}", "if b {\nreplace x=1\n}"],
    ["reg y x\nreplace x=x*2", "replace x=x*2\nreg y x"],
    ["reg y x\nkeep if t\nreg z x", "reg z x\nkeep if t\nreg y x"],
  ]) assert.ok(findResultChanges(a,b).length, a);
  for (const same of ["reg y x\nkeep if s\nreg y x", "reg y x\nreplace x=x*2\nreg y x"]) {
    assert.deepEqual(findResultChanges(same, "* note\n"+same), []);
  }
  assert.deepEqual(findResultChanges("reg y ${p}${s}", "reg y $p$s"), []);
  assert.deepEqual(findResultChanges("reg y `p'${s}", "reg y `p'$s"), []);
  assert.deepEqual(findResultChanges("reg y x, hc3 r","reg y x, robust"), []);
  assert.deepEqual(findResultChanges("reg y x, hc2 cl(id)","reg y x, cluster(id)"), []);
});

test("a filter crossing a fit stays visible beside independent edits without duplicating a direct change", () => {
  const y = "regress y x\n", z = "regress z x\n", filter = "keep if group == 1\n";
  const categories = (a, b) => findResultChanges(a, b).flatMap(c => c.differences.map(d => d.category));
  assert.deepEqual(categories("local cutoff 1\n" + y + filter + z, "local cutoff 2\n" + filter + y + z),
    ["local list", "estimation order"]);
  assert.deepEqual(categories(y + filter + z, filter + y + "reg z x w\n"), ["model", "estimation order"]);
  assert.deepEqual(categories(y + filter + z, filter + y + z + "drop if test\n"), ["sample", "estimation order"]);
  for (const [before, after] of [
    [y + z, filter + y + z],
    [filter + y + z, y + z],
    [y + filter + z, "keep if group == 2\n" + y + z],
    [filter + y + z, "drop if test\n" + filter + y + z],
  ]) assert.deepEqual(categories(before, after), ["sample"]);
  assert.deepEqual(categories(filter + y + z, filter + z + "reg y c.x\n"), []);
  const lower = "keep if x > 0\n", upper = "keep if x < 2\n";
  assert.deepEqual(categories(lower + y + upper + z, upper + y + lower + z), ["estimation order"]);
  assert.deepEqual(categories(lower + upper + y, upper + lower + y), []);
  assert.deepEqual(categories(lower + y, "keep if (x>0)\n" + y), []);
  const scale = "replace x=x*2\n";
  assert.deepEqual(categories(scale + y + scale, scale + scale + y), ["estimation order"]);
});

test("manual comparisons retain distinct legacy bytes and a physical line after a CR comment", t => {
  const { cwd, model } = project(t);
  const before = path.join(cwd, "prior.do");
  const source = hex => Buffer.concat([Buffer.from('* heading\rreg y x if region == "'), Buffer.from(hex,"hex"), Buffer.from('"\r')]);
  fs.writeFileSync(before, source("b0a1")); // CP949 가
  fs.writeFileSync(model, source("b0a2")); // CP949 각
  const compare = after => execFileSync(process.execPath, [path.join(hooks, "stata-result-changes.cjs"), before, after],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.match(compare(model), /before 2, after 2.*sample/);
  assert.match(compare(before), /No tracked/);
  assert.deepEqual(fs.readFileSync(model), source("b0a2"));
});

test("reghdfe absorbs bare categories like i. but preserves heterogeneous slope syntax", () => {
  const fit = term => "reghdfe y x, absorb(" + term + ")";
  assert.deepEqual(findResultChanges(fit("id year"), fit("i.id i.year")), []);
  assert.deepEqual(findResultChanges(fit("id#c.year"), fit("i.id#c.year")), []);
  for (const term of ["id##c.year", "region#c.year", "id#year"]) {
    assert.equal(findResultChanges(fit("id#c.year"), fit(term))[0].differences[0].category, "fixed effects");
  }
  assert.notDeepEqual(findResultChanges("areg y x, absorb(id)", "areg y x, absorb(i.id)"), []);
});

test("a still-used macro can disappear or move across the same fit without a Stata error", () => {
  const reg = "reg y x `rhs'";
  const sample = "local pick if year>3\nreg y x `pick'";
  for (const [before, after, expected] of [
    ["local rhs z w\n" + reg, reg, "local list"],
    [reg, "local rhs z w\n" + reg, "local list"],
    [sample, sample.split("\n")[1], "local list"],
    ["global rhs z w\nreg y x $rhs", "reg y x $rhs", "global list"],
    ["local rhs z\n" + reg, reg + "\nlocal rhs z", "local list"],
    ["local rhs z\nlocal rhs w\n" + reg, "local rhs w\nlocal rhs z\n" + reg, "local list"],
    ["local rhs z\n" + reg + "\nlocal rhs w", "local rhs w\n" + reg + "\nlocal rhs z", "local list"],
    ['local file "a.dta"\nuse "`file\'"', 'local file "b.dta"\nuse "`file\'"', "local list"],
    ["local ys y z\nforeach y of local ys {", "foreach y of local ys {", "caller contract"],
    ["local k = 3\nforvalues i=1/`k' {", "forvalues i=1/`k' {", "local list"],
  ]) {
    const rows = findResultChanges(before, after);
    assert.deepEqual(rows.flatMap(r => r.differences.map(d => d.category)), [expected], before);
    assert.notEqual(rows[0].differences[0].before, rows[0].differences[0].after);
  }
  const repeated = reg + "\nreg z x `rhs'";
  assert.equal(findResultChanges("local rhs w\n" + repeated, repeated).length, 1);
  const mixed = findResultChanges("local rhs z\n" + reg, reg + ", robust");
  assert.deepEqual(mixed.flatMap(c => c.differences.map(d => d.category)).sort(), ["VCE", "local list"]);
  const sameLine = "#delimit ;\n" + reg + " `pick';";
  const deleted = findResultChanges(sameLine.replace("reg ", "local rhs z; local pick if year>3; reg "), sameLine);
  assert.equal(deleted.length, 2);
  assert.deepEqual(findResultChanges("local rhs z\n" + reg, 'loc rhs "z"\n' + reg), []);
  assert.deepEqual(findResultChanges("local unused z\n" + reg, reg), []);
  assert.deepEqual(findResultChanges("local rhs z\n" + reg, "local rhs z\n" + reg + "\nlocal rhs z"), []);
  assert.deepEqual(findResultChanges("local file x.dta\ndi 1", "local file y.dta\ndi 1"), []);
});

test("regress weights retain their own defaults, aliases and explicit VCE overrides", () => {
  const fit = (weight, vce = "") => "reg y x if age>20 [" + weight + "=w]" + vce;
  for (const [name, short] of [["cellsize","aw"], ["frequency","fw"], ["weight","aw"]]) {
    for (let n = name === "weight" ? 1 : 4; n <= name.length; n++) {
      assert.deepEqual(findResultChanges(fit(name.slice(0, n)), fit(short)), [], name.slice(0, n));
    }
  }
  for (const weight of ["aw", "fw", "iw", "pw"]) {
    const [standard, other] = weight === "pw" ? ["robust", "cluster id"] : ["ols", "robust"];
    assert.deepEqual(findResultChanges(fit(weight), fit(weight, ", vce(" + standard + ")")), []);
    assert.equal(findResultChanges(fit(weight), fit(weight, ", vce(" + other + ")"))[0].differences[0].category, "VCE");
    assert.notDeepEqual(findResultChanges(fit(weight[0]), fit(weight)), []);
  }
  assert.deepEqual(findResultChanges(fit("freq"), fit("cell"))[0].differences, [
    { category: "weights", before: "[ fw = w ]", after: "[ aw = w ]" },
  ]);
  assert.notDeepEqual(findResultChanges("logit d x [w=w]", "logit d x [aw=w]"), []);
});

test("outer sample parentheses and unary negation preserve inner comparisons and strings", () => {
  assert.deepEqual(findResultChanges("reg y x if ((~mi(x)))", "regress y x if !missing(x)"), []);
  for (const [a, b] of [["(x>0) & (z>1)", "x>0"], ["(~mi(x))", "mi(x)"], ['name=="~"', 'name=="!"']]) {
    assert.ok(findResultChanges("reg y x if " + a, "reg y x if " + b).length, a);
  }
});

test("data writes keep destinations, replacement modes and label choices visible", () => {
  for (const [a, b] of [
    ['save "out/processed", replace', 'sa "input/raw", replace'],
    ["save result", "save result, replace"],
    ["save a, replace", "save, replace"],
    ["saveold a, version(13) replace", "saveold a, version(12) replace"],
    ["erase output.dta", "erase raw.dta"],
    ["copy a.dta b.dta", "copy a.dta raw.dta, replace"],
    ["reg y x\nsave a, replace", "reg y x"],
    ["reg y x", "reg y x\nsave raw, replace"],
    ["export delim using a.csv", "export delim using b.csv"],
    ["export delimited using a.csv, replace", "export delimited using a.csv, nolabel replace"],
    ["export excel a.xlsx, sheet(A) replace", "export excel a.xlsx, sheet(B) replace"],
    ["export excel a.xlsx, sheet(A, modify)", "export excel a.xlsx, sheet(A, replace)"],
    ["export excel id using a.xlsx, firstrow(variables)", "export excel id using a.xlsx, firstrow(varlabels)"],
    ["esttab m1 using t.tex, replace", "esttab m1 using other.tex, replace"],
    ["esttab m1 using t.tex, replace", "esttab m1 using t.tex, append"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c => c.differences.map(d => d.category)), ["output file"], a);
  for (const [a,b] of [
    ["sa x, replace", 'save "x.dta", replace'],
    ["save usingfoo", 'sa "usingfoo.dta"'],
    ["export delimited using a.csv, replace nolabel", 'export delim "a", nolab replace'],
    ['export exc "a", sh("Main") first(var) nol', "export excel using a.xlsx, nolabel firstrow(variables) sheet(Main)"],
    ['esttab m1 using "t.tex", b(2) replace', "esttab m1 using t.tex, replace b(3)"],
    ['display "save x, replace"', '* erase x.dta'],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("a data source or restore crossing a fit changes the live data", () => {
  for (const cmd of ["merge 1:1 id using b", "append using more", "restore", "use new, clear"]) {
    const before = "preserve\nkeep if year>3\nreg y x\n" + cmd;
    const after = "preserve\nkeep if year>3\n" + cmd + "\nreg y x";
    assert.deepEqual(findResultChanges(before,after).flatMap(c=>c.differences.map(d=>d.category)), ["estimation order"], cmd);
  }
  for (const [a,b] of [
    ["use a, clear\nreg y x", "reg y x"],
    ["do analysis.do", "do analysis_v2.do"],
    ["include setup.do", "include other.do"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), ["input data"], a);
  for (const [a,b] of [["u a", 'use "a.dta"'], ["mer 1:1 id using b", "merge 1:1 id using b.dta"],
    ["do analysis", 'run "analysis.do"'], ["ap using a b.dta", "append using a.dta b"],
    ["use a\nreg y x", 'use "a.dta"\nreg y x']]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("exponentiation and reported statistics matter independently of rounding", () => {
  for (const [a,b] of [
    ["lincom x+z", "lincom x+z, eform"],
    ["esttab m1, se", "esttab m1, t"],
    ["esttab m1, p", "esttab m1, ci"],
    ["esttab m1, se", "esttab m1, se eform"],
    ["etable, estimates(m) cstat(_r_se)", "etable, estimates(m) cstat(_r_p)"],
    ["etable, mstat(N)", "etable, mstat(r2)"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), ["reported results"], a);
  for (const [a,b] of [
    ["esttab m1, se", "esttab m1, se(3)"],
    ["esttab m1", "esttab m1, t(3)"],
    ["etable, cstat(_r_se)", "etable, cstat(_r_se, nformat(%9.3f))"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("fit prefixes and outer conditions retain the model and the data it runs on", () => {
  for (const prefix of ["frame A:", "version 18:", "collect:", "jackknife:", "jackknife, cluster(id):"]) {
    const before = prefix + " reg y x";
    assert.deepEqual(findResultChanges(before, prefix + " quietly regress y x"), [], prefix);
    assert.deepEqual(findResultChanges(before, prefix + " reg y z")[0]?.differences.map(d=>d.category), ["model"], prefix);
  }
  for (const [a,b,category] of [
    ["frame A: reg y x", "frame B: reg y x", "estimation prefix"],
    ["frame A {\nreg y x\n}", "frame B {\nreg y x\n}", "data frame"],
    ["frame change A\nreg y x", "frame change B\nreg y x", "data frame"],
    ["jackknife: reg y x", "jackknife, cluster(id): reg y x", "estimation prefix"],
    ["if 1 {\nquietly {\nreg y x\n}\n}", "if 0 {\nquietly {\nreg y x\n}\n}", "execution condition"],
    ["if k {\nif s {\nreg y x\n}\n}", "if j {\nif s {\nreg y x\n}\n}", "execution condition"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), [category], a);
  assert.deepEqual(findResultChanges("if k {\nreg y x\n}", "if k {\nquietly {\nreg y x\n}\n}"), []);
});

test("survey sampling units and survival failures are inputs to unchanged fits", () => {
  for (const [a,b,category] of [
    ["svyset id [pw=w], strata(g)", "svyset psu [pw=w], strata(g)", "survey design"],
    ["svyset id, str(g)", "svyset id, strata(region)", "survey design"],
    ["svyset id [pw=w], strata(g)", "svyset id [pw=w2], strata(g)", "weights"],
    ["stset time, failure(d)", "stset time, failure(d2)", "survival settings"],
    ["stset time, f(d)", "stset duration, f(d)", "survival settings"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), [category], a);
  assert.deepEqual(findResultChanges("svyset id [pw=w], str(g)", "svyset id [pweight=w], strata(g)"), []);
  assert.deepEqual(findResultChanges("stset time, f(d)", "stset time, failure(d)"), []);
  assert.deepEqual(findResultChanges("svyset", "stset"), []);
});

test("panel options separate actual methods from their defaults and legal spellings", () => {
  for (const [a,b] of [
    ["xtreg y x, re", "xtreg y x, re sa"], ["xtreg y x, be", "xtreg y x, be wls"],
    ["xtreg y x, pa", "xtreg y x, pa corr(independent)"],
    ["xtlogit d x, intp(8)", "xtlogit d x, intpoints(16)"],
    ["xtprobit d x", "xtprobit d x, intm(ghermite)"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), ["model options"], a);
  for (const [a,b] of [
    ["xtreg y x, pa", "xtreg y x, pa corr(exchangeable)"],
    ["xtreg y x, pa c(ind)", "xtreg y x, corr(independent) pa"],
    ["xtreg y x, re", "xtreg y x, re vce(conventional)"],
    ["xtlogit d x", "xtlogit d x, re intp(12)"],
    ["xtprobit d x, re intm(mvaghermite)", "xtprobit d x"],
    ["xtlogit d x, intp(8)", "xtlogit d x, intpoints(8)"],
    ["tsset id year", "tsset id year, del(1)"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("removing a directly consumed generated name can silently select a longer variable", () => {
  const gen = "gen proxy=x\n", fit = "reg y proxy";
  for (const [a,b] of [[gen + fit, fit], [fit, gen + fit], [gen + fit, fit + "\n" + gen]]) {
    assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), ["expression"], a);
  }
  assert.deepEqual(findResultChanges(gen + fit, "gen proxy=z\n" + fit).flatMap(c=>c.differences.map(d=>d.category)), ["expression"]);
  assert.deepEqual(findResultChanges(gen + fit, "gen transient=1\n" + gen + fit), []);
  assert.deepEqual(findResultChanges("gen proxy=log(x)\n" + fit, "g proxy=ln(x)\n" + fit), []);
  assert.deepEqual(findResultChanges("reg y c.(x z)", "reg y x z"), []);
  assert.ok(findResultChanges("reg y c.(x z)#i.g", "reg y x z#i.g").length);
  assert.ok(findResultChanges("reg y i.g#c.(x z)", "reg y i.g#x z").length);
});

test("an earlier edited filter keeps its line when the same filter occurs again", () => {
  const source = "use first, clear\nkeep if ok==1\nregress y x\nuse second, clear\nkeep if ok==1\n";
  const edit = source.replace("ok==1", "ok!=1");
  for (const [a,b] of [[source,edit],[edit,source]]) {
    const changes = findResultChanges(a,b);
    assert.deepEqual(changes.map(c=>[c.oldLine,c.newLine,c.differences[0].category]), [[2,2,"sample"]]);
  }
  assert.deepEqual(findResultChanges(source, source.replace("ok==1", "(ok==1)")), []);
  const fits = "reg y x\nkeep if ok\nreg y x\n", notes = "display 1\ndisplay 2\n";
  assert.deepEqual(findResultChanges(fits+notes, notes+fits), []);
  assert.equal(findResultChanges(fits, "reg y x\nreg y x\nkeep if ok\n")[0].differences[0].category, "estimation order");
});

test("a later assignment cleanup preserves the edited filter and both source lines", () => {
  const first = "preserve\nkeep if ok == 1\nreg y x\nrestore\nkeep if ok == 1\nreg z x\n";
  for (const line of ["gen flag = (x==1)", "replace flag = (x==1) if ok, nopromote"]) {
    const a = first + line;
    const b = first.replace("ok == 1", "ok != 1") + line.replace("(x==1)", "x==1");
    for (const [before,after] of [[a,b],[b,a]]) assert.deepEqual(findResultChanges(before,after)
      .map(c => [c.oldLine,c.newLine,...c.differences.map(d => d.category)]), [[2,2,"sample"]]);
    assert.deepEqual(findResultChanges(a,b.replace("ok != 1", "(ok == 1)")), []);
  }
});

test("a closing bracket cannot replace the closing parenthesis of a result or sample", () => {
  for (const good of ["gen u=(x[_n+1])", "replace z=((x+1))", "keep if (x>0)", "reg y x if (ok)",
    "scalar slope=(_b[x])", "local t=(_b[x])", "putexcel A1=(_b[x])", "matrix m=(e(b))"]) {
    assert.ok(findResultChanges(good, good.slice(0,-1) + "]").length, good);
  }
});

test("only complete assignment parentheses can be dropped from source comparisons", () => {
  for (const [a,b] of [
    ["gen byte d=((x != .)) if ok in 1/20", "gen byte d=x!=. if ok in 1/20"],
    ["replace y=((x+z)*w) if ok", "replace y=(x+z)*w if ok"],
    ['gen str8 s = ("a (b)")', 'gen str8 s="a (b)"'],
    ["replace y = (`a' + `b') in 2/8", "replace y = `a'+`b' in 2/8"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
  for (const [a,b,category] of [
    ["gen y=((x+z)*w)", "gen y=x+z*w", "expression"],
    ["replace y=(x+z) if ok", "replace y=x+z if treated", "sample"],
    ["gen y=(x) in 1/5", "gen y=x in 1/6", "sample"],
    ["gen byte d=(x>0)", "gen double d=x>0", "storage type"],
    ["replace y=(x!=.)", "replace y=x!=.a", "missing-value handling"],
    ['gen s=("(a)")', 'gen s="a"', "expression"],
    ["gen y=(`x')", "gen y=`z'", "expression"],
    ["gen y=(1)", "gen y=()", "expression"],
    ["gen y=(x+z)", "gen y=(x+z", "expression"],
  ]) assert.ok(findResultChanges(a,b).some(c=>c.differences.some(d=>d.category===category)), a);
});

test("removing redundant indicator parentheses leaves the fixed effect in the short summary", () => {
  const indicators = Array.from({length:6}, (_,i) => "gen flag"+i+" = (time=="+i+")").join("\n");
  const fit = "\nreghdfe y x, absorb(firm time) vce(cluster firm)";
  const findings = findResultChanges(indicators + fit, indicators.replace(/[()]/g, "") + fit.replace("firm time", "firm"));
  assert.deepEqual(findings.flatMap(c=>c.differences.map(d=>d.category)), ["fixed effects"]);
  assert.match(formatResultSummary([{file:"model.do", findings}]), /after 7\) fixed effects/);
});

test("a seed or bootstrap frequency crosses its reader only when the reader depends on it", () => {
  const seed = "set seed 1234", draw = "bsample 40,w(freq)";
  for (const [a,b,category] of [
    [seed, "sample 20,count", "sample order"], [seed, "bsample 15,cl(id)", "sample order"],
    [seed, 'display "drawing"\ngen u=runiform()', "sample order"], ["sort x row", "gen v=rnormal()", "sort order"],
    [draw, "reg y x [fw=freq]", "estimation order"], [draw, "mean y [fw=freq]", "sample order"],
    [draw, "reg y x in 1/30", "estimation order"], [draw, "gen prev=y[_n-1]", "sample order"],
    ["keep if x>0\n" + draw, "egen avg=mean(y)", "sample order"],
    [draw, "reg y x [fw=other]"], [draw, "egen n=mean(y)"], [seed, "sample 100"], [seed, 'gen s="runiform()"'],
  ]) {
    const left = a + "\n" + b, right = b + "\n" + a;
    for (const [x,y] of [[left,right],[right,left]]) assert.deepEqual(findResultChanges(x,y)
      .flatMap(c => c.differences.map(d => d.category)), category ? [category] : [], x);
  }
  assert.deepEqual(findResultChanges(seed+"\n"+seed+"\nsample 20", seed+"\nsample 20\n"+seed), []);
  assert.equal(findResultChanges(draw+"\nreg y x [fw=freq]", "reg y x [fw=other]\n"+draw).length, 1);
});

test("sample draws distinguish selection, resampling clusters and estimation order", () => {
  for (const [a,b,category = "sample"] of [
    ["sample 20", "sample 20, count"], ["sample 20,c", "bsample 20"],
    ["sample 20, by(site)", "sample 20, by(group)", "by group/order"],
    ["bsample 20,cl(id)", "bsample 20,cl(site)"], ["bsample, str(id)", "bsample, str(site)"],
    ["bsample, w(freq)", "bsample, w(other)"], ["bsample, cl(id)", "bsample _N, cl(id)"],
    ["sample 20\nreg y x", "reg y x\nsample 20", "estimation order"],
    ["bsample\negen m=mean(y)", "egen m=mean(y)\nbsample", "sample order"],
    ["sort x\nsample 20", "sample 20\nsort x", "sort order"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), [category], a);
  for (const [a,b] of [
    ["sample 20, c by(group)", "by group: sample 20, count"], ["bsample", "bsample _N"],
    ["bsample 20, cl(id) id(draw)", "bsample 20, idcluster(draw) cluster(id)"],
    ["bsample, w(freq) str(group)", "bsample, strata(group) weight(freq)"],
    ["sample 100\nreg y x", "reg y x\nsample 100"],
    ["bsample, w(freq)\negen m=mean(y)", "egen m=mean(y)\nbsample, weight(freq)"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("session and factor settings change samples and reported comparisons across models", () => {
  for (const [a,b,category] of [
    ["set obs 180", "se ob 240", "sample settings"],
    ["set rng mt64", "set rng kiss32", "sample settings"],
    ["set rngstream 1", "set rngstream 2", "sample settings"],
    ["set sortseed 151", "set sortseed 173", "sample settings"],
    ["se l 90", "set level 95", "default confidence level"],
    ["fvset b f group", "fvset base last group", "factor settings"],
    ["fvset d asobs site", "fvset design asbalanced site", "factor settings"],
    ["fvset clear group", "fvset clear site", "factor settings"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), [category], a);
  for (const [a,b] of [
    ["se ob 240", "set obs 240"], ["se l 90", "set level 90.0"],
    ["fvset b freq group", "fvset base frequent group"], ["fvset d asbal site", "fvset design asbalanced site"],
    ["fvset report group", "fvset report site"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("variable sources, precision, seeds and postestimation values remain visible", () => {
  for (const [a,b,category] of [
    ["ren x exposure", "rename z exposure", "rename"],
    ["set type double", "set type float", "default storage type"],
    ["set seed 123", "set seed 124", "random seed"],
    ["reg y x\npredict p, xb", "reg y x\npredict p, residuals", "prediction"],
    ["logit d x\npredict p", "logit d x\npredict p, xb", "prediction"],
    ["reg y x\npredict p\nreg y z", "reg y x\nreg y z\npredict p", "estimation order"],
    ["test x=z", "test x=0", "reported results"],
  ]) assert.deepEqual(findResultChanges(a,b).flatMap(c=>c.differences.map(d=>d.category)), [category], a);
  for (const [a,b] of [
    ["ren x exposure", "rename x exposure"], ["test x", "test x=0"],
    ["reg y x\npredict p", "reg y x\npredict p, xb"],
    ["reg y x\npredict p, r", "reg y x\npredict p, residuals"],
    ["logit d x\npredict p", "logit d x\npredict p, pr"],
    ["set more off", "set more on"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("a new definition can activate a previously empty foreach or override an external list", () => {
  for (const scope of ["local","global"]) {
    const loop = "foreach a of " + scope + " outcomes {\nreg `a' x\n}";
    const definition = scope + " outcomes y z";
    const rows = findResultChanges(loop, definition + "\n" + loop);
    assert.deepEqual(rows.flatMap(r=>r.differences.map(d=>d.category)), [scope + " list"]);
    assert.equal(rows[0].differences[0].after, definition);
    assert.deepEqual(findResultChanges(loop, loop + "\n" + definition), []);
    assert.deepEqual(findResultChanges(loop + "\n" + definition, loop + "\n" + definition), []);
  }
});

test("2sls stays one estimator word when pairing distinct IV outcomes", () => {
  const old = "ivregress 2sls y (x=z)\nivregress 2sls price (x=z)";
  const next = "ivregress gmm y (x=z)\nivregress 2sls price (x=w)";
  const changed = findResultChanges(old, next);
  assert.deepEqual(changed.map(r=>[r.oldLine,r.newLine]), [[1,1],[2,2]]);
  assert.match(changed[0].differences[0].before, /ivregress 2sls y /);
  assert.match(changed[0].differences[0].after, /ivregress gmm y /);
  assert.notDeepEqual(findResultChanges(old, old.replace("2sls", "2 sls")), []);
});

test("a leading BOM change is visible alongside an independent result change", () => {
  const plain = "reg y x if baseline\n", marked = "\uFEFF" + plain;
  assert.deepEqual(findResultChanges(plain, marked).flatMap(c=>c.differences.map(d=>d.category)), ["source encoding"]);
  assert.deepEqual(findResultChanges(marked, marked), []);
  assert.deepEqual(findResultChanges(marked, "reg y x if changed\n").flatMap(c=>c.differences.map(d=>d.category)).sort(),
    ["sample", "source encoding"]);
  assert.deepEqual(findResultChanges('di "\uFEFF"', 'di "x"'), []);
  assert.deepEqual(findResultChanges("abc\0", "abc\0"), []);
});

test("tabular column order, mapping and destinations survive qualifiers on either side of using", () => {
  for (const format of ["delimited", "excel"]) {
    const cmd = "export " + format + " ";
    const a = cmd + "id year if keepme using ready";
    assert.deepEqual(findResultChanges(a, cmd + "id year using ready if keepme"), []);
    assert.deepEqual(findResultChanges(cmd + "_all using ready", cmd + "using ready"), []);
    for (const [b, category] of [
      [cmd + "id year if keepme using raw", "output file"],
      [cmd + "year id using ready if keepme", "export columns"],
      [cmd + "using ready if keepme", "export columns"],
      [cmd + "id year if other using ready", "sample"],
    ]) assert.deepEqual(findResultChanges(a, b).flatMap(c => c.differences.map(d => d.category)), [category]);
  }
  for (const [a, b] of [
    ["import delim ID Y X using raw.csv", "import delim Y ID X using raw.csv"],
    ["import excel ID=A Y=B using raw.xlsx", "import excel ID=B Y=A using raw.xlsx"],
  ]) assert.deepEqual(findResultChanges(a, b)[0]?.differences.map(d => d.category), ["import columns"]);
});

test("CSV and Excel options distinguish altered values and rows from verified spellings", () => {
  for (const [a, b] of [
    ["import delim raw.csv, varn(1)", "import delim raw.csv, varnames(nonames)"],
    ["import delim raw.csv, rowr(4:6)", "import delim raw.csv, rowrange(4:7)"],
    ["import delim raw.csv, colr(1:2)", "import delim raw.csv, colrange(2:3)"],
    ["import delim raw.csv", "import delim raw.csv, stringc(2)"],
    ["import delim raw.csv, varn(nonames)", "import delim raw.csv, varn(nonames) numericc(2)"],
    ["import delim raw.csv", 'import delim raw.csv, delim("|")'],
    ["import delim raw.csv", "import delim raw.csv, case(pre)"],
    ["import excel raw.xlsx, first", "import excel raw.xlsx, first all"],
    ["import excel raw.xlsx, first", "import excel raw.xlsx, first case(l)"],
    ["export delim raw", "export delim raw, dataf"],
    ["export delim raw", "export delim raw, delim(tab)"],
  ]) assert.equal(findResultChanges(a,b).length, 1, b);
  for (const [a, b] of [
    ["import delim raw, case(low)", 'import delimited using "raw.csv"'],
    ["import delim raw, varn(1) stringc(2) rowr(2:5)", "import delimited raw, rowrange(2:5) stringcols(2) varnames(1)"],
    ["import delim raw, delim(tab) numericc(2) colr(1:2)", "import delim raw, numericcols(2) colrange(1:2) delimiters(tab)"],
    ["import excel raw.xlsx, first all", "import excel raw.xlsx, allstring firstrow case(preserve)"],
    ['import excel raw.xlsx, first all("%8.1f")', 'import excel raw.xlsx, firstrow allstring("%8.1f")'],
    ["import excel raw.xlsx, first case(u)", "import excel raw.xlsx, firstrow case(upper)"],
    ["export delim raw, dataf", 'export delimited raw.csv, datafmt delimiter(",")'],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("an unchanged restriction, weight, cluster or FE can start using an abbreviation", () => {
  for (const [definition, use] of [
    ["gen indicator=year>3", "reg y x if indicator"],
    ["gen indicator=year>3", "keep if indicator\nreg y x"],
    ["gen mass=w", "reg y x [aw=mass]"],
    ["gen firm=id", "reg y x, vce(cluster firm)"],
    ["gen firm=id", "reg y x, cl(firm)"],
    ["gen firm=id", "areg y x, absorb(firm)"],
    ["gen firm=id", "xtset firm year\nxtreg y x, fe"],
    ["gen team=mod(id,2)", "bysort team: reg y x"],
    ["gen q=y", "ivregress 2sls q (x=z)"],
    ["egen proxy=group(id)", "reg y proxy"],
  ]) {
    const defined = definition + "\n" + use;
    for (const [before, after] of [[defined, use], [use, defined]]) {
      const changes = findResultChanges(before, after).flatMap(row => row.differences);
      assert.deepEqual(changes.map(d => d.category), ["expression"], use);
      assert.match(changes[0].before || changes[0].after, /^(e?gen) /);
    }
  }
  for (const [name, use] of [
    ["indicator", 'reg y x if label=="not indicator here"'],
    ["mass", "reg y x [aw=mass_old]"],
    ["robust", "reg y x, vce(robust)"],
    ["cluster", "reg y x, vce(cluster firm)"],
    ["aw", "reg y x [aw=mass]"],
    ["i", "reg y x i.id"],
    ["c", "reg y c.x"],
    ["L", "reg y L.x"],
    ["sample", "reg y x if e(sample)"],
    ["proxy", "use other, clear\nreg y proxy"],
    ["proxy", "clear\nreg y proxy"],
  ]) assert.deepEqual(findResultChanges("gen " + name + "=x\n" + use, use), [], use);
});

test("a moved filter still matters when the same fit changes or another filter is nearer", () => {
  const y = "reg y x\n", filter = "keep if year>3\n", drop = "drop if year==8\n";
  const categories = (a, b) => findResultChanges(a, b).flatMap(row => row.differences.map(d => d.category));
  for (const [before, after, direct] of [
    [y + filter, filter + "reg y x, robust\n", "VCE"],
    [y + filter, filter + "reg y x [aw=w]\n", "weights"],
    [y + filter, filter + "reg y x z\n", "model"],
    ["local k 1\n" + filter + drop + y, "local k 2\n" + drop + y + filter, "local list"],
    ["#delimit ;\nreg y x; keep if year>3;\n", "#delimit ;\nkeep if year>3; reg y x, robust;\n", "VCE"],
  ]) {
    assert.deepEqual(categories(before, after), [direct, "estimation order"]);
    assert.deepEqual(categories(after, before), [direct, "estimation order"]);
  }
  assert.deepEqual(categories(drop + y, filter + drop + "reg y x, robust\n").sort(), ["VCE", "sample"]);
  assert.deepEqual(categories(y + filter, "keep if year>5\nreg y x, robust\n").sort(), ["VCE", "sample"]);
  assert.deepEqual(categories(filter + drop + y, drop + filter + "reg y x, robust\n"), ["VCE"]);
});

test("a sort only crossing a row-indexed fit needs review", () => {
  const order = "sort year id\n";
  for (const fit of ["reg y x in 1/40\n", "reg y x if _n<=40\n"]) {
    const changes = findResultChanges(order + fit, fit + order);
    assert.deepEqual(changes.flatMap(row => row.differences.map(d => d.category)), ["estimation order"]);
  }
  for (const fit of ["reg y x\n", "reg y x if year<5\n", 'reg y x if label=="_n"\n']) {
    assert.deepEqual(findResultChanges(order + fit, fit + order), []);
  }
});

test("a long edit shows the actual changed text and the manual comparison reaches the final fit", t => {
  const { cwd, model } = project(t);
  const controls = Array.from({ length: 30 }, (_, i) => "baseline_income_" + i);
  const before = [
    "reg wage " + controls.slice(0, 17).join(" ") + " urban_tax " + controls.slice(17).join(" "),
    "reg cost x if " + controls.map(v => v + ">0").join(" & ") + " & active==1",
    ...controls.map(y => "reg " + y + " x"),
    "reg result approval, vce(cluster district)",
  ].join("\n");
  const after = before.replace("urban_tax", "rural_tax").replace("active==1", "active==0")
    .replace(/(reg baseline_income_\d+ x)/g, "$1 z").replace("cluster district", "cluster household");
  const brief = formatResultSummary([{ file: "model.do", findings: findResultChanges(before, after) }]);
  assert.match(brief, /regress wage .*urban_tax.* → .*rural_tax/);
  assert.match(brief, /active == 1 → .*active == 0/);
  assert.match(brief, /Other edits by main category/);
  assert.ok(brief.split("\n").length <= 8);
  const key = "a".repeat(205);
  const restriction = value => 'reg y x if code == "' + value + '"';
  const repeated = findResultChanges(restriction(key), restriction(key + "a"));
  const [left, right] = formatResultSummary([{ file:"model.do", findings:repeated }]).split(" sample ").at(-1).split(" → ");
  assert.notEqual(left, right);
  assert.ok(left.length <= 160 && right.length <= 160);
  const source = path.join(cwd, "before.do");
  fs.writeFileSync(source, before);
  fs.writeFileSync(model, after);
  const full = execFileSync(process.execPath, [path.join(hooks, "stata-result-changes.cjs"), source, model], { encoding: "utf8" });
  assert.match(full, /baseline_income_0 .*urban_tax.*baseline_income_29 → .*rural_tax/);
  assert.match(full, /active == 1 → .*active == 0/);
  assert.match(full, /before 33, after 33\) VCE .*cluster district.* → .*cluster household/);
  assert.doesNotMatch(full, /more changes/);
});

test("an unchanged immediate consumer can receive a different active estimation result", () => {
  const y = "reg y x if year>=3\n", z = "reg z x if year<=3\n";
  const changed = (tail, a = y, b = z) => findResultChanges(a + b + tail, b + a + tail);
  for (const consumer of [
    "predict double fitted, xb", "gen byte s=e(sample)", "estimates save current, replace",
    "lincom x", "margins, dydx(x)", "test x", "etable", "gen beta = _b[x]", "gen sigma=_se[x]",
    "scalar nn=e(N)", "keep if e(sample)", "summarize x if e(sample)",
  ]) {
    const changes = changed(consumer);
    assert.deepEqual(changes.flatMap(row => row.differences.map(d => d.category)), ["estimation order"], consumer);
    assert.match(changes[0].differences[0].before, /reg z x if year <= 3 then /);
    assert.match(changes[0].differences[0].after, /reg y x if year >= 3 then /);
  }
  assert.equal(changed("predict p", "est restore a\n", "est restore b\n").length, 1);
  for (const tail of ["", "label variable x \"X\"", 'di "e ( sample )"', "etable, estimates(a b)", "esttab a b"]) {
    assert.deepEqual(changed(tail), [], tail);
  }
  for (const output of ["predict double p\n", "gen byte s=e(sample)\n", "est save first\n", "lincom x\n"]) {
    assert.deepEqual(findResultChanges(y + output + z, z + y + output), [], output);
  }
  const pairY = y + "predict double py\n", pairZ = z + "predict double pz\n";
  assert.deepEqual(findResultChanges(pairY + pairZ, pairZ + pairY), []);
  assert.deepEqual(findResultChanges(y + "predict p\n", "reg y x if year>=4\npredict p\n")
    .flatMap(row => row.differences.map(d => d.category)), ["sample"]);
});

test("etable preserves repeated statistic order within a section", () => {
  for (const [a,b] of [["cstat(_r_b)", "cstat(_r_se)"], ["mstat(N)", "mstat(r2)"]]) {
    const left = "etable, " + a + " " + b, right = "etable, " + b + " " + a;
    assert.deepEqual(findResultChanges(left, right).flatMap(row => row.differences.map(d => d.category)), ["reported results"]);
    assert.deepEqual(findResultChanges(left + " estimates(a b)", left.replace(", ", ", estimates(a b) ")), []);
  }
});

test("macro whitespace is material in quoted sample values, not variable lists", () => {
  const quoted = 'local selected "New York"\nkeep if area == "`selected\'"';
  const changed = quoted.replace("New York", "New  York");
  assert.deepEqual(findResultChanges(quoted, changed).flatMap(row => row.differences.map(d => d.category)), ["local list"]);
  const file = 'global folder "first part"\nuse "input/$folder/test.dta"';
  assert.equal(findResultChanges(file, file.replace("first part", "first  part")).length, 1);
  const controls = 'local rhs "x z"\nreg y `rhs\' if area == "New York"';
  assert.deepEqual(findResultChanges(controls, controls.replace("x z", "x  z")), []);
  assert.deepEqual(findResultChanges(quoted, quoted.replace('"New York"', "New York")), []);
});

test("egen missing values, scaling and cut points change the data that enter a fit", () => {
  for (const fn of ["rowtotal(a b)", "group(a b)", "tag(a b)"]) {
    const cmd = "egen k = " + fn;
    assert.deepEqual(findResultChanges(cmd, cmd + ", missing").flatMap(row => row.differences.map(d => d.category)),
      ["missing-value handling"], cmd);
    assert.deepEqual(findResultChanges(cmd + ", m", cmd + ", missing"), [], cmd);
  }
  for (const [fn, a, b] of [
    ["std(x)", "", ", mean(100) sd(10)"], ["std(x)", ", sd(10)", ", sd(1)"],
    ["cut(id)", ", at(0 2 5 25)", ", at(0 3 5 25)"], ["cut(id)", ", group(2)", ", group(3)"],
    ["cut(id)", ", at(0 2 5 25)", ", at(0 2 5 25) icodes"],
    ["cut(id)", ", at(0 2 5 25) icodes", ", at(0 2 5 25) label"],
  ]) {
    const cmd = "egen k = " + fn;
    assert.deepEqual(findResultChanges(cmd + a, cmd + b).flatMap(row => row.differences.map(d => d.category)),
      ["variable options"], cmd + b);
  }
  for (const [a,b] of [
    ["std(x)", "std(x), mean(0) sd(1)"], ["std(x), m(100) s(10)", "std(x), sd(10) mean(100)"],
    ["std(x)", "std(x), mean(0.0) sd(1.0)"],
    ["cut(id), at(0,2,5,25) ic", "cut(id), at(0 2 5 25) icodes"],
    ["cut(id), at(0 2 5 25) l", "cut(id), at(0 2 5 25) label icodes"],
    ["cut(id), g(2)", "cut(id), icodes group(2)"],
  ]) assert.deepEqual(findResultChanges("egen k=" + a, "egen k=" + b), [], b);
});

test("moving a sort changes positional samples and row calculations even before a later fit", () => {
  const sort = "sort z\n";
  for (const line of ["reg y x if z>=z[20]", "reg y x if year==year[_N]", "keep in 1/40",
    "drop if _n>40", "drop if id==id[1]", "gen double lag=x[_n-1]", "gen idx=_n",
    "gen double a=x*x[1]", "gen double total=sum(x)", "replace x=0 in 1/20"]) {
    const row = line + "\n", tail = line.startsWith("reg ") ? "" : "reg y x\n";
    const category = tail ? "sort order" : "estimation order";
    for (const [a,b] of [[sort + row, row + sort], [row + sort, sort + row]]) {
      const changes = findResultChanges(a + tail, b + tail).flatMap(c => c.differences);
      assert.deepEqual(changes.map(d => d.category), [category], line);
      assert.match(changes[0].before, /sort z/);
    }
  }
  for (const line of ["reg y x [aw=w]", "keep if year<5", "gen share=x/_N", "gen a=x+1", "replace x=0 if year>2",
    'gen text="sum(x) _n [1]"', "gen b=_b[x]", "gen t=_se[x]", "egen s=sum(x)", "gen m=A[1,2]", "[year] if ok"]) {
    assert.deepEqual(findResultChanges(sort + line, line + "\n" + sort), [], line);
  }
});

test("an unchanged fit can move across aggregation, replication or a destructive recode", () => {
  const fit = "reg y x\n";
  for (const command of ["collapse (mean) y x, by(id)", "duplicates drop id, force", "expand w", "recode x (min/0=0)"]) {
    const barrier = command + "\n";
    const changes = findResultChanges(fit + barrier, barrier + fit).flatMap(c => c.differences);
    assert.deepEqual(changes.map(d => d.category), ["estimation order"], command);
  }
  assert.deepEqual(findResultChanges("expand w", "expand 2").flatMap(c => c.differences.map(d => d.category)), ["sample"]);
  for (const cmd of ["duplicates report id", "duplicates list id", "recode x (1/5=0), g(check)",
    "recode x (1/5=0), prefix(before_)", 'label variable y "Outcome"']) {
    assert.deepEqual(findResultChanges(fit + cmd, cmd + "\n" + fit), [], cmd);
  }
});

test("reported transformations, hypothesis expressions and intervals have separate meaning from the fitted model", () => {
  const categories = (a,b) => findResultChanges(a,b).flatMap(c => c.differences.map(d => d.category));
  for (const [a,b] of [
    ["logit d x", "logit d x, or"], ["logistic d x", "logistic d x, coef"],
    ["regress y x", "regress y x, ef(rate)"], ["ivregress 2sls y (d=z)", "ivregress 2sls y (d=z), eform(OR)"],
    ["reg y x, ef(OR)", "reg y x, ef(RR)"], ["xtreg y x, fe", "xtreg y x, fe eform"],
    ["stcox x", "stcox x, nohr"], ["mlogit d x", "mlogit d x, rr"], ["ologit d x", "ologit d x, or"],
    ["xtpoisson y x, fe", "xtpoisson y x, fe ir"], ["xtlogit d x, re", "xtlogit d x, re or"],
    ["poisson count x", "poisson count x, ir"], ["nbreg count x", "nbreg count x, irr"],
    ["glm y x, family(poisson)", "glm y x, family(poisson) ef"],
    ["lincom x, l(90)", "lincom x, level(99)"], ["margins, dydx(x) l(80)", "margins, dydx(x) level(90)"],
    ["test x\ntest z", "test x\ntest z, a"], ["testparm x", "testparm x z"],
    ["testnl _b[x]=0", "testnl _b[x]=_b[z]"], ["nlcom _b[x]^2", "nlcom _b[z]^2"],
    ["nlcom _b[x]^2", "nlcom _b[x]^2, post"],
  ]) assert.deepEqual(categories(a,b), ["reported results"], b);
  for (const [a,b] of [
    ["logistic d x", "logistic d x, or"], ["logi d x, or nolog", "logit d x, or"],
    ["poisson count x, ir", "poisson count x, irr"], ["glm y x, ef le(90)", "glm y x, level(90) eform"],
    ["reg y x, ef(rate)", 'reg y x, eform("rate")'], ["reg y x", 'reg y x, eform("")'],
    ["xtreg y x, fe ef", "xtreg y x, fe eform(exp(b))"], ["stcox x", "stcox x, hr"],
    ["mlogit d x, rr", "mlogit d x, rrr"], ["xtpoisson count x, fe ir", "xtpoisson count x, fe eform"],
    ["xtlogit d x, ef pa", "xtlogit d x, pa or"],
    ["test z, a", "test z, accumulate"], ["lincom x, l(90)", "lincom x, level(90)"],
  ]) assert.deepEqual(categories(a,b), [], b);
  assert.deepEqual(categories("local a \"x + z\"\nlincom `a'", "local a \"x - z\"\nlincom `a'"), ["local list"]);
});

test("default predictions depend on the preceding estimator", () => {
  for (const [model, option] of [["logit d x", "p"], ["logistic d x", "pr"], ["probit d x", "pr"],
    ["poisson count x", "n"], ["nbreg count x", "n"], ["glm count x, family(poisson)", "mu"]]) {
    const a = model + "\npredict double value";
    assert.deepEqual(findResultChanges(a, a + ", " + option), [], model);
    assert.deepEqual(findResultChanges(a, a + ", xb").flatMap(c => c.differences.map(d => d.category)), ["prediction"]);
  }
});

test("a literal progress message or estimates store keeps the fit available to the next consumer", () => {
  const y = "reg y x i.year if year>=3\n", z = "reg z x i.year if year<=3\n";
  const ya = y + "estimates store m1\n", za = z + "est sto m2\n";
  for (const [a,b,tail] of [
    [y, z, 'di "fit done"\npredict p'], [y, z, 'di as text "done"\ndi "saved"\nlincom x'],
    [ya, za, "predict double p"], [y, z, "testparm i.year"], [y, z, "nlcom _b[x]^2"],
  ]) assert.deepEqual(findResultChanges(a+b+tail, b+a+tail).flatMap(c => c.differences.map(d => d.category)),
    ["estimation order"], tail);
  const save = "estimates store current\n";
  for (const [one, two] of [[y + 'di "done"\n', z + 'di "done"\n'], [ya, za]]) {
    assert.deepEqual(findResultChanges(one+save+two, one+two+save).flatMap(c => c.differences.map(d => d.category)),
      ["estimation order"]);
    assert.deepEqual(findResultChanges(one+save+two, two+one+save), []);
  }
  const kept = "estimates restore m1\npredict double p";
  assert.deepEqual(findResultChanges(ya+za+kept, za+ya+kept), []);
  assert.deepEqual(findResultChanges(y+z+"myfit\npredict p", z+y+"myfit\npredict p"), []);
  const log = 'di "fit done"\npredict p';
  assert.deepEqual(findResultChanges("probit d x\n"+log, "probit d x\n"+log+", pr"), []);
});

test("only labels attached to an exported column affect the visible output", () => {
  const def = 'label define group 0 Untreated 1 Treated\n';
  const assign = "label values flag group\n";
  const categories = (a,b) => findResultChanges(a,b).flatMap(c => c.differences.map(d => d.category));
  const shared = def + "label values x flag group\nexport delimited using result.csv";
  assert.deepEqual(findResultChanges(shared, shared.replace("Treated", "Control")), [{
    oldLine: 1, newLine: 1,
    differences: [{ category: "export labels", before: "group 0 Untreated 1 Treated", after: "group 0 Untreated 1 Control" }],
  }]);
  for (const output of ["export delimited flag using result.csv", "export excel flag using result.xlsx"]) {
    for (const block of [def+assign, assign+def, def+"label values x flag group\nformat x %8.3f\n"]) {
      assert.deepEqual(categories(block+output, block.replace("Treated", "Control")+output), ["export labels"]);
    }
    for (const block of [def+output, def+assign+output+", nolabel", def+assign+output.replace(" flag ", " x "),
      def+assign+"label values flag .\n"+output, def+assign+"use other, clear\n"+output]) {
      assert.deepEqual(categories(block, block.replace("Treated", "Control")), [], block);
    }
    for (const gap of ['di "ready"\n', "export delimited x using other.csv\n"]) {
      const old = def + assign + gap + output;
      assert.deepEqual(categories(old, old.replace("Treated", "Control")), ["export labels"]);
    }
    assert.deepEqual(categories(def+assign+output, (def+assign).replaceAll("group", "renamed")+output), []);
    assert.deepEqual(categories(def+assign+output, def+output), ["export labels"]);
    assert.deepEqual(categories(def+assign+output, def+assign.replace("group", "other")+output), ["export labels"]);
    assert.deepEqual(categories(def+assign+output, 'la de group 0 "Untreated" 1 "Treated"\nlab val flag group\n'+output), []);
  }
  const text = 'label variable flag "Treatment"\nexport excel flag using out.xlsx, firstrow(';
  for (const [first, expected] of [["varl", ["export header"]], ["variables", []]]) {
    const a = text+first+")";
    assert.deepEqual(categories(a, a.replace("Treatment", "Control")), expected);
  }
});

test("export datafmt and Excel dates consume different parts of a Stata format", () => {
  const csv = "export delim using result.csv", excel = "export excel x using result.xlsx";
  for (const [before, after, output, expected] of [
    ["format x %8.1f", "format x %8.3f", csv+", dataf", true],
    ["format x %8.1f", "format x %8.3f", csv, false],
    ["format x %8.1f", "form %8.1f x", csv+", datafmt", false],
    ["format x %8.1f", "format x %8.3f", excel, false],
    ["format x %9.0g", "format x %td", excel, true],
    ["format x %td", "format x %tc", excel, true],
    ["format x %d", "format x %tdCCYY-NN-DD", excel, false],
    ["format z %td", "format z %tc", excel, false],
  ]) {
    const changes = findResultChanges(before+"\n"+output, after+"\n"+output);
    assert.deepEqual(changes.flatMap(c => c.differences.map(d => d.category)), expected ? ["export format"] : [], output);
  }
});

test("one format edit has one source warning across direct exports, independent formats commute", () => {
  const x = "format x %8.1f\n", y = "format y %8.3f\n";
  const out = "export delimited using one.csv, datafmt\nexport delimited using two.csv, datafmt\n";
  assert.deepEqual(findResultChanges(x + y + out, y + x + out), []);
  const reversed = out.trim().split("\n").reverse().join("\n");
  assert.deepEqual(findResultChanges(x + out, x + reversed), []);
  assert.deepEqual(findResultChanges(x + out, x + reversed.split("\n")[0]).flatMap(c =>
    c.differences.map(d => d.category)), ["output file"]);
  assert.deepEqual(findResultChanges(x + y + out, x.replace("1f", "2f") + y + out), [{
    oldLine: 1, newLine: 1,
    differences: [{ category: "export format", before: "x %8.1f", after: "x %8.2f" }],
  }]);
});

test("the last active setting matters even when all of the lines remain", () => {
  const defs = "label define g 0 no 1 yes\nlabel define h 0 control 1 treated\n";
  const g = "label values flag g\n", h = "label values flag h\n";
  const csv = "export delimited flag using result.csv, datafmt\n";
  const a = "format flag %8.1f\n", b = "format flag %8.2f\n";
  for (const [before, after, expected] of [
    [defs + g + h + csv, defs + h + g + csv, "export labels"],
    [defs + g + csv, defs + csv + g, "export labels"],
    [defs + g + csv, csv, "export labels"],
    [a + b + csv, b + a + csv, "export format"],
    [defs + g + csv, defs + g + csv.replace(" flag ", " x "), "export columns"],
    [defs + g + csv, defs + g + csv.replace("datafmt", "nolabel"), "output file"],
  ]) {
    assert.deepEqual(findResultChanges(before, after).flatMap(c => c.differences.map(d => d.category)), [expected]);
  }
});

test("a single adjacent local can stand for one regressor without masking other edits", () => {
  const a = "reg y x z if year>=3, vce(cluster id)";
  const fit = a.replace(" z ", " `ctrl' "), b = "local ctrl z\n" + fit;
  const categories = (left, right) => findResultChanges(left, right).flatMap(c => c.differences.map(d => d.category));
  for (const code of [b, 'loc ctrl "z"\n' + fit]) {
    assert.deepEqual(categories(a, code), []);
    assert.deepEqual(categories(code, a), []);
  }
  assert.deepEqual(categories(a, b.replace(">=3", ">=4")), ["sample"]);
  assert.deepEqual(categories(a, b.replace("vce(cluster id)", "robust")), ["VCE"]);
  assert.deepEqual(categories(b, b.replace("ctrl z", "ctrl w")), ["local list"]);
  assert.deepEqual(categories("local local w\nreg y x ctrl", "local local w\nqui local ctrl\nreg y x `local'"), ["model"]);
  for (const code of [b.replace("ctrl z", "ctrl w"), "local ctrl w\nif 0 " + b, b.replace("x `", "x`"),
    fit + "\nlocal ctrl z", "local src z\nlocal ctrl `src'\n" + fit, "local ctrl = \"z\"\n" + fit]) {
    assert.ok(categories(a, code).includes("model"), code);
  }
});

test("an adjacent literal local retains its link to a generated regressor", () => {
  const source = "gen double treatment_wide=x+z\n";
  const definition = "gen double treatment=z\n";
  const direct = "reg y x treatment", viaLocal = "local rhs treatment\nreg y x `rhs'";
  for (const original of [direct, viaLocal]) {
    for (const edit of [viaLocal, viaLocal + "\n" + definition]) {
      const findings = findResultChanges(source + definition + original, source + edit);
      assert.deepEqual(findings.flatMap(c => c.differences.map(d => d.category)), ["expression"]);
      assert.equal(findings[0].oldLine, 2);
    }
  }
  assert.deepEqual(findResultChanges(source + definition + direct, source + definition + viaLocal), []);
});

test("a generated name may silently resolve to a longer variable in a direct input", () => {
  const source = "gen double treatment_wide=x+z\n", definition = "gen double treatment=z\n";
  for (const use of [
    "gen exposure=treatment*2", "gen exposure=z if treatment>0", "egen exposure=std(treatment)",
    "gen exposure=x\nreplace exposure=2*treatment", "replace treatment=z if year>=3",
    "bysort id (treatment): gen first=z[1]", "sort treatment\nkeep in 1/96",
    "collapse (mean) exposure=treatment x y, by(id)", "collapse (mean) y x, by(treatment)",
    "egen exposure=mean(x), by(treatment)", "su treatment, meanonly\ngen high=x>r(mean)",
    "su x if treatment>0, meanonly\nscalar cutoff=r(mean)",
    "gen exposure=treatment*2\ngen other=treatment+1\nreg y x exposure treatment",
  ]) {
    const original = source + definition + use, edit = source + use;
    for (const after of [edit, edit + "\n" + definition]) {
      const changes = findResultChanges(original, after);
      assert.deepEqual(changes.map(c => [c.oldLine, ...c.differences.map(d => d.category)]), [[2, "expression"]], use);
      assert.equal(findResultChanges(after, original)[0].newLine, 2, use);
    }
    assert.deepEqual(findResultChanges(original, original), []);
  }
});

test("literal variable references exclude new names, macro fragments and other namespaces", () => {
  const source = "gen double treatment_wide=x+z\n";
  for (const [name, use] of [
    ["treatment", "gen result=scalar(treatment)*x"], ["treatment", "gen result=_b[1.treatment]"],
    ["treatment", "local suffix _wide\ngen x1=treatment`suffix'"],
    ["treatment", "local prefix pre\ngen x1=`prefix'treatment"],
    ["treatment", 'gen phrase="treatment"'], ["treatment", "use other, clear\ngen x1=treatment*2"],
    ["treatment", "collapse (mean) treatment=z x y, by(id)\nreg y x treatment"],
    ["mean", "collapse (mean) exposure=x, by(id)"], ["mean", "egen exposure=mean(x)"],
    ["mean", "su x\ngen x1=r(mean)"], ["treatment", "gen exposure=treatment_wide"],
  ]) {
    assert.deepEqual(findResultChanges(source + "gen " + name + "=z\n" + use, source + use), [], use);
  }
});

test("the summary immediately supplying r() is still checked after relocating unchanged commands", () => {
  const x = "su x, meanonly\n", z = "su z, meanonly\n";
  const capture = "gen high=x>r(mean)\n";
  for (const [a, b] of [[x, z], [x, "su x if id>18, meanonly\n"], [x, "su x [aw=w], meanonly\n"],
    ["su x z, meanonly\n", "su z x, meanonly\n"]]) {
    for (const use of [capture, "local cutoff=r(mean)", "scalar m=r(mean)"]) {
      const changes = findResultChanges(a + b + use, b + a + use);
      assert.deepEqual(changes.map(c => [c.oldLine, c.newLine, ...c.differences.map(d => d.category)]),
        [[2, 2, "summary variables"]], a + b + use);
      assert.notEqual(changes[0].differences[0].before, changes[0].differences[0].after);
    }
  }
  const a = x + "gen sx=r(mean)\n", b = z + "gen sz=r(mean)\n";
  for (const [left, right] of [
    [a+b, b+a], [x+z, z+x], [x+z+x+capture, z+x+x+capture], [x+capture, "summarize x\n"+capture],
    [x+"egen m=mean(y)", z+"egen m=mean(y)"], [x+"tabstat y, stat(mean)", z+"tabstat y, stat(mean)"],
  ]) assert.deepEqual(findResultChanges(left, right), [], left);
  assert.equal(findResultChanges(x+capture, x+z+capture).length, 1);
});

test("literal assignments and putexcel cells retain the estimate or test result they read", () => {
  const fit = "reg y x z, vce(cluster id)\n";
  for (const [before, after] of [
    ["scalar effect=_b[x]", "sca effect=_b[z]"], ["scalar effect=_b[x]", "scalar effect=_se[x]"],
    ["scalar effect=exp(_b[x])", "scalar effect=_b[x]"], ["scalar score=e(r2)", "scalar score=e(r2_a)"],
    ["test x\nscalar sig=r(p)", "test x\nscalar sig=r(F)"], ["matrix m=e(b)", "mat m=e(V)"],
    ["putexcel B2=(_b[x])", "putexcel B2=(_b[z])"], ["putexcel C2=(e(N))", "putexcel C2=(e(df_r))"],
    ["putexcel A5=matrix(e(b)), names", "putexcel A5=matrix(e(V)), names"],
    ["putexcel A1=(_b[x]) B1=(_se[x])", "putexcel A1=(_b[x]) B1=(_se[z])"],
    ["putexcel A1=(_b[x]) B1=(_b[z])", "putexcel B1=(_b[x]) A1=(_b[z])"],
    ["putexcel A1=(_b[x]) A1=(_b[z])", "putexcel A1=(_b[z]) A1=(_b[x])"],
    ["putexcel A2=(_b[z]) a2=(_b[x])", "putexcel a2=(_b[x]) A2=(_b[z])"],
  ]) {
    const findings = findResultChanges(fit+before, fit+after);
    assert.deepEqual(findings.flatMap(c => c.differences.map(d => d.category)), ["reported results"], before);
  }
  for (const [assignment, ref] of [["local effect", "`effect'"], ["global effect", "$effect"]]) {
    for (const consume of ["putexcel A1=("+ref+")", "gen value="+ref]) {
      const before = fit + assignment + "=_b[x]\n" + consume;
      const changes = findResultChanges(before, before.replace("_b[x]", "_b[z]"));
      assert.deepEqual(changes.map(c => [c.oldLine, c.differences.length]), [[2, 1]], before);
    }
  }
});

test("a format, literal title or reordering independent cells does not change a result expression", () => {
  for (const [a,b] of [
    ["sca effect=_b[x]", "scalar effect = (_b[x])"], ["mat m=e(b)", "matrix m = e(b)"],
    ["loc m=(_b[x])", "local m = _b[x]"], ['local title "_b[x]"', 'local title "_b[z]"'],
    ["putexcel A1=(_b[x])", 'putexcel A1=_b[x], nformat("0.00")'],
    ["putexcel A1=(_b[x]) B1=(_se[x])", "putexcel B1=(_se[x]) A1=(_b[x])"],
    ["putexcel A1=(_b[x]) A1=(_b[z])", "putexcel A1=(_b[z])"],
    ["putexcel A2=(_b[z]) a2=(_b[x])", "putexcel A2=(_b[x])"],
    ["putexcel A2=(_b[z]) b2=(_b[x])", "putexcel B2=(_b[x]) a2=(_b[z])"],
    ['putexcel A1=("First") B1=(_b[x])', 'putexcel A1=("Second") B1=(_b[x])'],
    ["scalar theta=1", "scalar theta=2"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("a stored summary retains its scale and destination when putexcel cells move", () => {
  const a = "putexcel A1=(r(mean)) B1=(r(sd))";
  const same = "putexcel B1=(r(sd)) A1=(r(mean))", swapped = "putexcel B1=(r(mean)) A1=(r(sd))";
  assert.deepEqual(findResultChanges(a, same), []);
  for (const [x,y] of [
    [a,swapped], [a,a.replace("r(mean)", "100*r(mean)")],
    ["scalar m=r(mean)", "scalar m=r(mean)*100"], ["loc m=r(mean)", "local m=100*r(mean)"],
    ["su x\n"+a, "su z\n"+a],
  ]) assert.equal(findResultChanges(x,y).length, 1, x);
});

test("post and file write keep result slots in order, and printed coefficients keep their source", () => {
  for (const [a,b] of [
    ["post scores (_b[x]) (_se[x])", "post scores (_se[x]) (_b[x])"],
    ['frame post results ("slope") (_b[x])', 'frame post results ("slope") (_se[x])'],
    ["post scores (_b[x]) (_se[x])", "post scores (100*_b[x]) (_se[x])"],
    ["file write h %9.3f (_b[x]) _n", "file write h %9.3f (_b[z]) _n"],
    ['di "R2=" %8.3f e(r2)', 'display "R2=" %8.3f e(r2_a)'],
    ["local effect : di %9.3f _b[x]", "local effect : display %9.3f _b[z]"],
    ["putexcel `cell'=(r(mean))", "putexcel `cell'=(r(sd))"],
  ]) assert.equal(findResultChanges(a, b).length, 1, a);
  for (const [a,b] of [
    ['di "est _b[x]"', 'di "est _b[z]"'], ['di "x=" %8.2f _b[x]', 'display "coef=" %9.4f _b[x]'],
    ['file write h "x=" %9.3f (_b[x]) _n', 'file write h "estimate=" %10.2f (_b[x]) _n'],
    ["loc effect : di %9.3f _b[x]", "local effect : display %9.3f _b[x]"],
  ]) assert.deepEqual(findResultChanges(a,b), [], a);
});

test("reported lincom and test statistics retain their destination and order", () => {
  for (const [a, b] of [
    ["putexcel A2=(r(estimate))", "putexcel A2=(r(se))"],
    ["post h (r(lb)) (r(ub))", "post h (r(ub)) (r(lb))"],
    ["frame post results (r(lb)) (r(ub))", "frame post results (r(ub)) (r(lb))"],
    ["post h (r(chi2)) (r(p))", "post h (r(p)) (r(chi2))"],
    ["file write h %9.3f (r(p)) _n", "file write h %9.3f (r(F)) _n"],
    ["file write h (r(t))", "file write h (r(se))"],
    ["display r(z)", "di r(se)"], ["scalar a=r(df)", "scalar a=r(level)"],
    ["local a=r(estimate)", "local a=r(se)"],
    ["local b : di %9.3f r(lb)", "local b : di %9.3f r(ub)"],
  ]) assert.equal(findResultChanges(a, b).length, 1, a);
  for (const [a, b] of [
    ["putexcel A2=(r(estimate)) B2=(r(se))", "putexcel B2=(r(se)) a2=(r(estimate))"],
    ['di "r(lb)"', 'di "r(ub)"'], ["di r(foo)", "di r(bar)"],
    ['frame post titles ("r(lb)")', 'frame post titles ("r(ub)")'],
    ["frame post results (_b[x])", "qui frame post results ( _b[x] )"],
    ["di %9.3f r(estimate)", "display %10.2f r(estimate)"],
    ["di e(N) r(foo)", "display e(N) r(bar)"],
  ]) assert.deepEqual(findResultChanges(a, b), [], a);
});

test("capture can hide a failed ungrouped putexcel expression and leave a stale cell", () => {
  const diff = (a, b) => findResultChanges("capture putexcel A2=" + a, "capture putexcel A2=" + b);
  for (const value of ["r(estimate)", "e(N)", "r(mean)", "100*r(estimate)", "abs(_b[x])", "_b[x] + _b[z]"]) {
    assert.equal(diff("(" + value + ")", value).length, 1, value);
  }
  assert.equal(diff("_b[x]+_b[z]", "_b[x] + _b[z]").length, 1);
  for (const value of ["_b[x]", "_se[x]", "_b[x]+_b[z]", "100*_b[x]", "_b[x]/_se[x]"]) {
    assert.deepEqual(diff("(" + value + ")", value), [], value);
  }
  assert.deepEqual(diff("( r( estimate ) )", "((r(estimate)))"), []);
  assert.deepEqual(diff("(_b[x] + _b[z])", "_b[x]+_b[z]"), []);
  const table = "putexcel set results, replace\n";
  const a = "putexcel A2=(_b[x])\n", b = "putexcel B2=(_se[x])\n";
  assert.deepEqual(findResultChanges(table + a + b, table + (b + a).replaceAll("=", " = ")), []);
});

test("putexcel distinguishes replacing a whole workbook from replacing only one sheet", () => {
  const setup = 'putexcel set "results.xlsx", sheet("Model") modify';
  for (const after of [
    "putexcel set results, sheet(Model) replace", "putexcel set results, sheet(Model, replace) modify",
    "putexcel set results, sheet(Other) modify", "putexcel set other.xlsx, sheet(Model) modify",
    "putexcel set results, sheet(Model)",
  ]) {
    const events = findResultChanges(setup + "\nputexcel B2=(_b[x])", after + "\nputexcel B2=(_b[x])");
    assert.deepEqual(events.flatMap(c => c.differences.map(d => d.category)), ["output file"], after);
  }
  for (const after of ["putexcel set results, mod sh(Model)", "putexcel set results.xlsx, shee(Model) modi"]) {
    assert.deepEqual(findResultChanges(setup, after), []);
  }
  assert.deepEqual(findResultChanges("putexcel clear", ""), []);
});

test("integer precision, fixed string width and forced conversions can change keys or regressors", () => {
  for (const [a, b, from, to] of [
    ["gen exposure=z", "g byte exposure=z", "default exposure", "byte exposure"],
    ["egen group=mean(z),by(id)", "egen int group=mean(z), by(id)", "default group", "int group"],
    ["gen long key=raw", "gen key=raw", "long key", "default key"],
    ["gen str key=rawcode", "gen str3 key=rawcode", "default key", "str3 key"],
    ["gen str5 key=rawcode", "gen str3 key=rawcode", "str5 key", "str3 key"],
    ["gen strL key=rawcode", "gen str3 key=rawcode", "strL key", "str3 key"],
    ["recast str5 key, force", "recast str3 key, force", "str5 key", "str3 key"],
  ]) {
    assert.deepEqual(findResultChanges(a, b).flatMap(c => c.differences),
      [{ category: "storage type", before: from, after: to }], b);
  }
  for (const [a, b] of [
    ["replace exposure=z", "replace exposure=z, nop"],
    ["recast int exposure", "recast int exposure, force"],
    ["recast int exposure, force", "recast int score, force"],
  ]) {
    assert.deepEqual(findResultChanges(a, b).flatMap(c => c.differences.map(d => d.category)), ["variable options"], b);
  }
  const cast = "recast int exposure, force\n", fit = "reg y x exposure\n";
  assert.deepEqual(findResultChanges(cast + fit, fit + cast).flatMap(c => c.differences.map(d => d.category)), ["estimation order"]);
  for (const [a, b] of [
    ["gen x=7", "generate float x=7"], ["gen float x=7", "gen x=7"],
    ["gen str key=rawcode", "gen key=rawcode"], ["gen str03 key=raw", "gen str3 key=raw"],
    ["gen byte x=raw", "gen y=raw"], ["replace x=z,nop", "replace x=z, nopromote"],
  ]) assert.deepEqual(findResultChanges(a, b), [], b);
});

test("destring and tostring preserve input variables, units, conversion precision and destinations", () => {
  const decimal = findResultChanges("destring rate, replace dpcomma", 'destring rate, replace ignore(",")');
  assert.ok(decimal[0].differences[0].after.includes('ignore(",")'));
  for (const [a, b] of [
    ["destring rate, replace", "destring rate, force replace"],
    ["destring rate, replace force dpcomma", 'destring rate, replace force i(",")'],
    ["destring rate, replace force percent", "destring rate, replace force ignore(%)"],
    ["destring code, replace", "destring code, replace float"],
    ["destring code, gen(a)", "destring code, g(b)"],
    ["destring code, gen(a)", "destring base, g(a)"],
    ["destring, replace", "destring code, replace"],
    ["tostring code, g(txt) force format(%7.4f)", "tostring code, g(txt) force format(%7.2f)"],
    ["tostring code, g(txt) force", "tostring code, g(txt) force usedisplayformat"],
    ["tostring code, g(txt) force", "tostring code, g(txt) force format(%9.0g)"],
    ["destring code, replace\nreg y x", "reg y x"],
  ]) {
    assert.deepEqual(findResultChanges(a, b).flatMap(c => c.differences.map(d => d.category)), ["variable options"], b);
  }
  for (const [a, b] of [
    ['destring rate, force i(",") gen(a)', 'destring rate, generate(a) ignore(",") force'],
    ['destring rate, force ignore("%") gen(a)', "destring rate, ignore(%) g(a) force"],
    ["tostring rate, force u g(a)", "tostring rate, usedisplayformat generate(a) force"],
    ["tostring rate, g(a) force", 'tostring rate, generate("a") format("%12.0g") force'],
    ["destring, replace", "destring _all, replace"],
    ['di "tostring x, force"', 'di "destring x, force"'],
  ]) assert.deepEqual(findResultChanges(a, b), [], b);
});

test("egen sums aggregate and accept missing, while generate sum is a running value", () => {
  const categories = (a, b) => findResultChanges(a, b).flatMap(c => c.differences.map(d => d.category));
  assert.deepEqual(categories("gen s=sum(x)", "egen s=sum(x)"), ["summary statistic"]);
  for (const [short, full] of [["sum(x), by(id)", "total(x), by(id)"], ["rsum(x z)", "rowtotal(x z)"]]) {
    const first = "egen s=" + short, second = "egen s=" + full;
    const sep = short.includes(",") ? " " : ", ";
    assert.deepEqual(categories(first, first + sep + "m"), ["missing-value handling"]);
    assert.deepEqual(categories(first + sep + "m", second + sep + "missing"), []);
  }
});

test("sample order affects the rows used for the same calculation", () => {
  const categories = (a, b) => findResultChanges(a, b).flatMap(c => c.differences.map(d => d.category));
  const keep = "keep if year>=3\n", fit = "reg y x exposure\n";
  for (const line of ["egen exposure=mean(z), by(id)", "bysort id (year): egen exposure=total(z)",
    "egen exposure=cut(z), group(4)", "egen exposure=rank(z)", "gen exposure=sum(z)",
    "gen exposure=z[_n-1]", "bysort id: gen exposure=_N", "su z, detail\ngen exposure=z>r(p50)",
    "replace z=0 if mod(_n,3)==1", "keep in 1/80", "drop if _n>80"]) {
    const step = line + "\n";
    for (const [a, b] of [[keep + step, step + keep], [step + keep, keep + step]]) {
      assert.deepEqual(categories(a, b), ["sample order"], line);
    }
  }
  const mean = "egen exposure=mean(z), by(id)\n";
  for (const filter of ["expand 2 if year==1\n", "duplicates drop id, force\n", "drop if year<3\n"]) {
    assert.deepEqual(categories(mean + filter, filter + mean), ["sample order"]);
  }
  const collapse = "collapse (mean) y x z, by(id)\n", positive = "keep if z>=0\n";
  assert.deepEqual(categories(collapse + positive, positive + collapse), ["sample order"]);
  assert.deepEqual(categories(keep + mean + fit, mean + fit + keep), ["estimation order"]);
  assert.deepEqual(categories(keep + mean, mean + "keep if year>=4\n"), ["sample"]);
  for (const line of ["gen exposure=z*z", "egen exposure=rowmean(z w)", "egen exposure=cut(z), at(-10(1)10)",
    "egen exposure=mean(z) if year>=3,by(id)", 'gen txt="mean(z) _N"', "su z"]) {
    assert.deepEqual(categories(keep + line, line + "\n" + keep), [], line);
  }
  assert.deepEqual(categories("drop alt\n" + mean, mean + "drop alt\n"), []);
  for (const filter of ["drop if z==.", "drop if z>=.", "drop if missing(z)", "keep if z<.", "keep if z!=.", "keep if !mi(z)"]) {
    const step = filter + "\n";
    assert.deepEqual(categories(step + mean, mean + step), [], filter);
    const other = "egen exposure=mean(x), by(id)\n";
    assert.deepEqual(categories(step + other, other + step), ["sample order"], filter);
  }
});

test("unchanged putexcel writes can leave a different estimate in the same sheet", () => {
  const model = "putexcel set results, sheet(Model) modify\n";
  const appendix = "putexcel set results, sheet(Appendix) modify\n";
  const x = "putexcel A2=(_b[x])\n", z = "putexcel A2=(_b[z])\n";
  const other = "putexcel B2=(_se[x])\n", zero = "putexcel A2=(0)\n";
  const diff = (a, b) => findResultChanges(a, b).flatMap(c => c.differences);
  assert.deepEqual(findResultChanges(model + x + other + z, model + z + other + x), [
    { oldLine: 4, newLine: 4, differences: [{ category: "reported results", before: "A2 = _b [ z ]", after: "A2 = _b [ x ]" }] },
  ]);
  assert.deepEqual(diff(model + x + zero, model + zero + x),
    [{ category: "reported results", before: "A2 = 0", after: "A2 = _b [ x ]" }]);
  assert.equal(diff(model + x + appendix + x + z, model + x + appendix + z + x).length, 1);
  assert.equal(diff(model + x + z, model + z + other.replace("B2", "A2")).length, 1);
  const separate = "putexcel set second, replace\n";
  const block = s => "if 0 {\n" + model + s + "}\n";
  const loop = s => "forvalues j=1/0 {\n" + model + s + "}\n";
  assert.equal(diff(model + x + other, model + other.replace("[x]", "[z]") + z).length, 2);
  for (const [a, b] of [
    [model + x + separate + z, separate + z + model + x],
    [model + x + z + appendix + other, appendix + other + model + x + z],
    [block(x + z), block(z + x)],
    [loop(x + z), loop(z + x)],
    ...["putexcel A2:B2, bold\n", "putexcel A`row'=1\n", "display 1\n", model, "if 1 "].map(
      gap => [model + x + z + gap + zero, model + z + x + gap + zero]),
    [model + other + other.replace("[x]", "[z]") + "putexcel A2=matrix(T)\n",
      model + other.replace("[x]", "[z]") + other + "putexcel A2=matrix(T)\n"],
    [model + x + z + zero, model + z + x + zero],
    [model + x + other, model + other + x],
    [model + x + "if 0 " + z, model + "if 0 " + z + x],
  ]) assert.deepEqual(diff(a, b), [], b);
});

test("posting summary values retains units and column positions without treating captions as data", () => {
  for (const command of ["post stats", "frame post results", "file write text"]) {
    const start = "quietly summarize treated\n" + command;
    const before = start + " (r(mean)) (r(sd)) (r(N))";
    const after = before.replace("r(mean)", "100*r(mean)");
    const changes = findResultChanges(before, after);
    assert.deepEqual(changes.flatMap(row => row.differences.map(d => d.category)), ["summary statistic"]);
    assert.match(changes[0].differences[0].after, /100 \* r\(mean\)/);
    assert.deepEqual(findResultChanges(after, after.replace("100*", "100 * ")), []);
    assert.equal(findResultChanges(after, after.replace("treated", "eligible")).length, 1);
  }
  assert.deepEqual(findResultChanges('file write f ("mean") %8.2f (r(mean))', 'file write f ("share") %9.3f (r(mean))'), []);
});

test("standalone estimator and comparison group choices appear once among model options", () => {
  const iv = "ivreg2 y w (x=z1 z2), cluster(firm)";
  const fe = "ivreghdfe y w (x=z1 z2), absorb(firm wave) cluster(firm)";
  const did = "csdid y w, ivar(firm) time(wave) gvar(cohort) method(reg)";
  for (const [fit, flag] of [[iv, "gmm2s"], [iv, "liml"], [fe, "gmm2s"], [fe, "liml"], [did, "notyet"]]) {
    const edits = findResultChanges(fit, fit + " " + flag).flatMap(c => c.differences);
    assert.deepEqual(edits.map(d => d.category), ["model options"], fit + " " + flag);
    assert.equal(edits[0].after.split(" / ").filter(term => term === flag).length, 1);
  }
  const named = "ivreg2 y gmm2s (x=z1 z2), cluster(liml)";
  assert.deepEqual(findResultChanges(named, iv).flatMap(c => c.differences.map(d => d.category)), ["model", "VCE"]);
  assert.deepEqual(findResultChanges(fe, fe + " first"), []);
});

test("reshape reports direction, stubs, identifiers and suffix interpretation", () => {
  const before = "reshape long wage hours, i(id firm) j(year 2000-2005)";
  for (const [from, to, category] of [
    ["long", "wide", "reshape direction"],
    ["wage hours", "salary hours", "reshape stubs"],
    ["wage hours", "wa@ge hours", "reshape stubs"],
    ["id firm", "id", "reshape i"],
    ["year 2000-2005", "month 2000-2005", "reshape j"],
    ["2000-2005", "2001-2005", "reshape j"],
    ["2000-2005)", "2000-2005) string", "reshape suffix type"],
  ]) {
    const findings = findResultChanges(before, before.replace(from, to));
    assert.deepEqual(findings.flatMap(f => f.differences.map(d => d.category)), [category]);
  }
  for (const after of [
    "quietly reshape long wage hours , j(year 2000 - 2005) i(id firm)",
    "reshape long wage@ hours@, i(id firm) j(year 2000-2005)",
    before + " favor(memory)",
    before + " favor(speed)",
  ]) assert.deepEqual(findResultChanges(before, after), [], after);
  assert.deepEqual(findResultChanges("reshape long", "reshape long // reuse settings"), []);
  assert.equal(findResultChanges(before, "")[0].differences[0].category, "reshape direction");
});

// Ordinary syntax variation pairs. Stata 18 spellings are checked against the installed command help and execution.

test("ordinary sample variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["drop x*","drop y*",["data projection"]],
    ["keep x1-x5","keep x1-x4",["data projection"]],
    ["keep x*","keep x *",["data projection"]],
    ["keep x1 x2","keep x2 x1",[]],
    ["drop x1 x2","drop x2 x1",[]],
    ["keep if x>=1.0","keep if x>=1",[]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary generate variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["encode s, gen(g)","encode s, gen(h)",["variable options"]],
    ["encode s, gen(g) label(l1)","encode s, gen(g) label(l2)",["variable options"]],
    ["decode g, gen(s)","decode h, gen(s)",["variable options"]],
    ["clonevar a=x","clonevar a=y",["expression"]],
    ["recode x (1=0) if y==1, gen(q)","recode x (1=0) if y==1, gen(q) copyrest",["recode"]],
    ["recode x (1=0), prefix(a_)","recode x (1=0), prefix(b_)",["recode"]],
    ["recode x (1=0 \"bad\") (2=1 \"good\"), gen(q) label(a)","recode x (1=0 \"bad\") (2=1 \"good\"), gen(q) label(b)",["recode"]],
    ["decode g, gen(s) maxlength(2)","decode g, gen(s) maxlength(4)",["variable options"]],
    ["encode s, gen(q) noe label(l)","encode s, generate(q) label(l) noextend",["variable options"]],
    ["encode s, gen(q) label(l) noextend","encode s, gen(q) label(l)",["variable options"]],
    ["recode x (1=0), prefix(a_)","recode x (1=0), prefix(b_)",["recode"]],
    ["gen q=1.0","gen q=1",[]],
    ["gen q=1e3","gen q=1000",[]],
    ["gen q=.5","gen q=0.5",[]],
    ["gen q=2.0^2","gen q=2^2",[]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary egen variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["egen x=rank(y), field","egen x=rank(y), track",["variable options"]],
    ["egen x=rank(y), unique","egen x=rank(y)",["variable options"]],
    ["egen x=group(id), label","egen x=group(id)",["variable options"]],
    ["egen x=anymatch(y), values(1 2)","egen x=anymatch(y), values(1 3)",["variable options"]],
    ["egen x=anycount(y z), values(1 2)","egen x=anycount(y z), values(1 3)",["variable options"]],
    ["egen x=anyvalue(y), values(1 2)","egen x=anyvalue(y), values(1 3)",["variable options"]],
    ["egen x=concat(s t), punct(\"-\")","egen x=concat(s t), punct(\"_\")",["variable options"]],
    ["egen x=concat(s t), format(%8.0g)","egen x=concat(s t), format(%9.0g)",["variable options"]],
    ["egen x=mode(y), minmode","egen x=mode(y), maxmode",["variable options"]],
    ["egen x=mode(y), nummode(1)","egen x=mode(y), nummode(2)",["variable options"]],
    ["egen x=max(y), missing","egen x=max(y)",["missing-value handling"]],
    ["egen x=min(y), missing","egen x=min(y)",["missing-value handling"]],
    ["egen x=pc(y), prop","egen x=pc(y)",["variable options"]],
    ["egen x=group(y), label(foo)","egen x=group(y), label(bar)",["variable options"]],
    ["egen x=concat(y), decode","egen x=concat(y)",["variable options"]],
    ["egen x=concat(y), maxlength(2) decode","egen x=concat(y), maxlength(3) decode",["variable options"]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary quantile variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["xtile g=x, nq(4)","xtile g=x, nq(5)",["quantile calculation"]],
    ["xtile g=x, nq(4)","xtile g=y, nq(4)",["quantile calculation"]],
    ["xtile g=x, cutpoints(c)","xtile g=x, cutpoints(d)",["quantile calculation"]],
    ["pctile g=x, nq(4)","pctile g=x, nq(5)",["quantile calculation"]],
    ["pctile g=x, nq(4)","pctile g=y, nq(4)",["quantile calculation"]],
    ["pctile g=x, nq(4)","pctile g=x, nq(4) altdef",["quantile calculation"]],
    ["_pctile x, p(10 90)\nlocal a=r(r1)","_pctile x, p(5 95)\nlocal a=r(r1)",["quantile calculation"]],
    ["pctile q=x, nq(4) genp(p)","pctile q=x, nq(4) genp(z)",["quantile calculation"]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary duplicates/order variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["duplicates drop id year, force","duplicates drop id year",["sample"]],
    ["duplicates tag id year, gen(d)","duplicates tag id month, gen(d)",["variable options"]],
    ["duplicates tag id year, gen(d)","duplicates tag id year, gen(e)",["variable options"]],
    ["order x y","order y x",["column order"]],
    ["gsort +id -year","gsort id -year",[]],
    ["gsort id, g(s)","gsort +id, generate(s)",[]],
    ["order id year, after(x)","order id year, before(x)",["column order"]],
    ["by id, s: gen q=_n","bysort id: gen q=_n",[]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary panel/time variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["tsfill","tsfill, full",["panel/time settings"]],
    ["gen x=L1.y","gen x=L.y",[]],
    ["reg y L1.x","reg y L.x",[]],
    ["tsset date, daily delta(2)","tsset date, delta(2) daily",[]],
    ["gen x=F1.y","gen x=F.y",[]],
    ["gen x=D1.y","gen x=D.y",[]],
    ["gen q=L.x","gen q=l.x",[]],
    ["gen q=S1.x","gen q=S.x",[]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary join variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["merge m:1 id using x, gen(flag)","merge m:1 id using x, gen(m)",["merge options"]],
    ["merge m:1 id using x, nogen","merge m:1 id using x",["merge options"]],
    ["append using x, keep(id y)","append using x, keep(id z)",["append options"]],
    ["append using x, gen(flag)","append using x, gen(m)",["append options"]],
    ["append using x, force","append using x",["append options"]],
    ["joinby id using x, update","joinby id using x, update replace",["joinby options"]],
    ["joinby id using x, _merge(flag)","joinby id using x, _merge(m)",["joinby options"]],
    ["cross using x","cross using y",["input data"]],
    ["joinby id using x, unmatched(none)","joinby id using x",[]],
    ["merge m:1 id using x, assert(3)","merge m:1 id using x, assert(1 3)",["merge options"]],
    ["merge m:1 id using x, sorted","merge m:1 id using x",["merge options"]],
    ["append using x, nolabel","append using x",["append options"]],
    ["append using x, nonotes","append using x",["append options"]],
    ["joinby id using x, unmatched(m)","joinby id using x, unmatched(master)",[]],
    ["joinby id using x, unmatched(both) _merge(a)","joinby id using x, unmatched(both) _merge(b)",["joinby options"]],
    ["merge m:1 id using x, assert(match)","merge m:1 id using x, assert(master match)",["merge options"]],
    ["joinby id using x, unmatched(n)","joinby id using x",[]],
    ["joinby id using x, _merge(_merge)","joinby id using x",["joinby options"]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary reshape/collapse variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["contract id year","contract id month",["contract"]],
    ["contract id year, freq(n)","contract id year, freq(count)",["contract"]],
    ["contract id year, nomiss","contract id year",["contract"]],
    ["collapse (mean) x, by(id)","collapse x=x, by(id)",[]],
    ["reshape long x, i(id) j(year) s","reshape long x, i(id) j(year) string",[]],
    ["contract id year, freq(n) percent(p)","contract id year, freq(n) percent(q)",["contract"]],
    ["contract id year, zero","contract id year",["contract"]],
    ["reshape long x, i(id) j(year) string","reshape long x, i(id) j(year) s",[]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary model variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["summarize x, detail\nlocal p=r(p50)","summarize x\nlocal p=r(p50)",["summary options"]],
    ["tabstat x, by(id)","tabstat x, by(firm)",["reported results"]],
    ["tabulate x y, row","tabulate x y, col",["reported results"]],
    ["tabulate x y, missing","tabulate x y",["reported results"]],
    ["table (id) (year), statistic(mean y)","table (id) (year), statistic(sum y)",["reported results"]],
    ["summarize x, meanonly\nlocal sd=r(sd)","summarize x\nlocal sd=r(sd)",["summary options"]],
    ["table (id) (year), statistic(mean y) statistic(sd y)","table (id) (year), statistic(sd y) statistic(mean y)",["reported results"]],
    ["table (id) (year), listwise statistic(mean y z)","table (id) (year), statistic(mean y z)",["reported results"]],
    ["summarize x, detail\nlocal skew=r(skewness)","summarize x\nlocal skew=r(skewness)",["summary options"]],
    ["reg y x if id>=1.0","reg y x if id>=1",[]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary macro/flow variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["while `i'<10 {\n replace x=1\n}","while `i'<5 {\n replace x=1\n}",["loop condition"]],
    ["foreach v in x y {\n sum `v'\n}","foreach v in \"x\" \"y\" {\n sum `v'\n}",[]],
    ["while `t'<10 {\n replace x=1\n}","while `t'<=10 {\n replace x=1\n}",["loop condition"]],
    ["if (1) replace x=0","if 1 replace x=0",[]],
    ["if (1) {\n reg y x\n}","if 1 {\n reg y x\n}",[]],
    ["if 1 {\n reg y x\n}\nelse if 0 {\n reg y z\n}","if 1 {\n reg y x\n}\nelse if 1 {\n reg y z\n}",["execution condition"]],
    ["if x==1 replace y=0\nelse if x==2 replace y=1","if x==1 replace y=0\nif x==2 replace y=1",["execution condition"]],
    ["foreach v in `\"x\"' y {\n sum `v'\n}","foreach v in x y {\n sum `v'\n}",[]],
    ["forval i=1/4 {\n sum x\n}","forval i=1(1)4 {\n sum x\n}",[]],
    ["forval i=1/4 {\n sum x\n}","forvalues i=1 2 to 4 {\n sum x\n}",[]],
    ["forval i=-2/2 {\n sum x\n}","forvalues i=-2(1)2 {\n sum x\n}",[]],
    ["local xs `\"x y\"'\nreg y `xs'","local xs x y\nreg y `xs'",[]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("ordinary files/output variants distinguish changed semantics from spelling", () => {
  for (const [before, after, expected] of [
    ["import delimited using a.csv, encoding(\"UTF-8\")","import delimited using a.csv, encoding(\"Windows-1252\")",["input data"]],
    ["import delimited using a.csv, bindquote(strict)","import delimited using a.csv, bindquote(nobind)",["input data"]],
    ["do a.do x","do a.do y",["script arguments"]],
    ["import delimited using a.csv, emptylines(skip)","import delimited using a.csv, emptylines(include)",["input data"]],
    ["import delimited using a.csv, asfloat","import delimited using a.csv, asdouble",["input data"]],
    ["import delimited using a.csv, maxquotedrows(20) bindquote(strict)","import delimited using a.csv, maxquotedrows(50) bindquote(strict)",["input data"]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test('mixed multi-line edits retain the location of the material change only', () => {
  for (const [before, after, expected] of [
    ["gen x=y\nreg y x","gen z=y\nreg y z",[2,2,"model"]],
    ["gen x=y\nreg y x","gen z=y\nreg y x",[1,null,"expression"]],
    ["xtile a=x, nq(4)\nxtile b=y, nq(5)","xtile a=x, nquantiles(4)\nxtile b=y, nq(6)",[2,2,"quantile calculation"]],
    ["duplicates tag id, gen(d)\nduplicates tag firm, gen(f)","duplicates tag id, generate(d)\nduplicates tag firm, gen(g)",[2,2,"variable options"]],
    ["gen x=L2.y\ngen z=F1.y","gen x=L3.y\ngen z=F.y",[1,1,"expression"]],
    ["merge m:1 id using x, keep(3)\nappend using y, gen(a)","merge m:1 id using x.dta, keep(match)\nappend using y, gen(b)",[2,2,"append options"]],
    ["collapse (mean) x, by(id)\ncollapse (sum) z, by(id)","collapse x, by(id)\ncollapse (mean) z, by(id)",[2,2,"collapse statistic"]],
    ["tabstat x y, stat(mean)\ntabstat z, stat(sd)","tabstat x y, statistics(mean)\ntabstat z, stat(mean)",[2,2,"summary statistic"]],
    ["reg y x, r\nreg z x, r","regress y x, vce(robust)\nreg z x, vce(cluster id)",[2,2,"VCE"]],
    ["reg y x [aw=w]\nreg z x [pw=w]","regress y x [aweight=w]\nreg z x [pw=v]",[2,2,"weights"]],
    ["areg y x, a(id)\nareg z x, a(id)","areg y x, absorb(id)\nareg z x, absorb(firm)",[2,2,"fixed effects"]],
    ["foreach v in x y {\n sum `v'\n}\nforval t=1/5 {\n sum x\n}","foreach v in \"x\" \"y\" {\n sum `v'\n}\nforvalues t=1/4 {\n sum x\n}",[4,4,"forvalues range"]],
    ["do a.do x\ndo b.do y","run a.do \"x\"\ndo b.do z",[2,2,"script arguments"]],
    ["#delimit ;\nreg y x; reg z y;\n#delimit cr","regress y x\nreg z x",[2,2,"model"]],
    ["reg y x ///\n z\nreg z x","regress y x z\nreg z y",[3,2,"model"]],
    ["gen a=x // comment\nreplace y=3","gen a=x /* note */\nreplace y=4",[2,2,"expression"]],
    ["egen a=rank(x), field\negen b=rank(y), field","egen a=rank(x), f\negen b=rank(y), track",[2,2,"variable options"]],
    ["tabulate x y, col\ntabulate id year, row","tabulate x y, column\ntabulate id year, cell",[2,2,"reported results"]],
    ["keep id x1-x3\nkeep if age>18","keep id x1 - x3\nkeep if age>=18",[2,2,"sample"]],
    ["keep if age>18\nkeep if city==1","keep if age>18.0\nkeep if city==2",[2,2,"sample"]],
  ]) {
    const actual = findResultChanges(before, after).flatMap(row => row.differences.map(d => [row.oldLine ?? null, row.newLine ?? null, d.category]));
    assert.deepEqual(actual, [expected], before + ' -> ' + after);
  }
});

test("additional data and output commands preserve material differences and silence spelling-only edits", () => {
  for (const [before, after, expected] of [
    ["export excel using a.xlsx, sheet(S) sheetreplace","export excel using a.xlsx, sheet(S) sheetmodify",["output file"]],
    ["expand 2, gen(flag)","expand 2, gen(marker)",["variable options"]],
    ["expand 2, gen(flag)","expand 2, generate(flag)",[]],
    ["fillin id year","fillin firm year",["sample"]],
    ["split s, parse(\",\") gen(v)","split s, parse(\";\") gen(v)",["variable options"]],
    ["split s, parse(\",\") gen(v)","split s, parse(\",\") gen(w)",["variable options"]],
    ["split s, limit(3)","split s, limit(2)",["variable options"]],
    ["split s, destring force","split s, destring",["variable options"]],
    ["split s, parse(a b)","split s, parse(ab)",["variable options"]],
    ["split s, g(v) p(\",\") l(3)","split s, limit(3) parse(\",\") generate(v)",[]],
    ["separate y, by(id)","separate y, by(firm)",["variable options"]],
    ["separate y, by(id) gen(a)","separate y, by(id) gen(b)",["variable options"]],
    ["separate y, by(id) missing","separate y, by(id)",["variable options"]],
    ["separate y, by(id) gen(a) seq","separate y, sequential generate(a) by(id)",[]],
    ["levelsof id, local(ids)","levelsof firm, local(ids)",["level list"]],
    ["levelsof id, local(ids)","levelsof id, local(firms)",["level list"]],
    ["levelsof id, local(ids) missing","levelsof id, local(ids)",["level list"]],
    ["levelsof s, local(vals) clean","levelsof s, local(vals)",["level list"]],
    ["levelsof id, l(ids) miss","levelsof id, missing local(ids)",[]],
    ["egen x=rownonmiss(y s), strok","egen x=rownonmiss(y s)",["variable options"]],
    ["egen x=rownonmiss(y s), s","egen x=rownonmiss(y s), strok",[]],
    ["egen x=seq(), from(2)","egen x=seq(), from(3)",["variable options"]],
    ["egen x=seq(), block(2)","egen x=seq(), block(3)",["variable options"]],
    ["egen x=seq(), to(3)","egen x=seq(), to(4)",["variable options"]],
    ["egen x=seq(), f(1) b(1)","egen x=seq()",[]],
    ["egen x=ends(s), head","egen x=ends(s), tail",["variable options"]],
    ["egen x=ends(s), p(\",\")","egen x=ends(s), p(\";\")",["variable options"]],
    ["egen x=ends(s), h","egen x=ends(s), head",[]],
    ["import excel using a.xlsx, sheet(S)","import excel using a.xlsx, sheet(\"S\")",[]],
    ["import delimited using a.csv, encoding(UTF-8)","import delimited using a.csv, encoding(\"UTF-8\")",[]],
    ["import delimited using a.csv, bindquote(strict) maxquotedrows(20)","import delimited using a.csv, bindquote(strict)",[]],
    ["import delimited using a.csv, bindquote(strict) maxquotedrows(0)","import delimited using a.csv, bindquote(strict) maxquotedrows(unlimited)",[]],
    ["export excel using a.xlsx, sheet(S) sheetreplace","export excel using a.xlsx, sheet(\"S\", replace)",[]],
    ["export excel using a.xlsx, sheet(S) sheetrep","export excel using a.xlsx, sheet(S, replace)",[]],
    ["export excel using a.xlsx, sheet(S) sheetmod","export excel using a.xlsx, sheet(S, modify)",[]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("normalization safeguards preserve material differences and silence spelling-only edits", () => {
  for (const [before, after, expected] of [
    ["use \"file1.0.dta\", clear","use \"file1.dta\", clear",["input data"]],
    ["save \"file1.0.dta\", replace","save \"file1.dta\", replace",["output file"]],
    ["import excel using \"a.xlsx\", sheet(\"1.0\")","import excel using \"a.xlsx\", sheet(\"1\")",["input data"]],
    ["gen q=\"1.0\"","gen q=\"1\"",["expression"]],
    ["gen q=9007199254740992","gen q=9007199254740993",["expression"]],
    ["gen q=0.00000000000000000001","gen q=0.00000000000000000002",["expression"]],
    ["gen q=100000000000000000000","gen q=1e20",[]],
    ["gen q=0.00000000000000000001","gen q=1e-20",[]],
    ["gen q=`v'1.0","gen q=`v'1",["expression"]],
    ["gen q=$v+1.0","gen q=$v+1",["expression"]],
    ["local code \"1.0\"\nreg y x if state==\"`code'\"","local code \"1\"\nreg y x if state==\"`code'\"",["local list"]],
    ["local code 1.0\nreg y x if state==\"`code'\"","local code 1\nreg y x if state==\"`code'\"",["local list"]],
    ["foreach v in 1.0 2 {\n sum x\n}","foreach v in 1 2 {\n sum x\n}",["foreach list"]],
    ["reg y x z","reg y z x",["model"]],
    ["sort id year","sort year id",["sort order"]],
    ["order id year","order year id",["column order"]],
    ["gen q=(x+y)*z","gen q=x+y*z",["expression"]],
    ["gen q=L2.y","gen q=F.y",["expression"]],
    ["reg y L2.x","reg y F.x",["model"]],
    ["keep x*\nsort id year","keep x*\nsort year id",["sort order"]],
    ["keep x y\nreg y x","keep y x\nreg y x",[]],
    ["keep x y z\nreg y x z","keep z x y\nreg y z x",["model"]],
    ["replace q=1.0 if s==\"1.0\"","replace q=1 if s==\"1\"",["sample"]],
    ["forval i=9007199254740992/9007199254740993 {\n sum x\n}","forval i=9007199254740993/9007199254740994 {\n sum x\n}",["forvalues range"]],
    ["gen q=x1","gen q=x01",["expression"]],
    ["reg y x1 x2","reg y x01 x2",["model"]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test("direct consumers and command movement preserve material differences and silence spelling-only edits", () => {
  for (const [before, after, expected] of [
    ["summarize x, detail\nsummarize x\nlocal p=r(p50)","summarize x\nsummarize x, detail\nlocal p=r(p50)",["summary options"]],
    ["summarize x, detail\nsummarize x\nlocal m=r(mean)","summarize x\nsummarize x, detail\nlocal m=r(mean)",[]],
    ["levelsof id, local(ids)\nforeach i of local ids {\n summarize x if id==`i'\n}","levelsof firm, local(ids)\nforeach i of local ids {\n summarize x if id==`i'\n}",["level list"]],
    ["levelsof id, local(ids)\nforeach i of local ids {\n summarize x if id==`i'\n}","foreach i of local ids {\n summarize x if id==`i'\n}\nlevelsof id, local(ids)",["local list"]],
    ["levelsof id, l(ids)\nforeach i of local ids {\n summarize x if id==`i'\n}","levelsof id, local(ids)\nforeach i of local ids {\n summarize x if id==`i'\n}",[]],
    ["levelsof id, local(ids)\nforeach i of local ids {\n summarize x if id==`i'\n}","foreach i of local ids {\n summarize x if id==`i'\n}",["local list"]],
    ["fillin id year\nreg y x","reg y x\nfillin id year",["estimation order"]],
    ["fillin id year\negen n=count(y)","egen n=count(y)\nfillin id year",["sample order"]],
  ]) assert.deepEqual(findResultChanges(before, after).flatMap(row => row.differences.map(d => d.category)), expected, before + ' -> ' + after);
});

test('verified defaults and repeated commands retain the changed line', () => {
  for (const [before, after, expected] of [
    ["split s","split s, gen(s)",[]],
    ["split s","split s, parse(\" \")",[[1,1,"variable options"]]],
    ["separate y, by(id)","separate y, by(id) gen(y)",[]],
    ["egen q=ends(s)","egen q=ends(s), head",[]],
    ["levelsof s, local(vals)","levelsof s, local(vals) separate(\" \")",[]],
    ["tabstat y, save","tabstat y, statistics(mean) save",[]],
    ["table (id) (year)","table (id) (year), statistic(frequency)",[]],
    ["keep if (age>=18)\nkeep if age>=18","keep if age >= 18\nkeep if age>18",[[2,2,"sample"]]],
    ["encode s, gen(q) noext label(l)\ndrop q\nencode s, gen(q) label(l) noextend","encode s, generate(q) label(l) noextend\ndrop q\nencode s, gen(q) label(l)",[[3,3,"variable options"]]],
    ["reg y x if id>=1.0\nreg y x","reg y x if id>=1\nreg y z",[[2,2,"model"]]],
    ["export excel using a.xlsx, sheet(S) sheetmod\nexport excel using a.xlsx, sheet(S) sheetreplace","export excel using a.xlsx, sheet(S, modify)\nexport excel using a.xlsx, sheet(S) sheetmodify",[[2,2,"output file"]]],
  ]) {
    const actual = findResultChanges(before, after).flatMap(row => row.differences.map(d => [row.oldLine ?? null, row.newLine ?? null, d.category]));
    assert.deepEqual(actual, expected, before + ' -> ' + after);
  }
});

// Independent holdout and targeted controls, including actual Stata and workbook comparisons.

test("independent holdout factor retains changed result context" , () => {
  for (const [before, after, expected] of [
    ["reg y i.g##(c.x c.z)","reg y i.g##(x c.z)",[[1,1,["model"]]]],
    ["reg y i.g##c.x","reg y i.g##(c.x)",[]],
    ["reg y i.g##(c.x c.z)","reg y i.g##c.(x z)",[]],
    ["reg y i.g##(c.x c.z)","reg y i.g##(c.x z)",[[1,1,["model"]]]],
    ["reg y c.(x z)","reg y x z",[]],
    ["reg y c.x#c.z","reg y x#c.z",[[1,1,["model"]]]],
    ["reg y c.x i.g##(c.z c.w)","reg y x i.g##c.(z w)",[]],
  ]) {
    const actual = findResultChanges(before, after).map(row => [row.oldLine ?? null, row.newLine ?? null, row.differences.map(d => d.category)]);
    assert.deepEqual(actual, expected, before + ' -> ' + after);
  }
});

test("independent holdout macro adjacency retains changed result context" , () => {
  for (const [before, after, expected] of [
    ["local a firm\nmerge 1:1 x `a'z using raw","local a firm\nmerge 1:1 x `a' z using raw",[[2,2,["merge keys"]]]],
    ["local a firm\nkeep x `a'z","local a firm\nkeep x `a' z",[[2,2,["data projection"]]]],
    ["local a firm\nexport excel x `a'z using out.xlsx, replace","local a firm\nexport excel x `a' z using out.xlsx, replace",[[2,2,["export columns"]]]],
    ["local a firm\nuse x `a'z using raw","local a firm\nuse x `a' z using raw",[[2,2,["data projection"]]]],
    ["global a firm\nkeep x ${a}z","global a firm\nkeep x ${a} z",[[2,2,["data projection"]]]],
    ["local a firm\nkeep x `a'z","local a firm\nkeep   x  `a'z",[]],
    ["local a firm\nkeep x `a'z","local a plant\nkeep x `a'z",[[1,1,["local list"]]]],
    ["local a firm\nlocal rhs `a'z\nreg y `rhs'","local a firm\nlocal rhs `a' z\nreg y `rhs'",[[2,2,["local list"]]]],
    ["local a firm\nlocal rhs `a'z\nreg y `rhs'","local a firm\nlocal rhs    `a'z\nreg y `rhs'",[]],
    ["local spec x, robust\nreg y `spec'","local spec x, cluster(id)\nreg y `spec'",[[1,1,["VCE","local list"]]]],
  ]) {
    const actual = findResultChanges(before, after).map(row => [row.oldLine ?? null, row.newLine ?? null, row.differences.map(d => d.category)]);
    assert.deepEqual(actual, expected, before + ' -> ' + after);
  }
});

test("independent holdout matrix export retains changed result context" , () => {
  for (const [before, after, expected] of [
    ["putexcel set probe.xlsx, replace\nputexcel A1=matrix(V)","putexcel set probe.xlsx, replace\nputexcel A2=matrix(V)",[[2,2,["reported results"]]]],
    ["putexcel set probe.xlsx, replace\nputexcel A1=matrix(V)","putexcel set probe.xlsx, replace\nputexcel A1=matrix(U)",[[2,2,["reported results"]]]],
    ["reg y x\nputexcel set probe.xlsx, replace\nputexcel A1=matrix(r(table))","reg y x\nputexcel set probe.xlsx, replace\nputexcel B1=matrix(r(table))",[[3,3,["reported results"]]]],
    ["putexcel A1=matrix(V)","putexcel A1 = matrix( V )",[]],
    ["putexcel A1=matrix(V)","putexcel A1=matrix(V), names",[[1,1,["reported results"]]]],
    ["putexcel A1=matrix(V), rownames","putexcel A1=matrix(V), colnames",[[1,1,["reported results"]]]],
    ["putexcel set out.xlsx, replace\nputexcel A1=matrix(V)\nputexcel A1=matrix(U)","putexcel set out.xlsx, replace\nputexcel A1=matrix(U)\nputexcel A1=matrix(V)",[[3,2,["output order"]]]],
    ["putexcel set out.xlsx, replace\nputexcel A1=matrix(V)\nputexcel Z1=matrix(U)","putexcel set out.xlsx, replace\nputexcel Z1=matrix(U)\nputexcel A1=matrix(V)",[]],
  ]) {
    const actual = findResultChanges(before, after).map(row => [row.oldLine ?? null, row.newLine ?? null, row.differences.map(d => d.category)]);
    assert.deepEqual(actual, expected, before + ' -> ' + after);
  }
});

test("independent holdout saved columns retains changed result context" , () => {
  for (const [before, after, expected] of [
    ["tsset t\ngen lag=L.x\nsave out, replace","tsset t\ngen lag2=L2.x\nsave out, replace",[[2,2,["data projection"]]]],
    ["tsset t\ngen lag=L.x\nsave out, replace","tsset t\nsave out, replace",[[2,null,["data projection"]]]],
    ["tsset t\ngen lag=L.x","tsset t\ngen lag2=L2.x",[]],
    ["tsset t\ngen lag=L.x\nuse other, clear\nsave out, replace","tsset t\ngen lag2=L2.x\nuse other, clear\nsave out, replace",[]],
    ["tsset t\ngen lag=L.x\nkeep x\nsave out, replace","tsset t\ngen lag2=L2.x\nkeep x\nsave out, replace",[]],
    ["frame other: gen lag=L.x\nsave out, replace","frame other: gen lag2=L2.x\nsave out, replace",[]],
    ["tsset t\nsave out, replace","tsset t\ngen lag=L.x\nsave out, replace",[[null,2,["data projection"]]]],
    ["tsset t\ngen lag=L.x\nexport excel using out.xlsx, replace","tsset t\nexport excel using out.xlsx, replace",[[2,null,["data projection"]]]],
    ["tsset t\ngen lag=L.x\nexport excel lag using out.xlsx, replace","tsset t\nexport excel lag using out.xlsx, replace",[[2,null,["expression"]]]],
    ["tsset t\ngen lag=L.x\nsave out, replace","tsset t\nsave out, replace\ngen lag=L.x",[[2,3,["data projection"]]]],
  ]) {
    const actual = findResultChanges(before, after).map(row => [row.oldLine ?? null, row.newLine ?? null, row.differences.map(d => d.category)]);
    assert.deepEqual(actual, expected, before + ' -> ' + after);
  }
});

test("independent holdout overwrite retains changed result context" , () => {
  for (const [before, after, expected] of [
    ["export excel x if h==1 using out.xlsx, replace\nexport excel x if h==2 using out.xlsx, replace","export excel x if h==2 using out.xlsx, replace\nexport excel x if h==1.0 using out.xlsx, replace",[[2,1,["output order"]]]],
    ["export excel x if h==1 using out.xlsx, replace\nexport excel x if h==2 using out.xlsx, replace","export excel x if h==2 using out.xlsx, replace\nexport excel x if h==1 using out.xlsx, replace",[[2,1,["output order"]]]],
    ["export excel x if h==1 using a.xlsx, replace\nexport excel x if h==2 using b.xlsx, replace","export excel x if h==2 using b.xlsx, replace\nexport excel x if h==1.0 using a.xlsx, replace",[]],
    ["export excel x if h==1 using out.xlsx, sheet(S, replace)\nexport excel x if h==2 using out.xlsx, sheet(T, replace)","export excel x if h==2 using out.xlsx, sheet(T, replace)\nexport excel x if h==1.0 using out.xlsx, sheet(S, replace)",[]],
    ["export excel x if h==1 using out.xlsx, sheet(S, replace)\nexport excel x if h==2 using out.xlsx, sheet(S, replace)","export excel x if h==2 using out.xlsx, sheet(S, replace)\nexport excel x if h==1.0 using out.xlsx, sheet(S, replace)",[[2,1,["output order"]]]],
    ["export excel x if h==1 using out.xlsx, sheet(S) replace\nexport excel x if h==2 using out.xlsx, sheet(T, replace)","export excel x if h==2 using out.xlsx, sheet(T, replace)\nexport excel x if h==1.0 using out.xlsx, sheet(S) replace",[[2,1,["output order"]]]],
    ["export excel x if h==1 using out.xlsx, sheet(S, modify) cell(A1)\nexport excel x if h==2 using out.xlsx, sheet(S, modify) cell(A1)","export excel x if h==2 using out.xlsx, sheet(S, modify) cell(A1)\nexport excel x if h==1.0 using out.xlsx, sheet(S, modify) cell(A1)",[[2,1,["output order"]]]],
    ["export excel x if h==1 using out.xlsx, sheet(S, modify) cell(A1)\nexport excel x if h==2 using out.xlsx, sheet(T, modify) cell(A1)","export excel x if h==2 using out.xlsx, sheet(T, modify) cell(A1)\nexport excel x if h==1.0 using out.xlsx, sheet(S, modify) cell(A1)",[]],
    ["export delimited x if h==1 using out.csv, replace\nexport delimited x if h==2 using out.csv, replace","export delimited x if h==2 using out.csv, replace\nexport delimited x if h==1.0 using out.csv, replace",[[2,1,["output order"]]]],
  ]) {
    const actual = findResultChanges(before, after).map(row => [row.oldLine ?? null, row.newLine ?? null, row.differences.map(d => d.category)]);
    assert.deepEqual(actual, expected, before + ' -> ' + after);
  }
});

test("independent holdout summary mode retains changed result context" , () => {
  for (const [before, after, expected] of [
    ["sum x\nscalar v=r(Var)","sum x, meanonly\nscalar v=r(Var)",[[1,1,["summary options"]]]],
    ["sum x\nscalar v=r(var)","sum x, meanonly\nscalar v=r(var)",[]],
    ["sum x\nscalar v=r(p50)","sum x, meanonly\nscalar v=r(p50)",[]],
    ["sum x, detail\nscalar v=r(p50)","sum x, meanonly\nscalar v=r(p50)",[[1,1,["summary options"]]]],
    ["sum x\nscalar v=r(sd)","sum x, meanonly\nscalar v=r(sd)",[[1,1,["summary options"]]]],
    ["sum x\nscalar v=r(mean)","sum x, meanonly\nscalar v=r(mean)",[]],
  ]) {
    const actual = findResultChanges(before, after).map(row => [row.oldLine ?? null, row.newLine ?? null, row.differences.map(d => d.category)]);
    assert.deepEqual(actual, expected, before + ' -> ' + after);
  }
});

test("independent holdout active fit retains changed result context" , () => {
  for (const [before, after, expected] of [
    ["reg y x\nreg y q\nreg y x","reg y x\nreg y x\nreg y q",[]],
    ["reg y x\nreg y q\nreg y x\nputexcel A1=matrix(r(table))","reg y x\nreg y x\nreg y q\nputexcel A1=matrix(r(table))",[[4,4,["estimation order"]]]],
    ["reg y x\nreg y q\nreg y x\nscalar c=e(r2)","reg y x\nreg y x\nreg y q\nscalar c=e(r2)",[[4,4,["estimation order"]]]],
    ["reg y x\nreg y q\nreg y x\npredict fitted","reg y x\nreg y x\nreg y q\npredict fitted",[[4,4,["estimation order"]]]],
    ["reg y x\nreg y q\nreg y x\netable","reg y x\nreg y x\nreg y q\netable",[[4,4,["estimation order"]]]],
    ["reg y x\nreg y q\nreg y x\nestimates store m","reg y x\nreg y x\nreg y q\nestimates store m",[[2,2,["model"]],[3,3,["model"]]]],
    ["reg y x\nreg y q\nreg y x\nputexcel set out.xlsx, replace\nputexcel A1=matrix(r(table))","reg y x\nreg y x\nreg y q\nputexcel set out.xlsx, replace\nputexcel A1=matrix(r(table))",[[5,5,["estimation order"]]]],
  ]) {
    const actual = findResultChanges(before, after).map(row => [row.oldLine ?? null, row.newLine ?? null, row.differences.map(d => d.category)]);
    assert.deepEqual(actual, expected, before + ' -> ' + after);
  }
});
