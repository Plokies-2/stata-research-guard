"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

test("compares live sample membership even with identical coefficients and N", t => {
  const source = "clear\nset obs 8\ngen x = mod(_n-1,4)\ngen y = x^2\nreg y x if _n <= 4\nestimates store fit\n";
  const { receipt } = run(fixture(t), source, source.replace("<=", ">"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "different", JSON.stringify(receipt));
  // Stata can also include the stored sample indicator in returned data.
  assert.deepEqual(receipt.differences.filter(line => line.startsWith("estimate ")).sort(), ["estimate active: e(sample) differs", "estimate memory:fit: e(sample) differs"]);
});

test("detects different live samples with no stored fit or other changed output", t => {
  const source = "clear\nset obs 8\ngen x = mod(_n-1,4)\ngen y = x^2\nreg y x if _n <= 4\nassert e(sample)==(_n <= 4)\n";
  const { receipt } = run(fixture(t), source, source.replaceAll("<=", ">"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.deepEqual(receipt.differences, ["estimate active: e(sample) differs"]);
});

test("compares model macros and ignores only XLSX packaging differences", t => {
  const source = "clear\nset obs 8\ngen x = _n\ngen y = x^2\nclonevar z = y\nreg y x\nexport excel using out.xlsx, replace\n";
  const { receipt } = run(fixture(t), source, source.replace("reg y", "reg z"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.deepEqual(receipt.differences, ["estimate active: e(depvar) differs"]);
});

const script = path.join(__dirname, "../scripts/stata-equivalence.cjs");

function fixture(t) {
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "stata-check-tests-"));
  t.after(() => {
    assert.equal(fs.realpathSync(scratch), scratch);
    fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 2 });
  });
  const project = path.join(scratch, "paper project");
  const temporary = path.join(scratch, "temp");
  fs.mkdirSync(project);
  fs.mkdirSync(temporary);
  const before = path.join(project, "model with spaces.do");
  const entry = path.join(project, "run all.do");
  const instructions = `do "model with spaces.do" "sensor inputs.csv"\n`;
  fs.writeFileSync(entry, instructions);
  fs.writeFileSync(path.join(project, "sensor inputs.csv"), "x,y\n1,3\n2,4\n3,8\n4,9\n5,12\n");
  return { project, temporary, before, entry, instructions };
}

function run(f, source, proposed, extra = [], {
  preload, entry = "run all.do", target = "model with spaces.do", ...runner
} = {}) {
  fs.writeFileSync(f.before, source);
  const projectEntries = fs.readdirSync(f.project, { recursive: true });
  const nodeArgs = preload ? ["--require", preload] : [];
  const result = spawnSync(process.execPath, [...nodeArgs, script, "--json", "--before", f.before, "--after", "-",
    "--project", f.project, "--entry", entry, "--target", target,
    "--include", "sensor inputs.csv", ...extra], {
    input: proposed,
    encoding: "utf8",
    env: { ...process.env, TMPDIR: f.temporary, TMP: f.temporary, TEMP: f.temporary, ...runner },
    timeout: 180000,
  });
  assert.ifError(result.error);
  assert.ok(result.stdout, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.equal(fs.readFileSync(f.before, "utf8"), source);
  assert.equal(fs.readFileSync(f.entry, "utf8"), f.instructions);
  assert.deepEqual(fs.readdirSync(f.project, { recursive: true }), projectEntries);
  assert.deepEqual(fs.readdirSync(f.temporary), []);
  return { code: result.status, receipt };
}

test("CLI preflight protects preferences shared by later Stata sessions", t => {
  const f = fixture(t);
  const unavailable = { STATA_EXE: path.join(f.temporary, "no-stata") };
  const local = 'set level 90\nset more off\ndisplay "set scheme economist, permanently"\n';
  for (const setting of ["set level 90, permanently", "se l 90, perm", "quietly set more off, perm", "if 1 set scheme economist, perm"]) {
    const { receipt } = run(f, local, local + setting + "\n", [], unavailable);
    assert.match(receipt.reason, /Permanent Stata setting.*:4\b/);
    assert.equal(receipt.stataLaunches, 0);
  }
  assert.match(run(f, local, local, [], unavailable).receipt.reason, /Stata executable unavailable/);
});

test("CLI preflight rejects a root-relative write joined to a possibly empty directory", t => {
  const f = fixture(t);
  const suffix = path.join(path.dirname(f.project), "sibling.txt").replaceAll("\\", "/").replace(/^[A-Za-z]:/, "");
  const folder = "`folder'";
  for (const expression of [`"${folder}${suffix}"`, `"${folder}" + "${suffix}"`]) {
    const write = `local folder ""\ndi filewrite(${expression}, "changed", 1)\n`;
    const { code, receipt } = run(f, "clear\n", write, [], { STATA_EXE: path.join(f.temporary, "no-stata") });
    assert.equal(code, 2);
    assert.match(receipt.reason, /(?:Empty directory macro|External path or process command).*:2/);
    assert.equal(receipt.stataLaunches, 0);
  }
});

test("CLI preflight rejects abbreviated and unknown external writes before either Stata run", t => {
  const f = fixture(t);
  const marker = path.join(path.dirname(f.project), "sibling marker.dta");
  fs.writeFileSync(marker, "unchanged");
  for (const command of ["save", "sa", "#d ;\n* comment; sa", "rm", "translate in.txt", "custom using"]) {
    const external = `${command} "${marker.replaceAll("\\", "/")}", replace${command.startsWith("#") ? ";" : ""}\n`;
    const { code, receipt } = run(f, "clear\n", external);
    assert.equal(code, 2, command);
    assert.match(receipt.reason, /External path or process command/);
    assert.equal(receipt.stataLaunches, 0);
    assert.equal(fs.readFileSync(marker, "utf8"), "unchanged");
  }
});

const base = `version 18
clear all
args input_file
quietly import delimited using "\`input_file'", clear
quietly regress y x
estimates store trend
quietly estimates save "stored model.ster", replace
quietly scatter y x, title("Sensor readings")
quietly graph export "sensor plot.png", replace width(400)
quietly export delimited using "result table.csv", replace
`;

test("matches original caller, graph, returned data, named and saved estimates", t => {
  const f = fixture(t);
  const { code, receipt } = run(f, base, `* Existing analysis.\n${base}`);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 0, JSON.stringify(receipt));
  assert.equal(receipt.status, "equivalent");
  assert.deepEqual(receipt.inspected.before, {
    exports: ["result table.csv", "sensor plot.png"],
    estimates: ["active", "file:stored model.ster", "memory:trend"],
    deleted: [], data: { rows: 5, columns: 3 },
  });
  assert.deepEqual(receipt.inspected.after, receipt.inspected.before);
});


test("detects a changed saved fit and graph while comparing unchanged active state", t => {
  const f = fixture(t);
  const edited = base
    .replace('quietly estimates save "stored model.ster", replace', [
      "preserve",
      "quietly replace y = y + 2 * x in 1",
      "quietly regress y x",
      'quietly estimates save "stored model.ster", replace',
      "restore",
      "quietly estimates restore trend",
    ].join("\n"))
    .replace("Sensor readings", "Alternate title");
  const { code, receipt } = run(f, base, edited);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 1, JSON.stringify(receipt));
  assert.equal(receipt.status, "different");
  assert.ok(receipt.differences.includes("estimate file:stored model.ster: e(b) values differ"));
  assert.ok(receipt.differences.includes("estimate file:stored model.ster: e(V) values differ"));
  assert.ok(receipt.differences.includes("export sensor plot.png: bytes differ"));
  assert.ok(!receipt.differences.some(line => line.includes("active") || line.includes("returned data")));
});

