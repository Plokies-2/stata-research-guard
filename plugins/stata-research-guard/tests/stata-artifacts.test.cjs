"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { analyzeArtifacts, formatArtifacts } = require("../scripts/stata-artifacts.cjs");

test("read the workbook's decimals, percent scale and raw values across sheets", t => {
  const fs = require("node:fs");
  const os = require("node:os");
  const { execFileSync, spawnSync } = require("node:child_process");
  if (spawnSync("pwsh", ["-Version"]).error?.code === "ENOENT") return t.skip("PowerShell 7 unavailable");
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "sheet-check-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const files = {
    "styles.xml": '<styleSheet><numFmts><numFmt numFmtId="165" formatCode="0.0000"/></numFmts>' +
      '<cellXfs><xf numFmtId="1"/><xf numFmtId="165"/><xf numFmtId="9"/></cellXfs></styleSheet>',
    "workbook.xml": '<workbook xmlns:r="urn:r"><sheets><sheet name="First" r:id="a"/><sheet name="Next" r:id="b"/></sheets></workbook>',
    "_rels/workbook.xml.rels": '<Relationships><Relationship Id="a" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="b" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    "worksheets/sheet1.xml": '<worksheet><sheetData><row><c r="A1"><v>-0.2</v></c><c r="B1"><v>0.8</v></c>' +
      '<c r="C1"><v>1</v></c><c r="D1"><v>0</v></c><c r="F1" t="inlineStr"><is><t>0.000***</t></is></c><c r="E1" t="s"><v>4</v></c></row></sheetData></worksheet>',
    "worksheets/sheet2.xml": '<worksheet><sheetData><row><c r="A1" s="1"><v>0.002</v></c>' +
      '<c r="B1" s="2"><v>0.01</v></c><c r="C1" s="2"><v>0.0002</v></c></row></sheetData></worksheet>',
  };
  for (const [file, xml] of Object.entries(files)) {
    const dst = path.join(cwd, "book/xl", file);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, xml);
  }
  const shell = (cmd) => execFileSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command", cmd], { cwd, encoding: "utf8" });
  shell("Add-Type -AssemblyName System.IO.Compression.FileSystem; " +
    "[IO.Compression.ZipFile]::CreateFromDirectory((Resolve-Path book).Path, (Join-Path $pwd 'report.xlsx'))");
  const { inspect, workbookDigest } = require("../scripts/stata-excel.cjs");
  const report = path.join(cwd, "report.xlsx");
  const rows = inspect(report);
  const originalDigest = workbookDigest(report);
  const bytes = fs.readFileSync(report);
  // Modify ZIP timestamps only, then add a binary part.
  for (const [signature, offset] of [["504b0304", 10], ["504b0102", 12]]) {
    const token = Buffer.from(signature, "hex");
    for (let i = bytes.indexOf(token); i >= 0; i = bytes.indexOf(token, i + 4)) bytes[i + offset] ^= 1;
  }
  fs.writeFileSync(report, bytes);
  assert.equal(workbookDigest(report), originalDigest);
  fs.writeFileSync(path.join(cwd, "book/xl/image.bin"), Buffer.from([0, 255]));
  shell("Add-Type -AssemblyName System.IO.Compression.FileSystem; " +
    "[IO.Compression.ZipFile]::CreateFromDirectory((Resolve-Path book).Path, (Join-Path $pwd 'changed.xlsx'))");
  assert.notEqual(workbookDigest(path.join(cwd, "changed.xlsx")), originalDigest);
  assert.deepEqual([rows[0].TextZeroOrOne, rows[0].TextExamples], [1, "F1"]);
  assert.deepEqual(rows.map(r => [r.Sheet, r.Checked, r.RoundedToZeroOrOne, r.Examples]),
    [["First", 4, 2, "A1, B1"], ["Next", 3, 1, "C1"]]);
});

const project = path.resolve("example project");
const caller = [
  "global base " + '"`c(pwd)\'"',
  'global intermediate "$base/middle files"',
  'cd "inputs"',
  'use "seed data", clear',
  'do "$base/producer.do"',
  'import delimited using "middle files/first.csv", clear',
  'import delimited "middle files/second.csv", clear',
].join("\n");
const writer = [
  'cd "$base"',
  'export delimited using "$intermediate/first.csv", replace',
  'export delimited ///',
  '    using "$intermediate/second.csv", replace',
].join("\n");

function pair(writeSource, readSource, target = "producer.do") {
  const producer = { file: path.join(project, target), text: writeSource };
  const originalCaller = { file: path.join(project, "run.do"), text: readSource };
  const result = analyzeArtifacts(producer, originalCaller);
  return { ...result, report: formatArtifacts(result, producer) };
}

test("links two separate artifacts and excludes reads before the direct producer call", () => {
  const complete = pair(writer, caller);
  assert.deepEqual(complete.calls.map(row => row.line), [5]);
  assert.deepEqual(complete.reads.map(row => [row.line, row.status]), [[6, "literal writer"], [7, "literal writer"]]);
  assert.deepEqual(complete.writes.map(({ line, end }) => [line, end]), [[2, 2], [3, 4]]);
  assert.match(complete.report, /producer\.do:3-4\tmiddle files\/second\.csv/);
  assert.doesNotMatch(complete.report, /seed data|restore writing|Redirecting/);
});

