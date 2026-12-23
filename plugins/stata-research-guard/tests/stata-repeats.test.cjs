"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { changedLineNumbers, findRepeats: findAll, logicalLines, writingFindings } = require("../hooks/stata-repeats.cjs");

test("the outcome follows estimation prefixes and the IV method, even when the fit is stored", () => {
  const source = (fit) => [
    "local outcomes wage hours",
    "foreach y of local outcomes {",
    "    " + fit,
    '    estimates save "labor.ster", append',
    "}",
  ].join("\n");
  for (const fit of ["ivregress 2sls `y' age (grade = south)", "ivregress liml `y' (grade = south)",
    "ivregress gmm `y' (grade = south)", "svy: regress `y' union", "by south: regress `y' union",
    "xi: areg `y' i.race, absorb(industry)", "eststo m1: ivregress 2sls `y' age (grade = south)"]) {
    assert.deepEqual(writingFindings(source(fit)).map(f => [f.kind, f.lines]),
      [["outcome list", [1, 2, 3]]], fit);
  }
  for (const fit of ["ivregress 2sls hours (`y' = grade)", "svy: regress hours `y'",
    "by `y': regress hours grade", "ivregress `y' (grade = south)", "estimates replay `y'"]) {
    assert.deepEqual(writingFindings(source(fit)), [], fit);
  }
});

test("repeated coefficient assembly is one writing hint for the same statistic columns and handle", () => {
  const rows = ["pre", "post", "delayed"].map(sample =>
    'post `rows\' ("' + sample + '") (_b[1.offer]) (_se[1.offer]) ///\n    (e(N))');
  const source = rows.join("\n");
  assert.deepEqual(writingFindings(source).map(f => [f.kind, f.lines]), [["coefficient rows", [1, 3, 5]]]);
  const withDf = source.replaceAll("(e(N))", "(e(N)) (e(df_r))");
  assert.deepEqual(writingFindings(withDf).map(f => f.lines), [[1, 3, 5]]);
  assert.deepEqual(writingFindings(withDf.replace("(e(df_r))", "(e(r2))")), []);
  assert.deepEqual(writingFindings(rows.slice(0, 2).join("\n")), []);
  assert.deepEqual(writingFindings(source.replace("`rows'", "`summary'")), []);
  assert.deepEqual(writingFindings(source.replace("_b[1.offer]", "_b[1.offer#2.time]")), []);
  assert.deepEqual(writingFindings(source.replace("(e(N))", "(r(mean))")), []);
  assert.deepEqual(writingFindings(source.replace("(_b[1.offer])", '"(_b[1.offer])"')), []);
  assert.deepEqual(writingFindings(source.replace("post ", "* post ")), []);
  assert.deepEqual(writingFindings(source.replaceAll("post `rows'", "frame post stats")).map(f => f.kind),
    ["coefficient rows"]);
  assert.deepEqual(writingFindings(source.replaceAll("(_b[1.offer])", "(2*_b[1.offer])")), []);
});

test("three simple lincom display rows merit a single hint, contrasts and custom results do not", () => {
  const record = term => ["lincom " + term + ", level(95)",
    'post `rows\' ("group") ("' + term + '") (r(estimate)) (r(se)) ///',
    '    (r(lb)) (r(ub)) (e(N)) (e(N_clust))'].join("\n");
  const source = ["1.offer", "1.offer#1.rural", "2.period"].map(record).join("\n");
  const hints = text => writingFindings(text).filter(f => f.kind === "coefficient rows");
  assert.deepEqual(hints(source).map(f => f.lines), [[2, 5, 8]]);
  for (const extra of ["(r(p))", "(.)"]) {
    const display = source.replaceAll("(r(ub))", "(r(ub)) " + extra);
    assert.deepEqual(hints(display).map(f => f.lines), [[2, 5, 8]]);
    assert.deepEqual(hints(display.replace("(e(N))", "(r(N))")), []);
  }
  assert.deepEqual(hints(source.replaceAll("2.period", "1.offer + 1.offer#1.rural")), []);
  assert.deepEqual(hints(source.replace("lincom 1.offer,", "lincom 1.offer - 2.period,")), []);
  assert.deepEqual(hints(source.replace("lincom 1.offer,", "margins,")), []);
  assert.deepEqual(hints(source.replace("lincom 1.offer,", "lincom `contrast',")), []);
  assert.deepEqual(hints(source.replace("`rows'", "`other'")), []);
  assert.deepEqual(hints(source.replace("(r(lb))", "(exp(r(lb)))")), []);
  assert.deepEqual(hints(source.replace("post", "summarize pooled\npost")), []);
});

test("fixed relative file operands share one hint, without matching strings or caller paths", () => {
  const code = [
    'use "input/survey.dta", clear',
    'import delimited using "../raw data/wave.csv", clear',
    'merge 1:1 id using "원자료/people.dta"',
    'estimates save "results\\fit.ster", replace',
    'use "$input_dir/survey.dta", clear',
    'use "`folder\'/wave.dta", clear',
    'use "https://example.org/data.dta", clear',
    'use "C:/temporary/data.dta", clear',
    'use "`tmp\'", clear',
    'use id weight if kind == "kg/day" using "$d/x.dta", clear',
    'graph export "$output/plot.pdf", name("units/month")',
    '* save "old/file.dta", replace',
    'display "input/file.dta"',
    'program define read_data', 'use "input/file.dta", clear', 'end',
  ].join("\n");
  const hints = writingFindings(code).filter(row => row.kind === "literal project folder");
  assert.deepEqual(hints.map(row => row.lines), [[1, 2, 3, 4]]);
  assert.equal(findRepeats(code).some(row => row.kind === "literal project folder"), false);
});

test("authoring checks follow fixed outcomes through a fit, without changing a maintained log", () => {
  const source = [
    'local inputs "survey"', 'use "`inputs\'/roster.dta", clear', 'local outcomes "hours visits"',
    "foreach y of local outcomes {", "    quietly regress `y' treat", "    qui estimates save results, append", "}",
  ].join("\n");
  assert.deepEqual(writingFindings(source).map(f => [f.kind, f.lines]), [
    ["project path in local", [1, 2]], ["outcome list", [3, 4, 5]], ["quiet prefix", [5, 6]],
  ]);
  assert.deepEqual(findRepeats(source), []);
  const nested = [
    "local urban_vars math-reading attendance", "local rural_vars hours miles",
    "foreach sample in urban rural {", "    unab vars : ``sample'_vars'", "    foreach y of local vars {",
    "        quietly summarize `y' if offered == 0", "    }", "}",
  ].join("\n");
  assert.deepEqual(writingFindings(nested).map(f => f.kind), ["outcome list", "quiet prefix"]);
});