test("compares live and frozen GPH drawings and detects missing files", t => {
  const f = fixture(t);
  const source = `clear
set obs 4
generate x = _n
generate y = 2 * x
sleep 1100
scatter y x, title("Readings")
graph save "live plot.gph"
graph save "frozen plot.gph", asis
graph save "second plot.gph"
clear
`;
  const same = run(f, source, source);
  if (same.receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(same.receipt.reason);
  assert.equal(same.code, 0, JSON.stringify(same.receipt));
  assert.equal(same.receipt.status, "equivalent");
  assert.deepEqual(same.receipt.inspected.before.exports, ["frozen plot.gph", "live plot.gph", "second plot.gph"]);
  assert.equal(same.receipt.stataLaunches, 2);

  const changed = run(f, source, source.replace("2 * x", "2 * x + 1").replace('graph save "second plot.gph"\n', ""));
  assert.equal(changed.code, 1, JSON.stringify(changed.receipt));
  assert.equal(changed.receipt.status, "different");
  assert.deepEqual(changed.receipt.differences.sort(), [
    "export frozen plot.gph: graph content differs",
    "export live plot.gph: graph content differs",
    "export second plot.gph: file set differs",
  ]);
});

test("refuses to certify a GPH that Stata cannot open", t => {
  const f = fixture(t);
  const source = 'file open report using "bad.gph", write text\nfile write report "invalid"\nfile close report\n';
  const { code, receipt } = run(f, source, source);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 2, JSON.stringify(receipt));
  assert.match(receipt.reason, /Stata did not complete the result snapshot/);
});

const postedEstimate = `version 18
clear all
program define example_fit, eclass
    tempname b v
    matrix \`b' = (1, 2)
    matrix colnames \`b' = x _cons
    matrix \`v' = (1, 0 \\ 0, 1)
    matrix rownames \`v' = x _cons
    matrix colnames \`v' = x _cons
    ereturn post \`b' \`v', obs(5)
    ereturn local cmd "example_fit"
    ereturn scalar table_stat = 27
    ereturn scalar missing_stat = .a
    ereturn scalar removed_stat = 3
end
quietly example_fit
estimates store trend
quietly estimates save "stored model.ster", replace
`;

const postedModels = ["active", "memory:trend", "file:stored model.ster"];

function appendedEstimate(slopes) {
  const first = postedEstimate
    .replace("    tempname b v", "    args slope\n    tempname b v")
    .replace("= (1, 2)", "= (`slope', 2)")
    .replace("quietly example_fit\n", `quietly example_fit ${slopes[0]}\n`);
  const appended = slopes.slice(1).map(slope =>
    `quietly example_fit ${slope}\nquietly estimates save "stored model.ster", append\n`);
  return first + appended.join("") + "quietly estimates restore trend\n";
}

function mockSavedEstimateRunner() {
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const path = require("node:path");
  const modelsBySide = JSON.parse(process.env.SRG_TEST_SAVED_MODELS);
  require("node:child_process").spawnSync = (_executable, [_mode, _do, driver], { cwd, env }) => {
    const side = path.basename(cwd);
    const evidence = env.STATATMP;
    const write = (name, contents) => fs.writeFileSync(path.join(evidence, name), contents);
    fs.writeFileSync(path.join(cwd, "stored model.ster"), side);
    write("entry.txt", "0\t0\t0\n");
    write("active.txt", "none\n");
    write("returned.txt", "none\n");
    write("stored.txt", "\n");
    if (side === "after") {
      const source = fs.readFileSync(path.join(cwd, driver), "utf8");
      assert.match(source, /local saved_count = r\(nestresults\)/);
      assert.match(source, /forvalues saved_position = 1\/`saved_count'/);
      assert.match(source, /_p "`saved_stem'-`saved_position'\.txt"/);
      const root = path.dirname(cwd);
      for (const [snapshotSide, slopes] of Object.entries(modelsBySide)) {
        const modelFile = path.join(root, snapshotSide, "stored model.ster").replaceAll("\\", "/");
        assert.ok(source.includes(`quietly estimates describe using "${modelFile}"`));
        assert.ok(source.includes(`quietly estimates use "${modelFile}", number(\`saved_position')`));
        const directory = path.join(root, `${snapshotSide}-evidence`);
        fs.writeFileSync(path.join(directory, "saved-0-count.txt"), `${slopes.length}\n`);
        slopes.forEach((slope, index) => {
          fs.writeFileSync(path.join(directory, `saved-0-${index + 1}.txt`),
            `estimate\nscalar\tN\t5\nmatrix\tb\ty\tx\t1\t1\n${slope}\nmatrix\tV\tx\tx\t1\t1\n1\n`);
        });
      }
    }
    write("complete.txt", "ok\n");
    return { status: 0 };
  };
}

for (const { label, after, differences } of [
  { label: "detects a change only in the second saved model", after: [1, 3],
    differences: ["estimate file:stored model.ster#2: e(b) values differ"] },
  { label: "detects a change only in the number of saved models", after: [1],
    differences: ["estimate file:stored model.ster#2: estimate set differs"] },
  { label: "matches both models in an appended file", after: [1, 2], differences: [] },
]) {
  const before = [1, 2];
  function check({ code, receipt }) {
    assert.equal(code, differences.length ? 1 : 0, JSON.stringify(receipt));
    assert.equal(receipt.status, differences.length ? "different" : "equivalent");
    assert.deepEqual(receipt.differences ?? [], differences);
    for (const [side, slopes] of Object.entries({ before, after })) {
      assert.deepEqual(receipt.inspected[side].estimates.filter(name => name.startsWith("file:")),
        slopes.map((_slope, index) => `file:stored model.ster#${index + 1}`));
    }
  }

  test(`${label} from saved evidence`, t => {
    const f = fixture(t);
    const preload = path.join(f.temporary, "..", "mock-stata.cjs");
    fs.writeFileSync(preload, `(${mockSavedEstimateRunner.toString()})();\n`);
    check(run(f, appendedEstimate(before), appendedEstimate(after), [], {
      preload,
      STATA_EXE: process.execPath,
      SRG_TEST_SAVED_MODELS: JSON.stringify({ before, after }),
    }));
  });

  test(`${label} with Stata`, t => {
    const result = run(fixture(t), appendedEstimate(before), appendedEstimate(after));
    if (result.receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(result.receipt.reason);
    check(result);
  });
}

test("detects a changed eclass scalar in the active, stored and saved estimates", t => {
  const f = fixture(t);
  const proposal = postedEstimate.replace("table_stat = 27", "table_stat = 28");
  const { code, receipt } = run(f, postedEstimate, proposal);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 1, JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, postedModels.map(name => `estimate ${name}: e(table_stat) differs (27 → 28)`));
});

test("distinguishes absent, ordinary-missing and extended-missing stored scalars", t => {
  const f = fixture(t);
  const proposal = postedEstimate.replace("missing_stat = .a", "missing_stat = .b").replace("removed_stat = 3", "added_stat = .");
  const { code, receipt } = run(f, postedEstimate, proposal);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 1, JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, postedModels.flatMap(name => [
    `estimate ${name}: e(added_stat) differs (absent → .)`,
    `estimate ${name}: e(missing_stat) differs (.a → .b)`,
    `estimate ${name}: e(removed_stat) differs (3 → absent)`,
  ]));
});

