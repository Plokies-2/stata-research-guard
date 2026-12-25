"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { alignContinuations } = require("../hooks/stata-align.cjs");

const squash = (text) => text.replace(/\s+/g, " ");

test("the markers of one command line up one space after its longest line", () => {
  const before = 'reghdfe y x, ///\n    absorb(hub cycle) ///\n    vce(cluster hub)\nsummarize y ///\n  , detail\n';
  const { text, changed } = alignContinuations(before);
  assert.equal(text, `reghdfe y x,${" ".repeat(10)}///\n    absorb(hub cycle) ///\n    vce(cluster hub)\nsummarize y ///\n  , detail\n`);
  assert.deepEqual(changed, [[1, 1]]);
  assert.equal(squash(text), squash(before));
  assert.deepEqual(alignContinuations(text).changed, []);
});

test("only the requested ranges change", () => {
  const before = "a   ///\n  bbbb\nc      ///\n  dddd  ///\n  e\n";
  const { text, changed } = alignContinuations(before, [[4, 4]]);
  assert.deepEqual(changed, [[4, 4]]);
  assert.equal(text, "a   ///\n  bbbb\nc      ///\n  dddd ///\n  e\n");
  assert.deepEqual(alignContinuations(before, [[5, 5]]).changed, []);
});

test("strings, comments and #delimit are left alone", () => {
  const strings = 'display "a /// b" ///\n  "c"\n';
  assert.deepEqual(alignContinuations(strings).changed, []);
  const comments = "* note ///\n* more ///\n/* block ///\n inside */\nx // not a marker\n";
  assert.equal(alignContinuations(comments).text, comments);
  const delimit = "#delimit ;\nreg y x ///\n  z ///\n;\n";
  assert.equal(alignContinuations(delimit).text, delimit);
  const markerComment = "reg y x /// main\n    z /// controls\n  , robust\n";
  assert.equal(alignContinuations(markerComment).text, "reg y x /// main\n    z   /// controls\n  , robust\n");
});

test("a line past column 100 keeps one space and does not push the others", () => {
  const long = `twoway (connected y x, ${"lcolor(blue) ".repeat(8)})`;
  const { text } = alignContinuations(`${long} ///\n    xtitle("x") ///\n    ytitle("y")\n`);
  assert.equal(text, `${long} ///\n    xtitle("x") ///\n    ytitle("y")\n`);
  const mixed = alignContinuations(`${long} ///\n    xtitle("Years") ///\n    yline(0) ///\n    ytitle("y")\n`).text;
  assert.equal(mixed, `${long} ///\n    xtitle("Years") ///\n    yline(0)        ///\n    ytitle("y")\n`);
});

test("literal comment text cannot hide or introduce continuation markers", () => {
  const input = 'display "/* text" ///\n  "a" ///\n  "b"\n';
  const aligned = alignContinuations(input, [[1, 3]]);
  assert.deepEqual(aligned.changed, [[2, 2]]);
  assert.equal(aligned.text.split("\n")[1].indexOf("///"), input.indexOf("///"));
  const literal = 'display `"example "a /// b" here"\'\n  "c" ///\n  "d"';
  assert.equal(alignContinuations(literal, [[1, 3]]).text, literal);
});