test("a fixed list of outcome stems differs from a wave, control or caller list", () => {
  const sample = "foreach item in reading math {\n    regress end_`item'_score assigned\n}";
  assert.deepEqual(writingFindings(sample).map(f => [f.kind, f.lines]), [["outcome list", [1, 2]]]);
  for (const code of [
    sample.replace("in reading math", "in 2015 2020"),
    sample.replace("in reading math", "of local measured"),
    sample.replace("in reading math", "of global subjects"),
    sample.replace("end_`item'_score assigned", "hours baseline_`item'"),
    sample.replace("end_`item'_score", "`wave'_`item'"),
    sample.replace("regress", "summarize"),
  ]) assert.deepEqual(writingFindings(code), [], code);
});

test("a comparison of list members does not confuse a contrast with a larger group", () => {
  const code = 'local terms "1.a 1.b 1.a#1.b"\nlocal joint "1.a + 1.b + 1.a#1.b"';
  assert.deepEqual(findAll(code), []);
  const both = code + '\nlocal again "1.a + 1.b + 1.a#1.b"';
  assert.deepEqual(findAll(both).map(f => f.kind), ["same macro value"]);
  const sample = 'local base "part == 0"\nlocal subset "part == 1 & region == 0"';
  assert.deepEqual(findAll(sample), []);
  assert.deepEqual(findAll(sample.replace("part == 1", "part == 0")).map(f => f.kind),
    ["macro value contained in another"]);
});

test("several literal groups can supply the same outcome loop", () => {
  const header = ["local sleep hours quality", "local work pay days"];
  const joined = ["foreach y in `sleep' `work' {", "    regress `y' offered", "}"];
  const nested = ["foreach set in sleep work {", "    foreach y of local `set' {", "        regress `y' offered", "    }", "}"];
  const inspect = lines => writingFindings(lines.join("\n")).filter(f => f.kind === "outcome list").map(f => f.lines);
  assert.deepEqual(inspect([...header, ...joined]), [[1, 2, 3, 4]]);
  assert.deepEqual(inspect([...header, ...nested]), [[1, 2, 4, 5]]);
  for (const body of [joined, nested]) {
    assert.deepEqual(inspect([header[0], ...body]), []);
    assert.deepEqual(inspect([...header, "local work `caller'", ...body]), []);
    assert.deepEqual(inspect([...header, ...body.map(s => s.replace("`y' offered", "pay `y'"))]), []);
  }
  assert.deepEqual(inspect(["global sleep hours quality", "global work pay days",
    "foreach set in sleep work {", "    foreach y of global `set' {", "        reg `y' offered", "    }", "}"]), []);
});

test("a literal family of local outcome lists is visible through an outer dataset loop", () => {
  const lines = [
    "local tests_a first-last bonus", "local tests_b pre post", "foreach sample in a b {",
    "    foreach y of varlist `tests_`sample'' {", "        regress `y' assigned", "    }", "}",
  ];
  assert.deepEqual(writingFindings(lines.join("\n")).map(f => [f.kind, f.lines]), [
    ["outcome list", [1, 2, 4, 5]],
  ]);
  // Dynamic sources may be populated by the caller. Do not invent their expansion.
  assert.deepEqual(writingFindings(lines.slice(1).join("\n")), []);
  const globals = [
    "global tests_a first-last bonus", "global tests_b pre post", "foreach sample in a b {",
    "    foreach y of varlist ${tests_`sample'} {", "        regress `y' assigned", "    }", "}",
  ];
  assert.deepEqual(writingFindings(globals.join("\n")), []);
});

test("a test and its p-value belong to the active model", () => {
  const repeats = cmds => findRepeats(cmds.join("\n")).filter(f => f.kind === "repeated commands");
  const initial = "regress wage offer wait if urban";
  const expanded = "regress wage offer wait age";
  for (const pair of [
    ["test offer = wait", "estadd scalar difference = r(p)"],
    ["testparm i.region", "local joint = r(p)"],
  ]) {
    assert.deepEqual(repeats([initial, ...pair, expanded, ...pair]), []);
    assert.deepEqual(repeats([initial, "tempvar cohort", "generate byte `cohort' = e(sample)",
      ...pair, expanded, ...pair]), []);
    assert.equal(repeats([initial, ...pair, ...pair]).length, 1);
    assert.equal(repeats([initial, ...pair, initial, ...pair]).length, 1);
  }
  const other = ["test offer = wait", "local copy = r(p) * 100"];
  assert.equal(repeats([initial, ...other, expanded, ...other]).length, 1);
});

test("a sample summary and its returned statistics depend on the active fit", () => {
  const readout = ["summarize wage if e(sample)", "local sd = r(sd)", "local n = r(N)",
    "summarize wage if e(sample) & assigned == 0, meanonly", "local baseline = r(mean)"];
  const repeats = cmds => findRepeats(cmds.join("\n")).filter(f => f.kind === "repeated commands");
  const fit = "areg wage assigned, absorb(site)";
  const extra = "areg wage assigned age, absorb(site)";
  assert.deepEqual(repeats([fit, "estimates store initial", ...readout, extra, ...readout]), []);
  assert.deepEqual(repeats([fit, ...readout, extra, ...readout]), []);
  assert.equal(repeats([fit, ...readout, ...readout]).length, 1);
  assert.equal(repeats([fit, ...readout, fit, ...readout]).length, 1);
  for (const same of [
    ["summarize wage", "local sd = r(sd)"],
    ["summarize wage if e(sample)", "local scale = r(sd) * 10"],
    ["summarize wage if e(sample)", "local fields wage hours"],
    ["summarize wage if e(sample)", "local sd = r(sd)", "generate double income = hours * wage"],
  ]) assert.equal(repeats([fit, ...same, extra, ...same]).length, 1);
});

