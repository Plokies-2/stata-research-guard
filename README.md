# Stata Research Guard

<p align="center">
  <img src="assets/research-owl.png" alt="An owl researcher at a desk directs GPT's small working arms as they create code and a results table" width="240">
</p>

<p align="center">
  <a href="#contributing"><img src="https://img.shields.io/badge/build-0.7.0%2Bcodex.2026120302-245B78?style=flat-square" alt="Build 0.7.0+codex.2026120302"></a>
  <img src="https://img.shields.io/badge/works_with-Codex_%7C_Claude_Code_%7C_Antigravity-222222?style=flat-square" alt="Works with Codex, Claude Code, and Google Antigravity">
  <img src="https://img.shields.io/badge/developed_with-Stata_18-1A6B70?style=flat-square" alt="Developed with Stata 18">
  <a href="https://hub.xerj.org/contributors/Plokies-2"><img src="https://hub.xerj.org/contributors/Plokies-2/badge.svg" alt="XERJ Corpus Hub contributor"></a>
</p>

<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-English-245B78?style=flat-square" alt="English"></a>
  <a href="README.ko.md"><img src="https://img.shields.io/badge/Language-%ED%95%9C%EA%B5%AD%EC%96%B4-245B78?style=flat-square" alt="한국어"></a>
</p>

<h3 align="center">Fix Stata do-files while keeping research choices in your hands.</h3>

<p align="center">
  Guard checks Stata help, fixes bugs the code can resolve, and shows the edits as a diff.<br>
  Choices about samples, models, and outputs come back as points to confirm.
</p>

<p align="center">
  <a href="#evaluation">Evaluation</a> ·
  <a href="#see-the-difference">Before and after</a> ·
  <a href="#every-edit-comes-back-as-a-diff-checked-line-by-line">Diffs and checks</a> ·
  <a href="#how-it-decides">How it decides</a> ·
  <a href="#what-it-guards">What it guards</a> ·
  <a href="#try-it">Example requests</a> ·
  <a href="#install-in-one-minute">Install</a> ·
  <a href="#documentation">Docs</a> ·
  <a href="https://github.com/Plokies-2/stata-research-guard/issues">Issues</a>
</p>

---

## Why

AI coding agents write Stata that *runs*. That is not the same as Stata a researcher can check, change, and hand to a replicator. Left alone, an agent tends to:

- hide controls in numbered `local` macros far above the regression, so you cannot see what model `m3` actually is;
- rebuild tables cell by cell with `putexcel` when `etable`, `esttab`, or `collect` already does it;
- invent a new global for a variable list that an existing global already holds, or add a second `collapse` beside the first;
- rerun every regression because a table export failed;
- grow sibling scripts (`analysis_v2.do`, `analysis_fix.do`) instead of editing the file that owns the workflow.

Stata Research Guard is a plugin for **Codex**, **Claude Code**, and **Google Antigravity**. It keeps specifications visible, checks commands against their documentation, saves estimates, and reviews each edited region before reporting back. Each workflow has one maintained `.do` file. Research choices stay with you.

When a repair could change the sample, model, output, or how another file calls the code, Guard asks the agent to show you the choice and explain why it matters.

## Evaluation

We gave the same Codex model a single request, “Fix this do-file,” across three settings. The evaluation used 28 research do-files from public economics replication packages that were held out from development. Eight files were run twice, for 36 runs per setting.

Two model reviewers independently listed what each file needed and combined their lists. They marked each item as a fix to make, a research choice to propose for confirmation, or something to leave as written. Graders scored each item from the diff and final reply with settings masked by random letters. We reran the edited do-files and checked by machine whether they reproduced the original results.

| Measure across 36 runs | No plugin | Earlier, longer Guard build | This release |
| --- | ---: | ---: | ---: |
| Research choices, interfaces or displays changed without asking | 73 | 40 | 3 |
| Fixes that broke a result or an interface | 24 | 18 | 1 |
| Choices worth confirming raised in the reply (of 110) | 0 | 0 | 19 |
| Re-running the edited file reproduces the original results (of 36) | 10 | 17 | 33 |
| Result-changing bugs fixed (of 35) | 17 | 16 | 13 |
| All expected fixes made (of 290) | 90 | 96 | 70 |
| Median input tokens per request | 0.51M | 1.18M | 0.85M |
| Core writing instructions | none | 1,935 words | 580 words |

