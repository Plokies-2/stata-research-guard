# After Editing a Maintained .do File

The writing skill defines the scope of cleanup and repair. Review the actual changes and the relevant definitions. Edit hooks can point to lines that deserve a second look. They do not enforce a reply format.

## Review the edited region

Trace a group statistic to the records and unit that form its denominator. For legacy `xi:` terms, follow generated indicator and coefficient names through stored estimates, tests and tables before changing the fit. Check the existing display settings and use an output command's own options when its labels are unreadable.

For a changed report, [check the display](output-checks.md#what-the-reader-sees) as well as the stored values. Can a reader see the sign of a small effect and the decimal places of its uncertainty? When a category changes, follow its name to the point or column, and check the last label too. Reuse existing results for display-only edits.

After refitting, check notes about cluster counts and covariance adjustments against the new estimates and log.

After the final edit to maintained `.do` files, locate each changed region in the actual diff. Read the whole file when it has 300 lines or fewer; otherwise read each changed region and the 50 lines before and after it, clipped at file boundaries, and merge overlapping ranges. For a deletion, inspect the surviving context, or the before version if the whole file was removed. Then find and read where the globals, locals, variables, and saved files used in the changed region are defined, even when the definition is far above or in another do-file; a new macro or variable that duplicates an existing one is usually visible only there.

- Review every changed operation by its purpose, inputs, effects, and consumers. Ask whether existing code already does the work, an existing command can do it through its default or a supported option, the needed choice or value is already known and can be written directly, or an existing macro, variable, or saved dataset already holds what the new code builds.
- Look for overlapping responsibilities through the affected flow, from inputs to saved and displayed outputs. Follow directly connected producers and consumers outside the nearby lines when needed. Work can be redundant even when it uses different syntax, is split across commands or files, or sits before or after an existing step.
- Name the concrete step that could be removed or reused and check that removing it preserves the required behavior: inputs, sample, group definitions, weights, missing values, execution order, state, side effects, and outputs. Separate operations are justified when they produce distinct required results, apply real conditions, or protect a meaningful invariant.
- Before combining two group averages, check whether the second one weights each first-stage group equally. Trace the units and counts into the output. [Grouped figures and tables](descriptive-outputs.md#build-the-plotted-data-next-to-the-figure)
- Check whether a repeated path or outcome list already has a meaningful name. Before removing a variable used only in a row filter, trace who enters the resulting table or model. A baseline-eligibility or common-sample variable can serve its entire purpose in that one line. Remove a filter when the intended population and the producer or saved result establish that it is extraneous. Preserve the existing population while an unexplained difference is unresolved.
- An adjacent match-only filter can move into `merge, keep(match)` if the same rows survive and nobody needs the full merge report. Keep a separate filter when earlier diagnostics count unmatched rows or when retention also depends on an observation's characteristics. [Stata merge manual](https://www.stata.com/manuals/dmerge.pdf)
- Follow a captured command to the first place its success matters. If `capture append using ...` fails, a later save may publish an incomplete dataset or overwrite the only accumulated copy. For a requested repair of a confirmed bug, let a required append fail visibly. For an optional input, check what can be absent and run the calculation openly. If two distinct failures both need handling, branch on each at its check or save the first return code before the second `capture`. [Stata capture manual](https://www.stata.com/manuals/pcapture.pdf)
- Reuse genuine duplicates and explain copies that serve distinct purposes. Trace saved fits to the actual exhibit and specification. Conditional saves and names constructed in loops need a source check.
- For alignment failures in the [common check](general-rules.md#house-rules), use `node hooks/stata-align.cjs <file.do> --lines <edited ranges>` to fix spacing. Split lines that cannot fit and keep unedited lines intact.
- Fix duplicates within the requested scope and reread the affected ranges. Report what changed or any duplicate that remains. If a range cannot be read, report the range and reason instead of claiming completion.

Most dirty code comes from two habits: an `if` where a plain list would do, and a hand-written step where existing code, data, or a Stata command already does the work. The groups below illustrate them; they are not a checklist, so react to any redundancy of the same kind. Simple does not mean few characters: a block that shows its specification in each command is simpler than a short one that hides it behind macros. An outcome-group global like `$accuracy` reveals its members; macros for model or output arguments (`` `spec'_rhs ``, `$main_fe`, `$event_axes`) hide what the command does. Keeping an edit minimal limits its scope; it does not mean keeping duplicated logic inside the flow you are changing.

```stata
* A. Rebuilding what already exists
global accuracy2 "$accuracy voltage_error"             // add the outcome to $accuracy where it is defined
cap mkdir "$root/derived"                              // $derived already names it: cap mkdir "$derived"
gen byte bench_run = inlist(run_mode, 2, 4) if !missing(run_mode)
    // The saved panel already contains this flag. Rename bench_flag bench_run in its producer before save.
use "sensor_panel_copy.dta", clear                       // read the canonical prepared panel
summarize temp_error pressure_error flow_error          // the group already has a name: summarize $accuracy

* B. Branching where a list or a block would do
foreach v of varlist *_pct {
    if strpos("`v'", "battery") | strpos("`v'", "uptime") local use `v'
}                                                       // global operation battery_pct uptime_pct; foreach v of global operation
foreach y in battery_pct uptime_pct {
    if "`y'" == "battery_pct" { ... }                   // different inputs and denominators: one block each
}
foreach spec of local specs {
    reghdfe `y' ``spec'_rhs' if ``spec'_sample', absorb(``spec'_fe')
}                                                       // unroll so each block shows sample, treatment, controls, output
if `a' { if `b' { if `c' { ... } } }                    // keep nesting shallow; split by stage

* C. Machinery nobody needs
set varabbrev off                                       // drop settings that do not change the result
quietly estpost summarize $accuracy                     // keep quietly when the table reads these posted results
keep if !missing(battery_pct, sensor, rack)             // keep rack here if its coverage defines the intended sample
gen double a = x * w
gen double b = a / total                                // if only b is used: gen double b = x * w / total
* Generate share variable                               // comments that repeat the code; keep comments that explain a choice
* Read the latest extract                               // internal labels a new reader cannot know: describe the data itself
* Minimum axis ranges and fixed ticks                   // no comments on cosmetic settings
graph export "fig_unused.pdf"                           // outputs the canonical paper no longer uses: delete their code

* D. Replacing the previous result inside a loop
foreach y of global accuracy {
    reghdfe `y' ib3.week##i.assigned, absorb(sensor rack#week) vce(cluster sensor)
    outreg2 using tmp.txt, replace                      // only the last outcome survives. Append later columns or use one table of named fits.
}

* E. Doing by hand what Stata does
foreach v of global operation {
    preserve
    collapse (mean) `v', by(group)
    restore
}                                                       // one collapse (mean) $operation, by(group)
forvalues g = 1/50 {
    summarize y if group == `g', meanonly
    replace group_mean = r(mean) if group == `g'
}                                                       // bysort group: egen double group_mean = mean(y)
gen byte region = 0
replace region = 1 if inlist(state, 1, 2, 3)            // gen byte region = inlist(state, 1, 2, 3)
summarize battery_pct, meanonly
local gap = 5 * max(1, ceil(r(max) / 25))
scatter battery_pct week, ylabel(0(`gap')100)           // use ylabel(#5) if approximate labels suffice and the endpoints are optional
merge m:m id using "x.dta"                              // verify the key and cardinality; joinby is for intended within-key pairs
use sensor week temp_error sample if sample == 1 using "sensor_panel.dta", clear
drop sample
    // Show the sample decision after loading the prepared panel.
    // use "sensor_panel.dta", clear
    // keep if sample == 1
    // keep sensor week temp_error
matrix main_b = e(b)                                    // a consumer needing the fitted model can use the intended stored fit

* F. Outcome groups without one memorable global, and specifications moved out of the command
local chart_outcomes "battery_pct uptime_pct"            // the same group already has a name: use $operation
local outcomes1 "temp_error pressure_error flow_error"   // numbered names hide members: global accuracy temp_error pressure_error flow_error
local y_list "$accuracy"                                 // a second name for a global: use $accuracy itself
global main_fe "sensor rack#week"
reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor) // show absorb(sensor rack#week) in the fit
global event_axes "xlabel(1 2 3 4) xscale(range(.5 4.5))"
coefplot m_`y', keep($event_coefficients) $event_axes   // write keep(...) and the axis options in the coefplot command
local base = subinstr("`y'", "_pct", "", 1)             // computed again in each later loop: compute once per outcome and reuse
local fig_`y' = subinstr("`y'", "_pct", "", 1)           // a lookup name per outcome: export "figure/main/`y'.pdf"
local min_`y' = r(min)                                  // a macro named from the outcome: compute it where the figure uses it
```

Only after reading the ranges, put one line on its own in the final reply, in the language of the reply, saying that you read the edited regions and related definitions and checked for duplicate implementations. End it with the ranges you actually read, by file and line, in parentheses that start with a `.do` file: `Read the edited regions and related definitions and checked for duplicate implementations. (model.do 1-60, controls definition 3-5)`. The Stop hook checks for changes to existing results. It does not read the wording of the reply.

## Show the edits in the final reply

In the user's language, report applied edits with before-and-after numbers for any result change. When no edit was needed, report what you checked. Name the entry point, outputs and sources you actually inspected, including any missing evidence that limits the comparison. Cite the specific command help, paper block or project source that informed a change. Follow the user's reporting format and close with the regions checked for duplication as described above.

### Points to confirm

Include this section in every final reply, including when the file needed no edit. Use “확인할 점” in Korean. From the code you read, pick up to five consequential choices the author could reasonably decide differently or plausible bugs you left unresolved. Look at which observations enter the results, how values are computed and which results are reported or saved. For each item, use one line with the file and line, what to change, why it matters and how it would affect the result. Keep proposals in the reply and leave the code as written. Include only substantive items. If none qualify, write “Points to confirm: None” (Korean: “확인할 점: 없음”).

### Diff and per-file line counts

For small Stata code changes, include the actual before/after changes in the final reply in a separate fenced `diff` block for each changed `.do` file (`-` removed, `+` added). Include the blocks even when the reply also summarizes the changes or links to the files. Show every changed part with only enough unchanged context to locate it; do not reproduce whole files or invent a before version. Briefly describe the role of any accompanying Python preprocessing or other non-Stata files. Include diffs for those files when the user asks for them.

Under each `.do` diff, or under the `diff omitted:` line, give the file's line count as `file.do: +added -removed (net N)`, for example `model.do: +12 -30 (net -18)`.

- Count added and deleted lines only in maintained `.do` files changed for the current request. Count a one-line replacement as two lines and omit unchanged context, pre-existing edits, scratch files, and reverted changes.
- Small means fewer than 200 changed `.do` lines with no overhaul of the Stata workflow. Large means 200 or more changed `.do` lines. A rewrite that replaces a workflow usually creates new files, which need no diff. Choose evidence and peer review based on the research question.
- A newly created `.do` file needs no diff; name it and summarize its stages.
- For a large edit (200 or more changed `.do` lines), put a line starting with `diff`, the word for omitted in the language of the reply, a colon and the reason (for example, `diff omitted: 240 .do lines changed`), summarize the changes and link the affected files or commit. Do not silently omit it or present a few excerpts as the complete diff.
- Describe generated tables, figures, data and logs by their actual updates instead of printing their contents as a text diff. If the before text is unavailable, say so and show only the verified addition or resulting text.
- An explicit user request for a full diff or a different reporting format takes precedence over these defaults.