test("two returned statistics belong to the calculations just above them", () => {
  const repeats = (...lines) => findRepeats(lines.flat().join("\n")).filter(f => f.kind === "repeated commands");
  const row = ["local baseline = r(mean)", "lincom assigned, level(95)"];
  const earnings = "summarize wage if e(sample) & assigned == 0, meanonly";
  const labor = "summarize hours if e(sample) & assigned == 0, meanonly";
  assert.deepEqual(repeats(earnings, row, labor, row), []);
  const test = ["local joint = r(p)", "lincom assigned, level(95)"];
  assert.deepEqual(repeats("test age tenure", test, "test age grade", test), []);
  assert.equal(repeats(earnings, row, earnings, row).length, 1);
  assert.equal(repeats("test age", test, "test age", test).length, 1);
  for (const extra of [
    ["local baseline = r(mean) * 100", "lincom assigned, level(95)"],
    [...row, "generate double cost = wage * hours"],
  ]) assert.equal(repeats(earnings, extra, labor, extra).length, 1);
  assert.equal(repeats(earnings, row, "summarize hours", row).length, 1);
});

test("a reported sample and linear combination belong to the fit that produced them", () => {
  const readout = ['display "N = " e(N) " clusters = " e(N_clust)', "lincom assigned, level(95)"];
  const first = ["regress hours assigned", "estimates save results, replace", "assert e(rank) == 2",
    'display as text "Base model"', ...readout];
  const next = ["regress hours assigned age", "estimates save results, append",
    'display as text "Add controls"', ...readout];
  const repeats = cmds => findRepeats(cmds.join("\n")).filter(f => f.kind === "repeated commands");
  assert.deepEqual(repeats([...first, ...next]), []);
  assert.equal(repeats([...first, ...readout]).length, 1);
  assert.equal(repeats([...first, ...first]).length, 1);
});

test("expand ranges as varlists and preserve unrelated or genuinely dynamic locals", () => {
  const group = 'global scores "math-reading test*"';
  const body = "\n    regress `y' assigned\n}";
  assert.deepEqual(writingFindings(group + "\nforeach y of global scores {" + body).map(f => f.kind),
    ["unexpanded variable range"]);
  assert.deepEqual(writingFindings(group + "\nforeach y of varlist $scores {" + body), []);
  assert.deepEqual(writingFindings('global scores "math reading"\nforeach y of global scores {' + body), []);
  assert.deepEqual(writingFindings("foreach y in hours visits {" + body).map(f => f.kind), ["outcome list"]);
  const data = [
    'local files "adults children"', "foreach file of local files {", '    use "`file\'.dta", clear', "}",
    'export excel effect se using "results.xlsx", firstrow(variables) replace',
    "local schools : levelsof school", "foreach s of local schools {", "    regress income grade if school == `s'", "}",
    'display "qui regress y x"', "* quietly regress y x", "program define build", "    quietly count", "end",
  ];
  assert.deepEqual(writingFindings(data.join("\n")), []);
});

const findRepeats = (...args) => findAll(...args).filter(({ advisory }) => !advisory);
const storageLines = (text) => findAll(text).filter(({ kind }) => kind.startsWith("estimate storage advisory"))
  .map(({ lines }) => lines);

// Synthetic depot data exercise repeated expressions, lists and plot options.
const eventStudy = String.raw`local parcel_counts "parcel_in parcel_out late_count"
local depot_metrics ///
    volume ln_volume ln_delay ///
    parcel_in parcel_out late_count
foreach outcome of local depot_metrics {
    reghdfe ${"`"}outcome' ib4.cycle##i.pilot, ///
        absorb(hub cycle zone#cycle route#cycle) vce(cluster hub)
    local base = subinstr("${"`"}outcome'", "raw_", "", 1)
    estimates store m_${"`"}base'
}
foreach outcome of local depot_metrics {
    local base = subinstr("${"`"}outcome'", "raw_", "", 1)
    coefplot m_${"`"}base', relocate(1*.cycle#1.pilot = 1 ///
        2.cycle#1.pilot = 2) ///
        xlabel(1 "First" 2 "Second" 3 "Third", labsize(10pt))
}
reghdfe ln_volume pilot, absorb(hub cycle zone#cycle route#cycle) vce(cluster hub)
coefplot m_volume, relocate(1*.cycle#1.pilot = 1 2.cycle#1.pilot = 2) ///
    xlabel(1 "First" 2 "Second" 3 "Third", labsize(10pt))
`;

test("the event-study repeats are each reported with their lines", () => {
  const findings = findRepeats(eventStudy);
  const found = (fragment) => findings.find((finding) => finding.text.includes(fragment));
  assert.deepEqual(found('subinstr("').lines, [8, 12]);
  assert.equal(found("parcel_counts"), undefined);
  assert.deepEqual(findAll(eventStudy).find(({ kind }) => kind === "macro value contained in another"), {
    kind: "macro value contained in another", advisory: true,
    text: "`parcel_counts' (parcel_in parcel_out late_count) is inside `depot_metrics'", lines: [1, 2],
  });
  // absorb(), relocate() and xlabel() repeat across commands but stay in each command.
  for (const option of ["absorb(", "relocate(", "xlabel("]) assert.equal(found(option), undefined);
  assert.equal(findings.filter((finding) => finding.kind === "repeated expression").length, 1);
});