for (const exponent of [-18, 160]) test("scales covariance tolerance at 1e" + exponent, t => {
  const source = postedEstimate.replace("= (1, 0 \\ 0, 1)", "= (1e" + exponent + ", 0 \\ 0, 1)");
  const { receipt } = run(fixture(t), source, source.replace("1e" + exponent, "4e" + exponent));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.deepEqual(receipt.differences, postedModels.map(name => `estimate ${name}: e(V) values differ`));
});

test("detects coefficient changes below the covariance tolerance", t => {
  const f = fixture(t);
  const proposal = postedEstimate.replace("= (1, 2)", "= (1.0000000000005, 2)")
    .replace("= (1, 0 \\ 0, 1)", "= (1.0000000000005, 0 \\ 0, 1)");
  const { code, receipt } = run(f, postedEstimate, proposal);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 1, JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, postedModels.map(name => `estimate ${name}: e(b) values differ`));
});

const postedSummary = `version 18
clear all
program define example_summary, eclass
    tempname b V table
    matrix \`b' = (1, 2)
    matrix \`V' = (1, 0 \\ 0, 1)
    matrix colnames \`b' = x y
    matrix rownames \`V' = x y
    matrix colnames \`V' = x y
    ereturn post
    ereturn local cmd "example_summary"
    matrix \`table' = (10, .a \\ 20, .)
    matrix rownames \`table' = groups:first groups:second
    matrix colnames \`table' = sensor:x sensor:y
    ereturn matrix mean = \`table', copy
    ereturn matrix sd = \`table', copy
    ereturn matrix p50 = \`table'
end
quietly example_summary
estimates store trend
quietly estimates save "stored model.ster", replace
`;

test("compares all e() matrix values, stripes and dimensions without e(b), e(V) or e(N)", t => {
  const f = fixture(t);
  const same = run(f, postedSummary, postedSummary);
  if (same.receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(same.receipt.reason);
  assert.equal(same.code, 0, JSON.stringify(same.receipt));
  assert.deepEqual(same.receipt.inspected.before.estimates, [...postedModels].sort());
  const proposal = postedSummary.replace("10, .a", "10, .b")
    .replace("    ereturn matrix sd", "    matrix colnames `table' = sensor:y sensor:x\n    ereturn matrix sd")
    .replace("    ereturn matrix p50", "    matrix `table' = (10, 20)\n    ereturn matrix p50");
  const { code, receipt } = run(f, postedSummary, proposal);
  assert.equal(code, 1, JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, postedModels.flatMap(name => [
    `estimate ${name}: e(mean) values differ`,
    `estimate ${name}: e(p50) names, order or dimensions differ`,
    `estimate ${name}: e(sd) names, order or dimensions differ`,
  ]));
});

test("compares absence of e(b), e(V), and other e() matrices independently", t => {
  const f = fixture(t);
  const bOnly = postedSummary.replace("ereturn post\n", "ereturn post `b'\n")
    .replace("    ereturn matrix p50 = `table'\n", "");
  const { code, receipt } = run(f, postedSummary, bOnly);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 1, JSON.stringify(receipt));
  for (const name of postedModels) {
    assert.ok(receipt.differences.includes(`estimate ${name}: e(b) differs (absent → present)`));
    assert.ok(receipt.differences.includes(`estimate ${name}: e(p50) differs (present → absent)`));
  }
  assert.ok(!receipt.differences.some(line => line.includes("e(V)")));
  const withV = run(f, bOnly, bOnly.replace("ereturn post `b'", "ereturn post `b' `V'"));
  assert.equal(withV.code, 1, JSON.stringify(withV.receipt));
  assert.equal(withV.receipt.status, "different", JSON.stringify(withV.receipt));
  assert.ok(withV.receipt.differences, JSON.stringify(withV.receipt));
  for (const name of postedModels) {
    assert.ok(withV.receipt.differences.includes(`estimate ${name}: e(V) differs (absent → present)`));
  }
});

test("compares installed estpost summarize results in memory and on disk", t => {
  const f = fixture(t);
  const source = `version 18
clear all
capture which estpost
if _rc exit 199
args input_file
quietly import delimited using "\`input_file'", clear
preserve
quietly estpost summarize x y, detail
restore
estimates store trend
quietly estimates save "stored model.ster", replace
`;
  const same = run(f, source, source);
  if (same.receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(same.receipt.reason);
  if (same.receipt.runs?.before.rc === 199) return t.skip("estpost unavailable");
  assert.equal(same.code, 0, JSON.stringify(same.receipt));
  assert.deepEqual(same.receipt.inspected.before.estimates, [...postedModels].sort());
  const changed = run(f, source, source.replace("preserve\n", "preserve\nquietly replace y = y + 1\n"));
  assert.equal(changed.code, 1, JSON.stringify(changed.receipt));
  for (const name of postedModels) {
    assert.ok(changed.receipt.differences.includes(`estimate ${name}: e(mean) values differ`));
    assert.ok(changed.receipt.differences.includes(`estimate ${name}: e(p50) values differ`));
  }
  assert.ok(!changed.receipt.differences.some(line => line.includes("returned data")));
});

test("calls out changed or lost r() scalars without treating every last diagnostic as a requested output", t => {
  const f = fixture(t);
  const setup = "clear\nset obs 3\ngen x = _n\n";
  const original = setup + "quietly count if x > 3\n";
  const changed = run(f, original, setup + "quietly count\n").receipt;
  if (changed.reason?.startsWith("Stata executable unavailable")) return t.skip(changed.reason);
  assert.equal(changed.status, "equivalent", JSON.stringify(changed));
  assert.deepEqual(changed.notes, ["returned r(N): 0 -> 3"]);
  const dropped = run(f, original, setup + "return clear\n").receipt;
  assert.deepEqual(dropped.notes, ["returned r(N): 0 -> absent"]);
  const same = run(f, original, setup + "quietly count if missing(x)\n").receipt;
  assert.equal(same.notes, undefined);
});

test("detects returned metadata and excludes project logs", t => {
  const f = fixture(t);
  const logSource = 'clear\nquietly set obs 2\ngenerate x = _n\nlog using "commands.log", text replace\nlist x\nlog close\n';
  const edited = logSource.replace("log close", 'label variable x "Measurement"\nlog close');
  const { code, receipt } = run(f, logSource, edited);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 1, JSON.stringify(receipt));
  assert.ok(receipt.differences.includes("returned data values or metadata differ"));
  assert.equal(receipt.logsCompared, false);
  assert.ok(!receipt.differences.some(line => line.includes("commands.log")));
  assert.ok(!receipt.differences.some(line => line.startsWith("export ")));
});