test("file checks read every command, fail on drift and never write", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stata-align-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "two commands.do");
  const before = "gen y = cost + ///\r\n  fee + /// fee\n  tax\nreg y x ///\n    long_control ///\n    , robust\n";
  fs.writeFileSync(file, before);
  const cli = (...args) => spawnSync(process.execPath, [require.resolve("../hooks/stata-align.cjs"), file, ...args],
    { encoding: "utf8" });
  const audit = cli("--check");
  assert.equal(audit.status, 1);
  assert.match(audit.stdout, /lines 2-2: not aligned/);
  assert.match(audit.stdout, /lines 4-4: not aligned/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  for (const bad of ["0", "3-2", "1-2-3", "2,", "1.5", ""]) {
    assert.notEqual(cli("--lines", bad).status, 0);
    assert.equal(fs.readFileSync(file, "utf8"), before);
  }
  assert.equal(cli("--lines", "1-2").status, 0);
  assert.equal(cli("--check", "--lines", "1-2").status, 0);
  assert.equal(cli("--check").status, 1);
  assert.equal(fs.readFileSync(file, "utf8").split("reg ")[1], before.split("reg ")[1]);
  assert.equal(cli("--lines", "4-5").status, 0);
  assert.equal(cli("--check").status, 0);
  const after = fs.readFileSync(file, "utf8");
  assert.equal(after.replace(/ +\/\/\//g, " ///"), before);
  assert.equal(cli("--lines", "1-6").stdout, "");
});

test("fixed columns, mixed tabs and overlong commands require review instead of a silent pass", () => {
  const input = "reg y x ///\n    long_control ///\n    , robust\n";
  const scoped = alignContinuations(input, [[2, 2]]);
  assert.equal(scoped.text, input);
  assert.deepEqual(scoped.changed, []);
  assert.match(scoped.review[0].reason, /column/);
  assert.equal(alignContinuations(input, []).review.length, 0);
  const tabs = "\ta ///\n  bbbb ///\n  c\n";
  const mixed = alignContinuations(tabs);
  assert.equal(mixed.text, tabs);
  assert.match(mixed.review[0].reason, /tab/);
  assert.match(alignContinuations("reg " + "x".repeat(110) + " ///\n  y ///\n  , robust\n").review[0].reason, /100/);
});

test("mixed newlines, a byte-order mark and a common tab prefix are preserved", () => {
  const before = "\ufeffreg y x /// a\r\n  z /// b\n , robust\r\n\treg y x ///\n\t  z ///\n\t , robust\n";
  const { text } = alignContinuations(before);
  assert.equal(text, before.replaceAll("  z ///", "  z     ///"));
});

test("CLI preserves CP949 bytes, UTF-8 BOM and mixed newlines outside marker padding", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stata-align-bytes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "analysis.do");
  const cli = (...args) => spawnSync(process.execPath, [require.resolve("../hooks/stata-align.cjs"), file, ...args]);
  const korean = Buffer.from("c7d1b1db", "hex"); // CP949 for Hangul
  assert.equal(new TextDecoder("euc-kr").decode(korean), "\uD55C\uAE00");
  for (const [bom, word] of [[Buffer.alloc(0), korean], [Buffer.from("efbbbf", "hex"), Buffer.from("\uD55C\uAE00")]]) {
    const bytes = spaces => Buffer.concat([bom, Buffer.from("* "), word, Buffer.from('\r\ngen x = 10 + /// '),
      word, Buffer.from("\n  1 +" + spaces + "///\r\n  2\n"), Buffer.from('di "'), word, Buffer.from('"')]);
    fs.writeFileSync(file, bytes(" "));
    assert.equal(cli("--check").status, 1);
    assert.deepEqual(fs.readFileSync(file), bytes(" "));
    assert.equal(cli("--lines", "2-3").status, 0);
    assert.deepEqual(fs.readFileSync(file), bytes(" ".repeat(8)));
    assert.equal(cli("--lines", "2-3").status, 0);
    assert.deepEqual(fs.readFileSync(file), bytes(" ".repeat(8)));
  }
});

test("a lone CR is a physical line break and marker alignment keeps every original delimiter", () => {
  const source = "* header\rreg y x ///\r  z ///\n  , robust\r\n";
  const aligned = alignContinuations(source);
  assert.equal(aligned.text, source.replace("  z ///", "  z     ///"));
  assert.deepEqual(aligned.changed, [[3, 3]]);
});

test("manual checks decline NUL-containing input without writing or claiming no changes", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stata-utf16-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "model.do");
  const original = Buffer.from("\ufeffreg y x ///\r\n  z ///\r\n  , robust\r\n", "utf16le");
  fs.writeFileSync(file, original);
  for (const [name, args] of [["align", ["--lines", "1-3"]], ["result-changes", [file]], ["repeats", ["--checks-only"]]]) {
    const result = spawnSync(process.execPath, [path.join(__dirname, "../hooks/stata-" + name + ".cjs"), file, ...args], { encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unsupported text encoding/i);
    assert.doesNotMatch(result.stdout, /no tracked/i);
    assert.deepEqual(fs.readFileSync(file), original);
  }
});
