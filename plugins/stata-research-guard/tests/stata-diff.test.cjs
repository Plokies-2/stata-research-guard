"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const script = path.join(__dirname, "..", "hooks", "stata-diff.cjs");
const reviewConfirmation = "Read the edited regions and related definitions and checked for duplicate implementations.";
const koreanConfirmation = "수정 코드 주변과 관련 정의를 읽어 중복 구현을 확인했다.";
const legacyConfirmation = "수정 코드 주변 50줄을 읽어 중복 구현을 확인했다.";
const diffReply = "Changed model.do.\n```diff\n-* Before\n+* After\n```\nmodel.do: +1 -1 (net 0)";
const confirmedLine = `${reviewConfirmation} (model.do 1-60, controls definition 3-5)`;
const goodReply = `${diffReply}\n\n${confirmedLine}`;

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

test("native and shell patch replies remember successful .do writes without a transcript", (t) => {
  const { run } = fixture(t);
  const output = "Success. Updated the following files:\r\nM model.do\r\nM notes.md\r\n";
  for (const tool of ["apply_patch", "Bash"]) {
    const result = run({ hook_event_name: "PostToolUse", tool_name: tool,
      tool_input: { command: "apply_patch ..." }, tool_response: tool === "Bash"
        ? [{ type: "text", text: `Output:\n${output}` }] : output });
    assert.equal(result.hookSpecificOutput.hookEventName, "PostToolUse");
    assert.equal(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." }).decision, "block");
  }
});

test("Stop recovers completed Code Mode changes when no tool callback ran", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  writeTranscript([
    { type: "task_started", turn_id: "previous" }, fileChange("previous.do"),
    { type: "task_started", turn_id: "turn" }, fileChange("failed.do", "failed"),
    fileChange("notes.md"), fileChange(path.join(dir, "model.do")),
  ]);
  assert.equal(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." }).decision, "block");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply }), {});
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do.", stop_hook_active: true }), {});
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "No edits.", turn_id: "unknown" }), {});
});

test("an exec callback and the transcript count the same file only once", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(path.join(dir, "model.do"))]);
  const result = run({ hook_event_name: "PostToolUse", tool_name: "exec",
    tool_input: { code: "await tools.apply_patch(patch)" }, tool_response: {} });
  assert.equal(result.hookSpecificOutput.hookEventName, "PostToolUse");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply }), {});
});

test("Stop asks for a fresh local review even when the diff is already present", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(file)]);
  const result = run({ hook_event_name: "Stop", last_assistant_message: diffReply });
  assert.equal(result.decision, "block");
  assert.ok(result.reason.includes(file));
  assert.match(result.reason, /Read the changed blocks/);
  const reviewInstructions = result.reason.split("\n\n").find((part) =>
    part.startsWith("Run the stata-replication-workflow edited-region review"));
  assert.match(reviewInstructions, /supported command already does the same work/);
  // The full procedure lives in the skill, so the review instructions stay short.
  assert.ok(reviewInstructions.length < 1300);
  assert.ok(result.reason.includes(reviewConfirmation));
  // The reply after a block is final, so it must report the whole turn again.
  assert.match(result.reason, /rewrite the whole final reply for the turn/);
  assert.match(result.reason, /definitions, caller or output consumers/);
  assert.doesNotMatch(result.reason, /missing \.do file diffs/);
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: confirmedLine }), {});
});

test("the review confirmation needs the line ranges that were read", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(path.join(dir, "model.do"))]);
  const bare = run({ hook_event_name: "Stop", last_assistant_message: `${diffReply}\n\n${reviewConfirmation}` });
  assert.equal(bare.decision, "block");
  assert.match(bare.reason, /ranges read/);
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply }), {});
  // The line may be in the language of the reply; the closing range list is what counts.
  for (const line of [
    `${koreanConfirmation} (model.do 1-60행, controls 정의 3-5행)`,
    `${legacyConfirmation} (model.do 1-60행)`,
    "Geänderte Bereiche und zugehörige Definitionen gelesen. (model.do Zeilen 1-60)",
    'Read the edited ranges. ("my model.do" 1-60)',
  ]) {
    writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(path.join(dir, "model.do"))]);
    assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: `${diffReply}\n\n${line}` }), {}, line);
  }
  // A range mentioned mid-sentence or without a .do file is not the review line.
  for (const line of ["Lines (model.do 12-30) changed only the labels.", `${reviewConfirmation} (1-60)`]) {
    writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(path.join(dir, "model.do"))]);
    assert.equal(run({ hook_event_name: "Stop", last_assistant_message: `${diffReply}\n\n${line}` }).decision, "block", line);
  }
});