test("does not approve an empty run or hide the original entry error", t => {
  const f = fixture(t);
  const empty = run(f, "clear all\n", "clear all\n");
  if (empty.receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(empty.receipt.reason);
  assert.equal(empty.code, 2, JSON.stringify(empty.receipt));
  assert.match(empty.receipt.reason, /No exported files, file deletions, estimates or returned data/);
  const failed = run(f, "clear all\n", "error 111\n");
  assert.equal(failed.code, 1, JSON.stringify(failed.receipt));
  assert.equal(failed.receipt.status, "different");
  assert.match(failed.receipt.reason, /r\(0\) before and r\(111\) after/);
});


test("identifies an analysis with only logs and display as unmeasured", t => {
  const f = fixture(t);
  const source = 'file open out using "paper.log", write text replace\nfile write out "27" _n\nfile close out\n';
  const runResult = run(f, source, source.replace('"27"', '"28"'));
  if (runResult.receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(runResult.receipt.reason);
  assert.equal(runResult.code, 2, JSON.stringify(runResult.receipt));
  assert.equal(runResult.receipt.logsCompared, false);
});

test("detects changed returned values and extended missing codes with identical metadata", t => {
  const f = fixture(t);
  const source = "clear\nquietly set obs 2\nquietly generate double rating = 1\nquietly replace rating = .a in 2\n";
  const { code, receipt } = run(f, source, source.replace(".a in 2", ".b in 2"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 1, JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, ["returned data values or metadata differ"]);
});

test("refuses visible external writes and incomplete setup", t => {
  const f = fixture(t);
  const external = run(f, "clear all\n", 'save "C:/outside/project.dta", replace\n');
  assert.equal(external.code, 2, JSON.stringify(external.receipt));
  assert.match(external.receipt.reason, /External path/);
  const traversal = run(f, "clear all\n", 'save "../outside.dta", replace\n');
  assert.equal(traversal.code, 2);
  assert.match(traversal.receipt.reason, /External path/);
  const missing = run(f, "clear all\n", "clear all\n", [], { STATA_EXE: path.join(f.project, "missing.exe") });
  assert.equal(missing.code, 2);
  assert.match(missing.receipt.reason, /Stata executable unavailable/);
});

test("copies project packages unchanged without source-checking them", t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.project, "rowend.ado"),
    "program rowend, rclass\n  local end \\\\\\\n  return local end `\"`end'\"'\nend\n");
  const source = "clear\nrowend\nquietly set obs 1\ngenerate str3 ending = r(end)\n";
  const { code, receipt } = run(f, source, source, ["--include", "rowend.ado"]);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 0, JSON.stringify(receipt));
  assert.equal(receipt.status, "equivalent");
});

test("a failing relative entry selects repair and reports file names", t => {
  const f = fixture(t);
  const proposal = 'clear\nquietly set obs 2\ngenerate byte reading = _n\nexport delimited using "results table.csv", replace\n';
  const { code, receipt } = run(f, 'use "unavailable.dta", clear\n', proposal);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 0, JSON.stringify(receipt));
  assert.equal(receipt.status, "failure-cleared");
  assert.deepEqual(receipt.runs.before, { rc: 601, artifacts: [] });
  assert.deepEqual(receipt.runs.after, { rc: 0, artifacts: ["results table.csv"] });
  assert.equal(receipt.stataLaunches, 2);
});

test("entries start with independent session and ado settings", t => {
  const f = fixture(t);
  const source = 'clear all\nquietly set obs 1\ngenerate long original_width = c(linesize)\nset linesize 211\nadopath ++ "not-shared-across-entrypoints"\n';
  const { code, receipt } = run(f, source, source);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 0, JSON.stringify(receipt));
  assert.equal(receipt.status, "equivalent");
  assert.equal(receipt.stataLaunches, 2);
});

test("both copies run the root profile once at Stata startup", t => {
  const f = fixture(t);
  const profile = path.join(f.project, "profile.do");
  const startup = `assert "$startup_runs" == ""
global startup_runs 1
quietly import delimited using "sensor inputs.csv", clear
quietly xtset x
set scheme s2color
`;
  fs.writeFileSync(profile, startup);
  const source = `assert "$startup_runs" == "1"
assert _N == 5
quietly xtset
assert "\`r(panelvar)'" == "x"
assert "\`c(scheme)'" == "s2color"
`;
  for (const extra of [[], ["--include", "profile.do"]]) {
    const { code, receipt } = run(f, source, source, extra);
    if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
    assert.equal(code, 0, JSON.stringify(receipt));
    assert.equal(receipt.status, "equivalent");
    assert.equal(receipt.stataLaunches, 2);
    assert.equal(receipt.budget.filesPerSide, 4);
    assert.deepEqual(receipt.inspected.before.exports, []);
    assert.deepEqual(receipt.inspected.before.data, { rows: 5, columns: 2 });
    assert.equal(fs.readFileSync(profile, "utf8"), startup);
  }
});

