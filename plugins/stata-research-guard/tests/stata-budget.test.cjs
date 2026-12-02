"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const cli = path.join(__dirname, "../scripts/stata-equivalence.cjs");

test("preflight totals inputs and refuses a known time or size overrun before looking for Stata", t => {
  const temporary = fs.realpathSync(os.tmpdir());
  const project = fs.mkdtempSync(path.join(temporary, "stata-budget-test-"));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const model = "clear\n", proposal = "* same input\nclear\n";
  fs.writeFileSync(path.join(project, "model.do"), model);
  const input = path.join(project, "data");
  fs.mkdirSync(input);
  fs.writeFileSync(path.join(input, "records.csv"), "x\n1\n");
  fs.writeFileSync(path.join(input, "auth.json"), "private configuration");
  for (const options of [["--max-input-mib", "0"], ["--max-seconds", "3", "--expected-seconds", "2"], ["--max-seconds", "0"]]) {
    const run = spawnSync(process.execPath, [cli, "--project", project, "--include", "data", "--json", ...options], {
      input: proposal, encoding: "utf8", env: { ...process.env, STATA_EXE: path.join(project, "unavailable.exe") },
    });
    const result = JSON.parse(run.stdout);
    assert.equal(run.status, 2);
    assert.equal(result.status, "budget-exceeded", run.stdout);
    assert.equal(result.stataLaunches, 0);
    assert.equal(result.budget.filesPerSide, 2);
    assert.equal(result.budget.inputBytes, Buffer.byteLength(proposal) + 4);
    assert.equal(result.budget.twoCopyBytes, Buffer.byteLength(proposal + model) + 8);
    assert.match(run.stderr, /Preflight: .*input bytes/);
    assert.equal(fs.readFileSync(path.join(project, "model.do"), "utf8"), model);
  }
});
