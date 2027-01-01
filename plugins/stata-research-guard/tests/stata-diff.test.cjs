"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const script = path.join(__dirname, "..", "hooks", "stata-diff.cjs");

function fixture(t, args = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stata-diff-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const transcript = path.join(dir, "turn.jsonl");
  const run = (event) => JSON.parse(execFileSync(process.execPath, [script, ...args], {
    input: JSON.stringify({ session_id: "session", turn_id: "turn", cwd: dir,
      transcript_path: transcript, ...event }),
    env: { ...process.env, PLUGIN_DATA: dir },
  }));
  const writeTranscript = (records) => fs.writeFileSync(transcript, records.map((payload) =>
    JSON.stringify({ type: "event_msg", payload })).join("\n") + "\n");
  return { dir, run, writeTranscript };
}

function fileChange(file, status = "completed") {
  return { type: "item_completed", item: { type: "FileChange", status,
    changes: { [file]: { type: "update" } } } };
}

test("split scripts link only visible edits and leave repeated commands ambiguous", t => {
  const { dir, run } = fixture(t);
  const source = path.join(dir, "original.do");
  const filter = "keep if valid", group = "collapse (mean) y, by(year)";
  fs.writeFileSync(source, [filter, group, "reg y x", "drop if lost"].join("\n"));
  fs.writeFileSync(path.join(dir, "other.do"), "drop if lost");
  const call = { tool_name: "exec_command", tool_input: { cmd: "edit original.do summary.do fit.do" } };
  run({ ...call, hook_event_name: "PreToolUse" });
  fs.unlinkSync(source);
  fs.writeFileSync(path.join(dir, "summary.do"), filter + "\n" + group);
  fs.writeFileSync(path.join(dir, "fit.do"), filter + "\nquietly reg y x");
  const note = run({ ...call, hook_event_name: "PostToolUse" }).hookSpecificOutput.additionalContext;
  assert.match(note, /2 commands matched in 2 destination files\. Check inputs and execution order\./);
  assert.doesNotMatch(note, /2→2|3→2|Matching commands:/);
  assert.match(note, /multiple matches: .*summary.do:1.*fit.do:1/);
  assert.match(note, /drop if lost → unmatched/);
  assert.doesNotMatch(note, /other.do|k_drop|test setup/);
  assert.equal(run({ hook_event_name: "Stop" }).systemMessage, note);
});

test("an extra model is reviewed as new work without a rollback or a prescribed reply", t => {
  const { dir, run } = fixture(t);
  const first = "regress wage union, vce(robust)";
  const next = "regress wage union tenure if eligible [aw=weight], vce(cluster county)";
  const script = [first, next, "regress hours union age if married, vce(cluster county)"];
  fs.writeFileSync(path.join(dir, "model.do"), script.join("\n"));
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_input: { patch: ["*** Update File: model.do", "@@", " " + first, "+" + next, "+" + script[2]].join("\n") },
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  const note = post.hookSpecificOutput.additionalContext;
  assert.match(note, /added/i);
  assert.match(note, /if eligible/);
  assert.match(note, /if married/);
  assert.equal(note.match(/vce \( cluster county \)/g)?.length, 1);
  assert.doesNotMatch(note, /prior behavior|final reply|Points to confirm|restore|\(none\) →/i);
  const stop = run({ hook_event_name: "Stop" });
  assert.equal(stop.decision, undefined);
  assert.doesNotMatch(stop.systemMessage ?? "", /prior behavior|final reply|Points to confirm|restore/i);
});

test("an existing model gains a restriction even when another fit adds the same one", t => {
  const { dir, run } = fixture(t);
  const first = "regress wage union";
  const revised = first + " if eligible";
  const extra = "regress hours union if eligible";
  fs.writeFileSync(path.join(dir, "model.do"), [revised, extra].join("\n"));
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_input: { patch: ["*** Update File: model.do", "@@", "-" + first, "+" + revised, "+" + extra].join("\n") },
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  const note = post.hookSpecificOutput.additionalContext;
  assert.match(note, /before 1, after 1\) sample \(none\) → if eligible/);
  assert.match(note, /added line 2\) model regress hours union \| sample if eligible/);
  assert.match(run({ hook_event_name: "Stop" }).systemMessage, /before 1, after 1\) sample \(none\) → if eligible/);
});

test("new scripts leave style checks to the manual command", t => {
  const { dir, run } = fixture(t);
  const script = [
    "foreach s in all full {", "    local sample", "    if \"`s'\" == \"full\" local sample if enrolled",
    "    regress y x `sample'", "    regress z x `sample'", "}",
    "tempfile panel", "save `panel'", "local a y z", "local b p q", "local mode replace",
    "foreach y in `a' `b' {", "    quietly regress `y' x", "    estimates save models.ster, `mode'",
    "    local mode append", "}",
    ...["a", "b", "c"].map(id => 'post rows ("' + id + '") (_b[x]) (_se[x]) (e(N))'),
  ].join("\n");
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, script);
  assert.deepEqual(run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_input: "*** Begin Patch\n*** Add File: model.do\n+" + script.replaceAll("\n", "\n+") + "\n*** End Patch",
    tool_response: "Success. Updated the following files:\nA model.do\n" }), {});
  assert.deepEqual(run({ hook_event_name: "Stop" }), {});
  assert.equal(fs.readFileSync(file, "utf8"), script);
});

test("the manual check works without an edit hook and ignores speculative repetition", t => {
  const { dir } = fixture(t);
  const scriptName = "hooks/stata-repeats.cjs";
  const option = "--checks-only";
  const file = path.join(dir, "analysis.do");
  const source = [
    'display "merge m:m id using sample"', '* quietly reg y x',
    "tempfile panel", "save `panel', replace", "merge m:m id using other",
    "duplicates drop id, force", "global vars wage age if employed == 1",
    "local scores math reading", "foreach y of local scores {", "    quietly reg `y' age", "}",
    "local x = sqrt(4)", "local x = sqrt(4)", "frame post results (1)"
  ].join("\n");
  fs.writeFileSync(file, source);
  const output = execFileSync(process.execPath, [path.join(__dirname, "..", scriptName), option, file], { encoding: "utf8" });
  for (const label of ["Quote temporary paths", "merge m:m", "forced deduplication", "condition in global", "outcome list", "quiet prefix"]) {
    assert.ok(output.includes(label), output);
  }
  assert.doesNotMatch(output, /repeated expression|advisory|coefficient rows|lines [12]:/);
  assert.equal(fs.readFileSync(file, "utf8"), source);
});

test("fixed checks skip quoted examples, inherited logging and legitimate repetition", () => {
  const { sourceChecks } = require("../hooks/stata-repeats.cjs");
  const clean = [
    "tempfile panel", 'save "`panel\'", replace', "local panel id", "use `panel' using records.dta",
    'display "quietly merge m:m"', "* merge m:m id using other", "/* quietly reg wage age */",
    "merge 1:m id using other", "regress y x if a", "regress y x if b",
    "frame post results (1)", "frame post results (2)"
  ];
  assert.deepEqual(sourceChecks(clean.join("\n")).findings, []);
});

test("native and shell patches report a changed sample without requiring a reply", (t) => {
  const { dir, run } = fixture(t);
  const filter = "keep if _merge == 3 | _merge == 1";
  fs.writeFileSync(path.join(dir, "model.do"), "tabulate _merge\n" + filter + "\n");
  const output = "Success. Updated the following files:\r\nM model.do\r\nM notes.md\r\n";
  for (const tool of ["apply_patch", "Bash"]) {
    const result = run({ hook_event_name: "PostToolUse", tool_name: tool,
      tool_input: { command: "apply_patch *** Begin Patch\n*** Update File: model.do\n@@\n-keep if _merge == 3\n+" + filter + "\n*** End Patch" }, tool_response: tool === "Bash"
        ? [{ type: "text", text: `Output:\n${output}` }] : output });
    assert.ok(result.hookSpecificOutput.additionalContext.includes(filter));
    const stop = run({ hook_event_name: "Stop" });
    assert.equal(stop.decision, undefined);
    assert.ok(stop.systemMessage.includes("sample keep if _merge == 3 → " + filter));
  }
});