test("checks root profile source and still refuses other startup files and startup entry points", t => {
  const f = fixture(t);
  const profile = path.join(f.project, "profile.do");
  const source = "clear\n";
  function refused(extra, reason, options) {
    const { code, receipt } = run(f, source, source, extra, options);
    assert.equal(code, 2, JSON.stringify(receipt));
    assert.match(receipt.reason, reason);
    assert.equal(receipt.stataLaunches, 0);
  }
  for (const unsafe of ['use "/external/input.dta"', "quietly shell echo test"]) {
    fs.writeFileSync(profile, unsafe + "\n");
    refused([], /External path or process command in profile\.do:1/);
  }
  fs.writeFileSync(profile, "* Safe startup\n");
  for (const key of ["entry", "target"]) {
    refused([], /Stata startup files cannot be used as the entry or target/, { [key]: "profile.do" });
  }
  const nested = path.join(f.project, "nested");
  fs.mkdirSync(nested);
  fs.writeFileSync(path.join(nested, "profile.do"), "* Nested startup\n");
  fs.writeFileSync(path.join(f.project, "sysprofile.do"), "* System startup\n");
  refused(["--include", "nested"], /Stata startup files are not copied/);
  refused(["--include", "sysprofile.do"], /Stata startup files are not copied/);
});

test("repair distinguishes unchanged failure, absent failure, and an unaliased path", t => {
  const f = fixture(t);
  const persistent = run(f, "error 111\n", "error 111\n", ["--repair"]);
  if (persistent.receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(persistent.receipt.reason);
  assert.equal(persistent.code, 1, JSON.stringify(persistent.receipt));
  assert.equal(persistent.receipt.status, "still-fails");
  assert.match(persistent.receipt.reason, /Both entries returned r\(111\)/);
  const noFailure = run(f, "clear all\n", "clear all\n", ["--repair"]);
  assert.equal(noFailure.code, 1);
  assert.equal(noFailure.receipt.status, "failure-not-reproduced");
  const refused = run(f, 'cd "C:/external/old-project"\n', "clear all\n", ["--repair"]);
  assert.equal(refused.code, 2);
  assert.match(refused.receipt.reason, /External path/);
});

test("accepts identical DTA contents with different native header timestamps", t => {
  const f = fixture(t);
  const source = `clear
quietly set obs 2
quietly generate long id = _n
sort id
quietly save "snapshot.dta"
local yr = year(daily(c(current_date), "DMY"))
quietly filefilter "snapshot.dta" "published.dta", from("\`yr'") to("1981")
assert r(occurrences) == 1
erase "snapshot.dta"
clear
`;
  const { code, receipt } = run(f, source, source.replace('"1981"', '"1982"'));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 0, JSON.stringify(receipt));
  assert.deepEqual(receipt.inspected.before.exports, ["published.dta"]);
});

test("compares each saved DTA's values, schema, sorted-by state and label definitions", t => {
  const f = fixture(t);
  const edits = {
    values: "replace reading = .b in 1",
    order: "order grade",
    names: "rename reading score",
    type: "recast double id",
    format: "format reading %12.5f",
    sort: "sort grade",
    unit: 'label variable reading "Seconds"',
    binding: "label values grade .",
    labelmap: 'label define codes 2 "Other", modify',
    characteristic: 'char reading[units] "seconds"',
  };
  const make = change => [
    "clear",
    "input long id double reading byte grade",
    "1 .a 1",
    "2 5.75 2",
    "end",
    'label define codes 1 "Low" 2 "High"',
    "label values grade codes",
    "sort id",
    ...Object.entries(edits).flatMap(([name, command]) =>
      ["preserve", ...(change ? [command] : []), `quietly save "${name}.dta"`, "restore"]),
    "clear", "",
  ].join("\n");
  const { code, receipt } = run(f, make(false), make(true));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 1, JSON.stringify(receipt));
  assert.deepEqual(receipt.differences.sort(), Object.keys(edits).map(name => `export ${name}.dta: data values or metadata differ`).sort());
});


test("the caller can use an unattached label even when the ordinary saved DTA omits it", t => {
  const f = fixture(t);
  const source = 'clear\nset obs 2\ngen byte arm=_n\nlabel define treatment 1 "Control" 2 "Intervention"\nsave result, replace\n';
  const edited = source.replace('1 "Control" 2 "Intervention"', '1 "Intervention" 2 "Control"');
  const { receipt } = run(f, source, edited);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "different", JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, ["returned data values or metadata differ"]);
  const cleared = run(f, source + "clear\n", edited + "clear\n");
  assert.equal(cleared.receipt.status, "equivalent", JSON.stringify(cleared.receipt));
});

test("compares columns and labels in zero-observation DTA files", t => {
  const f = fixture(t);
  const source = 'clear\ngenerate long id = .\nlabel variable id "Group"\nquietly save "empty.dta"\nclear\n';
  const same = run(f, source, source);
  if (same.receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(same.receipt.reason);
  assert.equal(same.code, 0, JSON.stringify(same.receipt));
  const changed = run(f, source, source.replace('"Group"', '"Region"'));
  assert.equal(changed.code, 1, JSON.stringify(changed.receipt));
  assert.deepEqual(changed.receipt.differences, ["export empty.dta: data values or metadata differ"]);
});

test("does not certify matching invalid DTA files", t => {
  const f = fixture(t);
  const source = 'clear\nfile open report using "bad.dta", write text\nfile write report "invalid"\nfile close report\n';
  const { code, receipt } = run(f, source, source);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(code, 2, JSON.stringify(receipt));
  assert.match(receipt.reason, /Stata did not complete the result snapshot/);
});

test("runs the original absolute-root master in two copies and reports the rewritten line", t => {
  const f = fixture(t);
  const root = f.project.replaceAll("\\", "/");
  f.instructions = `global root "${root}"\ncd "$root"\ndo "model with spaces.do"\n`;
  fs.writeFileSync(f.entry, f.instructions);
  const model = 'clear\nset obs 1\ngenerate byte value = 7\nsave "output.dta", replace\n';
  const refused = run(f, model, model);
  assert.equal(refused.receipt.status, "not-measured");
  assert.equal(refused.receipt.stataLaunches, 0);
  assert.ok(refused.receipt.reason.includes(`--root-alias "${root}"`));
  const { receipt } = run(f, model, "* Same results\n" + model, ["--root-alias", root]);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "equivalent", JSON.stringify(receipt));
  assert.equal(receipt.stataLaunches, 2);
  assert.deepEqual(receipt.rewrites.map(({ side, file, line, from }) => [side, file, line, from]),
    [["before", "run all.do", 1, root], ["after", "run all.do", 1, root]]);
  assert.notEqual(receipt.rewrites[0].to, receipt.rewrites[1].to);
  assert.equal(fs.existsSync(path.join(f.project, "output.dta")), false);
});