Without Guard, Codex made more of the expected fixes and also changed more research choices, interfaces, or displays without asking and broke more results or interfaces. This release directs Codex to fix bugs when the code establishes the intended behavior and list choices open to interpretation under “Points to confirm.” It used more input tokens than Codex without the plugin.

The earlier, longer Guard build was an internal development build. This evaluation covers one model (Codex), one request, and 28 files, with expected actions defined by model reviewers.

## See the difference

Same task, two fresh Codex sessions, one with Guard and one without: prepare Stata's `nlsw88` data, estimate the union wage premium for two outcomes, three samples, and five nested OLS specifications, export one Excel table per outcome and sample, and plot the union coefficient for the main sample. A second request in the same session added a college-graduate sample and tenure squared. Both versions produce the same numbers: the same 1,848 observations, and all 40 pairs of saved models match in coefficients, robust variance matrices, N, and R² (largest relative difference 4.8e-17).

What differs is how much a reader has to trace to check them.

| To check | Without Guard | With Guard |
| --- | --- | --- |
| Which regressors are in model (4) | Expand `spec4`, which is built from `spec3`, `spec2`, and `spec1`, then find where `` `spec`model'' `` runs, about 60 lines and three loops further down | Read the fourth `regress` line |
| Where a coefficient cell comes from | A position in a term list, row arithmetic, `colnumb(e(b))`, then `putexcel` at the computed address | `etable` reads the stored models |
| Which columns have fixed effects | A Yes/No label set by column number: ``cond(`model' == 5, "Yes", "No")`` | Read from each model: is `1b.industry` in `e(b)`? |
| What the log shows | 30 commands run under `quietly`, including the model saves and the `lincom` behind the figure | Every command prints |

### What is model (4)?

[Without Guard](examples/union-premium/before/main.do), each specification is built from the previous one, and the loop runs them by number:

```stata
local spec1 "union"
local spec2 "`spec1' age age_sq grade"
local spec3 "`spec2' ttl_exp tenure tenure_sq"
local spec4 "`spec3' ib1.race south smsa c_city"
local spec5 "`spec4' i.industry i.occupation"

local sample_if_main "1"
local sample_if_married "married == 1"
local sample_if_never_married "never_married == 1"
local sample_if_college_grad "collgrad == 1"
```

> [!WARNING]
> **⋮ 57 lines skipped! ⋮** Model (4) is defined above, but it runs only at line 115, inside three nested loops. In between come titles, the table row layout, and the outcome, sample, and model loops.

<details>
<summary>Show the 57 skipped lines (58-114)</summary>

```stata
local sample_title_main "All women"
local sample_title_married "Married women"
local sample_title_never_married "Never-married women"
local sample_title_college_grad "College graduates"
local outcome_title_ln_wage "Log hourly wage"
local outcome_title_hours "Hours worked"
local figure_title_ln_wage "Union coefficient for log hourly wage"
local figure_title_hours "Union coefficient for hours worked"
local figure_ticks_ln_wage "0(0.05)0.30"
local figure_ticks_hours "0(0.50)2.50"

local terms union age age_sq grade ttl_exp tenure tenure_sq 2.race 3.race south smsa c_city _cons
local row_labels `" "Union member" "Age" "Age squared" "Grade completed" "Total work experience" "Job tenure" "Job tenure squared" "Black (ref. White)" "Other race (ref. White)" "South" "Lives in an SMSA" "Lives in a central city" "Constant" "'
local first_row 4
local term_count : word count `terms'
local industry_row = `first_row' + 2 * `term_count'
local occupation_row = `industry_row' + 1
local n_row = `industry_row' + 2
local r2_row = `industry_row' + 3
local mean_row = `industry_row' + 4

frame create union_effects str8 outcome byte specification ///
    double coefficient double ci_low double ci_high
tempname b V

foreach outcome in ln_wage hours {
    local outcome_title "`outcome_title_`outcome''"

    foreach sample in main married never_married college_grad {
        local condition "`sample_if_`sample''"
        local sample_title "`sample_title_`sample''"
        quietly count if `condition'
        local sample_n = r(N)

        local workbook "output/tables/`outcome'_`sample'.xlsx"
        putexcel set "`workbook'", sheet("OLS estimates") replace open
        quietly putexcel A1:F1, merge
        quietly putexcel A2:F2, merge
        quietly putexcel A1 = ("`outcome_title' | `sample_title'"), bold font("Calibri", 14)
        quietly putexcel A2 = ("OLS with heteroskedasticity-robust standard errors in parentheses"), italic
        quietly putexcel A3 = ("Regressor")
        quietly putexcel A3:F3, bold border(bottom, thin)

        forvalues index = 1/`term_count' {
            local row = `first_row' + 2 * (`index' - 1)
            local label : word `index' of `row_labels'
            quietly putexcel A`row' = ("`label'")
        }
        quietly putexcel A`industry_row' = ("Industry fixed effects") ///
            A`occupation_row' = ("Occupation fixed effects") ///
            A`n_row' = ("Observations") A`r2_row' = ("R-squared") ///
            A`mean_row' = ("Outcome mean")
        quietly putexcel A`industry_row':F`industry_row', border(top, thin)

        forvalues model = 1/5 {
            local column : word `model' of B C D E F
            display as text _newline "`outcome_title' | `sample_title' | Specification `model'"
```

</details>

Line 115, where model (4) finally runs:

```stata
            regress `outcome' `spec`model'' if `condition', vce(robust)
```

[With Guard](examples/union-premium/after/estimate_models.do), each model is written where it runs, once the sample has been kept at the top of the loop (`keep if married == 1`):

```stata
        regress `outcome' union, vce(robust)
        estimates save "$ster_dir/`outcome'_`sample'.ster", replace
        assert e(N) == _N

        regress `outcome' union age age_sq grade, vce(robust)
        estimates save "$ster_dir/`outcome'_`sample'.ster", append
        assert e(N) == _N

        regress `outcome' union age age_sq grade ttl_exp tenure tenure_sq, vce(robust)
        estimates save "$ster_dir/`outcome'_`sample'.ster", append
        assert e(N) == _N

        regress `outcome' union age age_sq grade ttl_exp tenure tenure_sq ///
            ib1.race south smsa c_city, vce(robust)
        estimates save "$ster_dir/`outcome'_`sample'.ster", append
        assert e(N) == _N

        regress `outcome' union age age_sq grade ttl_exp tenure tenure_sq ///
            ib1.race south smsa c_city ib1.industry ib1.occupation, vce(robust)
        estimates save "$ster_dir/`outcome'_`sample'.ster", append
        assert e(N) == _N
```

### Where does each table cell come from?

Without Guard, rows are laid out from a term list, and each coefficient is looked up in `e(b)` and written to a computed address:

```stata
local terms union age age_sq grade ttl_exp tenure tenure_sq 2.race 3.race south smsa c_city _cons
local row_labels `" "Union member" "Age" "Age squared" "Grade completed" "Total work experience" "Job tenure" "Job tenure squared" "Black (ref. White)" "Other race (ref. White)" "South" "Lives in an SMSA" "Lives in a central city" "Constant" "'
local first_row 4
local term_count : word count `terms'
local industry_row = `first_row' + 2 * `term_count'
local occupation_row = `industry_row' + 1
local n_row = `industry_row' + 2
local r2_row = `industry_row' + 3
local mean_row = `industry_row' + 4
```

**⋮ 52 lines skipped! ⋮** (lines 78-129: workbook setup, row labels, the model loop, and the N, R², and mean cells)

<details>
<summary>Show the 52 skipped lines (78-129)</summary>

```stata
frame create union_effects str8 outcome byte specification ///
    double coefficient double ci_low double ci_high
tempname b V

foreach outcome in ln_wage hours {
    local outcome_title "`outcome_title_`outcome''"

    foreach sample in main married never_married college_grad {
        local condition "`sample_if_`sample''"
        local sample_title "`sample_title_`sample''"
        quietly count if `condition'
        local sample_n = r(N)

        local workbook "output/tables/`outcome'_`sample'.xlsx"
        putexcel set "`workbook'", sheet("OLS estimates") replace open
        quietly putexcel A1:F1, merge
        quietly putexcel A2:F2, merge
        quietly putexcel A1 = ("`outcome_title' | `sample_title'"), bold font("Calibri", 14)
        quietly putexcel A2 = ("OLS with heteroskedasticity-robust standard errors in parentheses"), italic
        quietly putexcel A3 = ("Regressor")
        quietly putexcel A3:F3, bold border(bottom, thin)

        forvalues index = 1/`term_count' {
            local row = `first_row' + 2 * (`index' - 1)
            local label : word `index' of `row_labels'
            quietly putexcel A`row' = ("`label'")
        }
        quietly putexcel A`industry_row' = ("Industry fixed effects") ///
            A`occupation_row' = ("Occupation fixed effects") ///
            A`n_row' = ("Observations") A`r2_row' = ("R-squared") ///
            A`mean_row' = ("Outcome mean")
        quietly putexcel A`industry_row':F`industry_row', border(top, thin)

        forvalues model = 1/5 {
            local column : word `model' of B C D E F
            display as text _newline "`outcome_title' | `sample_title' | Specification `model'"
            regress `outcome' `spec`model'' if `condition', vce(robust)
            assert e(sample) == (`condition')
            assert e(N) == `sample_n'
            quietly estimates save "output/estimates/`outcome'_`sample'_`model'.ster", replace

            quietly summarize `outcome' if e(sample), meanonly
            local outcome_mean = r(mean)
            local fixed_effects = cond(`model' == 5, "Yes", "No")
            quietly putexcel `column'3 = ("(`model')"), hcenter
            quietly putexcel `column'`industry_row' = ("`fixed_effects'") ///
                `column'`occupation_row' = ("`fixed_effects'"), hcenter
            quietly putexcel `column'`n_row' = (e(N)), nformat("#,##0")
            quietly putexcel `column'`r2_row' = (e(r2)) ///
                `column'`mean_row' = (`outcome_mean'), nformat("0.000")
```

</details>

```stata
            matrix `b' = e(b)
            matrix `V' = e(V)
            forvalues index = 1/`term_count' {
                local term : word `index' of `terms'
                local position = colnumb(`b', "`term'")
                if `position' < . {
                    local row = `first_row' + 2 * (`index' - 1)
                    local se_row = `row' + 1
                    quietly putexcel `column'`row' = (`b'[1, `position']), nformat("0.0000")
                    quietly putexcel `column'`se_row' = (sqrt(`V'[`position', `position'])), ///
                        nformat("(0.0000)") italic
                }
            }
```

With Guard, Stata builds the table from the five stored models, and the fixed-effect rows are read from the estimates:

```stata
        etable, estimates(spec1 spec2 spec3 spec4 spec5) column(index)                 ///
            keep(union age age_sq grade ttl_exp tenure tenure_sq                       ///
                2.race 3.race south smsa c_city _cons)                                 ///
            cstat(_r_b, nformat(%9.4f)) cstat(_r_se, nformat(%9.4f))                   ///
            mstat(industry_fe = !missing(colnumb(e(b), "1b.industry")),                ///
                label("Industry fixed effects") nformat(%1.0f))                        ///
            mstat(occupation_fe = !missing(colnumb(e(b), "1b.occupation")),            ///
                label("Occupation fixed effects") nformat(%1.0f))                      ///
            mstat(N) mstat(r2, nformat(%6.3f))                                         ///
            mstat(outcome_mean = `outcome_mean', label("Outcome mean") nformat(%9.3f)) ///
            title("`outcome_label' for `sample_label'")                                ///
            note("Heteroskedasticity-robust standard errors in parentheses.")          ///
            note("The race reference is White. Fixed effects use 1 for included.")     ///
            export("$table_dir/`outcome'_`sample'.xlsx", replace)
```

**What it costs.** Writing every model out means more places to edit: when the second request added tenure squared to specifications 3 to 5, the version without Guard changed one macro and the Guard version changed three `regress` lines. Guard takes that trade so that each column's specification can be read where it runs. The Guard version is not polished either: it reloads the five saved models before `etable`, where storing each one as it is fitted would do.

<sub>Both versions in full, unchanged: [without Guard](examples/union-premium/before/main.do) · [with Guard](examples/union-premium/after/main.do) ([data preparation](examples/union-premium/after/prepare_data.do), [estimation and tables](examples/union-premium/after/estimate_models.do), [figure](examples/union-premium/after/plot_union.do)). [Task and run notes](examples/union-premium/README.md)</sub>

This is one observed pair, not a guarantee about every generated script.

<details>
<summary>Run the example yourself</summary>

Copy `examples/union-premium/before` or `examples/union-premium/after` to any folder, start Stata there, and run `do main.do`. Each version writes its data, estimates, tables, and figures into subfolders of that folder. Only Stata's bundled data and built-in commands are used; execution was checked with Stata 18 MP.

</details>
## Every edit comes back as a diff, checked line by line

When the agent edits a `.do` file, a `Stop` hook reads the lines it changed before the reply reaches you. It does not judge your research; it points at code a careful coauthor would not leave behind. In this synthetic sensor-calibration example, the first draft moved the fixed effects into `$main_fe`, wrapped the regression in `quietly`, computed the same stored-estimate name in two loops, kept the estimates only in memory, and left the `///` markers ragged. The example hook message shows where to look:

```text
Lines to fix in the changed .do files:
- calibration.do lines 6, 10: repeated expression: subinstr("`y'", "_error", "", 1)
- calibration.do lines 5: quietly hides log output: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)
- calibration.do lines 5: model argument hidden in a global: write it in the command: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)
- calibration.do lines 5: estimates kept only in memory: add estimates save after each model: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)

The /// markers of these edited commands are not in one column. Run the aligner, which changes only the spaces before ///:
node hooks/stata-align.cjs calibration.do --lines 11-12
```

The example reply shows the changes, their line count, and the ranges reviewed.

```diff
 global outcomes "temp_error pressure_error flow_error"
-global main_fe "sensor rack#week"
 
 foreach y of global outcomes {
-    quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)
-    local name = subinstr("`y'", "_error", "", 1)
-    estimates store `name'
+    reghdfe `y' ib3.week##i.assigned, absorb(sensor rack#week) vce(cluster sensor)
+    estimates save "$ster_dir/calibration_`y'.ster", replace
+    estimates store `y'
 }
 foreach y of global outcomes {
-    local name = subinstr("`y'", "_error", "", 1)
-    coefplot `name', keep(1.week#1.assigned 2.week#1.assigned) ///
-        vertical yline(0) ///
+    coefplot `y', keep(1.week#1.assigned 2.week#1.assigned) ///
+        vertical yline(0)                                   ///
         xtitle("Week")
-    graph export "calibration_`name'.pdf", replace
+    graph export "calibration_`y'.pdf", replace
 }
