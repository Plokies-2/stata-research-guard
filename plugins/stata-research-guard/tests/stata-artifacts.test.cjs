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
    "styles.xml": '<styleSheet><numFmts><numFmt numFmtId="165" formatCode="0.0000"/>' +
      '<numFmt numFmtId="166" formatCode="0,"/><numFmt numFmtId="167" formatCode="#,##0,,"/>' +
      '<numFmt numFmtId="168" formatCode=";;;"/><numFmt numFmtId="169" formatCode="0.00,"/>' +
      '<numFmt numFmtId="170" formatCode="#"/><numFmt numFmtId="171" formatCode="0,.00"/>' +
      '<numFmt numFmtId="172" formatCode="0.0000000%"/></numFmts>' +
      '<cellXfs><xf numFmtId="1"/><xf numFmtId="165"/><xf numFmtId="9"/><xf numFmtId="166"/>' +
      '<xf numFmtId="167"/><xf numFmtId="168"/><xf numFmtId="169"/><xf numFmtId="170"/><xf numFmtId="171"/><xf numFmtId="172"/></cellXfs></styleSheet>',
    "workbook.xml": '<workbook xmlns:r="urn:r"><sheets><sheet name="First" r:id="a"/><sheet name="Next" r:id="b"/>' +
      '<sheet name="Hidden" state="hidden" r:id="h"/></sheets></workbook>',
    "_rels/workbook.xml.rels": '<Relationships><Relationship Id="a" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="b" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="h" Target="worksheets/hidden.xml"/></Relationships>',
    "worksheets/hidden.xml": '<worksheet><sheetData><row><c r="A1" t="str"><v>Basic</v></c><c r="B1"><v>0.2</v></c></row></sheetData></worksheet>',
    "worksheets/sheet1.xml": '<worksheet><cols><col min="30" max="31" hidden="1"/></cols><sheetData><row><c r="A1"><v>-0.2</v></c><c r="B1"><v>0.8</v></c>' +
      '<c r="C1"><v>1</v></c><c r="D1"><v>0</v></c><c r="F1" t="inlineStr"><is><t>0.000***</t></is></c><c r="E1" t="s"><v>4</v></c></row>' +
      '<row><c r="A2" t="inlineStr"><is><t>Basic</t></is></c><c r="B2" t="inlineStr"><is><t>Basic</t></is></c>' +
      '<c r="C2" t="str"><f>A2</f><v>Adjusted</v></c><c r="D2"><f>A2</f></c></row>' +
      '<row><c r="A3" t="str"><v>Income</v></c><c r="B3" t="str"><v>Basic</v></c></row>' +
      '<row><c r="A4" t="str"><v>Income</v></c><c r="B4" t="str"><v>Basic</v></c></row>' +
      '<row><c r="A5" t="str"><v>(0.000)</v></c><c r="B5" t="str"><v>−1.000*</v></c>' +
      '<c r="C5"><v>-0.8</v></c><c r="D5"><v>-1</v></c></row>' +
      '<row><c r="Z6" t="str"><v>Basic</v></c><c r="AA6" t="str"><v>Adjusted</v></c><c r="AB6" t="str"><v>Other</v></c></row>' +
      '<row><c r="A7" t="str"><v>Income</v></c><c r="B7" t="str"><v>Basic</v></c></row>' +
      '<row><c r="B8" t="str"><v>Adjusted</v></c></row>' +
      '<row><c r="A9" t="str"><v>Basic</v></c><c r="B9" t="str" s="5"><v>Adjusted</v></c></row>' +
      '<row><c r="A10" t="str"><v>Shown</v></c><c r="B10"><v>0.1</v></c><c r="C10" t="str"><v>0.000</v></c></row>' +
      '<row><c r="AC11" t="str"><v>Basic</v></c><c r="AD11" t="str"><v>Adjusted</v></c><c r="AE11"><v>0.2</v></c>' +
      '<c r="AF11" t="str"><v>Other</v></c></row>' +
      '<row hidden="true"><c r="A12" t="str"><v>Basic</v></c><c r="B12" t="str"><v>0.000</v></c></row>' +
      '<row><c r="A13" s="9"><v>0.9999999995</v></c><c r="B13" s="9"><v>0.9999999994</v></c></row></sheetData>' +
      '<mergeCells><mergeCell ref="Z6:AA6"/><mergeCell ref="A7:A8"/><mergeCell ref="A10:C10"/></mergeCells></worksheet>',
    "worksheets/sheet2.xml": '<worksheet><sheetData><row><c r="A1" s="1"><v>0.002</v></c>' +
      '<c r="B1" s="2"><v>0.01</v></c><c r="C1" s="2"><v>0.0002</v></c></row>' +
      '<row><c r="A2" s="3"><v>1000</v></c><c r="B2" s="3"><v>123</v></c><c r="C2" s="3"><v>1234</v></c>' +
      '<c r="D2" s="4"><v>123456</v></c><c r="E2" s="4"><v>1000000</v></c><c r="F2" s="6"><v>998</v></c></row>' +
      '<row><c r="A3" s="7"><v>0.1</v></c><c r="B3" s="7"><v>0.9</v></c><c r="C3" s="8"><v>0.0001</v></c></row>' +
      // Stata putexcel writes 1.005 as the double below. These display as 101% and -1.01.
      '<row><c r="A4" s="2"><v>1.0049999999999999</v></c><c r="B4" s="6"><v>-1005</v></c></row></sheetData></worksheet>',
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
  const { compare } = require("../scripts/stata-models.cjs");
  const state = { version: 1, files: [{ names: ["base", "adj"] }] };
  const exact = options => compare(state, state, report, {
    sheet: "First", rows: [2], labels: { base: "Basic", adj: "Adjusted" }, exact: true, ...options,
  });
  const duplicate = exact({ columns: ["A", "B"] });
  assert.deepEqual(duplicate.unverified, ["base"]);
  assert.deepEqual(duplicate.tableMatches.base.map(x => x.cell), ["A2", "B2"]);
  assert.deepEqual(duplicate.missingTable, ["adj"]);
  assert.deepEqual(exact({ columns: ["A"] }).unverified, []);
  for (const cell of ["C2", "D2", "E1"]) {
    const unknown = exact({ rows: [Number(cell[1])], columns: [cell[0]] });
    assert.equal(unknown.missingTable, null);
    assert.deepEqual(unknown.tableMatches, {});
    assert.deepEqual(unknown.unverified, ["base", "adj"]);
    assert.deepEqual(unknown.unreadTableCells, [{ Sheet: "First", cell }]);
  }
  const grouped = exact({ rows: [3, 4], keyColumns: ["A", "B"], labels: {base:"Income | Basic",adj:"Income | Adjusted"} });
  assert.deepEqual(grouped.unverified, ["base"]);
  const merged = exact({ rows: [6] });
  assert.deepEqual(merged.tableMatches, { base: [{ Sheet:"First", cell:"Z6" }] });
  assert.deepEqual(merged.unreadTableCells, [{ Sheet:"First", cell:"AA6" }]);
  assert.deepEqual(merged.unverified, ["adj"]);
  assert.equal(merged.missingTable, null);
  assert.deepEqual(exact({ rows: [6], columns: ["Z", "AB"] }).missingTable, ["adj"]);
  const vertical = exact({ rows: [7, 8], keyColumns: ["A", "B"], labels: {base:"Income | Basic",adj:"Income | Adjusted"} });
  assert.equal(vertical.missingTable, null);
  assert.deepEqual(vertical.unverified, ["adj"]);
  const masked = exact({ rows: [9] });
  assert.deepEqual(masked.tableMatches, { base: [{ Sheet: "First", cell: "A9" }] });
  assert.deepEqual(masked.unreadTableCells, [{ Sheet: "First", cell: "B9" }]);
  assert.equal(masked.missingTable, null);
  const [hidden] = inspect(report, { headerRows: [9], variables: ["Adjusted"] });
  assert.deepEqual(hidden.RawHeaders, []);
  assert.deepEqual(hidden.UnreadHeaderCells, ["B9"]);
  assert.equal(hidden.HeaderCheck, "partial");
  const column = exact({ rows: [11], columns: ["AC", "AD"] });
  assert.deepEqual(column.tableMatches, { base: [{ Sheet: "First", cell: "AC11" }] });
  assert.deepEqual(column.unreadTableCells, [{ Sheet: "First", cell: "AD11" }]);
  assert.equal(column.missingTable, null);
  for (const options of [{ rows: [12] }, { sheet: "Hidden", rows: [1] }]) {
    const hidden = exact(options);
    assert.deepEqual(hidden.tableMatches, {});
    assert.equal(hidden.missingTable, null);
  }
  const [title] = inspect(report, { headerRows: [6], variables: ["Basic", "Adjusted"] });
  assert.deepEqual(title.RawHeaders, [{cell:"Z6", text:"Basic"}]);
  assert.deepEqual(title.UnreadHeaderCells, ["AA6"]);
  const [headers] = inspect(report, { headerRows: [2], variables: ["Adjusted"] });
  assert.deepEqual(headers.RawHeaders, []);
  assert.deepEqual(headers.UnreadHeaderCells, ["C2", "D2"]);
  assert.equal(headers.HeaderCheck, "partial");
  assert.deepEqual([rows[0].TextZeroOrOne, rows[0].TextExamples], [3, "F1, A5, B5"]);
  assert.deepEqual(rows.map(r => [r.Sheet, r.Checked, r.RoundedToZeroOrOne, r.Examples]),
    [["First", 8, 4, "A1, B1, C5, A13"], ["Next", 13, 6, "C1, B2, C2, D2, F2, B3"], ["Hidden", 0, 0, ""]]);
  assert.equal(rows[1].OtherFormats, 1);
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

