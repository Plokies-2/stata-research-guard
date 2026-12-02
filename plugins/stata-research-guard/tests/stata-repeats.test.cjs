"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { changedLineNumbers, findRepeats: findAll, logicalLines } = require("../hooks/stata-repeats.cjs");

const findRepeats = (...args) => findAll(...args).filter(({ advisory }) => !advisory);
const storageLines = (text) => findAll(text).filter(({ advisory }) => advisory).map(({ lines }) => lines);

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
  assert.equal(found("parcel_counts").kind, "macro value contained in another");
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

test("saving and checking each fitted model is not a repeated command run", () => {
  const text = String.raw`
regress ln_wage union, vce(robust)
estimates save "$ster_dir/ln_wage_main.ster", replace
assert e(N) == _N
regress ln_wage union age grade, vce(robust)
estimates save "$ster_dir/ln_wage_main.ster", append
assert e(N) == _N
regress ln_wage union age grade tenure, vce(robust)
estimates save "$ster_dir/ln_wage_main.ster", append
assert e(N) == _N
`;
  assert.deepEqual(findRepeats(text).filter((finding) => finding.kind === "repeated commands"), []);
  // Work done again after the save is still reported.
  const redone = `${text}summarize ln_wage if e(sample)\ncollapse (mean) ln_wage, by(union)\n` +
    "regress hours union, vce(robust)\nsummarize ln_wage if e(sample)\ncollapse (mean) ln_wage, by(union)\n";
  assert.ok(findRepeats(redone).some((finding) => finding.kind === "repeated commands"));
});

test("abbreviated saves and stores can accompany distinct model specifications", () => {
  const checkAndStore = String.raw`assert e(N) > 100
noisily esti stor ${"`"}model'
estim save "${"`"}model'.ster", replace`;
  const text = `local model baseline\nregress y i.treat\n${checkAndStore}\n` +
    `local model sensitivity\nregress y i.treat##i.year\n${checkAndStore}\n`;
  assert.deepEqual(findAll(text), []);
});

test("repeated eststo prefix fits are commands in addition to storage advisories", () => {
  const fitModels = `eststo baseline: regress y i.treat
eststo sensitivity: regress y i.treat##i.year`;
  const text = `${fitModels}\ndisplay "Fit the same models again"\n${fitModels}`;
  assert.deepEqual(findRepeats(text).map(({ kind, spans }) => [kind, spans]),
    [["repeated commands", [[1, 2], [4, 5]]]]);
  assert.deepEqual(storageLines(text), [[1, 2, 4, 5]]);
});

test("a macro that only holds another macro is reported", () => {
  const findings = findRepeats('global metrics "volume delay"\nlocal y_list "$metrics"\nforeach y of local y_list {\n}\n');
  assert.deepEqual(findings.map((finding) => [finding.kind, finding.lines]), [["second name for a macro", [2]]]);
});

test("continuation lines join into one command spanning its physical lines", () => {
  assert.deepEqual(logicalLines("regress y ///\n  x1 /// note\n  x2\n* comment\nsummarize y"),
    [{ line: 1, end: 3, text: "regress y x1 x2" }, { line: 5, end: 5, text: "summarize y" }]);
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
  const lines = findRepeats(text).flatMap((finding) => finding.lines).sort((a, b) => a - b);
  assert.deepEqual(lines, [1, 3, 6, 7, 10]);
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
  assert.deepEqual(findRepeats(text).map((finding) => finding.lines), [[1], [4, 6], [7, 8]]);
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
  // Checking coverage for a macro-driven closing loop requires reading its sources.
  const savedAtEnd = String.raw`eststo m1: regress y x1
eststo m2: regress y x1 x2
foreach m in m1 m2 {
    estimates restore ${"`"}m'
    estimates save "${"`"}m'.ster", replace
}
`;
  assert.deepEqual(storageLines(savedAtEnd), [[1, 2]]);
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
  assert.equal(findRepeats(text).length, 2);
  assert.deepEqual(findRepeats(text, changedLineNumbers(text, ["regress y x"])), []);
  assert.deepEqual(findRepeats(text, changedLineNumbers(text, ['global traffic "a b c"'])).map((finding) => finding.kind),
    ["macro value contained in another"]);
  // A continuation line inside a command counts for the whole command.
  const wrapped = `${base}\nlocal base = subinstr("\`y'", ///\n    "raw_", "", 1)\n`;
  assert.equal(findRepeats(wrapped, changedLineNumbers(wrapped, ['    "raw_", "", 1)'])).length, 1);
});
