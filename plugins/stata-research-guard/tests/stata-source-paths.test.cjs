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
    'cd "D:/Paper"; shell echo test', 'use "D:/Paper/$other"',
    'outsheet x using "C:/outside/a.csv"', 'outfile x using "C:/outside/a.raw"', 'postfile h x using "C:/outside/a"',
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
    'local cardinality "m:1"',
  ].join("\n");
  for (const aliases of [[], ["D:/Paper"]]) {
    const result = run(source, aliases);
    assert.equal(result.buffer.toString(), source);
    assert.deepEqual(result.rewrites, []);
  }
});

test("keeps binscatter patterns and texdoc messages verbatim by their argument roles", () => {
  const source = [
    "if regexm(`\"`savegraph'\"',\"\\.[a-zA-Z0-9]+$\") confirm new file `\"`savegraph'\"'",
    'if 1 & !inlist("line", "linear", "quadratic") {',
    '    di as text "Continuing"',
    '}',
    "if `message' di _n as txt \"\\TeXdoc_OOM\"",
    String.raw`quietly display ustrregexrf("sample", "\p{L}+(,|;)", "x")`,
    String.raw`local changed = regexr(substr("a,b", 1, 2), "\b", "z")`,
    String.raw`local matches = ustrregexm("abc", "\p{L}+")`,
    String.raw`local wide_matches = regexmatch("abc", "\d+")`,
  ].join("\n");
  assert.equal(run(source).buffer.toString(), source);
  assert.deepEqual(run(source).rewrites, []);
});

test("keeps display text, ordinary labels, project-relative names and macro replacements", () => {
  const source = [
    'esttab, varlabels( ///',
    String.raw`    contribution "\% Contribution" ///`,
    '    level "/level")',
    "display as error `group_id' as error \"/\"`e(N_clust)'",
    'capture noisily display "D:/Paper" "../raw" "/outside/data"',
    String.raw`di "\% label" "\\server\share\f.dta"`,
    'label define groups 1 "Control" 2 "Treated"',
    String.raw`label variable x "Rate \delta"`,
    'lab var x "tables/base"',
    'la de notes 1 "Control/Treated" 2 "./output/results"',
    String.raw`local output_name: subinstr local output_name "\" "/", all`,
    "matrix data = (`=subinstr(\"`rows'\",\" \",\"\\\",.)' \\ .)",
  ].join("\n");
  for (const aliases of [[], ["D:/Paper"]]) {
    const result = run(source, aliases);
    assert.equal(result.buffer.toString(), source);
    assert.deepEqual(result.rewrites, []);
  }
});

test("keeps graph labels, LaTeX table options and file write content verbatim", () => {
  const source = [
    "twoway scatter y x, legend(label(1 \"B`=ustrunescape(\"ᴀ\")'/outside\"))",
    String.raw`esttab using "x.tex", mgroups(A, prefix(\multicolumn{@span}{c}{) suffix(}) span erepeat(\cmidrule(lr){@span}))`,
    String.raw`file write ofile "\begin{tabular}{l c c c}" _n`,
    String.raw`twoway scatter y x, title(saving(/display-only))`,
  ].join("\n");
  const result = run(source);
  assert.equal(result.buffer.toString(), source);
  assert.deepEqual(result.rewrites, []);
});

test("checks file arguments next to harmless strings, including inside a display expression", () => {
  for (const source of [
    String.raw`if regexm(name, "\.[a-z]+$") confirm new file "C:/outside/a.dta"`,
    String.raw`if regexm(name, "\.[a-z]+$") confirm new file C:/outside/a.dta`,
    String.raw`if regexm(name, "\d+") use "/outside/a.dta"`,
    'display "/output"; use "/outside/a.dta"',
    'display fileexists("/outside/a.dta")',
    'display regexm(fileread("/outside/a.dta"), "a")',
    'esttab using "/outside/result.tex", varlabels(x "/label")',
    'log using "/outside/run.log"', 'graph export "/outside/exhibit.png"',
    'file open handle using "/outside/result.txt", write', 'if 1 shell echo test',
    'display "message"; winexec echo test', 'if (1) ! echo test',
    'capture javacall Example method',
  ]) assert.throws(() => run(source), /External path or process command/, source);
  const mixed = String.raw`if regexm(name, "\.[a-z]+$") confirm new file "D:/Paper/out.dta"`;
  const result = run(mixed);
  assert.equal(result.buffer.toString(), mixed.replace("D:/Paper", target));
  assert.equal(result.rewrites.length, 1);
});