test("a large edit that states the omitted diff is not asked for diff blocks", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(path.join(dir, "model.do"))]);
  for (const omission of ["diff omitted: 240 .do lines changed", "diff 생략: .do 변경 240줄"]) {
    writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(path.join(dir, "model.do"))]);
    const reply = `Rewrote model.do.\n\n${omission}\nmodel.do: +200 -40 (net +160)\n\n${confirmedLine}`;
    assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: reply }), {}, omission);
  }
  // A git header line is not an omission line.
  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(path.join(dir, "model.do"))]);
  const header = "Rewrote model.do.\n\ndiff --git a/C:/p/model.do b/C:/p/model.do";
  assert.match(run({ hook_event_name: "Stop", last_assistant_message: header }).reason, /missing \.do file diffs/);
});

test("a review-only Stop preserves a separate diff reminder preference", (t) => {
  const { run, writeTranscript } = fixture(t, ["--review-only"]);
  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange("model.do")]);
  assert.equal(run({ hook_event_name: "Stop", last_assistant_message: diffReply }).decision, "block");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: confirmedLine }), {});
});

test("scratch .do edits are silent in patch callbacks and transcript recovery", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  const scratch = path.join(dir, "work", "TMP", "simulation.do");
  const patch = { hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_response: `Success. Updated the following files:\nM ${scratch}\n` };
  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(scratch)]);
  assert.deepEqual(run(patch), {});
  assert.deepEqual(run({ hook_event_name: "PostToolUse", tool_name: "exec",
    tool_input: { code: "await tools.apply_patch(patch)" } }), {});
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Research summary." }), {});

  const maintained = path.join(dir, "work", "vehicle_registration", "model.do");
  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(scratch), fileChange(maintained)]);
  assert.equal(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." }).decision, "block");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply }), {});
});

test("Stop leaves repeat checking to the reviewer", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  const base = 'subinstr("`outcome\'", "raw_", "", 1)';
  fs.writeFileSync(file, `local base = ${base}\nregress y x\nlocal base = ${base}\n`);
  // A Code Mode turn: the patch text sits in the tool call, the file in a FileChange record.
  const turn = (added) => fs.writeFileSync(path.join(dir, "turn.jsonl"), [
    { type: "event_msg", payload: { type: "task_started", turn_id: "turn", started_at: 1 } },
    { type: "response_item", payload: { type: "custom_tool_call", name: "exec",
      input: `await tools.apply_patch("*** Begin Patch\\n*** Update File: model.do\\n@@\\n+${added}\\n*** End Patch")` } },
    { type: "event_msg", payload: fileChange(file) },
  ].map((record) => JSON.stringify(record)).join("\n") + "\n");

  turn(`local base = ${base}`);
  const blocked = run({ hook_event_name: "Stop", last_assistant_message: diffReply });
  assert.equal(blocked.decision, "block");
  assert.doesNotMatch(blocked.reason, /repeated expression/);
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply }), {});
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply, stop_hook_active: true }), {});

  // An edit elsewhere in the file does not bring back a repeat it did not touch.
  turn("regress y x");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply }), {});
});

test("estimate storage hints remain visible in the CLI and do not block Stop", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "regress y x\nestimates store tested\ncoefplot tested\n");
  const repeats = path.join(__dirname, "..", "hooks", "stata-repeats.cjs");
  assert.match(execFileSync(process.execPath, [repeats, file], { encoding: "utf8" }),
    /model\.do lines 1: estimate storage advisory.*\.ster coverage/);

  writeTranscript([{ type: "task_started", turn_id: "turn" }, fileChange(file)]);
  const blocked = run({ hook_event_name: "Stop", last_assistant_message: diffReply });
  assert.equal(blocked.decision, "block");
  assert.doesNotMatch(blocked.reason, /Lines to fix|estimate storage advisory/);
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply }), {});
});

