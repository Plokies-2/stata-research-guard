"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { analyzeArtifacts, formatArtifacts } = require("../scripts/stata-artifacts.cjs");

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