test("Stop recovers completed Code Mode changes when no tool callback ran", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  const update = fileChange(path.join(dir, "model.do"));
  fs.writeFileSync(path.join(dir, "model.do"), "keep if group == 3\n");
  Object.values(update.item.changes)[0].unified_diff = "@@ -1 +1 @@\n-keep if group == 1\n+keep if group == 3";
  writeTranscript([
    { type: "task_started", turn_id: "previous" }, fileChange("previous.do"),
    { type: "task_started", turn_id: "turn" }, fileChange("failed.do", "failed"),
    fileChange("notes.md"), update, { type: "message", text: "한".repeat(30000) },
  ]);
  for (const reply of ["계산 결과입니다.", undefined]) {
    const stop = run({ hook_event_name: "Stop", last_assistant_message: reply });
    assert.match(stop.systemMessage, /model\.do \(before 1, after 1\) sample keep if group == 1 → keep if group == 3/);
    assert.equal(stop.decision, undefined);
    assert.equal(stop.reason, undefined);
  }
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do.", stop_hook_active: true }), {});
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "No edits.", turn_id: "unknown" }), {});
});

test("Stop keeps a later full edit when the earlier patch matches only as a fragment", t => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "regress y x if reviewed\nregress z x, robust\n");
  const first = fileChange(file), next = fileChange(file);
  first.item.changes[file].unified_diff = "@@ -1 +1 @@\n-regress y x if eligible\n+regress y x if eligible & enrolled";
  next.item.changes[file].unified_diff = "@@ -2 +2 @@\n-regress z x\n+regress z x, robust";
  writeTranscript([{ type: "task_started", turn_id: "turn" }, first, next]);
  const { systemMessage } = run({ hook_event_name: "Stop" });
  assert.match(systemMessage, /sample if eligible → if eligible & enrolled/);
  assert.match(systemMessage, /VCE \(none\) → vce \( robust \)/);
});

test("Code Mode reports a new risk once per edit, regardless of reply format", t => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "keep if valid == 1\nquietly count\nquietly count\n");
  const update = fileChange(file);
  update.item.changes[file].unified_diff = "@@ -1 +1,3 @@\n-keep if valid == 0\n+keep if valid == 1\n+quietly count\n+quietly count";
  writeTranscript([{ type: "task_started", turn_id: "turn" }, update]);
  const edit = { hook_event_name: "PostToolUse", tool_name: "exec", tool_input: { code: "await tools.apply_patch(patch)" } };
  const notice = run(edit).hookSpecificOutput.additionalContext;
  assert.match(notice, /sample keep if valid/);
  assert.doesNotMatch(notice, /repeated commands/);
  assert.deepEqual(run(edit), {});

  // Two concurrent Post callbacks can append the same completed edit twice.
  const turns = path.join(dir, "stata-diff-turns");
  const log = path.join(turns, fs.readdirSync(turns)[0]);
  fs.appendFileSync(log, fs.readFileSync(log));
  const undo = fileChange(file);
  undo.item.changes[file].unified_diff = "@@ -1,3 +1 @@\n-keep if valid == 1\n-quietly count\n-quietly count\n+keep if valid == 0";
  writeTranscript([{ type: "task_started", turn_id: "turn" }, update, undo, update]);
  const batch = run(edit).hookSpecificOutput.additionalContext;
  assert.match(batch, /keep if valid == 1 → keep if valid == 0/);
  assert.match(batch, /keep if valid == 0 → keep if valid == 1/);
  assert.deepEqual(run(edit), {});
  const result = run({ hook_event_name: "Stop", last_assistant_message: "diff omitted: requested summary" });
  assert.equal(result.decision, undefined);
  assert.equal(result.systemMessage.match(/sample keep if valid/g).length, 1);
});

test("A document patch cannot replay a Code Mode change after a shell undo", t => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  const start = { type: "task_started", turn_id: "turn" };
  const update = fileChange(file);
  update.item.changes[file].unified_diff = "@@ -1 +1 @@\n-keep if valid == 0\n+keep if valid == 1";
  const edit = { hook_event_name: "PostToolUse", tool_name: "exec", tool_input: { code: "await tools.apply_patch(patch)" } };
  fs.writeFileSync(file, "keep if valid == 1\n");
  writeTranscript([start, update]);
  assert.match(run(edit).hookSpecificOutput.additionalContext, /sample keep if valid/);

  fs.writeFileSync(file, "keep if valid == 0\n"); // A shell write has no FileChange record.
  writeTranscript([start, update, fileChange("README.md")]);
  assert.deepEqual(run(edit), {});
  assert.deepEqual(run({ hook_event_name: "Stop" }), {});
});

test("a mixed patch and its transcript report only maintained scripts", t => {
  const { dir, run, writeTranscript } = fixture(t);
  fs.mkdirSync(path.join(dir, "case"));
  fs.writeFileSync(path.join(dir, "case", "task.json"), "{}");
  const files = ["case/input/baseline.do", "tests/fixtures/invalid.do", "work/TMP/scratch.do",
    "input/main.do", "work/analysis.do"];
  const diff = "-keep if n > 0\n+keep if n > 1";
  const updates = files.map(name => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "keep if n > 1\n");
    const update = fileChange(file);
    update.item.changes[file].unified_diff = "@@ -1 +1 @@\n" + diff;
    return update;
  });
  const patch = files.map(name => "*** Update File: " + name + "\n@@\n" + diff).join("\n");
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_input: "*** Begin Patch\n" + patch + "\n*** End Patch",
    tool_response: "Success. Updated the following files:\n" + files.map(name => "M " + name).join("\n") });
  const stop = () => run({ hook_event_name: "Stop" }).systemMessage;
  const fromPatch = stop();
  writeTranscript([{ type: "task_started", turn_id: "turn" }, ...updates]);
  for (const note of [post.hookSpecificOutput.additionalContext, fromPatch, stop()]) {
    assert.match(note, /main\.do .*sample/);
    assert.match(note, /analysis\.do .*sample/);
    assert.doesNotMatch(note, /baseline\.do|invalid\.do|scratch\.do/);
  }
});

test("a patch to a file created by the shell this turn still has no original", (t) => {
  const { dir, run } = fixture(t);
  const file = path.join(dir, "model.do");
  run({ hook_event_name: "PreToolUse", tool_name: "exec_command", tool_input: { cmd: "python create.py model.do" } });
  fs.writeFileSync(file, "keep if eligible\n");
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_input: { patch: "*** Update File: model.do\n@@\n-keep if valid\n+keep if eligible" },
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  assert.match(post.hookSpecificOutput.additionalContext, /sample keep if valid → keep if eligible/);
  run({ hook_event_name: "PreToolUse", tool_name: "exec_command", tool_input: { cmd: "node inspect.cjs model.do" } });
  assert.deepEqual(run({ hook_event_name: "Stop" }), {});
});

test("manual diagnostics expose both missing storage and advisory list overlap", t => {
  const { dir } = fixture(t);
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "regress y x\nestimates store tested\ncoefplot tested\nglobal a u v\nglobal b u v w\n");
  const output = execFileSync(process.execPath, [path.join(__dirname, "../hooks/stata-repeats.cjs"), file], { encoding: "utf8" });
  assert.match(output, /model\.do lines 1: estimate storage advisory.*\.ster coverage/);
  assert.match(output, /macro value contained in another \(advisory\)/);
});

test("a shell command in a transcript alone cannot establish a result change", (t) => {
  const { dir, run } = fixture(t);
  const old = path.join(dir, "old.do");
  fs.writeFileSync(old, "* untouched\n");
  const past = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(old, past, past);
  const records = [
    { type: "event_msg", payload: { type: "task_started", turn_id: "previous", started_at: 1 } },
    { type: "event_msg", payload: { type: "task_started", turn_id: "turn", started_at: Math.floor(Date.now() / 1000) } },
    { type: "response_item", payload: { type: "custom_tool_call", name: "exec",
      input: 'await tools.exec_command({cmd:"Set-Content model.do -Value x"})' } },
  ];
  fs.writeFileSync(path.join(dir, "turn.jsonl"), records.map((record) => JSON.stringify(record)).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "model.do"), "* new\n");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." }), {});
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Done.", turn_id: "previous" }), {});
});