test("preflight follows explicitly executed inputs even with a non-do extension", t => {
  const f = fixture(t);
  const marker = path.join(path.dirname(f.project), "sibling marker.txt");
  fs.writeFileSync(marker, "intact");
  const write = 'display filewrite("' + marker.replaceAll("\\", "/") + '","changed",1)\n';
  fs.writeFileSync(path.join(f.project, "step.txt"), write);
  fs.writeFileSync(path.join(f.project, "common.doh"), "run step.txt\n");
  const source = "clear\nset obs 2\ngen x = _n\n";
  for (const entry of ["do step.txt", 'include "common.doh"', 'include "step.txt "', 'run "step.txt."',
    "local cmd do\nif _N == 2 `cmd' step.txt"]) {
    const { code, receipt } = run(f, source, source + entry + "\n",
      ["--include", "common.doh", "--include", "step.txt"]);
    assert.equal(code, 2, JSON.stringify(receipt));
    assert.match(receipt.reason, entry.startsWith("local") ? /dynamic command/ : /External path or process command in step\.txt/);
    assert.equal(receipt.stataLaunches, 0);
    assert.equal(fs.readFileSync(marker, "utf8"), "intact");
  }
  fs.writeFileSync(path.join(f.project, "step.txt"), "display 42\n");
  const { receipt } = run(f, source, source + "include common.doh\n", ["--include", "common.doh", "--include", "step.txt"]);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return;
  assert.equal(receipt.status, "equivalent", JSON.stringify(receipt));
});

test("entry arguments cannot introduce a home directory or parent outside the staged project", t => {
  const f = fixture(t);
  for (const arg of ["~", "~/raw", ".. /outside", "https://example.invalid/data"]) {
    const { receipt } = run(f, "clear\n", "clear\n", ["--arg", arg]);
    assert.equal(receipt.stataLaunches, 0, arg);
    assert.match(receipt.reason, /relative path/);
  }
});

test("identical estimates can report a different absorbed group in active, named and saved e()", t => {
  const f = fixture(t);
  const source = "clear\nset obs 40\ngen id=ceil(_n/4)\nclonevar other=id\ngen x=mod(_n,7)\ngen y=_n + x^2\n" +
    "areg y x, absorb(id)\nestimates store trend\nestimates save \"stored model.ster\", replace\n";
  const { receipt } = run(f, source, source.replace("absorb(id)", "absorb(other)"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.deepEqual(receipt.differences, postedModels.map(name => "estimate " + name + ": e(absvar) differs"));
});

test("compare estimator and display metadata but ignore the command as typed", t => {
  const f = fixture(t);
  const source = postedEstimate.replace('ereturn local cmd "example_fit"',
    'ereturn local cmd "example_fit"\n    ereturn local cmdline "example_fit, fe"\n    ereturn local model fe\n    ereturn local title "Firms"');
  const typed = source.replace("example_fit, fe", "example_fit,  fe");
  const edit = typed.replace("model fe", "model re").replace("Firms", "Industries");
  const { receipt } = run(f, source, edit);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.deepEqual(receipt.differences, postedModels.flatMap(name => ["model", "title"].map(key =>
    "estimate " + name + ": e(" + key + ") differs")));
  assert.equal(run(f, source, typed).receipt.status, "equivalent");
});

test("live sample provenance survives a removed .ster and distinguishes manual resets", t => {
  const f = fixture(t);
  const fit = "clear\nset obs 12\ngen x=mod(_n-1,4)\ngen y=x^2\nreg y x if _n<=4\n";
  const loaded = fit + "estimates save disk, replace\nestimates use disk\nerase disk.ster\n";
  const disk = loaded + "estimates store diskfit\n";
  const { receipt } = run(f, disk, disk);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  for (const name of ["active", "memory:diskfit"]) {
    assert.ok(receipt.notes?.some(line => line.includes(name) && /e\(sample\).*unavailable/.test(line)), JSON.stringify(receipt));
  }
  const manual = loaded + "estimates esample: if _n<=4\n";
  assert.match(run(f, manual, manual).receipt.notes?.join("\n"), /e\(sample\).*user/);
  const removed = fit + "drop in 1/8\n";
  const lost = run(f, removed, removed.replace("_n<=4", "inrange(_n,5,8)")).receipt;
  assert.match(lost.notes?.join("\n"), /e\(sample\).*no marked rows/);
  const partial = fit + "drop in 1/2\n";
  assert.match(run(f, partial, partial).receipt.notes?.join("\n"), /e\(sample\).*e\(N\)/);
  const weighted = fit.replace("reg y x if _n<=4", "gen n=2\nreg y x if _n<=4 [fw=n]");
  const live = run(f, weighted, weighted.replace("reg y x", "regress y c.x")).receipt;
  assert.equal(live.status, "equivalent", JSON.stringify(live));
  assert.doesNotMatch((live.notes ?? []).join("\n"), /e\(sample\)/);
});

test("an explicitly invoked helper shares its bytes across sides and rewrites only when executed", t => {
  const f = fixture(t);
  const root = f.project.replaceAll("\\", "/");
  const original = 'cd "' + root + '"\n';
  const helper = path.join(f.project, "helper.doh");
  fs.writeFileSync(helper, original);
  fs.writeFileSync(path.join(f.project, "step.txt"), "include helper.doh\n");
  const plain = "clear\nset obs 1\ngenerate x=1\n";
  const invoked = plain + "do step.txt\n";
  for (const side of ["after", "before"]) {
    const { receipt } = run(f, side === "before" ? invoked : plain, side === "after" ? invoked : plain,
      ["--include", "helper.doh", "--include", "step.txt", "--root-alias", root]);
    if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
    assert.equal(receipt.status, "equivalent", JSON.stringify(receipt));
    assert.deepEqual(receipt.rewrites.map(r => [r.side, r.file]), [[side, "helper.doh"]]);
    assert.equal(fs.readFileSync(helper, "utf8"), original);
  }
});

test("analytical and probability weighted regress samples lose rows even when e(N) remains fixed", t => {
  const source = "clear\nset obs 20\ngen x=_n\ngen y=mod(x,7)\ngen n=2\n" +
    "reg y x [aw=n]\nestimates store analytical\nreg y x [pw=n]\ndrop in 1/4\n";
  const { receipt } = run(fixture(t), source, source);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "equivalent", JSON.stringify(receipt));
  for (const name of ["active", "memory:analytical"]) {
    assert.ok(receipt.notes?.some(line => line.includes(name) && /e\(sample\).*e\(N\)/.test(line)), JSON.stringify(receipt));
  }
});

test("weight expression spacing is immaterial outside quoted values in all estimate sources", t => {
  const f = fixture(t);
  const source = 'clear\nset obs 32\ngen x=mod(_n,7)\ngen y=_n+x^2\ngen w=mod(_n,3)+1\ngen city="DC"\n' +
    'reg y x [aw=cond(city=="new york",1,w*2)]\nestimates store trend\nestimates save "stored model.ster", replace\n';
  const spaced = source.replace("w*2", "w * 2");
  const { receipt } = run(f, source, spaced);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "equivalent", JSON.stringify(receipt));
  const literal = run(f, source, spaced.replace("new york", "new  york")).receipt;
  assert.deepEqual(literal.differences, postedModels.map(name => "estimate " + name + ": e(wexp) differs"));
});