test("checks positional, using and saving filenames, including across continuations", () => {
  for (const source of [
    'use x if inlist(group, 1, 2) using "/outside/input.dta"',
    'saveold "/outside/input.dta"', 'append using "input.dta" "/outside/other.dta"',
    'joinby id using "/outside/input.dta"', 'import delimited using "/outside/input.csv"',
    'export excel x using "/outside/result.xlsx"', 'outreg2 using "/outside/result.tex"',
    'estout using "/outside/result.tex"', 'texsave using "/outside/result.tex"',
    'putexcel using "/outside/result.xlsx"', 'putexcel set "/outside/result.xlsx"',
    'graph save plot "/outside/result.gph"', 'graph use "/outside/result.gph"',
    'cmdlog using "/outside/run.txt"', 'do "/outside/model.do"', 'run "/outside/model.do"',
    'include "/outside/model.do"', 'mkdir "/outside/output"', 'rmdir "/outside/output"',
    'estimates save "/outside/result.ster"', 'estimates use "/outside/result.ster"',
    'infile x using "/outside/input.raw"', 'insheet using "/outside/input.csv"',
    'twoway scatter y x, saving("/outside/result.gph", replace)',
    'twoway scatter y x, title("/label") ///\n  saving(///\n    "/outside/result.gph", replace)',
    'merge m:1 id using ///\n  "/outside/input.dta"',
    "local input=\"/outside/input.dta\"\nuse \"`input'\"",
    'global dir "relative"\nuse "$dir/../outside.dta"',
    "local file \"../outside.dta\"\nuse \"`file'\"",
    'cd ".."',
  ]) assert.throws(() => run(source), /External path or process command/, source);
  const source = 'twoway scatter y x, title("D:/Paper") ///\n  saving("D:/Paper/out.gph", replace)';
  const result = run(source);
  assert.equal(result.buffer.toString(), source.replace("D:/Paper/out.gph", target + "/out.gph"));
  assert.deepEqual(result.rewrites.map(({ line, from }) => [line, from]), [[2, "D:/Paper/out.gph"]]);
});