test("a read and a targeted edit never claim another session's recent writes", t => {
  const { dir, run } = fixture(t);
  const file = path.join(dir, "paper models.do");
  fs.writeFileSync(file, "regress y x\n");
  const read = 'Get-Content "paper models.do"';
  const write = 'python tidy.py "paper models.do"';
  const transcript = commands => fs.writeFileSync(path.join(dir, "turn.jsonl"), [
    { type: "event_msg", payload: { type: "task_started", turn_id: "turn", started_at: Date.now() / 1000 } },
    ...commands.map(cmd => ({ type: "response_item", payload: { type: "function_call",
      name: "exec_command", arguments: JSON.stringify({ cmd }) } })),
  ].map(record => JSON.stringify(record)).join("\n"));
  transcript([read]);
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Read only." }), {});
  transcript([read, write]);
  const tool = { tool_name: "exec_command", tool_input: { cmd: write } };
  fs.writeFileSync(path.join(dir, "neighbor.do"), "* unrelated\n");
  run({ ...tool, hook_event_name: "PreToolUse" });
  fs.writeFileSync(file, "regress y x if treated\n");
  fs.appendFileSync(path.join(dir, "neighbor.do"), "regress z x\n");
  run({ ...tool, hook_event_name: "PostToolUse" });
  const result = run({ hook_event_name: "Stop", last_assistant_message: "Changed." });
  assert.match(result.systemMessage, /paper models\.do/);
  assert.doesNotMatch(result.systemMessage, /neighbor\.do/);
});

test("a documentation patch does not track scripts mentioned in its text", t => {
  const { dir, run } = fixture(t);
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "regress y x\n");
  const patch = "*** Begin Patch\n*** Add File: notes.md\n+Run model.do\n*** End Patch";
  run({ hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { patch } });
  fs.writeFileSync(file, "regress y x if other\n");
  assert.deepEqual(run({ hook_event_name: "Stop" }), {});
});

test("searches and pipeline sources do not own another writer's edits", t => {
  const { dir, run } = fixture(t);
  for (const cmd of ["Get-Content model.do | Select-Object -First 5", "Get-Content model.do | Select-String 'if (x)'",
    "Get-Content model.do | Where-Object { $_ -match 'regress' }",
    "Get-Content model.do | Set-Content out.do", "cat model.do > out.do"]) {
    const tool = { tool_name: "exec_command", tool_input: { cmd } };
    for (const f of ["model.do", "out.do"]) fs.writeFileSync(path.join(dir, f), "regress y x\n");
    run({ ...tool, hook_event_name: "PreToolUse" });
    fs.writeFileSync(path.join(dir, "model.do"), "regress y x if unrelated\n");
    const writes = cmd.includes("out.do");
    if (writes) fs.writeFileSync(path.join(dir, "out.do"), "regress y x if intended\n");
    const post = run({ ...tool, hook_event_name: "PostToolUse" });
    const stop = run({ hook_event_name: "Stop" });
    for (const note of [post.hookSpecificOutput?.additionalContext, stop.systemMessage]) {
      if (writes) assert.match(note, /out\.do .*intended/);
      assert.doesNotMatch(note ?? "", /unrelated/);
    }
  }
});

test("a directory change targets only the new folder, even with a same-name file", t => {
  const { dir, run } = fixture(t);
  fs.mkdirSync(path.join(dir, "src"));
  const files = ["model.do", "src/model.do", "src/read.do"].map(name => path.join(dir, name));
  for (const file of files) fs.writeFileSync(file, "regress y x\n");
  const tool = { tool_name: "exec_command", tool_input: {
    cmd: "Set-Location src; Get-Content read.do; python fix.py model.do" } };
  run({ ...tool, hook_event_name: "PreToolUse" });
  files.forEach((file, i) => fs.writeFileSync(file, "regress y x if group" + i + "\n"));
  const post = run({ ...tool, hook_event_name: "PostToolUse" });
  const stop = run({ hook_event_name: "Stop" });
  for (const message of [post.hookSpecificOutput.additionalContext, stop.systemMessage]) {
    assert.match(message, /group1/);
    assert.doesNotMatch(message, /group[02]/);
  }
});

test("a literal shell workdir selects the edited namesake and the hook's tool_cwd takes priority", t => {
  const { dir, run } = fixture(t);
  const sub = "analysis scripts", folder = path.join(dir, sub), cmd = "node revise.cjs model.do";
  fs.mkdirSync(folder);
  const intended = path.join(folder, "model.do"), neighbor = path.join(dir, "model.do");
  for (const tool of [
    { tool_name: "exec_command", tool_input: { cmd, workdir: sub } },
    { tool_name: "exec_command", tool_input: { cmd, workdir: dir }, tool_cwd: folder },
    { tool_name: "exec", tool_input: "await tools.exec_command(" + JSON.stringify({ cmd, workdir: folder }) + ")" },
    { tool_name: "exec", tool_input: { code: 'await tools.exec_command({workdir:"analysis scripts",cmd:"' + cmd + '"})' } },
  ]) {
    fs.writeFileSync(neighbor, "reg y x if root==1\n");
    fs.writeFileSync(intended, "reg y x if group==1\n");
    run({ ...tool, hook_event_name: "PreToolUse" });
    fs.writeFileSync(intended, "reg y x if group==0\n");
    const post = run({ ...tool, hook_event_name: "PostToolUse" });
    fs.writeFileSync(neighbor, "reg y x if root==9\n");
    const stop = run({ hook_event_name: "Stop" });
    for (const note of [post.hookSpecificOutput?.additionalContext, stop.systemMessage]) {
      assert.match(note, /analysis scripts[\\/]model\.do .*if group == 1 → if group == 0/);
      assert.doesNotMatch(note, /root/);
    }
  }
});

test("only alignment advice appears for new writing issues", t => {
  const { dir, run } = fixture(t);
  const files = ["unsafe.do", "work/soil study.do", "cases/a/input/baseline.do", ".draft-check-17/probe.do"];
  const source = [
    "local farm_y area-bags cost", "local town_y rent hours",
    "foreach sample in farm town {", "    unab vars : ``sample'_y'",
    "    foreach y of local vars {", "        qui summarize `y' if assigned == 0",
    "        foreach spec in first second {", "            quietly regress `y' assigned ///",
    "                rain ///", "                , vce(cluster district)", "        }", "    }", "}",
  ].join("\n");
  files.forEach((name, i) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (i === 2) fs.writeFileSync(path.join(dir, "cases", "a", "task.json"), "{}");
    fs.writeFileSync(file, i ? source : "merge m:m farm using x\nwhich mycmd\nuse x if ok using y\n");
  });
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_response: "Success. Updated the following files:\n" + files.map(f => "A " + f).join("\n") });
  const msg = post.hookSpecificOutput.additionalContext;
  assert.doesNotMatch(msg, /merge m:m|content-named global|of varlist|quietly/);
  assert.match(msg, /stata-align\.cjs" ".*soil study.do" --lines 1-13/);
  assert.doesNotMatch(msg, /baseline\.do|probe\.do|rewrite|final reply/);
  assert.equal(fs.readFileSync(path.join(dir, files[1]), "utf8"), source);
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Done." }), {});
});

test("distant edits retain alignment feedback without style advice", t => {
  const { dir, run } = fixture(t);
  const file = path.join(dir, "model.do");
  const middle = Array.from({ length: 2400 }, (_, i) => "* original row " + i);
  middle.splice(10, 0, "quietly regress old x", "regress old x ///", "    a ///", "    b");
  const first = ["* first", "quietly regress hours age"];
  const last = ["* last", "regress wage age ///", "    hours ///", "    grade"];
  const source = [...first, ...middle, ...last].join("\r\n");
  fs.writeFileSync(file, source);
  const patch = ["*** Begin Patch", "*** Update File: model.do", "@@", "-* old",
    ...first.map(s => "+" + s), "@@", "-* end", ...last.map(s => "+" + s), "*** End Patch"];
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: patch.join("\n"),
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  const note = post.hookSpecificOutput?.additionalContext ?? "";
  assert.doesNotMatch(note, /Lines 2: Keep new analysis visible/);
  assert.match(note, /Align \/\/\/ at lines 2409\./);
  assert.doesNotMatch(note, /(?:[Ll]ines |, ?)(?:13|14|15)\b/);
  assert.equal(fs.readFileSync(file, "utf8"), source);
});