test("equal surviving fw and iw markers cannot certify different original samples after a drop", t => {
  const f = fixture(t);
  const data = "clear\nset obs 16\ngen x=mod(_n-1,4)\ngen y=x^2\ngen n=2\ngen double fraction=1+_n/23\n";
  const fit = "reg y x if _n<=4 | _n>8 ";
  const before = data + fit + "[fw=n]\nestimates store freq\n" + fit + "[iw=n*2]\nestimates store computed\n" +
    fit + "[iw=n]\ndrop in 1/8\n";
  const { receipt } = run(f, before, before.replaceAll("_n<=4 | _n>8", "_n>4"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "equivalent", JSON.stringify(receipt));
  for (const name of ["active", "memory:freq"]) {
    assert.ok(receipt.notes?.some(note => note.includes(name) && /e\(sample\).*weight total differs/.test(note)),
      JSON.stringify(receipt));
  }
  assert.match(receipt.notes.join("\n"), /memory:computed.*weight total unavailable/);
  assert.doesNotMatch(receipt.notes.join("\n"), /weight total differs.*→ weight total differs/);
  const control = data + fit + "[iw=fraction]\nestimates store intact\n" + fit + "[fw=n]\ngen n_more=2\ndrop n\n";
  const check = run(f, control, control).receipt;
  assert.match(check.notes?.join("\n"), /active.*weight total unavailable/);
  assert.doesNotMatch(check.notes.join("\n"), /memory:intact/);
});

test("weighted models distinguish row counts, frequency totals and a missing exact iweight total", t => {
  const f = fixture(t);
  const data = "clear\nset obs 96\ngen x=mod(_n-1,8)\ngen y=mod(int((_n-1)/8)+x,3)\n" +
    "gen byte d=y==1\ngen w=1+mod(x,3)\ngen z=x^2\ngen double fraction=1.0055\n";
  const sample = " if _n<=24 | _n>48 ";
  const models = data +
    "program define example, eclass\ntempvar ok\nquietly gen byte `ok'=1\n" +
    "ereturn post, obs(96) esample(`ok')\nereturn local cmd example\nereturn local wtype fweight\n" +
    "end\nexample\nestimates store noexpr\n" +
    "glm y x" + sample + "[aw=w]\nestimates store linear\n" +
    "probit d x" + sample + "[iw=w]\nestimates store binary\n" +
    "poisson y x" + sample + "[fw=w]\nestimates store counts\n" +
    "ivregress 2sls y (x=z)" + sample + "[iw=fraction]\nestimates store rounded\n" +
    "logit d x" + sample + "[pw=w]\n";
  const edited = models.replaceAll("_n<=24 | _n>48", "_n>24");
  const drop = "drop in 1/48\n";
  const lost = run(f, models + drop, edited + drop).receipt;
  if (lost.reason?.startsWith("Stata executable unavailable")) return t.skip(lost.reason);
  assert.equal(lost.status, "equivalent", JSON.stringify(lost));
  const notes = (lost.notes ?? []).join("\n");
  for (const model of ["active", "memory:linear", "memory:binary"]) {
    assert.ok(lost.notes?.some(note => note.includes(model) && note.includes("marked count differs")), notes);
  }
  assert.match(notes, /memory:counts.*weight total differs/);
  assert.match(notes, /memory:rounded.*weight total unavailable/);
  assert.match(notes, /memory:noexpr.*weight total unavailable/);
  const intact = run(f, models, models).receipt;
  assert.equal(intact.status, "equivalent", JSON.stringify(intact));
  assert.doesNotMatch((intact.notes ?? []).join("\n"), /active|memory:(?:linear|binary|counts)/);
});

test("preflight stops an external path stored as a label before a helper can decode or expand it", t => {
  const f = fixture(t);
  const intro = "clear\nset obs 2\ngen x=_n\n";
  const marker = path.join(path.dirname(f.project), "marker.txt");
  fs.writeFileSync(marker, "untouched");
  const label = 'label define names 1 "' + marker.replaceAll("\\", "/") + '"\n';
  const write = "local dest : label names 1\ndisplay filewrite(\"`dest'\",\"changed\",1)\n";
  const decode = 'label values x names\ndecode x, gen(field)\ndisplay filewrite(field[1],"changed",1)\n';
  for (const [file, text, body] of [["step.txt", write, label + "include step.txt\n"],
    ["setup.do", label, "do setup.do\n" + decode]]) {
    fs.writeFileSync(path.join(f.project, file), text);
    const { receipt } = run(f, intro, intro + body, ["--include", file], { STATA_EXE: path.join(f.project, "none") });
    assert.equal(receipt.stataLaunches, 0);
    assert.match(receipt.reason, /External path/);
    assert.equal(fs.readFileSync(marker, "utf8"), "untouched");
  }
});

test("survey subpopulations can be disjoint even when e(sample), coefficients and N match", t => {
  const f = fixture(t);
  const source = 'clear\nset obs 64\ngen id=_n\ngen x=ceil(id/2)\ngen y=mod(x,7)\ngen w=1\n' +
    'gen treated=mod(id,2)\nsvyset id [pw=w]\nsvy, subpop(if treated!=0): reg y x\n' +
    'assert e(sample) & e(N_sub)==32\nestimates store trend\nestimates save "stored model.ster", replace\n';
  const { receipt } = run(f, source, source.replace("!=0", "!=1"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.deepEqual(receipt.differences, postedModels.map(name => "estimate " + name + ": e(subpop) differs"));
  const alias = source.replace("subpop(if treated!=0)", "sub( if treated ~= 0 )");
  assert.equal(run(f, source, alias).receipt.status, "equivalent");
});

test("a decimal comma does not hide changed results or alter the original entry's exports", t => {
  const f = fixture(t);
  const source = "set dp period\nclear\nset obs 37\ngen x=mod(_n,13)+.25\ngen y=x^2+mod(_n,3)\nreg y x\nsummarize y\n";
  const comma = source.replace("dp period", "dp comma");
  const { receipt } = run(f, source, comma);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "equivalent", JSON.stringify(receipt));
  const write = "file open f using slope.txt, write text\nfile write f %8.3f (_b[x]) _n\nfile close f\n";
  assert.deepEqual(run(f, source + write, comma + write).receipt.differences, ["export slope.txt: bytes differ"]);
  const changed = run(f, comma, comma.replace("reg y x", "reg y x, nocons")).receipt;
  assert.ok(changed.differences?.some(line => line.includes("e(b)")), JSON.stringify(changed));
});

test("returned data comparison identifies additional Stata frames it cannot verify", t => {
  const f = fixture(t);
  const fit = "clear\nset obs 40\ngen x=mod(_n,9)\ngen y=x^2\nregress y x\n";
  const source = fit + "frame create results double slope\nframe post results (_b[x])\n";
  const { receipt } = run(f, source, source.replace("_b", "_se"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.match(receipt.notes?.join("\n") || "", /frame.*results.*not compared/i);
  const control = run(f, source + "frame drop results\n", fit).receipt;
  assert.equal(control.status, "equivalent", JSON.stringify(control));
  assert.doesNotMatch((control.notes ?? []).join("\n"), /frame/i);
});

test("live alias variables retain their values and their link targets across sessions", t => {
  const f = fixture(t);
  const source = "clear\nset obs 30\ngen id=_n\ngen x=mod(_n,7)\nframe put id x, into(outputs)\n" +
    "frame outputs: gen double score=x^2\nframe outputs: clonevar other=score\n" +
    "frlink 1:1 id, frame(outputs)\nfralias add outcome=score, from(outputs)\n";
  const { receipt } = run(f, source, source.replace("score=x^2", "score=100*x^2"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.deepEqual(receipt.differences, ["returned data values or metadata differ"]);
  const relinked = source.replace("outcome=score", "outcome=other");
  assert.deepEqual(run(f, source, relinked).receipt.differences, receipt.differences);
  assert.equal(run(f, source, source).receipt.status, "equivalent");
});

test("reopening a broken alias against a valid frame cannot certify a repaired link", t => {
  const f = fixture(t);
  const source = "clear\nset obs 30\ngen id=_n\ngen x=mod(_n,7)\nframe put id x, into(ref)\n" +
    "frame ref: gen double score=x^2\nfrlink 1:1 id, frame(ref)\nfralias add score, from(ref)\n";
  const broken = source + "frame drop ref\n";
  const { receipt } = run(f, broken, source);
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  for (const result of [receipt, run(f, source, broken).receipt]) {
    assert.ok(["different", "not-measured"].includes(result.status), JSON.stringify(result));
  }
});

test("a reposted fit without e(N) cannot validate surviving sample marks", t => {
  const source = "clear\nset obs 36\ngen block=ceil(_n/12)\ngen x=mod(_n-1,12)\ngen y=x^2\n" +
    "program define fitted, eclass\nregress y x if block!=1\ntempvar used\ngen byte `used'=e(sample)\n" +
    "matrix b=e(b)\nmatrix V=e(V)\nereturn post b V, esample(`used')\nereturn local cmd fitted\nend\n" +
    "fitted\nestimates store saved\nkeep if block==3\n";
  const { receipt } = run(fixture(t), source, source.replace("block!=1", "block!=2"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "equivalent", JSON.stringify(receipt));
  for (const model of ["active", "memory:saved"]) {
    assert.ok(receipt.notes?.some(note => note.startsWith(model + " original e(sample) unverified (e(N) unavailable)")));
  }
});

test("a matching iweight sum cannot rule out dropped rows with opposite weights", t => {
  const source = "clear\nset obs 80\ngen block=ceil(_n/20)\ngen x=mod(_n-1,10)\ngen y=x^2\n" +
    "gen w=cond(block<=2,cond(mod(_n-1,20)<10,-1,1),1)\n" +
    "regress y x if block!=1 [iw=w]\nestimates store fit\nkeep if block>=3\n";
  const { receipt } = run(fixture(t), source, source.replace("block!=1", "block!=2"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "equivalent", JSON.stringify(receipt));
  assert.equal(receipt.notes?.filter(note => /iweight.*cancel/i.test(note)).length, 1);
});

test("final margins estimates differ even when the underlying regression is identical", t => {
  const f = fixture(t);
  const source = "clear\nset obs 40\ngen x=mod(_n,7)\ngen y=x^2+mod(_n,3)\n" +
    "regress y x\nmargins, at(x=0)\n";
  const { receipt } = run(f, source, source.replace("at(x=0)", "at(x=3)"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "different", JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, [
    "estimate r(V) values differ", "estimate r(at) values differ", "estimate r(b) values differ",
  ]);
  const same = run(f, source, source.replace("at(x=0)", "at( x = (0) )")).receipt;
  assert.equal(same.status, "equivalent", JSON.stringify(same));
  assert.deepEqual(same.inspected.after.estimates, ["active", "returned"]);
});

test("margins evaluation points identify equal slopes for different groups", t => {
  const f = fixture(t);
  const source = "clear\nset obs 90\ngen double x=mod(_n,7)\ngen byte treatment=mod(_n,2)\n" +
    "gen double y=x^2+2*treatment+mod(_n,3)\nregress y x treatment\nmargins, dydx(x) at(treatment=0)\n";
  const { receipt } = run(f, source, source.replace("at(treatment=0)", "at(treatment=1)"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "different", JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, ["estimate r(at) values differ"]);
});

test("the same fitted coefficients can be displayed on different scales", t => {
  const f = fixture(t);
  const fit = "clear\nset obs 40\ngen x=mod(_n,7)\ngen y=x^2+mod(_n,3)\nregress y x";
  const { receipt } = run(f, fit + "\n", fit + ", ef(RR)\n");
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "different", JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, ["estimate r(table): coefficient scale (eform) differs"]);
  const same = run(f, fit + ", ef(RR)\n", fit + ', eform("RR")\n').receipt;
  assert.equal(same.status, "equivalent", JSON.stringify(same));
});

test("a confidence interval can cross zero with identical coefficients and standard errors", t => {
  const f = fixture(t);
  const source = "clear\nset obs 100\ngen x=(-1)^_n\ngen double y=.184*x+(-1)^floor((_n-1)/2)\n" +
    "set level 90\nregress y x\nmargins, dydx(x)\n";
  const { receipt } = run(f, source, source.replace("90", "95"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "different", JSON.stringify(receipt));
  assert.deepEqual(receipt.differences, ["estimate r(table): confidence level differs (90 → 95)"]);
  const same = run(f, source, source.replace("90", "95").replace("dydx(x)", "dydx(x) level(90)")).receipt;
  assert.equal(same.status, "equivalent", JSON.stringify(same));
});

test("a matching unfinished fit cannot certify equivalence just because the entry returns zero", t => {
  const f = fixture(t);
  const source = "clear\nset obs 80\ngen x=mod(_n,20)\ngen byte d=(x>=11)!=(mod(_n,7)==0)\n" +
    "logit d x, iterate(1)\nestimates store first\nestimates save fit, replace\n";
  const { receipt, code } = run(f, source, source.replace("logit", "qui logit"));
  if (receipt.reason?.startsWith("Stata executable unavailable")) return t.skip(receipt.reason);
  assert.equal(receipt.status, "not-measured", JSON.stringify(receipt));
  assert.equal(code, 2);
  assert.match(receipt.reason, /e\(converged\)/);
  for (const name of ["active", "memory:first", "file:fit.ster"]) assert.ok(receipt.reason.includes(name));
});