test("still refuses absolute paths and external processes alongside Stata colon syntax", () => {
  for (const source of [
    'use C:/x', String.raw`use C:\x`, 'save "C:/x"', String.raw`save "C:\x"`,
    'use "/outside/data"', 'merge m:1 id using "C:/x"', String.raw`merge m:1 id using C:\x`,
    'global inputs "C:/x"', 'use C:/x, clear',
    'import delimited "/outside/data.csv"', String.raw`copy "sample.dta" "\\server\share\f.dta"`,
    String.raw`erase "C:\data"`, 'export delimited "../raw"',
    'cd "/"', 'cd "\\"', String.raw`use "\% input.dta"`,
    'global root "/"', String.raw`copy "\% label" "/outside/file"`,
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

test("command abbreviations share the same rejection and relocation boundaries", () => {
  for (const pair of [["save", "sa"], ["use", "u"], ["global root", "gl root"], ["local root", "loc root"],
    ["merge m:1 id using", "mer m:1 id using"], ["graph export", "gr export"], ["estimates save", "est save"],
    ["append using", "ap using"], ["run", "ru"], ["cd", "chdir"], ["translate input.log"]]) {
    for (const cmd of pair) {
      assert.throws(() => run(`capt quie ${cmd} "C:/outside/a"`), /External path/);
      const line = `capt quie ${cmd} "D:/Paper/result"`;
      assert.equal(run(line).buffer.toString(), line.replace("D:/Paper", target));
    }
  }
  for (const cmd of ["sh", "she", "shel", "shell", "rm", "winexec", "python", "javacall", "!"]) {
    for (const prefix of ["", "if 1 ", "qui ", "#d ;\ndi 1; "]) {
      assert.throws(() => run(prefix + cmd + " example;"), /External path/, prefix + cmd);
    }
  }
});

test("division, comments and macro suffixes do not relax output path checks", () => {
  for (const source of ['gen share = (a+b)/c', 'reg y x //note', 'use ${root}\\a', 'gen p = dir + "/sub/x"',
    'esttab, prehead("\\begin{table}")', 'split x, parse("/")', "loc q = (`a'+1)/`b'"]) {
    assert.equal(run(source).buffer.toString(), source);
  }
  for (const source of ['putdocx save "/outside", replace', 'putpdf save "\\outside\\a.pdf", replace',
    'local p "C:external"', 'di "a"; unknown "C:/a/b"', 'save "/outside"', 'save C:external']) {
    assert.throws(() => run(source), /External path/, source);
  }
  assert.equal(run('putpdf save "D:/Paper/a.pdf"').buffer.toString(), 'putpdf save "' + target + '/a.pdf"');
});

test("rejects unclassified external paths without treating arithmetic or output text as files", () => {
  for (const arg of ['C:external', '"C:external"', '"C:/outside"', 'C:\\outside', '"../outside"', '../outside', '"/outside"',
    '/outside', '"\\\\server\\share\\x"', 'file("C:/outside")', 'file(/outside)', 'title("C:/unclassified")', 'x("../outside")',
    '"D:/Paper/output"', 'using "https://example.invalid/a"', 'sub/../../outside']) {
    assert.throws(() => run("unknown " + arg), /External path/, arg);
  }
  for (const source of ['sa relative, replace', 'di "/outside"',
    'gr twoway scatter sh rm, title("C:/title")', '* sa "C:/outside"', 'gen x = a / b', 'gen x = a /b', 'loc q = 1 /2', 'sa ${root}/out.dta',
    'mer m:1 id using inputs', 'reg sa u sh rm', 'by x: gen t=_n', 'bys g x: reg y t', 'unknown "plain text"']) {
    assert.equal(run(source).buffer.toString(), source);
  }
});

test("a star comment in semicolon mode ends before the next executable command", () => {
  for (const directive of ["#d ;", "#delimit ;"]) {
    const prefix = directive + "\n* comment; ";
    assert.throws(() => run(prefix + 'sa "C:/outside/sentinel.dta", replace;'), /master\.do:2/);
    assert.throws(() => run(prefix + "sh echo x;"), /External path/);
    const line = prefix + 'sa "D:/Paper/sentinel.dta", replace;';
    assert.equal(run(line).buffer.toString(), line.replace("D:/Paper", target));
  }
  const comment = '* comment; sa "C:/outside/sentinel.dta", replace;';
  assert.equal(run(comment).buffer.toString(), comment);
});

test("legacy CR lines cannot hide writes or shift a relocated path", () => {
  const source = '* header\rdi "text"\rsa "D:/Paper/results.dta", replace\r';
  assert.throws(() => run(source, []), /master\.do:3/);
  const result = run(source);
  assert.equal(result.buffer.toString(), source.replace("D:/Paper", target));
  assert.deepEqual(result.rewrites.map(r => r.line), [3]);
});

test("parenthesized commands and file expressions cannot turn a pathname into display text", () => {
  for (const command of ['if(1) shell echo test', 'cap if(1) sh echo test', 'cd "~"', "cd ~",
    'di filewrite(("C:/outside"), "x", 1)', 'di filewrite(cond(1, "C:/outside", "relative"), "x")',
    'di filewrite(cond(x, "relative", "../private"), "/payload")',
    'di fileread(strtrim("C:/outside"))', 'di fileexists(lower("/outside"))']) {
    assert.throws(() => run(command), /External path or process command/, command);
  }
  for (const text of ['di filewrite("local", "C:/outside", 1)', 'di fileexists("local") "/label"',
    'di filewrite(cond(x,"local","other"),"../payload")', 'if(1) di "C:/outside"', 'di "filewrite(C:/outside)"']) {
    assert.equal(run(text).buffer.toString(), text);
  }
  for (const source of ['if(1) sa "D:/Paper/out", replace', 'di filewrite(("D:/Paper/out"), "/label")']) {
    assert.equal(run(source).buffer.toString(), source.replace("D:/Paper", target));
  }
});

test("Stata accepts a quote directly after a command or using", () => {
  for (const command of ['sa"D:/Paper/out", replace', 'file open f using"D:/Paper/out", write replace']) {
    assert.equal(run(command).buffer.toString(), command.replace("D:/Paper", target));
  }
  assert.equal(run('di"C:/label"').buffer.toString(), 'di"C:/label"');
  assert.deepEqual([...run('include"header.doh"').called], ["header.doh"]);
});

test("an inline evaluated write or unresolved script cannot be certified from a masked macro", () => {
  for (const source of [
    "di `=filewrite(\"C:/outside\",\"x\",1)'", "di `\"`=filewrite(\"C:/outside\",\"x\",1)'\"'",
    "local size = `=filewrite(\"C:/outside\",\"x\",1)'", "local job steps.txt\ndo \"`job'\"",
  ]) assert.throws(() => run(source), /Cannot verify.*master\.do:/, source);
  for (const source of ["di `=1+2'", "do \"scripts/part`n'.do\"", "include \"$root/header.doh\"",
    "* di `=filewrite(\"C:/outside\",\"x\",1)'", 'di "filewrite(C:/outside)"']) {
    assert.equal(run(source).buffer.toString(), source);
  }
});

test("a command hidden in a macro cannot dispatch unchecked scripts during comparison", () => {
  for (const source of ["`cmd' step.txt", "$cmd step.txt", "${cmd} step.txt", "qui `cmd' step.txt",
    "noisily: `cmd' step.txt", "if 1 `cmd' step.txt", "if(1) cap `cmd' step.txt", "else $cmd step.txt",
    "qui ///\n`cmd' step.txt", "frame other: `cmd' step.txt", "if _N == 3 `cmd' step.txt",
    "if (`gate' == _N) `cmd' step.txt", "if 1 & 1 `cmd' step.txt", "if inlist(_N, 3, 4) qui `cmd' step.txt"]) {
    assert.throws(() => run("local cmd do\n" + source), /Cannot verify.*command.*master\.do:[23]/, source);
  }
  for (const source of ["regress y `controls' $more", "if `flag' == 1 display `flag'", "if ( `flag' ) {",
    "di \"`cmd'\"", "local cmd do", "local d = `n'", "save `file', replace", "do `path'/run.do",
    "foreach v in `vars' {", "quietly do $root/helper.do", "* `cmd' step.txt",
    "if _N == `rows' display `rows'", "if _N == 3 replace `name'=_n", "if ( `rows' == 3 ) display `rows'"]) {
    assert.equal(run(source).buffer.toString(), source);
  }
});

test("quoted script names retain the executed leaf even with Windows suffix normalization", () => {
  for (const entry of ['include "step.txt "', 'run "sub/step.txt."', 'do "step.txt. . "']) {
    assert.deepEqual([...run(entry).called], ["step.txt"]);
  }
  for (const entry of ['do "step.txt"arg', 'run "step.txt"arg.do', 'do "step.txt":1']) {
    assert.throws(() => run(entry), /Cannot verify.*script name/, entry);
  }
  assert.deepEqual([...run('do "sub/step file.txt" "arg.do"').called], ["step file.txt"]);
});

test("a macro can turn displayed or transformed paths into real file arguments", () => {
  for (const value of ['local dest : display "C:/outside"', 'cap loc dest: di "C:/outside"',
    'global dest : di "../outside"', 'local dest = subinstr("C:/outside", "a", "b", .)',
    'local dest = regexr("C:/outside", "none", "")', 'loc dest = subinstr("a","a","C:/outside",.)',
    'local dest = regexr("a","a","../outside")', 'local dest : subinstr local dest "a" "C:/outside", all',
    'local dest : di subinstr("C:/outside", "a", "b", .)']) {
    assert.throws(() => run(value), /External path/, value);
  }
  for (const text of ['di "C:/outside"', 'di subinstr("C:/outside", "a", "b", .)',
    'local dest = subinstr("folder/name", "/", "-", .)', 'local match = regexm("x", "\\w")',
    'local dest : display %5.2f 3.1', 'local note : subinstr local note "/" "-", all',
    'local flag = regexm("C:/project", "test")', 'local name = subinstr(name, "C:/prefix", "", .)',
    'local names : subinstr local names "C:/prefix" "", all', 'local path = subinstr(name, "\\", "/", .)']) {
    assert.equal(run(text).buffer.toString(), text);
  }
});

test("labels that look like external paths can be retrieved or decoded into filenames", () => {
  for (const source of [
    String.raw`label define groups 1 "\Control" 2 "/Treated"`,
    String.raw`label variable x "\delta"`,
    'lab var x "/absolute-looking label"', 'label variable x "../label"',
    'label define names 1 "C:/external"', 'labe de names 1 "C:/external"',
    'la var x "D:/Paper/out"', 'la save group using "C:/outside", replace',
    'label save group using "C:/outside", replace',
  ]) assert.throws(() => run(source), /External path/, source);
});

test("nested macros do not hide inline file calls or extend them into displayed examples", () => {
  for (const source of [
    "di `=fileexists(\"C:/outside\")'",
    "di `\"`=`=`ok'+1'+strlen(fileread(\"C:/outside\"))'\"'",
    "di `\"`: di strlen(fileread(\"C:/outside\"))'\"'",
    "di `\"`=`ok'+strlen(fileread(\"C:/outside\"))'\"'",
    "di `\"`=`ok'+`ok'+filewrite(\"C:/outside\",\"x\",1)'\"'",
    "di `\"`=`=2+1'+fileexists(\"C:/outside\")'\"'",
  ]) assert.throws(() => run("local ok 1\n" + source), /inline file expression.*master\.do:2/, source);
  for (const source of [
    "di `\"Value `=1+1'. Text: fileread(\"C:/outside\")\"'",
    "di `\"Value `ok'. Text: filewrite(\"C:/outside\",\"X\")\"'",
    "di fileexists(\"data/marker.txt\")",
  ]) assert.equal(run(source).buffer.toString(), source);
});

test("division in macro expressions is not a root path", () => {
  for (const source of ["local n = 20/5", "local n = 20 /5", "local n = 20 / 5", "global n = (20) / 5"]) {
    assert.equal(run(source).buffer.toString(), source);
  }
  for (const source of ['local p "/"', 'local p = "/"', 'cd /', 'global p /']) {
    assert.throws(() => run(source), /External path/, source);
  }
});

test("a slash joined to an empty prefix can resolve outside the staged project", () => {
  for (const source of [
    'di filewrite("" + "/out.csv", "result", 1)',
    'di filewrite("" + /// "data" +\n "/out.csv", "result", 1)',
    'di fileread(cond(1, "", "data")+"/out.csv")',
    'local root ""\ndi fileexists("`root\'" + "/out.csv")',
    'local root ""\nlocal dest = "`root\'"+"/out.csv"\nfile open h using "`dest\'", write replace',
    'global dest = ""+"/out.csv"', 'local path = strtrim(" ")+"/out.csv"',
    'di filewrite("data" + "/../out.csv", "result", 1)',
  ]) assert.throws(() => run(source), /External path/, source);
  for (const source of [
    'di filewrite("data" + "/out.csv", "result", 1)',
    'local dest = "data" + "/out.csv"', 'local dest = "data"+"/out.csv"',
    'local dest = "data" /* directory */ + ///\n "/out.csv"',
    'di filewrite("out.csv", "" + "/payload", 1)',
  ]) assert.equal(run(source).buffer.toString(), source, source);
});

test("an explicitly empty directory immediately before a filename leaves a rooted suffix", () => {
  for (const [declaration, prefix] of [
    ['local dir ""', "`dir'"], ["loc dir", "`dir'"], ['qui: loc dir = ""', "`dir'"],
    ['local dir /* output */ ""', "`dir'"], ['gl dir ""', "$dir"], ["global dir", "${dir}"],
    ['local dir `""\'', "`dir'"], ['gl dir = `""\'', "$dir"],
  ]) {
    for (const file of ["sa " + prefix + "/out", 'file open h using "' + prefix + '/out", write replace']) {
      assert.throws(() => run(declaration + "\n" + file), /Empty directory macro.*master.do:2/);
    }
  }
  for (const source of [
    'local dir ""\nlocal dir "data"\nsa "`dir\'/out"',
    'local dir `"data"\'\nsa "`dir\'/out"', 'local dir "aa"\nsa "`dir\'/out"',
    'global dir "data"\nlocal dir ""\nsa "${dir}/out"',
    'local Dir "data"\nlocal dir ""\nsa "`Dir\'/out"',
    'local dir ""\ndi "`dir\'/caption"',
    'local prefix ""\nsa "`prefix\'results.dta"',
  ]) assert.equal(run(source).buffer.toString(), source);
});