test("long runs of repeated text trigger no writing advice", t => {
  const { dir, run } = fixture(t);
  const file = path.join(dir, "model.do");
  const middle = Array.from({ length: 2200 }, () => "* section");
  middle.splice(80, 0, "quietly regress old x");
  middle.splice(800, 0, "quietly regress old x");
  const source = ["quietly regress wage age", ...middle, "quietly regress hours age", "* end"].join("\n");
  fs.writeFileSync(file, source);
  const patch = ["*** Begin Patch", "*** Update File: model.do", "@@", "-* first",
    "+quietly regress wage age", "@@", "-* last", "+quietly regress hours age", "+* end", "*** End Patch"];
  const post = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: patch.join("\n"),
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  assert.deepEqual(post.hookSpecificOutput.additionalContext.split("\n"), [
    "Stata source changes to check",
    "- model.do (added line 1) model regress wage age",
    "- model.do (added line 2204) model regress hours age",
  ]);
  assert.equal(fs.readFileSync(file, "utf8"), source);
});

test("the edit callback names only changed lines eligible for alignment", (t) => {
  const { dir, run } = fixture(t);
  const file = path.join(dir, "model.do");
  const content = "reg y x ///\n    z ///\n    , vce(robust)\n";
  fs.writeFileSync(file, content);
  const patch = (action, status, body) => run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_input: `*** Begin Patch\n*** ${action} File: model.do\n${body}\n*** End Patch`,
    tool_response: `Success. Updated the following files:\n${status} model.do\n` });
  const added = patch("Add", "A", content.trimEnd().split("\n").map(line => `+${line}`).join("\n"));
  assert.match(added.hookSpecificOutput.additionalContext, /Align \/\/\/ at lines 2\. Run node .*stata-align\.cjs" ".*model\.do" --lines 1-3/);
  assert.deepEqual(run({ hook_event_name: "Stop" }), {});

  const diff = "-    w ///\n+    z ///";
  const updated = patch("Update", "M", `@@\n reg y x ///\n${diff}\n     , vce(robust)`);
  assert.match(updated.hookSpecificOutput.additionalContext, /Align \/\/\/ at lines 2\. Run node .*stata-align\.cjs" ".*model\.do" --lines 2\b/);
  assert.equal(run({ hook_event_name: "Stop", last_assistant_message: "Updated." }).decision, undefined);
  assert.equal(fs.readFileSync(file, "utf8"), content);
});

function claudeFixture(t, { dataDir = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stata-diff-claude-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const transcript = path.join(dir, "session.jsonl");
  const env = { ...process.env, CLAUDE_PLUGIN_DATA: path.join(dir, "data") };
  delete env.PLUGIN_DATA;
  if (!dataDir) {
    delete env.CLAUDE_PLUGIN_DATA;
    env.TMPDIR = env.TEMP = env.TMP = dir;
  }
  const run = (event) => JSON.parse(execFileSync(process.execPath, [script], {
    input: JSON.stringify({ session_id: "session", cwd: dir, transcript_path: transcript, ...event }),
    env,
  }));
  return { dir, run, transcript };
}

test("Claude Code never demands a second reply to an ordinary edit", (t) => {
  const { dir, run } = claudeFixture(t);
  const edit = (file, tool = "Edit") => run({ hook_event_name: "PostToolUse", tool_name: tool,
    tool_input: { file_path: path.join(dir, file) } });
  assert.deepEqual(edit("notes.md"), {});
  assert.deepEqual(edit(path.join("tmp", "scratch.do")), {});
  assert.deepEqual(edit("model.do"), {});
  assert.deepEqual(edit("model.do", "Write"), {});
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." }), {});

  edit("model.do");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "x", stop_hook_active: true }), {});
});

test("Claude isolates prompts even if the previous Stop was lost", t => {
  const { dir, run } = claudeFixture(t);
  const file = path.join(dir, "model.do");
  const edit = (prompt_id, old_string, new_string) => {
    fs.writeFileSync(file, new_string);
    run({ prompt_id, hook_event_name: "PostToolUse", tool_name: "Edit",
      tool_input: { file_path: file, old_string, new_string }, tool_response: { originalFile: old_string } });
  };
  const stop = prompt_id => run({ prompt_id, hook_event_name: "Stop" });
  const a = "regress y x if eligible\n", b = "regress y x if eligible & enrolled\n";
  edit("first", a, b);
  assert.deepEqual(stop("no-edits"), {});
  edit("next", b, a);
  assert.match(stop("next").systemMessage, /if eligible & enrolled → if eligible/);
});

test("Claude clears the failed prompt and pending shell calls without consuming another prompt", t => {
  const { dir, run } = claudeFixture(t);
  const file = path.join(dir, "model.do");
  const state = path.join(dir, "data", "stata-diff-turns");
  const hooks = require("../.claude-plugin/plugin.json").hooks;
  for (const hook_event_name of ["StopFailure", "Interrupt"]) {
    assert.ok(hooks[hook_event_name].some(g => g.hooks.some(h => h.command.includes("stata-diff.cjs"))));
    const prompt_id = "aborted";
    const old_string = "regress y x", new_string = old_string + " if active";
    fs.writeFileSync(file, new_string);
    run({ prompt_id, hook_event_name: "PostToolUse", tool_name: "Edit",
      tool_input: { file_path: file, old_string, new_string } });
    run({ prompt_id, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "python edit.py model.do" } });
    assert.equal(fs.readdirSync(state).length, 2);
    run({ prompt_id: "pending", hook_event_name: "PostToolUse", tool_name: "Edit",
      tool_input: { file_path: file, old_string, new_string } });
    assert.deepEqual(run({ prompt_id, hook_event_name }), {});
    assert.equal(fs.readdirSync(state).length, 1);
    assert.match(run({ hook_event_name: "Stop", prompt_id: "pending" }).systemMessage, /if active/);
    assert.deepEqual(fs.readdirSync(state), []);
    assert.deepEqual(run({ hook_event_name: "Stop", prompt_id: "next" }), {});
  }
});

test("Claude Code compares a named do-file without claiming an unrelated file", (t) => {
  const { dir, run } = claudeFixture(t);
  const old = path.join(dir, "old.do");
  fs.writeFileSync(old, "* untouched\n");
  const past = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(old, past, past);
  const shell = (hook, command) => run({ hook_event_name: hook, tool_name: "PowerShell", tool_input: { command } });

  assert.deepEqual(shell("PreToolUse", "Get-ChildItem"), {});
  assert.deepEqual(shell("PostToolUse", "Get-ChildItem"), {});
  // Commands that do not name a .do file skip the folder scan.
  assert.deepEqual(shell("PreToolUse", "python fix.py"), {});
  fs.writeFileSync(path.join(dir, "unnamed.do"), "* new\n");
  assert.deepEqual(shell("PostToolUse", "python fix.py"), {});
  fs.rmSync(path.join(dir, "unnamed.do"));

  assert.deepEqual(shell("PreToolUse", "Set-Content model.do"), {});
  fs.writeFileSync(path.join(dir, "model.do"), "regress y x ///\n    z      ///\n    w\nquietly summarize y\nmerge m:m id using other\n");
  const message = shell("PostToolUse", "Set-Content model.do").hookSpecificOutput.additionalContext;
  assert.match(message, /Align .* at lines/);
  assert.doesNotMatch(message, /old\.do|quiet prefix|merge m:m/);
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." }), {});
});

test("Claude Code needs no reply text or tool-message transcript to flag a risk", t => {
  const { dir, run, transcript } = claudeFixture(t);
  fs.writeFileSync(transcript, JSON.stringify({ type: "user", message: { content: "Done." } }));
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "keep if eligible == 1\n");
  run({ hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: file, old_string: "eligible == 0", new_string: "eligible == 1" } });
  const stop = run({ hook_event_name: "Stop" });
  assert.match(stop.systemMessage, /eligible == 0 → keep if eligible == 1/);
  assert.equal(stop.decision, undefined);
  assert.deepEqual(run({ hook_event_name: "Stop" }), {});
});