test("the last literal write before each read owns it, including a caller overwrite", () => {
  const observed = pair("save a, replace\nsave a, replace", [
    "save a, replace", "do producer", "use a, clear", "save a, replace", "use a, clear",
  ].join("\n"));
  assert.deepEqual(observed.writes.map(w => w.line), [1,2]);
  assert.deepEqual(observed.reads.map(r => [r.status, r.callerWriter?.line, r.matched.map(w => w.line)]),
    [["literal writer", undefined, [2]], ["caller writer", 4, []]]);
});

test("captured writes, suppressed directory changes and a filewrite overwrite cannot certify a link", () => {
  for (const producer of ["capture save a", "cap noi sa a, replace", "cap: save a",
    "capture cd nowhere\nsave a", 'cd "~"\nsave a', 'save a\ndi filewrite("a.dta","x",1)']) {
    const result = pair(producer, "do producer\nuse a");
    assert.equal(result.reads[0].status, "unresolved", producer);
    assert.doesNotMatch(result.report, /restore writing/);
  }
  const valid = pair('cap log close\nquietly: save"a", replace\ndi "filewrite(a.dta)"', 'do"producer.do"\nuse"a"');
  assert.equal(valid.reads[0].status, "literal writer");
  const early = pair("exit 0\nsave a", "do producer\nuse a");
  assert.equal(early.writes.length, 0);
  assert.equal(early.reads[0].status, "no supported producer writer");
});

