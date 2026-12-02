"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { normalizeRootAlias, prepareSource } = require("../scripts/stata-source-paths.cjs");

const target = "C:/Temporary work/after";
const run = (source, aliases = ["D:/Paper"]) =>
  prepareSource(Buffer.from(source), "master.do", aliases, target);

test("relocates only whole root prefixes in copied Stata arguments and records source lines", () => {
  const input = '* cd "D:/Paper"\r\nglobal root "d:\\Paper\\"\r\ncd D:\\Paper\r\ncopy "D:/Paper/input A.csv" "/volume/study/output.csv", replace\r\n';
  const result = run(input, ["D:/Paper", "/volume/study"]);
  assert.equal(result.buffer.toString(), '* cd "D:/Paper"\r\nglobal root "C:/Temporary work/after/"\r\ncd "C:/Temporary work/after"\r\ncopy "C:/Temporary work/after/input A.csv" "C:/Temporary work/after/output.csv", replace\r\n');
  assert.deepEqual(result.rewrites.map(r => [r.file, r.line, r.from, r.to]), [
    ["master.do", 2, "d:\\Paper\\", target + "/"], ["master.do", 3, "D:\\Paper", target],
    ["master.do", 4, "D:/Paper/input A.csv", target + "/input A.csv"],
    ["master.do", 4, "/volume/study/output.csv", target + "/output.csv"],
  ]);
});

test("refuses outside paths, traversal and process commands even on lines with an alias", () => {
  for (const source of [
    'use "D:/paperwork/input.dta"', 'use "D:/paper/../private.dta"', 'use "D:/paper/.. /private.dta"',
    'copy "D:/Paper/input" "C:/external/out"', 'global root C:/outside', 'cd "~/outside"',
    'use "//server/other/a.dta"', 'cd ../outside', 'quietly shell echo test', 'capture ! echo test',
    'python:', 'cd "D:/Paper"; shell echo test', 'use "D:/Paper/$other"',
  ]) assert.throws(() => run(source), /External path or process command/, source);
  for (const tooBroad of ["C:/", "/", ".", "../a", "D:/proj/../outside", "//server"]) {
    assert.throws(() => normalizeRootAlias(tooBroad));
  }
});

test("keeps merge cardinalities, time-series operators, and colon syntax verbatim", () => {
  const source = [
    'merge m:1 id using "inputs.dta"',
    'quietly merge 1:m id using inputs.dta',
    'capture merge m:m id using inputs.dta',
    'regress y L1.x F2.x D.x',
    'do command.do L1.x c:x',
    'local title "A: label"',
  ].join("\n");
  for (const aliases of [[], ["D:/Paper"]]) {
    const result = run(source, aliases);
    assert.equal(result.buffer.toString(), source);
    assert.deepEqual(result.rewrites, []);
  }
});

test("still refuses absolute paths and external processes alongside Stata colon syntax", () => {
  for (const source of [
    'use C:/x', String.raw`use C:\x`, 'display "C:/x"', String.raw`display "C:\x"`,
    'display "/outside/data"', 'merge m:1 id using "C:/x"', String.raw`merge m:1 id using C:\x`,
    'global inputs "C:/x"', 'use C:/x, clear',
    'shell echo test', '! echo test', 'python:', 'merge m:1 id using inputs.dta; shell echo test',
  ]) {
    assert.throws(() => run(source, []), /External path or process command in master\.do:1/, source);
    assert.throws(() => run(source), /External path or process command in master\.do:1/, source);
  }
});

test("offers an explicit alias for literal root declarations without rewriting them", () => {
  for (const [declaration, root] of [
    ['cd "C:/Paper with spaces"', 'C:/Paper with spaces'],
    [String.raw`global root "D:\Paper"`, 'D:/Paper'],
    ['local root = "/srv/paper" // project directory', '/srv/paper'],
  ]) {
    const source = `version 18\n${declaration}\n`;
    assert.throws(() => run(source, []), error => error.message.includes('master.do:2') &&
      error.message.includes(`If this directory is the project root, rerun with --root-alias "${root}"`));
    assert.equal(run(source, [root]).rewrites[0].line, 2);
  }
  for (const source of ['use "C:/x"', 'cd "C:/"', 'cd "C:/Paper/../x"', 'cd "C:/Paper/$data"',
    'global other "C:/Paper"', 'local root "C:/Paper" + "sub"', 'cd "C:/Paper"; shell echo test']) {
    assert.throws(() => run(source, []), error => !error.message.includes('--root-alias'), source);
  }
});

test("preserves original bytes and macro references, and treats Unix roots as case sensitive", () => {
  const source = Buffer.from([42, 32, 233, 13, 10, 99, 100, 32, 34, 36, 114, 111, 111, 116, 34]);
  assert.equal(prepareSource(source, "master.do", [], target).buffer, source);
  assert.equal(run("local u: word 1 of abc").buffer.toString(), "local u: word 1 of abc");
  assert.equal(run('global root "D:/Paper"\ncd "$root"').buffer.toString(), `global root "${target}"\ncd "$root"`);
  assert.equal(run('use "//host/share/paper/sub/data.dta"', ["//HOST/share/paper"]).buffer.toString(), `use "${target}/sub/data.dta"`);
  assert.equal(run('use "/srv/paper/nested/input"', ["/srv/paper", "/srv/paper/nested"]).buffer.toString(), `use "${target}/input"`);
  assert.throws(() => run('cd "/srv/paper"', ["/srv/Paper"]));
});