test("Stop accepts a reviewed merge-status filter after unmatched rows are counted", (t) => {
  const { dir, run } = fixture(t);
  const filter = "keep if _merge == 3 | _merge == 1";
  const diff = `-keep if _merge == 3\n+${filter}`;
  fs.writeFileSync(path.join(dir, "model.do"), `merge m:1 id using "x.dta"\ntabulate _merge\n${filter}\n`);
  const posted = run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_input: `*** Begin Patch\n*** Update File: model.do\n@@\n${diff}\n*** End Patch`,
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  assert.equal(posted.hookSpecificOutput.hookEventName, "PostToolUse");
  const reply = `Changed model.do.\n\`\`\`diff\n${diff}\n\`\`\`\nmodel.do: +1 -1 (net 0)\n\n` +
    `${reviewConfirmation} (model.do 1-3)`;
  const stopped = run({ hook_event_name: "Stop", last_assistant_message: reply });
  assert.equal(stopped.decision, undefined);
  assert.match(stopped.systemMessage, /sample keep if _merge == 3 → keep if _merge == 3 \| _merge == 1/);
});

test("Codex shell and Code Mode commands that rewrite a .do file are found at Stop", (t) => {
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
  fs.mkdirSync(path.join(dir, "other"));
  fs.writeFileSync(path.join(dir, "other", "recent.do"), "summarize y\n");
  const blocked = run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." });
  assert.ok(blocked.reason.includes(path.join(dir, "model.do")));
  assert.ok(!blocked.reason.includes("old.do"));
  assert.ok(!blocked.reason.includes("recent.do"));
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Done.", turn_id: "previous" }), {});
});

test("Stop does not interrupt a reviewed edit over continuation alignment", (t) => {
  const { dir, run, writeTranscript } = fixture(t);
  const file = path.join(dir, "model.do");
  fs.writeFileSync(file, "summarize a ///\n  bb\nreg y x ///\n    absorb(hub) ///\n    vce(cluster hub)\n");
  const patch = (body) => run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_input: `*** Begin Patch\n*** Update File: model.do\n@@\n${body}\n*** End Patch`,
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  writeTranscript([{ type: "task_started", turn_id: "turn" }]);
  patch("+    absorb(hub) ///");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply }), {});
});

test("reading a recently changed .do file creates no snapshot or Stop reminder", (t) => {
  const { dir, run } = fixture(t);
  fs.writeFileSync(path.join(dir, "model.do"), "summarize x\n");
  const command = 'await tools.exec_command({cmd:"Get-Content model.do"})';
  const transcript = [
    { type: "event_msg", payload: { type: "task_started", turn_id: "turn", started_at: Math.floor(Date.now() / 1000) } },
    { type: "response_item", payload: { type: "custom_tool_call", name: "exec", input: command } },
  ];
  fs.writeFileSync(path.join(dir, "turn.jsonl"), transcript.map((row) => JSON.stringify(row)).join("\n"));
  assert.deepEqual(run({ hook_event_name: "PreToolUse", tool_name: "exec", tool_input: command }), {});
  assert.equal(fs.existsSync(path.join(dir, "stata-diff-turns")), false);
  assert.deepEqual(run({ hook_event_name: "PostToolUse", tool_name: "exec", tool_input: command }), {});
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Read model.do." }), {});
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

test("Claude Code Edit and Write calls on maintained .do files request the review once", (t) => {
  const { dir, run } = claudeFixture(t);
  const edit = (file, tool = "Edit") => run({ hook_event_name: "PostToolUse", tool_name: tool,
    tool_input: { file_path: path.join(dir, file) } });
  assert.deepEqual(edit("notes.md"), {});
  assert.deepEqual(edit(path.join("tmp", "scratch.do")), {});
  assert.equal(edit("model.do").hookSpecificOutput.hookEventName, "PostToolUse");
  assert.deepEqual(edit("model.do", "Write"), {});
  const blocked = run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." });
  assert.equal(blocked.decision, "block");
  assert.match(blocked.reason, /Read the changed blocks/);
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." }), {});

  edit("model.do");
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: goodReply }), {});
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
  fs.writeFileSync(path.join(dir, "model.do"), "* new\n");
  assert.equal(shell("PostToolUse", "Set-Content model.do").hookSpecificOutput.hookEventName, "PostToolUse");
  const blocked = run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." });
  assert.ok(blocked.reason.includes(path.join(dir, "model.do")));
  assert.ok(!blocked.reason.includes("old.do"));
});