test("a caller merge, joinby and each append input have their own producer evidence", () => {
  const observed = pair('save a, replace\nsaveold "b two", version(12) replace', [
    'do producer', 'mer 1:1 id using"a", nogen', 'joinby id using absent',
    'ap using a "b two.dta", generate(source)', 'append using "$unknown/file"',
  ].join("\n"));
  assert.deepEqual(observed.reads.map(r => [r.line, r.status, r.matched[0]?.line]), [
    [2, "literal writer", 1], [3, "no supported producer writer", undefined],
    [4, "literal writer", 1], [4, "literal writer", 2], [5, "unresolved", undefined],
  ]);
  assert.match(observed.report, /absent\.dta is an external input/);
});

test("an exit in an uncertain scope must not hide a possible write or caller read", () => {
  for (const block of ["if 0 {\nexit\n}", "if 0 {\nex\n}", "program define unused\nexit 0\nend",
    "program define unused\nexi 0\nend", "foreach v in {\nexit\n}"]) {
    const caller = pair("save result, replace", "do producer.do\n" + block + "\nuse result, clear");
    assert.deepEqual(caller.reads.map(row => row.status), ["unresolved"], block);
    const producer = pair(block + "\nsave result, replace", "do producer\nuse result, clear");
    assert.equal(producer.writes.length, 1, block);
    assert.equal(producer.reads[0].status, "unresolved", block);
  }
});

test("an unconditional exit stops just its own file", () => {
  for (const stop of ["ex", "exi 0", "exit", "exit 0", "qui: exi", "cap ex"]) {
    const caller = pair("save result", "do producer\n" + stop + "\nuse result");
    assert.deepEqual(caller.reads, []);
    const producer = pair("save result\n" + stop + "\nsave other", "do producer\nuse result");
    assert.equal(producer.writes.length, 1);
    assert.equal(producer.reads[0].status, "literal writer");
  }
});

test("literal CSV filenames resolve with optional using and an omitted .csv suffix", () => {
  for (const write of ['export delim "ready", replace', "export delimited using ready.csv",
    "export delim id if ok using ready, replace"]) {
    for (const read of ["import delim ready", 'import delimited using "ready.csv", clear']) {
      const result = pair(write, "do producer.do\n" + read);
      assert.equal(result.reads[0].status, "literal writer", write + " | " + read);
      assert.equal(path.basename(result.writes[0].path), "ready.csv");
    }
  }
  assert.equal(pair("export delim ready", "do producer\nimport delim ready.txt").reads[0].status, "no supported producer writer");
  assert.equal(pair('export delim "$folder/ready"', "do producer\nimport delim ready.csv").reads[0].status, "unresolved");
});

