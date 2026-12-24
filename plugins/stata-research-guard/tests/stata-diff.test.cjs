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
  assert.match(note, /added.*2\) sample if eligible/);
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
  const result = run({ hook_event_name: "Stop", last_assistant_message: "diff omitted: requested summary" });
  assert.equal(result.decision, undefined);
  assert.equal(result.systemMessage.match(/sample keep if valid/g).length, 1);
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

test("Claude Code shell commands that rewrite a .do file are detected by modification time", (t) => {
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

test("Antigravity reports real edits but skips dry runs, cancellation and continuation", t => {
  const { dir, run } = antigravityFixture(t);
  const maintained = path.join(dir, "model.do");
  const post = toolCall => run({ hookEventName: "PostToolUse", toolCall });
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
    assert.match(post(call).systemMessage, sample);
    const result = stop();
    assert.equal(result.decision, undefined);
    assert.match(result.systemMessage, sample);
  }
  for (const options of [{ continuationActive: true }, { terminationReason: "USER_CANCELED" }]) {
    assert.match(post(edit).systemMessage, sample);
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
    assert.match(post("edit_file", { Path: file, Target, Replacement }).systemMessage, /sample/);
  }
  assert.deepEqual(run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL" }), {});
});

test("overlapping Claude shell calls retain separate preimages and reject mismatched IDs", t => {
  const { dir, run } = claudeFixture(t);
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

test("anonymous Claude shell calls never borrow an ambiguous snapshot", t => {
  const { dir, run } = claudeFixture(t);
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

test("Claude IDs separate identical shell commands finishing in reverse order", t => {
  const { dir, run } = claudeFixture(t);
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