test("comments, a single loop body and macro reuse are not repeats", () => {
  const clean = String.raw`
* absorb(hub cycle zone#cycle route#cycle) in a comment
global event_fe hub cycle zone#cycle route#cycle
/* absorb(hub cycle zone#cycle route#cycle) */
foreach y in volume delay {
    reghdfe ${"`"}y' treat, absorb(hub cycle) vce(cluster hub) // absorb(hub cycle zone#cycle route#cycle)
    coefplot, keep($event_coefficients_for_figures)
    coefplot, keep($event_coefficients_for_figures)
}
`;
  assert.deepEqual(findRepeats(clean), []);
});

test("repeated command runs and literals that repeat a macro are reported", () => {
  const text = String.raw`
global input_dir "C:/data/v3"
use "C:/data/v3/panel.dta", clear
keep if inrange(cycle, 1, 12)
summarize volume
use "C:/data/v3/panel.dta", clear
keep if inrange(cycle, 1, 12)
`;
  const kinds = findRepeats(text).map((finding) => finding.kind);
  assert.ok(kinds.includes("repeated commands"));
  // A one-item value such as a single path is not compared.
  assert.equal(kinds.includes("literal repeats a macro"), false);
  const twoItems = findRepeats('global outcomes "age grade"\nsummarize age grade, detail\n');
  assert.deepEqual(twoItems.map((finding) => finding.lines), [[1, 2]]);
});

test("only complete varlist elements outside explicit specifications repeat a macro", () => {
  const program = `global outcomes "age grade"
summarize oldage grade
summarize age grade_group
fvexpand c.age grade
fvexpand age grade##i.year
fvexpand age grade*
fvexpand i.(year age grade industry)
fvexpand treated##(year age grade industry)
regress wage age grade
eststo main: regress wage i.age grade##i.year
esttab main, keep(_cons age grade 1.educ#c.age)
coefplot (main, drop(_cons age grade)), order(_cons age grade)
reghdfe wage hours, absorb(state age grade industry)
summarize age grade, detail`;
  const findings = findRepeats(program).filter(({ kind }) => kind === "literal repeats a macro");
  assert.deepEqual(findings.map(({ lines }) => lines), [[1, 14]]);
});

test("a literal inside a quoted path or display string can repeat a macro", () => {
  const program = `global input_dir "C:/Data Archive"
local label "Model estimates"
use "C:/Data Archive/panel.dta", clear
display "Model estimates by year"`;
  const findings = findRepeats(program).filter(({ kind }) => kind === "literal repeats a macro");
  assert.deepEqual(findings.map(({ lines }) => lines), [[1, 3], [2, 4]]);
});

test("subsets of an independent outcome list are advisory while the standalone list stays visible", () => {
  const source = ["global figure_axes wage hours", "foreach y in tenure wage hours grade {",
    "    summarize `y'", "}", "summarize wage hours, detail"].join("\n");
  const repeats = findAll(source).filter(({ kind }) => kind === "literal repeats a macro");
  assert.deepEqual(repeats.map(({ advisory, lines }) => [advisory, lines]), [[false, [1, 5]], [true, [1, 2]]]);
});

test("reports one command sequence with all spans and advises on repeated two-command loop work", () => {
  const chunk = "use panel_data, clear\nkeep if age > 65";
  const copy = findRepeats(`${chunk}\nsummarize y\n${chunk}\nsummarize x\n${chunk}`);
  assert.deepEqual(copy.map(({ advisory, spans }) => [advisory, spans]), [[false, [[1, 2], [4, 5], [7, 8]]]]);
  const loop = name => ["foreach v in " + name + " {", "clonevar clean_`v' = `v'",
    "replace clean_`v' = 0 if missing(`v')", "}"].join("\n");
  const advisory = findAll(`${loop("hours")}\n${loop("wage")}`).find(({ kind }) => kind === "repeated commands");
  assert.equal(advisory.advisory, true);
});

test("saving and checking each fitted model is not a repeated command run", () => {
  const text = String.raw`
regress ln_wage union, vce(robust)
qui sum ln_wage if e(sample) & period == 2, meanonly
estadd scalar avg = r(mean)
estimates save "$ster_dir/ln_wage_main.ster", replace
assert e(N) == _N
regress ln_wage union age grade, vce(robust)
qui sum ln_wage if e(sample) & period == 2, meanonly
estadd scalar avg = r(mean)
estimates save "$ster_dir/ln_wage_main.ster", append
assert e(N) == _N
regress ln_wage union age grade tenure, vce(robust)
qui sum ln_wage if e(sample) & period == 2, meanonly
estadd scalar avg = r(mean)
estimates save "$ster_dir/ln_wage_main.ster", append
assert e(N) == _N
`;
  assert.deepEqual(findRepeats(text).filter((finding) => finding.kind === "repeated commands"), []);
  // Work done again after the save is still reported.
  const redone = `${text}summarize ln_wage if e(sample)\ncollapse (mean) ln_wage, by(union)\n` +
    "regress hours union, vce(robust)\nsummarize ln_wage if e(sample)\ncollapse (mean) ln_wage, by(union)\n";
  assert.ok(findRepeats(redone).some((finding) => finding.kind === "repeated commands"));
});

test("predictions beside distinct fits do not count as duplicate work", () => {
  const prediction = "predict double fitted if e(sample), xb\ngenerate double residual = wage - fitted if e(sample)";
  const block = (fit, output) => `${fit}\n${prediction}\nsave "${output}", replace\ndrop fitted residual`;
  const baseline = "regress wage union";
  const before = block(baseline, "base.dta");
  const distinct = block("regress wage union grade", "adjusted.dta");
  const repeated = block(baseline, "same.dta");
  const duplicate = code => findRepeats(code).some(({ kind }) => kind === "repeated commands");
  assert.equal(duplicate(`${before}\n${distinct}`), false);
  assert.equal(duplicate(`${before}\n${repeated}`), true);
});

test("abbreviated saves and stores can accompany distinct model specifications", () => {
  const checkAndStore = String.raw`assert e(N) > 100
noisily esti stor ${"`"}model'
estim save "${"`"}model'.ster", replace`;
  const text = `local model baseline\nregress y i.treat\n${checkAndStore}\n` +
    `local model sensitivity\nregress y i.treat##i.year\n${checkAndStore}\n`;
  assert.deepEqual(findAll(text), []);
});

test("different outcomes are distinct, a duplicated fit and save is still a repeat", () => {
  const block = (y, controls = "treat") => [
    `regress ${y} ${controls}`, `summarize ${y} if e(sample), meanonly`, "estadd scalar avg = r(mean)",
    `estimates save "results/${y}.ster", replace`, `outreg2 using "${y}.xls", replace`,
  ].join("\n");
  const baseline = block("wage");
  assert.deepEqual(findRepeats(`${baseline}\n\n${block("hours")}`), []);
  assert.deepEqual(findRepeats(`${baseline}\n\n${block("hours", "treat age")}`), []);
  const exact = 'reg y x\nestimates save "main.ster", replace';
  assert.ok(findRepeats(`${exact}\n\n${exact}`).some(({ kind }) => kind === "repeated commands"));
});

test("repeated eststo prefix fits are commands in addition to storage advisories", () => {
  const fitModels = `eststo baseline: regress y i.treat
eststo sensitivity: regress y i.treat##i.year`;
  const text = `${fitModels}\ndisplay "Fit the same models again"\n${fitModels}`;
  assert.deepEqual(findRepeats(text).map(({ kind, spans }) => [kind, spans]),
    [["repeated commands", [[1, 2], [4, 5]]]]);
  assert.deepEqual(storageLines(text), [[1, 2, 4, 5]]);
});