function externalDoDir(t) {
  // Outside the system temp folder, whose name marks scratch work to the hook.
  const root = process.env.STATA_GUARD_TEST_FIXTURE_ROOT || os.homedir();
  const other = fs.mkdtempSync(path.join(root, "stata-diff-other-"));
  t.after(() => fs.rmSync(other, { recursive: true, force: true }));
  return other;
}

test("Claude Code shell commands that edit .do files through a wildcard in another folder are detected", (t) => {
  const { run } = claudeFixture(t);
  const other = externalDoDir(t);
  const command = `Get-ChildItem "${other}" -Filter "1_*.do" | Add-Content -Value "merge m:m id using extra"`;
  fs.writeFileSync(path.join(other, "1_cleaning.do"), "* note\n");
  run({ hook_event_name: "PreToolUse", tool_name: "PowerShell", tool_input: { command } });
  fs.appendFileSync(path.join(other, "1_cleaning.do"), "regress y x ///\n    z      ///\n    w\n");
  const posted = run({ hook_event_name: "PostToolUse", tool_name: "PowerShell", tool_input: { command } });
  assert.match(posted.hookSpecificOutput.additionalContext, /Align .* at lines/);
  assert.equal(run({ hook_event_name: "Stop", last_assistant_message: "Done." }).decision, undefined);
});

test("a Git Bash cd into another folder finds a script's sample change", { skip: process.platform !== "win32" }, (t) => {
  const { run } = claudeFixture(t);
  const other = externalDoDir(t);
  const file = path.join(other, "calibrate.do");
  fs.writeFileSync(file, "regress y x\n* b\n");
  run({ hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: file, old_string: "* a", new_string: "* b" } });
  const bash = `/${other[0].toLowerCase()}${other.slice(2).replace(/\\/g, "/")}`;
  const command = `cd ${bash} && python - <<'EOF'\np='calibrate.do'\nEOF`;
  run({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });
  fs.writeFileSync(file, "regress y x if active\n* b\n");
  const post = run({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command } });
  assert.match(post.hookSpecificOutput.additionalContext, /calibrate\.do .*sample/);
  assert.match(run({ hook_event_name: "Stop" }).systemMessage, /calibrate\.do .*sample/);
});

test("Codex measures a shell edit against the text saved before the turn's first shell command", (t) => {
  const { dir, run } = fixture(t);
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "regress y x\n* a\n");
  const command = 'await tools.exec_command({cmd:"python fix.py model.do"})';
  fs.writeFileSync(path.join(dir, "turn.jsonl"), [
    { type: "event_msg", payload: { type: "task_started", turn_id: "turn", started_at: Math.floor(Date.now() / 1000) } },
    { type: "response_item", payload: { type: "custom_tool_call", name: "exec", input: command } },
  ].map((record) => JSON.stringify(record)).join("\n") + "\n");
  run({ hook_event_name: "PreToolUse", tool_name: "exec", tool_input: command });
  fs.writeFileSync(file, "regress y x if active\n* b\n* c\n");
  run({ hook_event_name: "PreToolUse", tool_name: "exec", tool_input: command });
  fs.writeFileSync(file, "regress y x if eligible\n* d\n");
  const stop = run({ hook_event_name: "Stop", last_assistant_message: "Summary." });
  assert.match(stop.systemMessage, /sample \(none\) → if eligible/);
  assert.doesNotMatch(stop.systemMessage, /active/);
});

test("without a plugin data folder the hook keeps its state in the temp folder", (t) => {
  const { dir, run } = claudeFixture(t, { dataDir: false });
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "keep if x == 2\n");
  const posted = run({ hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: file, old_string: "x == 1", new_string: "x == 2" } });
  assert.equal(posted.hookSpecificOutput.hookEventName, "PostToolUse");
  assert.match(run({ hook_event_name: "Stop" }).systemMessage, /x == 1 → keep if x == 2/);
  assert.deepEqual(run({ hook_event_name: "Stop" }), {});
});

test("a draft that is undone does not inflate the final diff or require its own report", t => {
  const { dir, run } = fixture(t);
  const file = path.join(dir, "model.do");
  const before = "regress y x\n";
  const tool = { tool_name: "exec_command", tool_input: { cmd: "python revise.py model.do" } };
  function edit(source) {
    run({ ...tool, hook_event_name: "PreToolUse" });
    fs.writeFileSync(file, source);
    run({ ...tool, hook_event_name: "PostToolUse" });
  }
  fs.writeFileSync(file, before);
  edit("regress y x if draft\n");
  edit(before);
  assert.deepEqual(run({ hook_event_name: "Stop" }), {});
  const patch = (oldLine, newLine) => {
    fs.writeFileSync(file, newLine + "\n");
    return run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
      tool_input: `*** Update File: model.do\n@@\n-${oldLine}\n+${newLine}\n`,
      tool_response: "Success. Updated the following files:\nM model.do\n" });
  };
  patch("regress y x", "regress y x if active");
  patch("regress y x if active", "regress y x");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Kept the original." }), {});
});

function antigravityFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stata-diff-agy-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, PLUGIN_DATA: path.join(dir, "data") };
  const run = (event) => JSON.parse(execFileSync(process.execPath, [script], {
    input: JSON.stringify({
      conversationId: "conv-1",
      workspacePaths: [dir],
      cwd: dir,
      ...event,
    }),
    env,
  }));
  return { dir, run };
}

test("Antigravity preserves the tool result and delivers its note without a continuation", t => {
  const { dir, run } = antigravityFixture(t);
  const maintained = path.join(dir, "model.do");
  const original = "Made 1 replacement.\n파일 저장 완료.";
  const post = toolCall => run({ hookEventName: "PostToolUse", toolCall, result: original });
  const stop = options => run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", ...options });
  const edit = { name: "edit_file", args: { Path: maintained, Target: "id == 1", Replacement: "id == 2" } };
  const batch = { name: "mcp_agy-fast_fast_apply_edits", args: {
    edits: [{ path: "model.do", hunks: [{ target: "id == 1", replacement: "id == 2" }] }],
  } };
  fs.writeFileSync(maintained, "keep if id == 2\n");
  const sample = /sample keep if id == 1 → keep if id == 2/;
  assert.deepEqual(post({ ...batch, args: { ...batch.args, dryRun: true } }), {});
  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: edit, error: "failed" }), {});
  assert.deepEqual(stop(), {});
  for (const call of [edit, batch]) {
    const note = post(call);
    assert.deepEqual(Object.keys(note), ["overwriteResult"]);
    assert.ok(note.overwriteResult.startsWith(original + "\n\n"));
    assert.match(note.overwriteResult, sample);
    assert.deepEqual(stop(), {});
  }
  for (const options of [{ continuationActive: true }, { terminationReason: "USER_CANCELED" }]) {
    assert.match(post(edit).overwriteResult, sample);
    assert.deepEqual(stop(options), {});
    assert.deepEqual(stop(), {});
  }
});