test("Claude Code Stop reads the final reply from the transcript when the field is absent", (t) => {
  const { dir, run, transcript } = claudeFixture(t);
  run({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: path.join(dir, "model.do") } });
  const lines = [
    { type: "user", message: { content: "Edit model.do" } },
    { type: "assistant", message: { content: [{ type: "tool_use", name: "Edit" }] } },
    { type: "user", message: { content: [{ type: "tool_result" }] } },
    { type: "assistant", message: { content: [{ type: "text", text: goodReply }] } },
  ];
  fs.writeFileSync(transcript, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  assert.deepEqual(run({ hook_event_name: "Stop" }), {});
});

test("Claude Code Stop checks a final reply sent only through a tool call", (t) => {
  const { dir, run, transcript } = claudeFixture(t);
  const finish = (text) => {
    run({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: path.join(dir, "model.do") } });
    fs.writeFileSync(transcript, [
      { type: "user", message: { content: "Edit model.do" } },
      { type: "assistant", message: { content: [{ type: "tool_use", name: "post_message", input: { text } }] } },
      { type: "user", message: { content: [{ type: "tool_result" }] } },
    ].map((line) => JSON.stringify(line)).join("\n") + "\n");
    return run({ hook_event_name: "Stop", last_assistant_message: "" });
  };
  assert.equal(finish("Changed model.do.").decision, "block");
  assert.deepEqual(finish(goodReply), {});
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
  const command = `Get-ChildItem "${other}" -Filter "1_*.do" | Add-Content -Value "* note"`;
  run({ hook_event_name: "PreToolUse", tool_name: "PowerShell", tool_input: { command } });
  fs.writeFileSync(path.join(other, "1_cleaning.do"), "* note\n");
  const posted = run({ hook_event_name: "PostToolUse", tool_name: "PowerShell", tool_input: { command } });
  assert.equal(posted.hookSpecificOutput.hookEventName, "PostToolUse");
  assert.ok(run({ hook_event_name: "Stop", last_assistant_message: "Done." }).reason.includes("1_cleaning.do"));
});

test("a Git Bash cd into another folder finds the .do file a script names and counts its lines", { skip: process.platform !== "win32" }, (t) => {
  const { run } = claudeFixture(t);
  const other = externalDoDir(t);
  const file = path.join(other, "calibrate.do");
  fs.writeFileSync(file, "regress y x\n* b\n");
  run({ hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: file, old_string: "* a", new_string: "* b" } });
  const bash = `/${other[0].toLowerCase()}${other.slice(2).replace(/\\/g, "/")}`;
  const command = `cd ${bash} && python - <<'EOF'\np='calibrate.do'\nEOF`;
  const script = () => {
    run({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });
    fs.appendFileSync(file, "* c\n");
    run({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command } });
  };
  const reply = (count) => `Changed calibrate.do.\n\`\`\`diff\n-* a\n+* b\n+* c\n\`\`\`\n${count}`;
  // The Edit counts +1 -1 and the script, measured against the text saved before it ran, +1.
  script();
  assert.match(run({ hook_event_name: "Stop", last_assistant_message: reply("calibrate.do: +1 -1 (net 0)") }).reason,
    /calibrate\.do: \+2 -1 \(net \+1\), not net 0/);
  fs.writeFileSync(file, "regress y x\n* b\n");
  run({ hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: file, old_string: "* a", new_string: "* b" } });
  script();
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: `${reply("calibrate.do: +2 -1 (net +1)")}\n\n${confirmedLine}` }), {});
});