test("a macro comparison needs complete literal values in the same order", () => {
  const code = [
    "local slots 1 3 2", "local labels Visits Expense Fee", "local reverse Fee Expense Visits",
    "local position : word `row' of `slots'", "local title : word `row' of `labels'",
    "local workers age wage `sector'", "local firms age wage `industry'",
    "local count : word count age wage", "local size : word count hours wage",
    "summarize age wage", "local actual Visits Expense Fee",
  ].join("\n");
  const findings = findAll(code).filter(({ kind }) => kind.includes("macro"));
  assert.deepEqual(findings.map(({ kind, lines }) => [kind, lines]), [["same macro value", [2, 11]]]);
});

test("a macro that only holds another macro is reported", () => {
  const findings = findRepeats('global metrics "volume delay"\nlocal y_list "$metrics"\nforeach y of local y_list {\n}\n');
  assert.deepEqual(findings.map((finding) => [finding.kind, finding.lines]), [["second name for a macro", [2]]]);
});

test("word selections and snapshots survive later assignments to their sources", () => {
  const source = [
    "local key : word 1 of `measures'", "local label : word 1 of `labels'",
    "local previous `key'", "local key : word 2 of `measures'",
    'local original "$panel"', 'if `update\' global panel "v2"',
    "local current `label'", "global label other",
    "local first `item'", "foreach item in area size {", "    display `item'", "}",
  ].join("\n");
  const aliases = findAll(source).filter(f => f.kind.includes("macro"));
  assert.deepEqual(aliases.map(f => f.lines), [[7]]);
  assert.deepEqual(findAll("#delimit ;\nlocal a: word 1 of left right; local b: word 2 of up down;"), []);
});

test("state copies and aliases used through constructed names are retained", () => {
  const source = ["local state `mode'", "if `ready' local state append", "local group_wage $wages",
    "foreach group in wage hours {", "    summarize `group_`group''", "}", "local direct $wages"].join("\n");
  const aliases = findRepeats(source).filter(({ kind }) => kind === "second name for a macro");
  assert.deepEqual(aliases.map(({ lines }) => lines), [[7]]);
});

test("strings, multiline comments and semicolon commands preserve their physical spans", () => {
  const source = [
    'display "a  //  b" // label',
    'display `"example "merge m:m" /// text"\'',
    'label variable x "/* literal"',
    '#delimit ;',
    'quietly regress y /* note',
    '  */ i.group##c.age,',
    '  vce(robust); display "x;y";',
    '#delimit cr',
    'regress y ///', '  x1 /// note', '  x2', '* comment', 'summarize y',
  ].join("\r\n");
  assert.deepEqual(logicalLines(source), [
    { line: 1, end: 1, text: 'display "a  //  b"' },
    { line: 2, end: 2, text: 'display `"example "merge m:m" /// text"\'' },
    { line: 3, end: 3, text: 'label variable x "/* literal"' },
    { line: 5, end: 7, text: "quietly regress y i.group##c.age, vce(robust)" },
    { line: 7, end: 7, text: 'display "x;y"' },
    { line: 9, end: 11, text: "regress y x1 x2" },
    { line: 13, end: 13, text: "summarize y" },
  ]);
  assert.deepEqual(findAll(source), []);
});

test("nested comments and star comments end at the same boundaries as Stata 18", () => {
  const source = `version 18
clear
/* outer /* inner */ display "hidden_in_block"
 */
display "visible_one"
#delimit ;
* comment; display "visible_two";
* continued
 display "hidden_after_star";
display "visible_three";
#delimit cr
display "example_verified"`;
  const displays = logicalLines(source).filter(({ text }) => text.startsWith("display"));
  assert.deepEqual(displays.map(({ line, text }) => [line, text]), [
    [5, 'display "visible_one"'], [7, 'display "visible_two"'],
    [10, 'display "visible_three"'], [12, 'display "example_verified"'],
  ]);
});

test("a loop item checked against a group global or a pattern is reported", () => {
  const text = String.raw`foreach outcomes in "$throughput" "$delays" {
    if "${"`"}outcomes'" == "$throughput" local step 0.1
}
if strmatch("${"`"}outcome'", "parcel_*_late") local step = 0.1
if "${"`"}sample'" == "night" keep if shift == 2
`;
  const findings = findRepeats(text).filter((finding) => finding.kind === "membership looked up with if");
  assert.deepEqual(findings.map((finding) => finding.lines), [[2], [4]]);
});

test("parsing an item name or coefficient stripe is not a decision about its group", () => {
  const source = [
    'local item = substr("`field\'", strpos("`field\'", "_") + 1, .)',
    'if strpos("`term\'", "#") > 0 {',
    '    local label = subinstr("`term\'", "#", " x ", .)',
    '}',
    'gen byte visible = strmatch("`project\'", "pilot*")',
    'keep if regexm("`term\'", "[a-z]")',
    'if strmatch("`term\'", "exact") local group 1',
    'display "if strmatch("',
  ];
  assert.deepEqual(findAll(source.join("\n")).filter(f => f.kind === "membership looked up with if"), []);
});

test("quiet estimation and summary blocks need no warning", () => {
  const text = "qui regress y x\nestimates store fitted\nquietly {\n    summarize y\n}\netable, estimates(fitted)\n";
  assert.deepEqual(findRepeats(text), []);
});

test("patterns the rules forbid are reported, and allowed look-alikes are not", () => {
  const text = String.raw`reghdfe y x, absorb($main_fe) vce($cluster)
reghdfe y x, a(hub cycle) vce(cluster hub)
merge m:m id using "x.dta"
merge m:1 id using "x.dta", keep(match)
keep if _merge == 3
capture which reghdfe
global summary "volume delay if sample == 1"
global measures "volume delay if_rate"
estout m1 using t.tex, order($summary_variables) keep($outcomes)
coefplot m1, relocate($positions)
`;
  const findings = findAll(text);
  const lines = findings.flatMap((finding) => finding.lines).sort((a, b) => a - b);
  assert.deepEqual(lines, [1, 3, 6, 7, 10]);
  assert.deepEqual(findings.filter(({ advisory }) => advisory).flatMap(({ lines }) => lines), [1, 10]);
});