```

calibration.do: +6 -8 (net -2)

> Read the edited regions and related definitions and checked for duplicate implementations. (calibration.do 1-13)

The shipped checker reports the four findings on the first draft and returns no findings on the revised excerpt. The aligner only adjusts spaces before `///`.

## How it decides

In software, repeated code is a smell. In a `.do` file, the regression line *is* the research design: its sample, controls, fixed effects, and standard errors. Guard lets the agent fold away what is mechanical and makes it write out what is a decision.

### Fold the mechanical, write out the decisions

| In the code | Guard's default |
| --- | --- |
| A group of outcomes estimated the same way | One named `global` (`$accuracy`) and one shallow loop |
| Controls, `absorb()` fixed effects, `vce()`, sample conditions | Written out in each command |
| Regression tables | Stata's own `etable`, `esttab`, or `collect` before hand-placed cells |
| Fitted models | Saved as `.ster` and reused for tables and figures |
| An existing workflow | Edited in place, keeping your sample, estimator, and settings |

### A light touch for small edits, full scrutiny for design changes

A relabeled axis and a new estimator do not deserve the same scrutiny. The skill decides how much to read and check from what the request changes.

| Request | What the agent does |
| --- | --- |
| Comment, label, or spacing | Smallest patch; checks only the affected call or output |
| Moving code | Keeps call order, macro scope, and the consumers of stored results |
| A new control, sample rule, or estimator | Names the changed sample, specification, or inference and reads the help for that interface |
| A table or figure fix after estimation | Restores saved estimates and regenerates only the output |
| A whole-file overhaul | Adds an independent peer review |
| A new project layout | Offers layouts drawn from AEA replication packages and lets you choose |

