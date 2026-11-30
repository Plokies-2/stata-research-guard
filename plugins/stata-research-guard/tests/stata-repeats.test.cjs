"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { changedLineNumbers, findRepeats: findAll, logicalLines } = require("../hooks/stata-repeats.cjs");

const unsaved = "estimates kept only in memory: add estimates save after each model";
// Most fixtures fit models without saving them; that check has its own test below.
const findRepeats = (...args) => findAll(...args).filter((finding) => finding.kind !== unsaved);

// Repeats a user found by hand in an event-study do-file.
const eventStudy = String.raw`local parcel_counts "parcel_in parcel_out late_count"
local depot_metrics ///
    volume ln_volume ln_late_count ///
    parcel_in parcel_out late_count
foreach outcome of local depot_metrics {
    reghdfe ${"`"}outcome' ib4.cycle##i.pilot, ///
        absorb(hub cycle zone#cycle route#cycle) vce(cluster hub)
    local base = subinstr("${"`"}outcome'", "raw_", "", 1)
    estimates store m_${"`"}base'
}
foreach outcome of local depot_metrics {
    local base = subinstr("${"`"}outcome'", "raw_", "", 1)
    coefplot m_${"`"}base', relocate(2015*.year#1.pilot = 1 ///
        2.year#1.pilot = 2) ///
        xlabel(1 "First" 2 "Second" 3 "Third", labsize(10pt))
}
reghdfe ln_pay treat, absorb(hub year zone#cycle route#cycle) vce(cluster hub)
coefplot m_pay, relocate(2015*.year#1.pilot = 1 2.year#1.pilot = 2) ///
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
* absorb(hub year zone#cycle route#cycle) in a comment
global event_fe hub year zone#cycle route#cycle
/* absorb(hub year zone#cycle route#cycle) */
foreach y in trip_minutes late_minutes {
    reghdfe ${"`"}y' treat, absorb(hub cycle) vce(cluster hub) // absorb(hub year zone#cycle route#cycle)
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
summarize trip_minutes
use "C:/data/v3/panel.dta", clear
keep if inrange(cycle, 1, 12)
`;
  const kinds = findRepeats(text).map((finding) => finding.kind);
  assert.ok(kinds.includes("repeated commands"));
  // A one-item value such as a single path is not compared.
  assert.equal(kinds.includes("literal repeats a macro"), false);
  const twoItems = findRepeats('global controls "age grade"\nregress wage age grade\n');
  assert.deepEqual(twoItems.map((finding) => finding.lines), [[1, 2]]);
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

test("a macro that only holds another macro is reported", () => {
  const findings = findRepeats('global financial "trip_minutes late_minutes"\nlocal y_list "$financial"\nforeach y of local y_list {\n}\n');
  assert.deepEqual(findings.map((finding) => [finding.kind, finding.lines]), [["second name for a macro", [2]]]);
});

test("continuation lines join into one command spanning its physical lines", () => {
  assert.deepEqual(logicalLines("regress y ///\n  x1 /// note\n  x2\n* comment\nsummarize y"),
    [{ line: 1, end: 3, text: "regress y x1 x2" }, { line: 5, end: 5, text: "summarize y" }]);
});

test("a loop item checked against a group global or a pattern is reported", () => {
  const text = String.raw`foreach outcomes in "$depot_size" "$quality" {
    if "${"`"}outcomes'" == "$depot_size" local step 0.1
}
if strmatch("${"`"}outcome'", "pilot_item*_any") local step = 0.1
if "${"`"}sample'" == "network_a" keep if market == 1
`;
  const findings = findRepeats(text).filter((finding) => finding.kind === "membership looked up with if");
  assert.deepEqual(findings.map((finding) => finding.lines), [[2], [4]]);
});

test("commands and blocks under quietly are reported", () => {
  const text = "quietly regress y x\nqui {\n    summarize y\n}\nregress y x\ncapture quietly drop z\n";
  assert.deepEqual(findRepeats(text).filter((finding) => finding.kind === "quietly hides log output")
    .map((finding) => finding.lines), [[1], [2]]);
});

test("patterns the rules forbid are reported, and allowed look-alikes are not", () => {
  const text = String.raw`reghdfe y x, absorb($main_fe) vce($cluster)
reghdfe y x, a(firm year) vce(cluster firm)
merge m:m id using "x.dta"
merge m:1 id using "x.dta", keep(match)
keep if _merge == 3
capture which reghdfe
global summary "trip_minutes late_minutes if sample == 1"
global finance "trip_minutes late_minutes if_rate"
estout m1 using t.tex, order($summary_variables) keep($outcomes)
coefplot m1, relocate($positions)
`;
  const lines = findRepeats(text).flatMap((finding) => finding.lines).sort((a, b) => a - b);
  assert.deepEqual(lines, [1, 3, 5, 6, 7, 10]);
});

test("loading, naming and plotting shortcuts the rules forbid are reported", () => {
  const text = String.raw`use id year trip_minutes if sample == 1 using "panel.dta", clear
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

test("models kept for output without estimates save are reported", () => {
  const text = String.raw`foreach y of global outcomes {
    capture noisily reghdfe ${"`"}y' treat, absorb(hub cycle) vce(cluster hub)
    estimates store ${"`"}y'
}
eststo m1: reg wage age
by foreign: regress price mpg
`;
  assert.deepEqual(findAll(text).filter((finding) => finding.kind === unsaved).map((finding) => finding.lines), [[2, 5, 6]]);
  // Saving the loop model leaves the two later models unsaved.
  const savedLoop = text.replace("estimates store", "est save \"$ster_dir/`y'.ster\", replace\n    estimates store");
  assert.deepEqual(findAll(savedLoop).filter((finding) => finding.kind === unsaved).map((finding) => finding.lines), [[6, 7]]);
  const savedAll = String.raw`regress y x1
estimates store m1
estimates save "m1.ster", replace
regress y x1 x2
estimates save "m2.ster", replace
esttab m1
`;
  assert.deepEqual(findAll(savedAll).filter((finding) => finding.kind === unsaved), []);
  // A closing loop that restores and saves each stored model covers all of them.
  const savedAtEnd = String.raw`eststo m1: regress y x1
eststo m2: regress y x1 x2
foreach m in m1 m2 {
    estimates restore ${"`"}m'
    estimates save "${"`"}m'.ster", replace
}
`;
  assert.deepEqual(findAll(savedAtEnd).filter((finding) => finding.kind === unsaved), []);
  const oneOfThree = String.raw`regress y x1
estimates store m1
estimates save "m1.ster", replace
regress y x1 x2
estimates store m2
regress y x1 x2 x3
estimates store m3
esttab m1 m2 m3
`;
  assert.deepEqual(findAll(oneOfThree).filter((finding) => finding.kind === unsaved).map((finding) => finding.lines), [[4, 6]]);
  // A model shown only in the log keeps nothing for later output.
  assert.deepEqual(findAll("regress wage age\ndisplay _b[age]\n"), []);
});

test("with changed lines, only repeats that touch them are reported", () => {
  const base = 'local base = subinstr("`y\'", "raw_", "", 1)';
  const text = `${base}\nregress y x\n${base}\nglobal pay "a b"\nglobal labor "a b c"\n`;
  assert.equal(findRepeats(text).length, 2);
  assert.deepEqual(findRepeats(text, changedLineNumbers(text, ["regress y x"])), []);
  assert.deepEqual(findRepeats(text, changedLineNumbers(text, ['global labor "a b c"'])).map((finding) => finding.kind),
    ["macro value contained in another"]);
  // A continuation line inside a command counts for the whole command.
  const wrapped = `${base}\nlocal base = subinstr("\`y'", ///\n    "raw_", "", 1)\n`;
  assert.equal(findRepeats(wrapped, changedLineNumbers(wrapped, ['    "raw_", "", 1)'])).length, 1);
});