test("identifies the absent second producer path and retains the original consumer contract", () => {
  const missing = pair(writer.split("\n").slice(0, 2).join("\n"), caller);
  assert.deepEqual(missing.reads.map(row => row.status), ["literal writer", "no supported producer writer"]);
  assert.match(missing.report, /run\.do:7\tmiddle files\/second\.csv/);
  assert.match(missing.report, /Check whether middle files\/second\.csv is an external input or comes from another producer/);
  assert.match(missing.report, /If project evidence identifies .*producer\.do as its owner, restore writing middle files\/second\.csv there/);
  assert.match(missing.report, /Redirecting .*run\.do:7 to another output would not restore middle files\/second\.csv/);
});

test("compares full paths and preserves spaces and literal using in a continued filename", () => {
  const observed = pair(
    'save "one/generic", replace\nexport delimited using "two/a using  file.csv", replace',
    'run "producer"\nuse "two/generic", clear\nimport delimited ///\n    "two/a using  file.csv", clear',
  );
  assert.deepEqual(observed.reads.map(row => row.matched.length), [0, 1]);
  assert.match(observed.report, /one\/generic\.dta/);
  assert.match(observed.report, /two\/generic\.dta/);
  assert.match(observed.report, /run\.do:3-4\ttwo\/a using  file\.csv\tliteral writer/);
  const differentScript = pair(writer, 'do "other/producer.do"\nuse "sample.dta"', "expected/producer.do");
  assert.match(differentScript.report, /No direct call to the supplied producer/);
  assert.equal(differentScript.calls.length, 0);
});

test("possible data overwrites and untracked commands break a saved link", () => {
  for (const line of ["log using a.dta, replace", "estimates save a.dta, replace", "graph save a.dta, replace",
    "esttab using a.dta", "shell echo using a.tex", "unknown using a.tex", "log using $out, replace"]) {
    assert.equal(pair("save a\n" + line, "do producer.do\nuse a, clear").reads[0].status, "unresolved", line);
  }
});

test("logs, figures, estimates and formatted tables leave data paths linked", () => {
  for (const line of ["log using p.log, replace", "graph save g.gph, replace", "est save m, replace",
    "esttab using t.tex, replace"]) {
    assert.equal(pair(line + "\nsave a", "do producer.do\nuse a, clear").reads[0].status, "literal writer", line);
  }
});

test("figure exports and later branches do not invalidate earlier data reads", () => {
  const result = pair('save a\ngraph export "plot.pdf", replace',
    'do producer.do\nuse a, clear\nif _N {\nuse b, clear\n}');
  assert.deepEqual(result.reads.map(row => row.status), ["literal writer", "unresolved"]);
});

test("reports output macros, branches and extra scripts as unresolved", () => {
  const computed = pair(
    'local destination = string(_N)\nexport delimited using "`destination\'.csv", replace',
    'do "producer.do"\nimport delimited "second.csv", clear',
  );
  assert.equal(computed.reads[0].status, "unresolved");
  assert.match(computed.report, /producer\.do:2\toutput path/);
  assert.doesNotMatch(computed.report, /restore writing/);
  const conditional = pair(
    'if _N > 0 {\n    save "sample.dta", replace\n}',
    'do "producer.do"\nuse "sample.dta", clear',
  );
  assert.match(conditional.report, /conditional/);
  assert.equal(conditional.reads[0].status, "unresolved");
  const nested = pair('do "another.do"', 'do "producer.do"\nuse "sample.dta", clear');
  assert.match(nested.report, /other script/);
  assert.equal(nested.reads[0].status, "unresolved");
  const renamedMacro = pair('global destination "sample.dta"\nmacro drop destination\nsave "$destination", replace',
    'do "producer.do"\nuse "sample.dta", clear');
  assert.match(renamedMacro.report, /macro assignment or deletion/);
  assert.equal(renamedMacro.reads[0].status, "unresolved");
});

test("does not treat an earlier caller write or unknown input as a promised producer artifact", () => {
  const derivedByCaller = pair(
    'save "producer only.dta", replace',
    'save "prepared.dta", replace\ndo "producer.do"\nuse "prepared", clear',
  );
  assert.equal(derivedByCaller.reads[0].status, "caller writer");
  assert.match(derivedByCaller.report, /Caller write\t.*run\.do:1\tprepared\.dta/);
  assert.doesNotMatch(derivedByCaller.report, /restore writing/);
  const outside = pair('use "../external.dta", clear', 'do "producer.do"\nuse "new.dta"');
  assert.equal(outside.reads[0].status, "unresolved");
  assert.match(outside.report, /producer input path/);
});

test("a caller can read a fixed external input after the producer call", () => {
  const observed = pair(
    'export delimited using "middle.csv", replace',
    'do "producer.do"\nimport delimited "middle.csv", clear\nuse "reference/lookup.dta", clear',
  );
  assert.deepEqual(observed.reads.map(row => row.status), ["literal writer", "no supported producer writer"]);
  assert.match(observed.report, /Check whether reference\/lookup\.dta is an external input/);
  assert.match(observed.report, /If project evidence identifies .*producer\.do as its owner, restore writing reference\/lookup\.dta there/);
});

test("abbreviations resolve only at command positions in both files", () => {
  const result = pair('loc sa "u"\nquie sa "`sa\'.dta", replace\ngr export "plot.pdf"',
    'ru producer.do\ncapt u sa mer using "u.dta", clear');
  assert.equal(result.reads[0].status, "literal writer");
  assert.equal(path.basename(result.writes[0].path), "u.dta");
  const csv = pair("export delim sa using mer.csv", "do producer.do\nimport delim mer.csv, clear");
  assert.equal(csv.reads[0].status, "literal writer");
  for (const input of ["ap using other.dta", "unknown using other.dta", "translate a b", "she echo x"]) {
    const output = pair(input, "do producer.do\nu a, clear");
    assert.equal(output.reads[0].status, "unresolved", input);
  }
});