test("an overwrite with no original cannot hide a subsequent revert", t => {
  const { dir, run } = antigravityFixture(t);
  const file = path.join(dir, "model.do");
  const post = (name, args) => run({ hookEventName: "PostToolUse", toolCall: { name, args } });
  fs.writeFileSync(file, "regress y x\n");
  post("write_file", { Path: file, Overwrite: true, Content: "regress y x\n" });
  for (const [Target, Replacement] of [["regress y x", "regress y x if ok"], ["regress y x if ok", "regress y x"]]) {
    fs.writeFileSync(file, Replacement + "\n");
    assert.match(post("edit_file", { Path: file, Target, Replacement }).overwriteResult, /sample/);
  }
  assert.deepEqual(run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL" }), {});
});

test("Antigravity compares the complete original for direct edits, deletions, overwrites and appends", t => {
  const { dir, run } = antigravityFixture(t);
  const file = path.join(dir, "model.do");
  const a = "regress y x", b = a + " if eligible";
  const first = "* First\n" + a + "\n* Second\n";
  for (const [name, args, before, after, expected] of [
    ["edit_file", { Target: " if eligible", Replacement: "" }, b, a, /sample if eligible → \(none\)/],
    ["edit_file", { Target: b, Replacement: a }, b, a, /sample if eligible → \(none\)/],
    ["edit_file", { Edits: [{ Target: " x if", Replacement: " x z if" }, { Target: "eligible", Replacement: "enrolled" }] },
      b, "regress y x z if enrolled", /sample if eligible → if enrolled/],
    ["write_file", { Overwrite: true, Content: first + b }, a, b, /sample \(none\) → if eligible/],
    ["write_file", { Append: true, Content: " if eligible" }, a, b, /sample \(none\) → if eligible/],
  ]) {
    const toolCall = { name, id: "call", args: { Path: file, ...args } };
    fs.writeFileSync(file, first + before);
    assert.deepEqual(run({ hookEventName: "PreToolUse", toolCall }), {});
    fs.writeFileSync(file, first + after);
    const { overwriteResult } = run({ hookEventName: "PostToolUse", toolCall, result: "Done" });
    assert.match(overwriteResult, expected);
    assert.match(overwriteResult, /before 4, after 4/);
    assert.deepEqual(fs.readdirSync(path.join(dir, "data", "stata-diff-turns")), []);
  }
});

test("Antigravity snapshots only bounded, maintained workspace originals with call IDs", t => {
  const { dir, run } = antigravityFixture(t);
  const study = path.join(dir, "study");
  fs.mkdirSync(path.join(study, "scratch"), { recursive: true });
  for (const [name, id, size] of [["model.do", null, 10], ["large.do", "1", 2000001],
    ["scratch/temp.do", "2", 10], ["../outside.do", "3", 10], ["note.txt", "4", 10], ["new.do", "5", 0]]) {
    const file = path.resolve(study, name);
    if (size) fs.writeFileSync(file, "x".repeat(size));
    const toolCall = { id, name: "write_file", args: { Path: file, Overwrite: true } };
    assert.deepEqual(run({ hookEventName: "PreToolUse", workspacePaths: [study], toolCall }), {});
  }
  assert.equal(fs.existsSync(path.join(dir, "data", "stata-diff-turns")), false);
});

test("Antigravity cleans failed or cancelled calls without borrowing another edit's original", t => {
  const { dir, run } = antigravityFixture(t);
  const file = path.join(dir, "model.do");
  const state = path.join(dir, "data", "stata-diff-turns");
  const tool = id => ({ name: "write_file", id, args: { Path: file, Overwrite: true } });
  const before = id => run({ hookEventName: "PreToolUse", toolCall: tool(id) });
  const after = (id, error) => run({ hookEventName: "PostToolUse", toolCall: tool(id), error });
  fs.writeFileSync(file, "reg y x if old");
  before("one");
  fs.writeFileSync(file, "reg y x if new");
  assert.deepEqual(after("different"), {});
  before("failed");
  assert.deepEqual(after("failed", "failed"), {});
  assert.equal(fs.readdirSync(state).length, 1);
  assert.match(after("one").overwriteResult, /sample if old → if new/);
  before("abandoned");
  assert.deepEqual(run({ hookEventName: "Stop", terminationReason: "USER_CANCELED" }), {});
  assert.deepEqual(fs.readdirSync(state), []);
});

test("Antigravity never reports a fragment-relative line as a file location", t => {
  const { dir, run } = antigravityFixture(t);
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "* Header\nregress y x\n* Second\nregress y x\n");
  const toolCall = { id: "post-only", name: "edit_file",
    args: { Path: file, Target: "regress y x z", Replacement: "regress y x" } };
  const { overwriteResult } = run({ hookEventName: "PostToolUse", toolCall });
  assert.match(overwriteResult, /model regress y x z → regress y x/);
  assert.doesNotMatch(overwriteResult, /(?:before|after|line) \d/);
});

function testShellHosts(title, check) {
  for (const [host, setup] of [["Claude", claudeFixture], ["Codex", fixture]]) {
    test(title.replace("{host}", host), t => check(setup(t)));
  }
}

testShellHosts("overlapping {host} shell calls retain separate preimages and reject mismatched IDs", ({ dir, run }) => {
  const shell = (hook, id, file) => run({ hook_event_name: hook, tool_name: "Bash",
    tool_use_id: id, tool_input: { command: "python fix.py " + file } });
  for (const file of ["a.do", "b.do"]) fs.writeFileSync(path.join(dir, file), "reg y x if old\n");
  shell("PreToolUse", "id/a", "a.do");
  shell("PreToolUse", "id/b", "b.do");
  fs.writeFileSync(path.join(dir, "a.do"), "reg y x if first\n");
  fs.writeFileSync(path.join(dir, "b.do"), "reg y x if second\n");
  assert.deepEqual(shell("PostToolUse", "wrong", "a.do"), {});
  assert.match(shell("PostToolUse", "id/a", "a.do").hookSpecificOutput.additionalContext, /a\.do .*sample if old → if first/);
  assert.match(shell("PostToolUse", "id/b", "b.do").hookSpecificOutput.additionalContext, /b\.do .*sample if old → if second/);
  assert.deepEqual(shell("PostToolUse", "id/a", "a.do"), {});
  const stop = run({ hook_event_name: "Stop" }).systemMessage;
  assert.match(stop, /a\.do .*if first/);
  assert.match(stop, /b\.do .*if second/);
});

test("a failed Claude shell command still reports its do-file edit", t => {
  const { dir, run } = claudeFixture(t);
  const file = path.join(dir, "a.do");
  const call = hook => run({ hook_event_name: hook, tool_name: "Bash", tool_use_id: "1",
    tool_input: { command: "python fix.py a.do && false" } });
  fs.writeFileSync(file, "reg y x if old\n");
  call("PreToolUse");
  fs.writeFileSync(file, "reg y x if new\n");
  const { hookEventName, additionalContext } = call("PostToolUseFailure").hookSpecificOutput;
  assert.equal(hookEventName, "PostToolUseFailure");
  assert.match(additionalContext, /sample if old → if new/);
  assert.match(run({ hook_event_name: "Stop" }).systemMessage, /if old → if new/);
  const { hooks } = require("../.claude-plugin/plugin.json");
  assert.ok(hooks.PostToolUseFailure.some(group => new RegExp(group.matcher).test("Bash")));
});

test("a CP949 file aligned by the script is not reported again", t => {
  const { dir, run } = claudeFixture(t);
  const file = path.join(dir, "a.do");
  const korean = Buffer.from("c7d1b1db", "hex"); // CP949 for Hangul
  fs.writeFileSync(file, Buffer.concat([Buffer.from('reg y x, title("'), korean, Buffer.from('") ///\n    vce(robust) ///\n    nocons\n')]));
  const edit = () => run({ hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: file },
    tool_response: { type: "create" } });
  assert.match(edit().hookSpecificOutput.additionalContext, /stata-align/);
  execFileSync(process.execPath, [path.join(__dirname, "..", "hooks", "stata-align.cjs"), file, "--lines", "1-3"]);
  assert.ok(fs.readFileSync(file).includes(korean));
  assert.deepEqual(edit(), {});
});

testShellHosts("anonymous {host} shell calls never borrow an ambiguous snapshot", ({ dir, run }) => {
  const shell = (hook, file) => run({ hook_event_name: hook, tool_name: "PowerShell",
    tool_input: { command: "Set-Content " + file } });
  for (const file of ["one.do", "two.do"]) {
    fs.writeFileSync(path.join(dir, file), "reg y x if old\n");
    shell("PreToolUse", file);
    fs.writeFileSync(path.join(dir, file), "reg y x if changed\n");
  }
  assert.match(shell("PostToolUse", "two.do").hookSpecificOutput.additionalContext, /two\.do .*if old/);
  assert.match(shell("PostToolUse", "one.do").hookSpecificOutput.additionalContext, /one\.do .*if old/);
  shell("PreToolUse", "one.do");
  fs.writeFileSync(path.join(dir, "one.do"), "reg y x if a\n");
  shell("PreToolUse", "one.do");
  fs.writeFileSync(path.join(dir, "one.do"), "reg y x if b\n");
  assert.deepEqual(shell("PostToolUse", "one.do"), {});
  assert.deepEqual(shell("PostToolUse", "one.do"), {});
  run({ hook_event_name: "Stop" });
  shell("PreToolUse", "one.do");
  fs.writeFileSync(path.join(dir, "one.do"), "reg y x if c\n");
  assert.match(shell("PostToolUse", "one.do").hookSpecificOutput.additionalContext, /if b → if c/);
});