test("merge status filters can preserve a diagnostic or select a specific sample", () => {
  const cases = [
    'merge m:1 id using "x.dta"\nkeep if _merge == 3',
    'merge m:1 id using "x.dta"\ntabulate _merge\nkeep if _merge == 3',
    'merge m:1 id using "x.dta"\nkeep if _merge == 3 | _merge == 1',
    'merge m:1 id using "x.dta"\nkeep if _merge == 3 ///\n    & eligible == 1',
    'use "merged_panel.dta", clear\nkeep if _merge == 3',
  ];
  for (const program of cases) assert.deepEqual(findRepeats(program), [], program);
});

test("the many-to-many merge warning covers prefixed, inline and delimiter-separated commands", () => {
  const text = `* merge m:m id using "x.dta"
/* merge m:m id using "x.dta" */
// merge m:m id using "x.dta"
capture noisily merge m:m id using "x.dta"
frame panel: merge m:m id using "x.dta"
version 18.0: frame panel : merge ///
    m:m id using "x.dta"
if _rc == 0 merge m:m id using "x.dta"
#delimit ;
display 1; merge m:m id using "x.dta";`;
  const findings = findRepeats(text).filter(({ kind }) => kind.startsWith("merge m:m:"));
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0].lines, [4, 5, 6, 8, 10]);
  assert.match(findings[0].kind, /inspect the intended key and unit of observation/);
  assert.match(findings[0].kind, /joinby only if all pairs within each key are intended/);
});

test("loading, naming and plotting shortcuts the rules forbid are reported", () => {
  const text = String.raw`use id cycle volume if sample == 1 using "panel.dta", clear
use "panel.dta", clear
keep if sample == 1
local min_${"`"}y' = r(min)
local ++number
local ${"`"}spec'_df = e(df_r)
matrix main_b = e(b)
mat main_V = e(V)
matrix list e(b)
_natscale 0 1 5
`;
  // Each pattern is one finding that lists all of its lines.
  const findings = findAll(text);
  assert.deepEqual(findings.map(({ lines }) => lines), [[1], [4, 6], [7, 8]]);
  assert.equal(findings[2].advisory, true);
});

test("literal alternatives lead to the fit only in their own loop", () => {
  const source = [
    "forvalues column = 1/2 {",
    '    local rhs ""',
    "    if `column' == 2 {",
    '        local rhs "age i.region"',
    "    }",
    "    qui eststo m`column': reg hours ///",
    "        union `rhs', vce(robust)",
    "}",
    "reg hours union `rhs'",
  ].join("\n");
  const choices = (text, changed) => findAll(text, changed).filter(f => f.kind === "conditional fit terms");
  assert.deepEqual(choices(source, new Set([7])), [{
    kind: "conditional fit terms", advisory: true,
    text: "rhs selects (empty) / age i.region", lines: [2, 4, 6],
  }]);
  assert.deepEqual(choices(source, new Set([9])), []);
  for (const other of [
    source.replace("age i.region", ""),
    source.replace("age i.region", "$controls"),
    source.replace("    qui", '    local rhs "tenure"\n    qui'),
    source.replace("union `rhs'", "union").replace("vce(robust)", 'title("`rhs\'")'),
  ]) assert.deepEqual(choices(other), []);
});

test("a one-line if can select a hidden sample for the next inner fit", () => {
  const lines = [
    "foreach s in all urban rural {",
    "    local sample",
    '    if "`s\'" == "urban" local sample if urban == 1',
    '    if "`s\'" == "rural" local sample if urban == 0',
    "    foreach y of global wages {",
    "        reg `y' union ///",
    "            `sample', vce(robust)",
    "    }",
    "}",
    "reg hours age `sample'",
  ];
  const selected = (source, changed) => findAll(source.join("\n"), changed).filter(f => f.kind === "conditional fit terms");
  assert.deepEqual(selected(lines, new Set([7])), [{
    kind: "conditional fit terms", advisory: true, lines: [2, 3, 4, 6],
    text: "sample selects (empty) / if urban == 1 / if urban == 0",
  }]);
  assert.deepEqual(selected(lines, new Set([10])), []);
  for (const reset of ['local sample "if enrolled"', "local sample `rule'", "local sample"]) {
    assert.deepEqual(selected(lines.toSpliced(5, 0, reset)), []);
  }
  const display = lines.toSpliced(2, 2, 'if 1 display "local sample if age"');
  assert.deepEqual(selected(display), []);
  assert.deepEqual(selected(lines.map(s => s.replace("`sample',", "if eligible,"))), []);
});

test("a third nested loop and an if inside an if are reported", () => {
  const text = String.raw`foreach a in 1 2 {
    capture noisily foreach b in 1 2 {
        foreach c in 1 2 {
            display "{hline}"
        }
    }
}
if 1 {
    foreach a in 1 2 {
        if 2 {
            display 1
        }
    }
}
if 1 {
    display 1
}
else {
    display 2
}
`;
  assert.deepEqual(findRepeats(text).map((finding) => [finding.kind, finding.lines[0]]),
    [["third nested loop", 3], ["if block nested inside another if block", 10]]);
});

test("models visibly linked to storage or an active output are reviewed for .ster coverage", () => {
  const text = String.raw`foreach y of global outcomes {
    capture noisily reghdfe ${"`"}y' treat, absorb(hub cycle) vce(cluster hub)
    estimates store ${"`"}y'
}
eststo m1: reg wage age
by foreign: regress price mpg
coefplot .
`;
  assert.deepEqual(storageLines(text), [[2, 5, 6]]);
  // Saving the loop model leaves the two later models unsaved.
  const savedLoop = text.replace("estimates store", "est save \"$ster_dir/`y'.ster\", replace\n    estimates store");
  assert.deepEqual(storageLines(savedLoop), [[6, 7]]);
  const savedAll = String.raw`regress y x1
estimates store m1
estimates save "m1.ster", replace
regress y x1 x2
estimates save "m2.ster", replace
esttab m1
`;
  assert.deepEqual(storageLines(savedAll), []);
  // The literal list is complete. The contents of an external macro are unknown.
  const savedAtEnd = String.raw`eststo m1: regress y x1
eststo m2: regress y x1 x2
foreach m in m1 m2 {
    estimates restore ${"`"}m'
    estimates save "${"`"}m'.ster", replace
}
`;
  assert.deepEqual(storageLines(savedAtEnd), []);
  assert.deepEqual(storageLines(savedAtEnd.replace("in m1 m2", "of global models")), [[1, 2]]);
  const oneOfThree = String.raw`regress y x1
estimates store m1
estimates save "m1.ster", replace
regress y x1 x2
estimates store m2
regress y x1 x2 x3
estimates store m3
esttab m1 m2 m3
`;
  assert.deepEqual(storageLines(oneOfThree), [[4, 6]]);
  // A model shown only in the log keeps nothing for later output.
  assert.deepEqual(findAll("regress wage age\ndisplay _b[age]\n"), []);
  assert.deepEqual(storageLines("regress y x\netable"), [[1]]);
});