test("a shell edit prompts for review without automatically running repeat checks", (t) => {
  const { dir, run } = claudeFixture(t);
  const file = path.join(dir, "model.do");
  const base = 'local base = subinstr("`y\'", "raw_", "", 1)';
  fs.writeFileSync(file, `${base}\n${base}\nregress y x\n`);
  const command = "python fix.py model.do";
  run({ hook_event_name: "PreToolUse", tool_name: "PowerShell", tool_input: { command } });
  fs.appendFileSync(file, "quietly summarize y\nmerge m:m id using other\n");
  run({ hook_event_name: "PostToolUse", tool_name: "PowerShell", tool_input: { command } });
  const reason = run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." }).reason;
  assert.match(reason, /missing duplicate-implementation review/);
  assert.doesNotMatch(reason, /merge m:m|quietly hides log output|repeated expression/);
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
  fs.writeFileSync(file, "regress y x\n* b\n* c\n");
  run({ hook_event_name: "PreToolUse", tool_name: "exec", tool_input: command });
  fs.appendFileSync(file, "* d\n");
  const reply = "Changed model.do.\n```diff\n-* a\n+* b\n+* c\n+* d\n```\nmodel.do: +3 -1 (net 0)";
  assert.match(run({ hook_event_name: "Stop", last_assistant_message: reply }).reason, /model\.do: \+3 -1 \(net \+2\), not net 0/);
});

test("a missing-review reminder includes the small-diff guidance", (t) => {
  const { dir, run } = claudeFixture(t);
  const file = path.join(dir, "model.do");
  const omitted = "Rewrote model.do.\n\ndiff omitted: 240 .do lines changed";
  const edit = (newString) => run({ hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: file, old_string: "* old", new_string: newString } });

  edit("* new");
  const small = run({ hook_event_name: "Stop", last_assistant_message: omitted });
  assert.equal(small.decision, "block");
  assert.match(small.reason, /only 2 \.do lines changed/);

  edit(Array.from({ length: 250 }, (_, i) => `* line ${i}`).join("\n"));
  const large = run({ hook_event_name: "Stop", last_assistant_message: `${omitted}\nmodel.do: +250 -1 (net +249)` });
  assert.equal(large.decision, "block");
  assert.doesNotMatch(large.reason, /omits diffs|missing \.do file diffs/);

  run({ hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: path.join(dir, "new.do"), content: "* new\n" },
    tool_response: { type: "create" } });
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: `Created new.do.\n\n${confirmedLine}` }), {});
});

test("without a plugin data folder the hook keeps its state in the temp folder", (t) => {
  const { dir, run } = claudeFixture(t, { dataDir: false });
  const posted = run({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: path.join(dir, "model.do") } });
  assert.equal(posted.hookSpecificOutput.hookEventName, "PostToolUse");
  assert.equal(run({ hook_event_name: "Stop", last_assistant_message: "Changed model.do." }).decision, "block");
});

test("Codex patches provide the small-diff hint only when review is missing", (t) => {
  const { run } = fixture(t);
  const patch = (body) => run({ hook_event_name: "PostToolUse", tool_name: "apply_patch",
    tool_input: `*** Begin Patch\n*** Update File: model.do\n@@\n${body}\n*** End Patch`,
    tool_response: "Success. Updated the following files:\nM model.do\n" });
  const omitted = "Rewrote model.do.\n\ndiff omitted: large edit";
  patch("-* old\n+* new");
  assert.match(run({ hook_event_name: "Stop", last_assistant_message: omitted }).reason, /only 2 \.do lines changed/);
  patch(Array.from({ length: 210 }, (_, i) => `+* line ${i}`).join("\n"));
  const large = run({ hook_event_name: "Stop", last_assistant_message: `${omitted}\nmodel.do: +210 -0 (net +210)` });
  assert.equal(large.decision, "block");
  assert.doesNotMatch(large.reason, /omits diffs|missing \.do file diffs/);
});

test("the missing-review reminder includes known net line counts", (t) => {
  const { dir, run } = claudeFixture(t);
  const file = path.join(dir, "model.do");
  const edit = () => run({ hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: file, old_string: "regress y x\n* a\n* b\n* c", new_string: "regress y x\n* d" } });
  const reply = (count) => `Changed model.do.\n\`\`\`diff\n-* a\n-* b\n-* c\n+* d\n\`\`\`\n${count}`;
  edit();
  const missing = run({ hook_event_name: "Stop", last_assistant_message: reply("") });
  assert.match(missing.reason, /model\.do: \+1 -3 \(net -2\)/);
  edit();
  assert.match(run({ hook_event_name: "Stop", last_assistant_message: reply("model.do: +1 -3 (net +2)") }).reason, /not net 2/);
  edit();
  assert.deepEqual(run({ hook_event_name: "Stop", last_assistant_message: `${reply("model.do: +1 −3 (net −2)")}\n\n${confirmedLine}` }), {});
});

function antigravityFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stata-diff-agy-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const transcript = path.join(dir, "transcript.jsonl");
  const fullTranscript = path.join(dir, "transcript_full.jsonl");
  const env = { ...process.env, PLUGIN_DATA: path.join(dir, "data") };
  const run = (event) => JSON.parse(execFileSync(process.execPath, [script], {
    input: JSON.stringify({
      conversationId: "conv-1",
      workspacePaths: [dir],
      cwd: dir,
      transcriptPath: transcript,
      ...event,
    }),
    env,
  }));
  return { dir, run, transcript, fullTranscript };
}

test("Antigravity edit_file, write_file, and apply_edits track maintained .do files and enforce Stop review", (t) => {
  const { dir, run, transcript, fullTranscript } = antigravityFixture(t);
  const maintained = path.join(dir, "model.do");
  const scratch = path.join(dir, "tmp", "scratch.do");
  const notes = path.join(dir, "notes.md");

  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: { name: "edit_file", args: { Path: notes, Target: "a", Replacement: "b" } } }), {});
  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: { name: "write_file", args: { Path: scratch, Content: "* tmp\n" } } }), {});
  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: { name: "mcp_agy-fast_fast_apply_edits", args: { dryRun: true, edits: [{ path: maintained, hunks: [{ target: "* a", replacement: "* b" }] }] } } }), {});
  assert.deepEqual(run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", last_assistant_message: "No maintained edits." }), {});

  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: { name: "edit_file", args: { Path: maintained, Target: "* old", Replacement: "* new" } } }), {});
  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: { name: "mcp_agy-fast_fast_apply_edits", args: { dryRun: false, edits: [{ path: "model.do", hunks: [{ target: "* new", replacement: "* newer\n* extra" }] }] } } }), {});

  // Compact transcript is truncated, while transcript_full.jsonl holds the complete reply.
  fs.writeFileSync(transcript, JSON.stringify({ type: "PLANNER_RESPONSE", content: "Changed model.do...", truncated_fields: ["content"] }) + "\n");
  fs.writeFileSync(fullTranscript, [
    { type: "USER_INPUT", content: "Edit model.do" },
    { type: "PLANNER_RESPONSE", content: "Editing...", tool_calls: [{ name: "edit_file" }] },
    { type: "PLANNER_RESPONSE", content: `Changed model.do.\n\`\`\`diff\n-* old\n+* newer\n* extra\n\`\`\`\nmodel.do: +3 -2 (net +1)\n\n${confirmedLine}` },
  ].map((row) => JSON.stringify(row)).join("\n") + "\n");

  assert.deepEqual(run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL" }), {});

  // Missing diff/review returns decision: "continue", while continuationActive or USER_CANCELED exits cleanly.
  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: { name: "edit_file", args: { Path: maintained, Target: "* a", Replacement: "* b" } } }), {});
  const blocked = run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", last_assistant_message: "Changed model.do." });
  assert.equal(blocked.decision, "continue");
  assert.match(blocked.reason, /Read the changed blocks/);

  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: { name: "edit_file", args: { Path: maintained, Target: "* a", Replacement: "* b" } } }), {});
  assert.deepEqual(run({ hookEventName: "Stop", continuationActive: true, terminationReason: "NO_TOOL_CALL", last_assistant_message: "Changed model.do." }), {});

  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: { name: "edit_file", args: { Path: maintained, Target: "* a", Replacement: "* b" } } }), {});
  assert.deepEqual(run({ hookEventName: "Stop", terminationReason: "USER_CANCELED", last_assistant_message: "Changed model.do." }), {});

  // New file via write_file needs no diff, only review confirmation.
  const newDo = path.join(dir, "new_model.do");
  assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall: { name: "write_file", args: { Path: newDo, Content: "* created\n" } } }), {});
  const missingReview = run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", last_assistant_message: "Created new_model.do." });
  assert.equal(missingReview.decision, "continue");
  assert.ok(missingReview.reason.includes(newDo));
  assert.doesNotMatch(missingReview.reason, /missing \.do file diffs/);
  for (const toolCall of [
    { name: "write_file", args: { Path: maintained, Content: "* overwritten\n", Overwrite: true } },
    { name: "mcp_agy-fast_fast_apply_edits", args: { edits: [{ path: "model.do", hunks: [{ target: "* a", replacement: "* b" }] }] } },
  ]) {
    assert.deepEqual(run({ hookEventName: "PostToolUse", toolCall }), {});
    const result = run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", last_assistant_message: "Updated model.do." });
    assert.equal(result.decision, "continue", toolCall.name);
    assert.ok(result.reason.includes(maintained));
    assert.match(result.reason, /missing \.do file diffs/);
  }
});