testShellHosts("{host} IDs separate identical shell commands finishing in reverse order", ({ dir, run }) => {
  const file = path.join(dir, "shared.do");
  const call = (hook, id) => run({ hook_event_name: hook, tool_name: "Bash", tool_use_id: id,
    tool_input: { command: "python edit.py shared.do" } });
  fs.writeFileSync(file, "reg y x if base\n");
  call("PreToolUse", "outer");
  fs.writeFileSync(file, "reg y x if middle\n");
  call("PreToolUse", "inner");
  fs.writeFileSync(file, "reg y x if last\n");
  assert.deepEqual(call("PostToolUse", undefined), {});
  assert.match(call("PostToolUse", "inner").hookSpecificOutput.additionalContext, /if middle → if last/);
  assert.match(call("PostToolUse", "outer").hookSpecificOutput.additionalContext, /if base → if last/);
  call("PreToolUse", "unfinished");
  run({ hook_event_name: "Stop" });
  fs.writeFileSync(file, "reg y x if later\n");
  assert.deepEqual(call("PostToolUse", "unfinished"), {});
});

test("a bundled read-only check cannot hide a Code Mode edit or take credit for an unrelated edit", t => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  const update = fileChange(file);
  update.item.changes[file].unified_diff = "@@ -1 +1 @@\n-reg y x if group == 1\n+reg y x if group == 0";
  const start = { type: "task_started", turn_id: "turn" };
  for (const [name, args] of [
    ["stata-align.cjs", "model.do --check"],
    ["stata-align.cjs", "model.do --check | Out-String"],
    ["stata-align.cjs", "model.do --check > report.txt"],
    ["stata-repeats.cjs", "--checks-only model.do"],
    ["stata-result-changes.cjs", "before.do model.do"],
    ["../scripts/stata-artifacts.cjs", "before.do model.do"],
  ]) for (const when of ["early", "late", "unrelated"]) {
    const check = { tool_name: "exec_command",
      tool_input: { cmd: 'node "' + path.join(path.dirname(script), name) + '" ' + args } };
    fs.writeFileSync(file, "reg y x if group == 0\n");
    writeTranscript(when === "early" ? [start, update] : [start]);
    run({ ...check, hook_event_name: "PreToolUse" });
    if (when === "unrelated") fs.writeFileSync(file, "reg y x if other\n");
    assert.deepEqual(run({ ...check, hook_event_name: "PostToolUse" }), {});
    if (when === "late") writeTranscript([start, update]);
    const stop = run({ hook_event_name: "Stop" });
    if (when === "unrelated") assert.deepEqual(stop, {});
    else assert.match(stop.systemMessage, /sample if group == 1 → if group == 0/, name);
  }
});

test("a similarly named program, a redirected report and a writing aligner still have preimages", t => {
  const { dir, run } = fixture(t);
  const file = path.join(dir, "model.do");
  const command = name => 'node "' + path.join(path.dirname(script), name) + '" ';
  for (const cmd of [
    "node stata-repeats.cjs model.do",
    command("stata-result-changes.cjs") + "before.do after.do > model.do",
    command("stata-align.cjs") + "model.do --lines 1",
    command("stata-align.cjs") + "model.do --lines 1 | node next.cjs --check",
  ]) {
    const event = { tool_name: "exec_command", tool_input: { cmd } };
    fs.writeFileSync(file, "reg y x if old\n");
    run({ ...event, hook_event_name: "PreToolUse" });
    fs.writeFileSync(file, "reg y x if new\n");
    run({ ...event, hook_event_name: "PostToolUse" });
    assert.match(run({ hook_event_name: "Stop" }).systemMessage, /sample if old → if new/, cmd);
  }
});

test("a first shell edit after a missed callback keeps both changes and respects undo", t => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  const a = "reg y x if group == 1, vce(robust)";
  const b = "reg y x if group == 0, vce(robust)";
  const c = "reg y x if group == 0, vce(cluster id)";
  const edit = { tool_name: "exec_command", tool_input: { cmd: "node revise.cjs model.do" } };
  const start = { type: "task_started", turn_id: "turn" };
  const patch = (old, next) => {
    const update = fileChange(file);
    update.item.changes[file].unified_diff = "@@ -1 +1 @@\n-" + old + "\n+" + next;
    writeTranscript([start, update]);
  };
  for (const [first, last] of [[b, c], [b, a], [a, c]]) {
    fs.writeFileSync(file, first + "\n");
    if (first === b) patch(a, b);
    else writeTranscript([start]);
    run({ ...edit, hook_event_name: "PreToolUse" });
    fs.writeFileSync(file, (first === a ? b : last) + "\n");
    const context = run({ ...edit, hook_event_name: "PostToolUse" }).hookSpecificOutput.additionalContext;
    if (first === b && last === c) assert.doesNotMatch(context, /sample/);
    if (first === a) {
      fs.writeFileSync(file, last + "\n");
      patch(b, last);
    }
    const stop = run({ hook_event_name: "Stop" });
    if (last === a) assert.deepEqual(stop, {});
    else {
      assert.match(stop.systemMessage, /sample if group == 1 → if group == 0/);
      assert.match(stop.systemMessage, /VCE .*cluster id/);
    }
  }
});

test("an old path-only callback does not discard a later, measurable shell edit", t => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "reg y x\n");
  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(file)]);
  run({ hook_event_name: "PostToolUse", tool_name: "exec", tool_input: "tools.apply_patch(patch)" });
  const edit = { tool_name: "exec_command", tool_input: { cmd: "node revise.cjs model.do" } };
  run({ ...edit, hook_event_name: "PreToolUse" });
  fs.writeFileSync(file, "reg y x if active\n");
  run({ ...edit, hook_event_name: "PostToolUse" });
  assert.match(run({ hook_event_name: "Stop" }).systemMessage, /sample \(none\) → if active/);
});

test("Claude Stop follows the first confirmed shell start even when the later edit finishes first", t => {
  const {dir,run}=claudeFixture(t);
  const file = path.join(dir, "analysis.do");
  const call = (hook_event_name, tool_use_id) => run({ hook_event_name, tool_use_id, tool_name: "Bash",
    tool_input: { command: "python edit.py analysis.do" } });
  const base = "reg y x if selected==1\n";
  for (const [last, undo] of [["reg y x if selected==0, robust\n", false], [base, true]]) {
    fs.writeFileSync(file, base);
    call("PreToolUse","a");
    fs.writeFileSync(file, "reg y x if selected==0\n");
    call("PreToolUse","b");
    fs.writeFileSync(file, last);
    call("PostToolUse","b");
    call("PostToolUse","a");
    const stop = run({hook_event_name:"Stop"});
    if (undo) assert.deepEqual(stop, {});
    else {
      assert.match(stop.systemMessage, /sample if selected == 1 → if selected == 0/);
      assert.match(stop.systemMessage, /VCE .*robust/);
    }
  }
});

test("Claude shell comparisons include a preserved timestamp and removal, with no claim on an unchanged target", t => {
  const {dir,run} = claudeFixture(t);
  const file = path.join(dir, "analysis.do");
  const call = (hook_event_name, tool_use_id) => run({ hook_event_name, tool_use_id, tool_name: "PowerShell",
    tool_input: { command: "Copy-Item proposal.txt analysis.do" } });
  const base = "reg y x if old\n", after = "reg y x if selected\n";
  const earlier = new Date(Date.now() - 3600000);
  fs.writeFileSync(file, base);
  call("PreToolUse","copy");
  fs.writeFileSync(file, after);
  fs.utimesSync(file, earlier, earlier);
  assert.match(call("PostToolUse","copy").hookSpecificOutput?.additionalContext ?? "", /if old → if selected/);
  assert.match(run({hook_event_name:"Stop"}).systemMessage, /if old → if selected/);
  call("PreToolUse","unchanged");
  assert.deepEqual(call("PostToolUse","unchanged"), {});
  fs.writeFileSync(file, base);
  assert.deepEqual(run({hook_event_name:"Stop"}), {});
  call("PreToolUse","missing");
  fs.writeFileSync(file,after);
  assert.deepEqual(call("PostToolUse","wrong"), {});
  assert.deepEqual(run({hook_event_name:"Stop"}), {});
  call("PreToolUse","deleted");
  fs.unlinkSync(file);
  assert.match(call("PostToolUse","deleted").hookSpecificOutput?.additionalContext ?? "", /model regress y x \| sample if selected → unmatched/);
});