test("restoring and saving a literal estimate only covers the fit held under that name", () => {
  const text = `eststo m1: regress y x
regress y x z
capture noisily estimates store m2
estimates restore m1
estimates save "m1.ster", replace
esttab m1 m2
`;
  assert.deepEqual(storageLines(text), [[2]]);
  assert.deepEqual(storageLines(`${text}estimates restore m2\nestimates save "m2.ster", replace`), []);
  const replaced = text.replace("estimates restore m1", `estimates use "earlier.ster"
estimates store m1
estimates restore m1`);
  assert.deepEqual(storageLines(replaced), [[1, 2]]);
  const conditional = text.replace("estimates save \"m1.ster\", replace", `if ready {
    estimates save "m1.ster", replace
}`);
  assert.deepEqual(storageLines(conditional), [[1, 2]]);
});

test("replaying an estimate keeps the link to the original fit", () => {
  const review = cmd => storageLines(["regress y x", cmd, "estimates store main"].join("\n"));
  assert.deepEqual(review("quietly regress, level(95)"), [[1]]);
  assert.deepEqual(review("regress"), [[1]]);
  assert.deepEqual(review("quietly regress y z, level(95)"), [[2]]);
  assert.deepEqual(storageLines("quietly regress, level(95)\nestimates store external"), []);
});

test("temporary names restored indirectly can be titled and appended before reporting", () => {
  const source = [
    "tempname first second", "regress y x", "estimates store `first'",
    "regress y x z", "estimates store `second'", "foreach model in first second {",
    "estimates restore ``model''", "estimates title: Fit `model'",
    'estimates save "fits.ster", append', "lincom x", "}",
  ].join("\n");
  assert.deepEqual(storageLines(source), []);
  assert.deepEqual(storageLines(source.replace("in first second", "in second")), [[2]]);
  for (const variant of [
    source.replace("append", "replace"), source.replace("``model''", "`model'"),
    source.replace("estimates title:", "regress y z //"),
    source.replace("tempname first second", "local first A"),
  ]) assert.deepEqual(storageLines(variant), [[2, 4]]);
});

test("plotting before a restore/save loop does not lose its archived models", () => {
  const source = [
    "regress wage union", "estimates store Wage",
    "regress hours union", "estimates store Hours",
    "coefplot Wage Hours", "foreach name in Wage Hours {",
    "    estimates restore `name'", "    estimates save \"$ster/`name'.ster\", replace", "}",
  ].join("\n");
  assert.deepEqual(storageLines(source), []);
  assert.deepEqual(storageLines(source.replace("in Wage Hours", "in Wage")), [[3]]);
  const sameFile = source.replace("`name'.ster", "results.ster");
  assert.deepEqual(storageLines(sameFile), [[1, 3]]);
  assert.deepEqual(storageLines(sameFile.replace("replace", "append")), []);
  assert.deepEqual(storageLines(source.replace("restore `name'", "restore Hours")), [[1, 3]]);
  assert.deepEqual(storageLines(source.replace("estimates save", "if ready estimates save")), [[1, 3]]);
  assert.deepEqual(storageLines(source.replace("estimates save", "regress price mpg\nestimates save")), [[1, 3]]);
});

test("prediction fits are unrelated to later outputs built from other results", () => {
  const prediction = "regress y x\npredict double fitted\n";
  for (const exportCode of [
    'estimates use "prebuilt.ster"\nestimates store reported\nesttab reported',
    'est use "prebuilt.ster"\ncoefplot .',
    'esti use "prebuilt.ster"\netable',
    'etable, estimates(prebuilt)',
    'collect export "table.xlsx", replace',
    'eststo dir',
  ]) assert.deepEqual(storageLines(prediction + exportCode), [], exportCode);
});

test("known estimates abbreviations preserve links and only a save gives storage credit", () => {
  const linked = "regress y x\nesti stor m1\nregress y x z\nestimat res m1\n";
  assert.deepEqual(storageLines(linked), [[1]]);
  assert.deepEqual(storageLines(`${linked}estim save "m1.ster"`), []);
  assert.deepEqual(storageLines(`${linked}estim saves "m1.ster"`), [[1]]);
  assert.deepEqual(storageLines(`${linked}est_output save "m1.ster"`), [[1]]);
});

test("with changed lines, only repeats that touch them are reported", () => {
  const base = 'local base = subinstr("`y\'", "raw_", "", 1)';
  const text = `${base}\nregress y x\n${base}\nglobal inbound "a b"\nglobal traffic "a b c"\n`;
  assert.equal(findAll(text).length, 2);
  assert.deepEqual(findRepeats(text, changedLineNumbers(text, ["regress y x"])), []);
  const changed = changedLineNumbers(text, ['global traffic "a b c"']);
  assert.deepEqual(findRepeats(text, changed), []);
  assert.deepEqual(findAll(text, changed).map(({ kind, advisory }) => [kind, advisory]), [["macro value contained in another", true]]);
  // A continuation line inside a command counts for the whole command.
  const wrapped = `${base}\nlocal base = subinstr("\`y'", ///\n    "raw_", "", 1)\n`;
  assert.equal(findRepeats(wrapped, changedLineNumbers(wrapped, ['    "raw_", "", 1)'])).length, 1);
});

test("review additional stored fits and respect explicit saves", () => {
  for (const fit of ["glm y x", "stcox x", "heckman y x, select(s = z)", "xtivreg y (x = z), fe"]) {
    assert.deepEqual(storageLines(fit + "\nestimates store fit"), [[1]], fit);
    assert.deepEqual(storageLines(fit + "\nestimates save fit, replace"), [], fit);
  }
});