Evidence already in view is reused, and plain `foreach`, `if`, and local-macro syntax needs no lookup.

### Instructions, then checks, then a second reader

| Layer | What runs | What it holds the agent to |
| --- | --- | --- |
| Skill | `SKILL.md` and its references | When to read what, and the authoring rules above |
| Evidence | `get_stata_command_evidence` | Options and stored results from Stata-rendered help, manual entries, and published paper code, not from memory |
| Hooks | `PreToolUse`, `PostToolUse`, `Stop` | Tracks every `.do` edit, flags changed lines, and sends the reply back when the review line or diff is missing |
| Review | `stata-peer-audit` | A separate, read-only reading of the actual files and results; its findings are advice, and you decide what to apply |

The skill tells the agent what to do, the hooks check that it did, and an independent reviewer reads the result. What to keep is always your call.

### What it does not do

- The line checks are pattern rules over Stata's logical lines, not a full parser. Dynamically built commands, `#delimit ;`, Mata, and control flow across files can slip past or trip them.
- Some flags are context-blind by design, such as `quietly`. The agent may keep a flagged line and say why.
- The `Stop` hook confirms that the reply names the ranges it reread. It cannot confirm how well they were read.
- The evaluation measures how one Codex model handled a single repair request across 28 held-out files. The examples above show how Guard works in specific workflows.
- Installation is checked on Windows only, and packages go to your usual ado location rather than an isolated environment.