test("command macros cannot certify the previous writer and literal prefixes keep their file roles", () => {
  for (const cmd of ["`writer'", "$writer", "quietly: `writer'"]) {
    const outcome = pair("save result", "do producer\nlocal writer save\n" + cmd + " result, replace\nuse result");
    assert.equal(outcome.reads[0].status, "unresolved", cmd);
  }
  for (const prefix of ["quietly ", "noi: "]) {
    assert.equal(pair("save result", prefix + "do producer\nuse result").reads[0].status, "literal writer");
  }
  assert.equal(pair("save result", "cap noi do producer\nuse result").reads[0].status, "unresolved");
  for (const prefix of ["frame other: ", "version 18: "]) {
    const outcome = pair("save result", "do producer\n" + prefix + "save result, replace\nuse result");
    assert.equal(outcome.reads[0].status, "caller writer", prefix);
    assert.equal(pair("save result", "do producer\n" + prefix + "regress y x\nuse result").reads[0].status, "literal writer");
  }
  const moved = pair("save result", 'do producer\ncd"sub"\nuse result');
  assert.equal(moved.reads[0].status, "no supported producer writer");
  assert.equal(path.basename(path.dirname(moved.reads[0].path)), "sub");
});

test("a nonzero exit can stop the caller, while a captured error can continue", () => {
  const caller = "do producer\nuse a";
  for (const stop of ["exit 9", "qui exi 9", "exit _rc"]) {
    const result = pair("save a\n" + stop + "\nsave later", caller);
    assert.equal(result.writes.length, 1, stop);
    assert.equal(result.reads[0].status, "unresolved", stop);
    assert.match(result.report, /exit/);
  }
  assert.equal(pair("cap ex 9\nsave a", caller).reads[0].status, "literal writer");
});

test("the same filename cannot make delimited text and Stata datasets interchangeable", () => {
  for (const [producer, read] of [
    ["save sample.csv", "import delim sample"],
    ["export delimited using a.dta", "use a"],
    ["export delim a.dta", "merge 1:1 id using a"],
    ["export delim a.dta", "append using a"],
    ["save a", "export delim a.dta, replace\nuse a"],
  ]) {
    const result = pair(producer, "do producer\n" + read);
    assert.equal(result.reads[0].status, "format mismatch", read);
    assert.match(result.report, /delimited text/);
    assert.match(result.report, /Stata dataset/);
    assert.doesNotMatch(result.report, /restore writing/);
  }
  const good = pair("save a.txt\nexport delim b.txt", "do producer\nuse a.txt\nimport delim b.txt");
  assert.deepEqual(good.reads.map(r => r.status), ["literal writer", "literal writer"]);
});

test("default suffixes depend on a dot in the last component, before Windows trims trailing characters", () => {
  const source = 'save ".sample", replace';
  assert.equal(pair(source, 'do producer\nuse ".sample.dta"').reads[0].status, "no supported producer writer");
  assert.equal(pair(source, 'do producer\nuse ".sample"').reads[0].status, "literal writer");
  assert.equal(pair('save "rows."', "do producer\nuse rows").reads[0].status, "no supported producer writer");
  assert.equal(pair('save "rows "', 'do producer\nuse "rows .dta"').reads[0].status, "literal writer");
  const expected = process.platform === "win32" ? "literal writer" : "no supported producer writer";
  for (const suffix of [".", " "]) {
    assert.equal(pair('save "rows.dta' + suffix + '"', "do producer\nuse rows").reads[0].status, expected);
  }
});

test("a single backslash can quote a macro instead of selecting the intended folder", () => {
  for (const [declaration, source] of [
    ["local base sample", "`base'"], ["global base sample", "$base"], ["global base sample", "${base}"],
  ]) {
    const file = "do producer\nuse work/sample";
    for (const [separator, expected] of [["\\", "unresolved"], ["\\\\", "literal writer"], ["/", "literal writer"]]) {
      const producer = declaration + '\nsave "work' + separator + source + '.dta", replace';
      assert.equal(pair(producer, file).reads[0].status, expected, producer);
    }
  }
  const fromFolder = 'local folder "work\\"\nlocal name sample\nsave "`folder\'`name\'.dta", replace';
  assert.equal(pair(fromFolder, "do producer\nuse work/sample").reads[0].status, "unresolved");
  assert.equal(pair('save "work\\sample"', "do producer\nuse work/sample").reads[0].status, "literal writer");
});

test("a path macro must still form one file argument after expansion", () => {
  for (const value of ["work area", "sample,1"]) {
    const prefix = 'local p "' + value + '"\n';
    const caller = 'do producer\nuse "' + value + '"';
    assert.equal(pair(prefix + "save `p'", caller).reads[0].status, "unresolved");
    assert.equal(pair(prefix + "save \"`p'\"", caller).reads[0].status, "literal writer");
    assert.equal(pair('save "' + value + '"', "do producer\n" + prefix + "use `p'").reads[0].status, "unresolved");
  }
});