test("literal replace removes prior file coverage while append and independent copies survive", () => {
  const pair = 'reg y x\nest store first\nest save "fit.ster", replace\nreg y z\nest store second\nest save fit, replace';
  assert.deepEqual(storageLines(pair), [[1]]);
  assert.deepEqual(storageLines(pair.replace("fit, replace", "fit, append")), []);
  assert.deepEqual(storageLines(pair.replace("fit, replace", "other, replace")), []);
  assert.deepEqual(storageLines(pair.replace("reg y z", "est save backup, replace\nreg y z")), []);
  assert.deepEqual(storageLines(pair.replaceAll("fit", "$path/fit")), []);
  assert.deepEqual(storageLines("reg y x\netable, keep(x)"), [[1]]);
  assert.deepEqual(storageLines("reg y x\netable, keep(x) estimates(m1)"), []);
  for (const prefix of ["svy, subpop(s): ", "mi estimate: ", "bs, reps(5): ", ""]) {
    assert.deepEqual(storageLines(prefix + "logi y x\nest sto m\nest sa foo"), [[1]], prefix);
  }
});

test("the storage review and source checks recognize the same command spellings", () => {
  const { sourceChecks } = require("../hooks/stata-repeats.cjs");
  const { estimators, spellings } = require("../hooks/stata-statements.cjs");
  for (const word of spellings(estimators)) {
    assert.deepEqual(storageLines(word + " y x\nest sto fit"), [[1]], word);
  }
  assert.deepEqual(storageLines('reg y x\nest save first, replace\nreg y z\nest save "first.ster", replace'), [[1]]);
  assert.deepEqual(storageLines('reg y x\nest save first, replace\ncd other\nreg y z\nest save first, replace'), []);
  assert.deepEqual(storageLines("reg y x\nest store a\nest save a, replace\nreg y z\nest store b\nest save a, append\nreg y w\nest save a, replace"), [[1, 4]]);
  assert.deepEqual(sourceChecks("n mer m:m id using a").findings.map(f => f.kind), ["merge m:m"]);
});

test("an archive survives clear and estimates subcommands respect their own syntax", () => {
  const base = "reg y x\nest sto m\nest   save   a.ster , replace\n";
  const again = "reg y z\nestimates save a, replace";
  assert.deepEqual(storageLines(base + "clear\n" + again), [[1]]);
  for (const boundary of ["cd other", "do other.do", "if s {"]) {
    assert.deepEqual(storageLines(base + boundary + "\n" + again), []);
  }
  for (const short of ["r", "rep", "replac", "ap", "app", "appen"]) {
    assert.deepEqual(storageLines("reg y x\nest sto m\nest save f, " + short), [[1]], short);
  }
  const link = "reg y x\nest   stor   old\nreg y z\n";
  assert.deepEqual(storageLines(link + "est   rest  old\nest  save  a, append"), []);
  assert.deepEqual(storageLines(link + "est re old\nest save a, replace"), [[1]]);
  assert.deepEqual(storageLines(link + "est res old\nest sav a, replace"), [[1]]);
});

test("shared subcommand resolution respects foreach, file and estimate positions", () => {
  const { commandName, subcommandName } = require("../hooks/stata-statements.cjs");
  const { sourceChecks } = require("../hooks/stata-repeats.cjs");
  for (const [short, full, kind] of [
    ["mer m:m id using d", "merge m:m id using d", "merge m:m"],
    ["u x if s using d", "use x if s using d", "sample inside use"],
    ["conf command reg", "confirm command reg", "installation probe"],
    ["glo xs x if y==1", "global xs x if y==1", "condition in global"],
    ["tempfile f\nsa `f'", "tempfile f\nsave `f'", "tempfile `f'"],
    ["loc xs y z\nforeach y of loc xs {\nreg `y' x\n}", "local xs y z\nforeach y of local xs {\nreg `y' x\n}", "outcome list"],
    ["glo xs y-z\nforeach y of glo xs {", "global xs y-z\nforeach y of global xs {", "unexpanded variable range"],
    ["foreach y of var y z {\nreg `y' x\n}", "foreach y of varlist y z {\nreg `y' x\n}", "outcome list"],
    ['import delim using "a/b.csv"', 'import delimited using "a/b.csv"', "literal project folder"],
    ['export delim using "a/b.csv"', 'export delimited using "a/b.csv"', "literal project folder"],
    ['import exc using "a/b.xlsx"', 'import excel using "a/b.xlsx"', "literal project folder"],
  ]) {
    const a = sourceChecks(short).findings;
    assert.ok(a.some(f => f.kind === kind), short);
    assert.deepEqual(a, sourceChecks(full).findings);
  }
  assert.equal(commandName("gl"), "global");
  for (const word of ["lo", "gl", "va", "newv"]) assert.equal(subcommandName("foreach", word), word);
  for (const word of ["ke", "dro"]) assert.equal(commandName(word), word);
  assert.equal(subcommandName("import", "deli"), "deli");
  assert.equal(subcommandName("export", "ex"), "ex");
  assert.equal(subcommandName("est", "res"), "restore");
  assert.equal(subcommandName("est", "re"), "replay");
  assert.equal(subcommandName("est", "sa"), "sa");
  assert.deepEqual(sourceChecks("global xs y-z\nforeach y of gl xs {").findings, []);
});

test("Stata 18 delimiter directives and star comments keep physical rows and suppress hidden commands", () => {
  for (let n = 1; n <= 7; n++) {
    const directive = "#" + "delimit".slice(0, n);
    const source = [directive + " ;", 'di "OK 1"; di "OK 2";', '* note /// ;',
      'di "hidden"; di "OK 3";', '* note /* ; */ ; di "OK 4";', directive + " cr",
      '* note ///', 'di "hidden" ///', 'di "hidden"', '* note /*', 'di "hidden"', '*/ di "hidden"',
      '* note "///"', 'di "OK 5"', '* note // ///', 'di "OK 6"', '* note///', 'di "OK 7"'].join("\r\n");
    assert.deepEqual(logicalLines(source).map(({line, text}) => [line, text]),
      [2, 2, 4, 5, 14, 16, 18].map((line, i) => [line, 'di "OK ' + (i + 1) + '"']), directive);
  }
});