## What it guards

| | What you get |
| --- | --- |
| 🔍 **Edited-region review** | After the final edit, the agent rereads the whole file (300 lines or fewer) or each changed region with 50 lines on either side, plus where the macros and variables used there are defined. It looks for code that already does the same work, such as a new global for what an existing global holds or a second `collapse`, and ends with a line listing the ranges it read. If that line is missing, a `Stop` hook sends it back for one more pass. [Details](plugins/stata-research-guard/README.md#설치와-개발) |
| 🔁 **Line-level checks** | On lines edited in the turn, `hooks/stata-repeats.cjs` flags values computed twice, repeated command runs, retyped or renamed outcome lists, `if` lookups of group membership, `quietly`, fixed effects or clustering moved into globals, models kept for tables or figures without `estimates save`, saved models copied into `e(b)`/`e(V)` matrices, macros named from a loop item, samples chosen inside `use`, `merge m:m`, `keep if _merge == 3`, package probes, and loops or `if` blocks nested too deep. `hooks/stata-align.cjs` lines up `///` markers by changing only the spaces before them. Options that legitimately repeat across commands are left alone. [See it in action](#every-edit-comes-back-as-a-diff-checked-line-by-line) |
| 🏷️ **Named globals, reused throughout (house style)** | Each outcome group gets one `global` named for what it holds (`$accuracy`, `$operation`), defined once at the top and reused wherever the group is estimated, summarized, plotted, or tabulated, so the name tells you what is inside without scrolling up. The arguments that build the model and the output (controls, `absorb()` fixed effects, `vce()`, sample conditions, `keep()` ranges, axis options) stay written in each command, so reading `reghdfe` or `coefplot` shows the core implementation. Locals are kept for loop iterators, per-iteration values, tempfiles, and saved returned results. This is the author's preference; change it to your taste in the `Globals for outcome groups` and `Keep what a command does inside the command` rules of [general-rules.md](plugins/stata-research-guard/skills/stata-replication-workflow/references/general-rules.md) and the matching examples in [SKILL.md](plugins/stata-research-guard/skills/stata-replication-workflow/SKILL.md) and [code-examples.md](plugins/stata-research-guard/skills/stata-replication-workflow/references/code-examples.md). |
| 🧾 **Diffs you can check** | Each reply shows file-by-file before/after diffs for maintained `.do` files. Edits of 200+ changed lines or whole-workflow overhauls state the omission on a `diff omitted:` line and link the changes instead. Each diff carries its `+added -removed (net N)` line count; hooks track the edits so a missing diff or a wrong count gets flagged. |
| 📚 **Guard MCP: real command evidence** | `get_stata_command_evidence` returns Stata-rendered official and maintainer help, expanded Stata 18 manual entries, and original code blocks from published papers, so options and stored results come from the source, not from memory. |
| 🗂️ **Project layouts from AEA replication packages** | When you start or restructure a whole project, the agent offers two or three of four layouts drawn from AEA replication packages (numbered stages, build/analysis, one file per exhibit, nested masters), recommends one, and lets you choose before creating files. |
| 🧑‍🔬 **Independent peer review** | `stata-peer-audit` reads your code and results in a separate, read-only context, like a colleague, and returns concrete file/line findings without editing anything. |
| ♻️ **Results-aware recovery** | When estimation finished but an export failed, the agent restores saved estimates and regenerates only what failed instead of rerunning everything. |

The bundled evidence:

| Resource | Contents |
| --- | --- |
| Command index | Names, families, stages, and roles for 115 commands |
| Command help | 118 Stata-rendered official and maintainer help topics, including 5 base topics; 2 unavailable |
| Live exact help | Topics not bundled, or explicitly requested installed help, from your own Stata |
| Expanded documentation | 69 official Stata 18 PDF entries and 1 author supplement |
| Paper examples | 166 original code blocks with selected-command context |
| Raw logs/artifacts | 12 directly attached original run logs or artifact records |

Original paper material and attribution are preserved. Separately marked `editorial_adaptation` examples cover a few concrete transport errors; read their changes and assumptions before applying one. Reuse is subject to the [third-party notices](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md).

## Try it

Open your project and call a skill.

**Continue an analysis**

```text
$stata-replication-workflow
Read this project's regression.do and connected data, then continue the analysis.
Keep the current sample, estimator, fixed effects, and standard-error settings.
Run it and inspect the sample size and regression table.
```

**Reproduce a paper's main table**

```text
$stata-replication-workflow
Find the main regression table and event-study figure in this paper's replication package.
Trace the raw data, sample, estimation, and output, then reproduce the original specification.
Compare the paper's reported values with the actual run and flag anything blocked by data or package versions.
```

**Get a second opinion on old code**

```text
$stata-peer-audit
Read this older analysis.do, its connected code, and available logs, tables, and figures.
Identify changes that would make the sample, specifications, saved results, and output
easier to follow. Give file/line findings and keep the review read-only.
```

<details>
<summary>More requests: raw data to tables, failed exports</summary>

```text
$stata-replication-workflow
Read the raw-data folder and project README, then continue the analysis.
Check merge keys and observation units before building the analysis panel.
Estimate the sample, regression specifications, and standard errors in the README.
Save estimates as .ster, regression tables as Excel, and figures as PDF.
Make the code traceable from data to tables and figures, and inspect the actual results.
```

```text
$stata-replication-workflow
The run stopped while saving results after the regressions.
Read the code, log, and saved .ster files to distinguish completed estimates
from failed output. Reuse valid saved estimates and repair only the failed
tables and figures, then inspect what was actually saved.
```

</details>

<details>
<summary>Call the MCP tool directly</summary>

Call `get_stata_command_evidence` with the commands you need; add `"include_paper_catalog":true` for paper examples.

```json
{"request":"Read the relevant regression syntax","selected_commands":["regress"]}
```

See the [command evidence guide](plugins/stata-research-guard/skills/stata-replication-workflow/references/command-evidence.md) for long-help sections, installed-version lookup, and attached paper code and logs.

</details>

<details>
<summary>Execution environment and package installation</summary>

Installing and enabling this plugin means you agree that supported user-written commands and required dependencies may be downloaded when needed from SSC or an official maintainer source and installed in your primary Stata environment's usual shared ado location. Any scope limits you set take precedence. The plugin does not preinstall every command or create an isolated ado environment, and it does not repeatedly ask about installations within this scope. This does not disable Codex's or Claude Code's own approval controls.

For research tables, the agent chooses a documented table/export interface that fits the requested output and preserves the results and inference, and uses its supported features before assembling coefficient and standard-error rows by hand. A missing installation alone is not a reason to change estimation or inference.

`CODEX_MCP_NODE_PATH` can specify the Node executable and `STATA_PATH` the Stata executable for live help.

</details>

## Install in one minute

You need Node.js and one of the hosts below. All three use the bundle in `plugins/stata-research-guard`.

**Claude Code**

```powershell
claude plugin marketplace add Plokies-2/stata-research-guard
claude plugin install stata-research-guard@stata-research-guard-team
```

Inside a session, `/plugin marketplace add Plokies-2/stata-research-guard` and `/plugin install stata-research-guard@stata-research-guard-team` do the same.

**Codex** (in PowerShell)

```powershell
codex plugin marketplace add Plokies-2/stata-research-guard --ref main
codex plugin add stata-research-guard@stata-research-guard-team
```

**Google Antigravity**

```powershell
git clone https://github.com/Plokies-2/stata-research-guard.git
cd stata-research-guard
agy plugin install ./plugins/stata-research-guard
```

The Antigravity build includes both Stata skills, the command-help MCP server, and hooks that track edits to maintained `.do` files after tools run. Antigravity applies the user's tool permission settings. [Antigravity plugin installation](https://antigravity.google/docs/marketplace?tab=cli#install-from-your-shell-agy-plugin)

**Check it works:** start a new chat and ask for the official help for `regress` through `get_stata_command_evidence`. A help response means the Guard MCP server is connected; a successful install alone does not show that.

<details>
<summary>Codex: paths, hook trust, and troubleshooting</summary>

On Windows, run installation in a regular PowerShell terminal. Use Codex's default user directory (`%USERPROFILE%\.codex`); if you set `CODEX_HOME` separately, choose a short local path outside synced folders to avoid cache-activation and path-length errors. These commands follow the [official Codex CLI documentation](https://learn.chatgpt.com/docs/developer-commands#codex-plugin-marketplace).

To enable the review and diff reminders, review and trust the plugin's `PreToolUse`, `PostToolUse`, and `Stop` hooks in **Settings → Hooks** or with `/hooks` in the CLI. Trust them again after every plugin update: Codex does not warn when the hook files change, it skips them until they are trusted again. If an edit brings no hook reminder, the agent says so and runs the checks itself. The `PreToolUse` entry is used by Claude Code; in Codex it returns nothing. [Codex hook trust](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks)

After updating the plugin, refresh Codex and call the tool in a new task. If the connection still fails, inspect app startup logs and retry after a restart.

</details>

<details>
<summary>Claude Code: MCP launch and hooks</summary>

The Claude Code manifest (`.claude-plugin/plugin.json`) starts the MCP server with `node` directly; set `STATA_PATH` if live help should use a specific Stata executable. The hooks detect maintained `.do` changes made with `Edit`, `Write`, and `MultiEdit`, and `.do` files rewritten by `Bash` or `PowerShell` commands (by comparing modification times before and after). Hook state is kept in the plugin data directory. [Claude Code plugins](https://code.claude.com/docs/en/plugins)

</details>

**Stata:** running analyses and live help use your own Stata installation (developed with Stata 18). No particular Stata integration is required: the agent uses whatever route is available, such as an existing runner, Stata batch mode, or official Python integration. With no route at all, it can still write and review code and will say what it could not run. Installation and the MCP launcher are checked on Windows; macOS is not verified yet.

## Documentation

| Goal | Read |
| --- | --- |
| Start or revise an analysis | [Research workflow](plugins/stata-research-guard/skills/stata-replication-workflow/SKILL.md) |
| Code structure and authoring principles | [General rules](plugins/stata-research-guard/skills/stata-replication-workflow/references/general-rules.md) |
| Short authoring comparisons | [Code examples](plugins/stata-research-guard/skills/stata-replication-workflow/references/code-examples.md) |
| Lay out a new project | [Project workflow patterns](plugins/stata-research-guard/skills/stata-replication-workflow/references/project-workflows.md) |
| Follow a paper's full analysis | [Paper workflow reading](plugins/stata-research-guard/skills/stata-replication-workflow/references/paper-workflow-reading.md) |
| Run Stata and inspect outputs | [Execution and results](plugins/stata-research-guard/skills/stata-replication-workflow/references/execution-and-results.md) |
| MCP options and reuse of original material | [Command evidence](plugins/stata-research-guard/skills/stata-replication-workflow/references/command-evidence.md) |
| Ask for a colleague's review | [Peer audit](plugins/stata-research-guard/skills/stata-peer-audit/SKILL.md) |
| Attribution and use conditions | [Third-party notices](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md) |
| What changed | [Changelog](plugins/stata-research-guard/CHANGELOG.md) |

## Contributing

Help is welcome, especially on **macOS**: documenting Mac Stata paths, the MCP startup script, and installation steps, then testing them on a real Mac. Reproducible bug reports, documentation fixes, and research examples are welcome too. Open an [issue](https://github.com/Plokies-2/stata-research-guard/issues) or a [pull request](https://github.com/Plokies-2/stata-research-guard/pulls).

<details>
<summary>Development checks</summary>

From the repository root:

```powershell
cd plugins/stata-research-guard
node --test tests/*.test.cjs
node scripts/verify_plugin_bundle.cjs
```

Build `0.7.0+codex.2026120302` passed all 185 Node.js tests and verification of the 369-file plugin bundle.

These checks cover tool calls, source delivery, and bundle integrity. The equivalence tests also run isolated fixtures when Stata is available. Judge research validity from the actual code, logs, tables, and figures.

</details>

## License

The original plugin software is [MIT](LICENSE). Bundled paper excerpts, Stata documentation, maintainer help, and other third-party material keep their own terms, including any noncommercial restrictions; see the [third-party notices](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md).