test("Antigravity ordinary shell calls have no post-hook decision or review state", (t) => {
  const { dir, run, transcript } = antigravityFixture(t);
  const calls = [
    ...["python --version", "where.exe python", "xelatex"].map((CommandLine) => ({ name: "run_command", args: { CommandLine } })),
    { name: "mcp_agy-fast_fast_run_checks", args: { commands: [{ command: "python --version" }] } },
  ];
  fs.writeFileSync(transcript, JSON.stringify({ type: "PLANNER_RESPONSE", step_index: 1,
    created_at: new Date(Date.now() - 5000).toISOString(), tool_calls: calls }) + "\n");
  fs.writeFileSync(path.join(dir, "model.do"), "* unrelated recent edit\n");
  for (const [index, toolCall] of calls.entries()) {
    assert.deepEqual(run({ hookEventName: "PostToolUse", stepIdx: index + 2, toolCall }), {});
  }
  assert.equal(fs.existsSync(path.join(dir, "data")), false);
  assert.deepEqual(run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", last_assistant_message: "Checked tool versions." }), {});
});

test("Antigravity shell post hooks track .do changes since the matching planner step", (t) => {
  const { dir, run, transcript } = antigravityFixture(t);
  const runDir = path.join(dir, "code");
  fs.mkdirSync(runDir);
  const changed = path.join(runDir, "model.do");
  const unchanged = path.join(runDir, "read_only.do");
  const calls = [
    { name: "run_command", args: { Cwd: runDir, CommandLine: "python fix.py model.do read_only.do" } },
    { name: "mcp_agy-fast_fast_run_checks", args: { cwd: dir, commands: [
      { command: "python --version" }, { cwd: "code", command: "python fix.py model.do read_only.do" },
    ] } },
  ];
  const since = new Date(Date.now() - 5000);
  const old = new Date(since.getTime() - 60000);
  fs.writeFileSync(unchanged, "* read-only model\n");
  fs.utimesSync(unchanged, old, old);
  const stop = () => run({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", last_assistant_message: "Updated model.do." });

  for (const toolCall of calls) {
    fs.writeFileSync(transcript, [
      { type: "PLANNER_RESPONSE", step_index: 1, created_at: old.toISOString(), tool_calls: [toolCall] },
      { type: "PLANNER_RESPONSE", step_index: 4, created_at: since.toISOString(), tool_calls: [toolCall] },
      { type: "GENERIC", step_index: 5, created_at: new Date().toISOString() },
      { type: "PLANNER_RESPONSE", step_index: 6, created_at: new Date().toISOString() },
    ].map((row) => JSON.stringify(row)).join("\n") + "\n");
    fs.writeFileSync(changed, "regress y x\n* updated\n");
    fs.utimesSync(changed, since.getTime() / 1000 + 1, since.getTime() / 1000 + 1);
    const post = { hookEventName: "PostToolUse", stepIdx: 5, toolCall };
    assert.deepEqual(run({ ...post, error: "exit status 1" }), {});
    assert.deepEqual(stop(), {});
    assert.deepEqual(run(post), {});
    const result = stop();
    assert.equal(result.decision, "continue", toolCall.name);
    assert.ok(result.reason.includes(changed));
    assert.ok(!result.reason.includes(unchanged));
    assert.deepEqual(stop(), {});
  }
});