testShellHosts("{host} flags a new BOM and treats NUL-bearing edits as unverified, not removed regressions", ({dir,run}) => {
  const file = path.join(dir, "model.do");
  const call = (hook_event_name) => run({hook_event_name, tool_name:"PowerShell", tool_use_id:"encode",
    tool_input:{command:"Set-Content model.do"}});
  const base = "reg y x if old\n", next = "reg y x if selected\n";
  const utf16 = text => Buffer.from("\uFEFF" + text, "utf16le");
  for (const [before, after, expected] of [
    [Buffer.from(base), Buffer.from("\uFEFF" + base), /UTF-8 BOM/],
    [Buffer.from(base), utf16(base), /unverified.*NUL/i],
    [utf16(base), utf16(next), /unverified.*NUL/i],
  ]) {
    fs.writeFileSync(file, before);
    call("PreToolUse");
    fs.writeFileSync(file, after);
    const post = call("PostToolUse").hookSpecificOutput?.additionalContext ?? "";
    const stop = run({hook_event_name:"Stop"}).systemMessage ?? "";
    for (const message of [post, stop]) {
      assert.match(message, expected);
      assert.doesNotMatch(message, /model regress|→ \(none\)|Align \/\/\/|sample if/);
    }
    assert.deepEqual(fs.readFileSync(file), after);
  }
});

test("new unsupported do-file bytes trigger an encoding check without invented result edits", t => {
  const {dir,run} = claudeFixture(t);
  const file = path.join(dir, "model.do");
  for (const encoding of ["utf8", "utf16le"]) {
    const bytes = Buffer.from("\uFEFFreg y x\n", encoding);
    fs.writeFileSync(file, bytes);
    const post = run({hook_event_name:"PostToolUse",tool_name:"Write",tool_input:{file_path:file},tool_response:{type:"create"}});
    assert.match(post.hookSpecificOutput?.additionalContext ?? "", /encoding/i);
    assert.deepEqual(run({hook_event_name:"Stop"}), {});
    assert.deepEqual(fs.readFileSync(file), bytes);
  }
});

test("Claude discards unedited wildcard targets even after an earlier edit", t => {
  const { dir, run } = claudeFixture(t);
  const state = path.join(dir, "data", "stata-diff-turns");
  const call = (hook_event_name, tool_use_id) => run({ hook_event_name, tool_use_id, tool_name: "Bash",
    tool_input: { command: "node inspect.cjs *.do" } });
  fs.writeFileSync(path.join(dir, "private.do"), "* unrelated draft\nreg y x\n");
  const model = path.join(dir, "model.do");
  fs.writeFileSync(model, "reg y x if original\n");
  call("PreToolUse", "first");
  fs.writeFileSync(model, "reg y x if selected\n");
  call("PostToolUse", "first");
  call("PreToolUse", "next");
  assert.deepEqual(call("PostToolUse", "next"), {});
  for (const name of fs.readdirSync(state)) {
    assert.doesNotMatch(fs.readFileSync(path.join(state, name), "utf8"), /unrelated draft/);
  }
  assert.match(run({ hook_event_name: "Stop" }).systemMessage, /if original → if selected/);
});

test("Antigravity agy-fast reports a changed reshape identifier without flagging option order", t => {
  const { dir, run } = antigravityFixture(t);
  const original = "reshape long wage, i(id) j(year)";
  for (const [target, replacement, changed] of [
    [original, "reshape long wage, j(year) i(id)", false],
    [original, "reshape long wage, i(firm) j(year)", true],
  ]) {
    fs.writeFileSync(path.join(dir, "model.do"), replacement + "\n");
    const response = run({ hookEventName: "PostToolUse", toolCall: {
      name: "mcp_agy-fast_fast_apply_edits", args: {
        edits: [{ path: "model.do", hunks: [{ target, replacement }] }],
      },
    } });
    if (changed) assert.match(response.overwriteResult, /reshape i.*id.*firm/);
    else assert.deepEqual(response, {});
  }
});

test("Antigravity compares everyday variants at the changed line without reporting spelling edits", t => {
  const { dir, run } = antigravityFixture(t);
  const cases = [
    ["xtile a=x, nq(4)\nxtile b=y, nq(5)", "xtile a=x, nquantiles(4)\nxtile b=y, nq(6)", "quantile calculation"],
    ["merge m:1 id using x, keep(3)\nappend using y, gen(a)", "merge m:1 id using x.dta, keep(match)\nappend using y, gen(b)", "append options"],
    ["gen x=L1.y\ngen z=F1.y", "gen x=L.y\ngen z=F2.y", "expression"],
    ["keep id x1-x3\nkeep if age>18", "keep id x1 - x3\nkeep if age>=18", "sample"],
    ["reg y x, r\nreg z x, r", "regress y x, vce(robust)\nreg z x, vce(cluster id)", "VCE"],
    ["recode x (1=0), gen(q) label(l)\negen a=rank(y), field", "recode x (1=0), label(l) gen(q)\negen a=rank(y), track", "variable options"],
  ];
  for (const [target,replacement,category] of cases) {
    const file = path.join(dir, "model.do");
    fs.writeFileSync(file, replacement+"\n");
    const response = run({ hookEventName: "PostToolUse", toolCall: {
      name: "mcp_agy-fast_fast_apply_edits", args: {
        edits: [{ path: "model.do", hunks: [{ target, replacement }] }],
      },
    } });
    assert.match(response.overwriteResult, new RegExp(category), target);
    assert.match(response.overwriteResult, /before 2, after 2/, target);
    assert.doesNotMatch(response.overwriteResult, /before 1, after 1/, target);
  }
});

test("Antigravity reports independently verified factor, macro, matrix and overwrite edits", t => {
  const { dir, run } = antigravityFixture(t);
  const cases = [
    ["reg y i.g##(c.x c.z)", "reg y i.g##(x c.z)", "model", "before 1, after 1"],
    ["local a firm\nmerge 1:1 x `a'z using raw", "local a firm\nmerge 1:1 x `a' z using raw", "merge keys", "before 2, after 2"],
    ["local a firm\nlocal rhs `a'z\nreg y `rhs'", "local a firm\nlocal rhs `a' z\nreg y `rhs'", "local list", "before 2, after 2"],
    ["putexcel set probe.xlsx, replace\nputexcel A1=matrix(V)", "putexcel set probe.xlsx, replace\nputexcel A2=matrix(V)", "reported results", "before 2, after 2"],
    ["tsset t\ngen lag=L.x\nsave out, replace", "tsset t\ngen lag2=L2.x\nsave out, replace", "data projection", "before 2, after 2"],
    ["export excel x if h==1 using out.xlsx, replace\nexport excel x if h==2 using out.xlsx, replace",
      "export excel x if h==2 using out.xlsx, replace\nexport excel x if h==1.0 using out.xlsx, replace", "output order", "before 2, after 1"],
    ["sum x\nscalar v=r(Var)", "sum x, meanonly\nscalar v=r(Var)", "summary options", "before 1, after 1"],
    ["reg y i.g##(c.x c.z)", "reg y i.g##c.(x z)", null, null],
    ["export excel x if h==1 using out.xlsx, sheet(S, replace)\nexport excel x if h==2 using out.xlsx, sheet(T, replace)",
      "export excel x if h==2 using out.xlsx, sheet(T, replace)\nexport excel x if h==1.0 using out.xlsx, sheet(S, replace)", null, null],
  ];
  for (const [target,replacement,category,line] of cases) {
    fs.writeFileSync(path.join(dir, "model.do"), replacement+"\n");
    const response = run({ hookEventName: "PostToolUse", toolCall: {
      name: "mcp_agy-fast_fast_apply_edits", args: {
        edits: [{ path: "model.do", hunks: [{ target, replacement }] }],
      },
    } });
    if (category) {
      assert.ok(response.overwriteResult?.includes(category), target);
      assert.ok(response.overwriteResult.includes(line), target);
    } else assert.deepEqual(response, {}, target);
  }
});
