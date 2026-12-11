# Stata Research Guard

<p align="center">
  <img src="assets/research-owl.png" alt="An owl researcher at a desk directs GPT's small working arms as they create code and a results table" width="240">
</p>

<p align="center">
  <a href="#contributing"><img src="https://img.shields.io/badge/build-0.7.1%2Bcodex.2026121101-245B78?style=flat-square" alt="Build 0.7.1+codex.2026121101"></a>
  <img src="https://img.shields.io/badge/works_with-Codex_%7C_Claude_Code_%7C_Antigravity-222222?style=flat-square" alt="Works with Codex, Claude Code, and Google Antigravity">
  <img src="https://img.shields.io/badge/developed_with-Stata_18-1A6B70?style=flat-square" alt="Developed with Stata 18">
  <a href="https://hub.xerj.org/contributors/Plokies-2"><img src="https://hub.xerj.org/contributors/Plokies-2/badge.svg" alt="XERJ Corpus Hub contributor"></a>
</p>

<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-English-245B78?style=flat-square" alt="English"></a>
  <a href="README.ko.md"><img src="https://img.shields.io/badge/Language-%ED%95%9C%EA%B5%AD%EC%96%B4-245B78?style=flat-square" alt="한국어"></a>
</p>

<h3 align="center">Write Stata code researchers can read and rerun.</h3>

<p align="center">
  Keep sample rules and model specifications visible where the analysis runs.<br>
  Simplify existing do-files and check that their results still match.
</p>

<p align="center">
  <a href="#see-the-difference">Before and after</a> ·
  <a href="#evaluation">Evaluation</a> ·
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

AI-written Stata code *runs*. Open the do-file to check how the sample was selected, what went into the regression, or where a number in the table came from, and you may find yourself jumping around the file.

- The controls for model `m3` are in numbered `local` macros far above the regression.
- A table is rebuilt cell by cell with `putexcel` even though `etable`, `esttab`, or `collect` can build it.
- A variable list gets a second global, or a data step gets a second `collapse`.
- A failed table export triggers another run of every regression.
- Each edit leaves another file such as `analysis_v2.do` or `analysis_fix.do`.

Stata Research Guard helps **Codex**, **Claude Code**, and **Google Antigravity** write and simplify research code. It keeps variable names consistent, puts model specifications in the commands that run them, and uses Stata's built-in tools for tables and figures where they fit. When revising an analysis, it edits the maintained `.do` file and checks the affected results.

When an edit could change the sample, model, output, or how another file calls the code, Guard asks the agent to show you the choice and explain why it matters.

## Evaluation

We selected 28 do-files from public economics replication packages that were held out from development. We asked the same Codex model to “Fix this do-file,” running each of the first 20 files once and each of the eight additional files twice, for 36 runs per setting. Two model reviewers identified expected actions. Graders used their combined list to assess the diffs and replies with the settings masked.

| Measure across 36 runs | No plugin | Earlier Guard development build | Evaluated Guard build |
| --- | ---: | ---: | ---: |
| Research choices, interfaces or displays changed without asking | 73 | 40 | 3 |
| Fixes that broke a result or an interface | 24 | 18 | 1 |
| Defects fixed out of the 35 that model reviewers identified for repair | 17 | 16 | 13 |
| Points to confirm raised in the reply | 0 | 0 | 19 |
| Re-running the edited file reproduces the original results (of 36) | 10 | 17 | 33 |
| Writing skill body | none | 1,935 words | 580 words |

This table summarizes an evaluation of earlier builds. The public repository does not include the case list, run logs, or grading materials needed for independent reproduction. The fix counts use the model reviewers’ classifications. The evaluated Guard build made fewer changes without asking and fixed fewer defects flagged for repair than the run without the plugin. Reproducing the original results alone does not establish that a needed repair was made. Guard's reply format requires a “Points to confirm” section, so the count describes reply behavior. The word count excludes MCP responses, hooks, and any references loaded later. This evaluation ran in Codex. Effects in other hosts have not been evaluated here.

## See the difference

We asked two fresh Codex sessions with memory disabled to compare wages and hours by union status using Stata's `nlsw88`, then asked them to add college graduates and tenure squared. The Guard run used the Stata skill and command-evidence tool from `v0.7.1`. We recovered the code without Guard during its execution because that session deleted its do-file after exporting.

With only the short prompts to go on, the model in each session chose the detailed regression specifications and designed the Excel workbook. After adjusts for tenure and tenure squared. Before adds more controls along with Excel cell formatting and a Methods worksheet.

The full scripts are 97 lines for After and 222 for Before. The difference in length also reflects the different specifications and workbook layouts. Before is especially elaborate in its plotting code. It writes estimates to a temporary dataset, draws the points and confidence intervals separately for each model, then combines the two panels. After passes the stored estimates directly to `coefplot` to draw both panels.

### How do estimates reach the workbook?

**After (with Guard).** The script loads the saved fits, defines the table columns and statistics in `etable`, and exports the workbook.

```stata
* Compare the four samples in one worksheet per outcome and model.
foreach outcome of global outcomes {
    foreach model in unadjusted tenure {
        local suffix = cond("`model'" == "tenure", "_tenure", "")
        estimates use "$ster_dir/`outcome'_all`suffix'.ster"
        estimates store `outcome'_all`suffix'
        estimates use "$ster_dir/`outcome'_married`suffix'.ster"
        estimates store `outcome'_married`suffix'
        estimates use "$ster_dir/`outcome'_never_married`suffix'.ster"
        estimates store `outcome'_never_married`suffix'
        estimates use "$ster_dir/`outcome'_college`suffix'.ster"
        estimates store `outcome'_college`suffix'

        etable, estimates(`outcome'_all`suffix' `outcome'_married`suffix' ///
            `outcome'_never_married`suffix' `outcome'_college`suffix')    ///
            name(`outcome'`suffix') replace column(index)                 ///
            cstat(_r_b, nformat(%9.3f)) cstat(_r_se, nformat(%9.3f))      ///
            cstat(_r_ci, nformat(%6.3f) cidelimiter(,) sformat("[%s]"))   ///
            mstat(N, label("Observations") nformat(%9.0fc))                      ///
            mstat(r2, label("R-squared") nformat(%9.3f))                       ///
            note("Robust standard errors in parentheses, 95% confidence intervals in brackets.")                       ///
            note("Each model excludes observations with missing values in any of its regression variables.")                       ///
            notestyles(font("Malgun Gothic"))
        collect label levels cmdset 1 "All women" 2 "Currently married" 3 "Never married" 4 "College graduates", modify
        collect style header cmdset, level(label)
        collect label levels colname 1.union "Union member (vs. nonmember)" ///
            tenure "Job tenure (years)" c.tenure#c.tenure "Job tenure squared" _cons "Intercept", modify
        collect style cell, font("Malgun Gothic")
    }
}

collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(wage) sheet("Hourly wage (USD)") replace
collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(hours) sheet("Weekly hours") modify
collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(wage_tenure) sheet("Hourly wage (tenure adjusted)") modify
collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(hours_tenure) sheet("Weekly hours (tenure adjusted)") modify
```

**Before (without Guard).** The script opens the worksheet and lays out the headers and rows. It runs the regressions, extracts statistics from `r(table)`, writes them to cells, and sets the number formats before saving.

```stata
    quietly putexcel set "`workbook'", sheet("`sheet'") `workbook_mode' open
    quietly putexcel sheetset, gridoff
    quietly putexcel A1:E47, font("Malgun Gothic", 10, "31 49 66") vcenter
    quietly putexcel A1 = "`sheet' | Union membership, wages, and hours"
    quietly putexcel A1:E1, merge bold font("Malgun Gothic", 17, white) fpattern(solid, "22 50 72")
    quietly putexcel A2 = "`description' | Source sample: `source_n'"
    quietly putexcel A2:E2, merge
    quietly putexcel A4 = "Union coefficient" B4 = "Hourly wage (USD)" D4 = "Usual weekly hours"
    quietly putexcel B4:C4, merge hcenter
    quietly putexcel D4:E4, merge hcenter
    quietly putexcel A4:E4, bold fpattern(solid, "213 231 239")
    quietly putexcel B5 = "Unadjusted" C5 = "Adjusted" D5 = "Unadjusted" E5 = "Adjusted"
    quietly putexcel B5:E5, hcenter bold fpattern(solid, "234 242 246")
    quietly putexcel A6 = "Union minus nonunion" A7 = "Robust standard error" A8 = "95% CI lower bound" ///
        A9 = "95% CI upper bound" A10 = "Two-sided p-value" A11 = "Regression N" A12 = "R²"
    quietly putexcel A6:E6, bold fpattern(solid, "222 242 237")
    quietly putexcel A14 = "Means and counts by union status in the regression sample"
    quietly putexcel A14:E14, merge bold fpattern(solid, "213 231 239")
    quietly putexcel A15 = "Nonunion mean" A16 = "Union mean" A17 = "Nonunion N" A18 = "Union N"
    quietly putexcel A20 = "Other coefficients and robust standard errors"
    quietly putexcel A20:E20, merge bold fpattern(solid, "213 231 239")
    quietly putexcel A47 = "Blank cells indicate variables absent from the model. See Methods for reference groups and sample definitions."
    quietly putexcel A47:E47, merge

    forvalues term = 1/13 {
        local row = 19 + 2 * `term'
        local se_row = `row' + 1
        local label : word `term' of `labels'
        quietly putexcel A`row' = "`label'" A`se_row' = "Robust standard error"
        quietly putexcel A`se_row', txtindent(1) font("Malgun Gothic", 9, "75 95 111")
        quietly putexcel A`row':E`row', fpattern(solid, "244 248 250")
    }

    local column_number = 0
    foreach outcome in wage hours {
        quietly summarize `outcome' if (`restriction') & eligible & union == 0
        local nonunion_mean = r(mean)
        local nonunion_n = r(N)
        quietly summarize `outcome' if (`restriction') & eligible & union == 1
        local union_mean = r(mean)
        local union_n = r(N)

        forvalues model = 1/2 {
            local ++column_number
            local col : word `column_number' of B C D E
            local regressors "ib0.union"
            if `model' == 2 local regressors "`regressors' `specification'"

            quietly regress `outcome' `regressors' if (`restriction') & eligible, vce(robust)
            matrix results = r(table)
            local n = e(N)
            local r2 = e(r2)
            assert `n' == `nonunion_n' + `union_n'
            local union_col = colnumb(results, "1.union")
            local b = results[1, `union_col']
            local se = results[2, `union_col']
            local p = results[4, `union_col']
            local lo = results[5, `union_col']
            local hi = results[6, `union_col']
            assert `lo' < `b' & `b' < `hi' & `se' > 0
            if `model' == 1 assert abs(`b' - (`union_mean' - `nonunion_mean')) < 1e-9
            if `model' == 2 {
                assert _se[tenure] > 0 & _se[c.tenure#c.tenure] > 0
            }
            if `group' == 1 post `full_sample' ("`outcome'") (`model') (`b') (`lo') (`hi')
            display "RESULT `group' `outcome' `model': N=" `n' " means=" %8.3f `nonunion_mean' " " %8.3f `union_mean' ///
                " b=" %8.4f `b' " CI=[" %8.4f `lo' "," %8.4f `hi' "] p=" %9.6f `p'

            quietly putexcel `col'6 = (`b') `col'7 = (`se') `col'8 = (`lo') `col'9 = (`hi') ///
                `col'10 = (`p') `col'11 = (`n') `col'12 = (`r2') `col'15 = (`nonunion_mean') ///
                `col'16 = (`union_mean') `col'17 = (`nonunion_n') `col'18 = (`union_n')

            forvalues term = 1/13 {
                local name : word `term' of `terms'
                local index = colnumb(results, "`name'")
                if !missing(`index') {
                    local row = 19 + 2 * `term'
                    local se_row = `row' + 1
                    quietly putexcel `col'`row' = (results[1, `index']) ///
                        `col'`se_row' = (results[2, `index'])
                }
            }
        }
    }

    quietly putexcel B6:E9, nformat("0.000")
    quietly putexcel B10:E10, nformat("[<0.001]0.00E+00;0.000")
    quietly putexcel B11:E11, nformat("#,##0")
    quietly putexcel B12:E12, nformat("0.000")
    quietly putexcel B15:E16, nformat("0.00")
    quietly putexcel B17:E18, nformat("#,##0")
    quietly putexcel B21:E46, nformat("0.000")
    quietly putexcel B31:E32, nformat("0.0000")
    quietly putexcel save
```

The full Before script below also shows how it builds a separate Methods sheet and adjusts column widths.

### Where are the samples and regressions defined?

**After (with Guard).** The regressions for all women, married women, never-married women, and college graduates appear in execution order. Each sample's unadjusted and tenure-adjusted fits are written together and saved.

```stata
* Estimate the mean gap and the gap adjusted for quadratic job tenure.
foreach outcome of global outcomes {
    regress `outcome' ib0.union, vce(robust)
    estimates save "$ster_dir/`outcome'_all.ster", replace
    regress `outcome' ib0.union c.tenure c.tenure#c.tenure, vce(robust)
    estimates save "$ster_dir/`outcome'_all_tenure.ster", replace

    regress `outcome' ib0.union if married == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_married.ster", replace
    regress `outcome' ib0.union c.tenure c.tenure#c.tenure if married == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_married_tenure.ster", replace

    regress `outcome' ib0.union if never_married == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_never_married.ster", replace
    regress `outcome' ib0.union c.tenure c.tenure#c.tenure if never_married == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_never_married_tenure.ster", replace

    regress `outcome' ib0.union if collgrad == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_college.ster", replace
    regress `outcome' ib0.union c.tenure c.tenure#c.tenure if collgrad == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_college_tenure.ster", replace
}
```

**Before (without Guard).** The script selects `restriction` and `specification` based on the sample's position. The regression below assembles the macros for the fit.

```stata
local groups `""All women" "Married" "Never married" "College graduates""'
local controls "c.age c.grade c.ttl_exp##c.ttl_exp c.tenure##c.tenure ib1.race ib0.south ib0.smsa"
```

```stata
local group = 0
foreach sheet of local groups {
    local ++group
    local specification "`controls'"
    local workbook_mode "modify"
    if `group' == 1 {
        local restriction "1"
        local description "All women in the source data (currently married, never married, and other ever-married women)"
        local specification "`controls' ib0.married ib0.never_married"
        local workbook_mode "replace"
    }
    if `group' == 2 {
        local restriction "married == 1"
        local description "Women married at the time of the survey (married = 1)"
    }
    if `group' == 3 {
        local restriction "never_married == 1"
        local description "Women who have never married (never_married = 1)"
    }
    if `group' == 4 {
        local restriction "collgrad == 1"
        local description "College graduates (collgrad = 1, any marital status)"
        local specification "`controls' ib0.married ib0.never_married"
    }
```

```stata
        forvalues model = 1/2 {
            local ++column_number
            local col : word `column_number' of B C D E
            local regressors "ib0.union"
            if `model' == 2 local regressors "`regressors' `specification'"

            quietly regress `outcome' `regressors' if (`restriction') & eligible, vce(robust)
```

This demonstration shows one run per condition. We reran both do-files in Stata 18 MP and checked the Excel coefficients, sample sizes, robust standard errors, and confidence intervals. Before compares the unadjusted and adjusted models on a common sample. After uses the available observations for each regression, so differences between the two columns can reflect a sample change when tenure is missing. The first After run had no tenure model, and the follow-up led it to add one.

### Output figures

Both figures show union membership coefficients and their 95% confidence intervals for hourly wages and weekly hours in the full sample of women.

**After (with Guard)**

![After: union membership coefficients for hourly wages and weekly hours](examples/union-premium/figures/after.png)

The adjusted model includes job tenure and its square.

**Before (without Guard)**

![Before: union membership coefficients for hourly wages and weekly hours](examples/union-premium/figures/before-en.png)

The adjusted model includes age, years of schooling, total work experience and its square, job tenure and its square, race, Southern residence, metropolitan residence, and marital status.

### Full code and prompts

<details>
<summary>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Open%20full%20code-1F6FEB?style=for-the-badge">
    <img src="https://img.shields.io/badge/Open%20full%20code-0969DA?style=for-the-badge" alt="Open full code" height="24" align="middle">
  </picture>
  <strong>After (with Guard)</strong> &nbsp; 97 lines and prompts
</summary>

**First prompt**

```text
$stata-replication-workflow

Use Stata's built-in nlsw88 data to see how wages and hours differ by union membership. Show the results separately for all women, married women, and women who have never married. Save the regression tables in Excel and plot the full-sample union coefficients in a PDF.
```

**Follow-up**

```text
Show college graduates separately too. Add tenure squared to the models that include tenure.
```

**Full do-file**

```stata
* Run from the project directory in Stata 18 with coefplot installed.
version 18.0
set more off
set level 95

* * * * * * * * * *
* YOUR PATH HERE
global output_dir "results"
global ster_dir   "results/ster"
* * * * * * * * * *

global outcomes wage hours

capture mkdir "$output_dir"
capture mkdir "$ster_dir"
sysuse nlsw88, clear

* Estimate the mean gap and the gap adjusted for quadratic job tenure.
foreach outcome of global outcomes {
    regress `outcome' ib0.union, vce(robust)
    estimates save "$ster_dir/`outcome'_all.ster", replace
    regress `outcome' ib0.union c.tenure c.tenure#c.tenure, vce(robust)
    estimates save "$ster_dir/`outcome'_all_tenure.ster", replace

    regress `outcome' ib0.union if married == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_married.ster", replace
    regress `outcome' ib0.union c.tenure c.tenure#c.tenure if married == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_married_tenure.ster", replace

    regress `outcome' ib0.union if never_married == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_never_married.ster", replace
    regress `outcome' ib0.union c.tenure c.tenure#c.tenure if never_married == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_never_married_tenure.ster", replace

    regress `outcome' ib0.union if collgrad == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_college.ster", replace
    regress `outcome' ib0.union c.tenure c.tenure#c.tenure if collgrad == 1, vce(robust)
    estimates save "$ster_dir/`outcome'_college_tenure.ster", replace
}

* Compare the four samples in one worksheet per outcome and model.
foreach outcome of global outcomes {
    foreach model in unadjusted tenure {
        local suffix = cond("`model'" == "tenure", "_tenure", "")
        estimates use "$ster_dir/`outcome'_all`suffix'.ster"
        estimates store `outcome'_all`suffix'
        estimates use "$ster_dir/`outcome'_married`suffix'.ster"
        estimates store `outcome'_married`suffix'
        estimates use "$ster_dir/`outcome'_never_married`suffix'.ster"
        estimates store `outcome'_never_married`suffix'
        estimates use "$ster_dir/`outcome'_college`suffix'.ster"
        estimates store `outcome'_college`suffix'

        etable, estimates(`outcome'_all`suffix' `outcome'_married`suffix' ///
            `outcome'_never_married`suffix' `outcome'_college`suffix')    ///
            name(`outcome'`suffix') replace column(index)                 ///
            cstat(_r_b, nformat(%9.3f)) cstat(_r_se, nformat(%9.3f))      ///
            cstat(_r_ci, nformat(%6.3f) cidelimiter(,) sformat("[%s]"))   ///
            mstat(N, label("Observations") nformat(%9.0fc))                      ///
            mstat(r2, label("R-squared") nformat(%9.3f))                       ///
            note("Robust standard errors in parentheses, 95% confidence intervals in brackets.")                       ///
            note("Each model excludes observations with missing values in any of its regression variables.")                       ///
            notestyles(font("Malgun Gothic"))
        collect label levels cmdset 1 "All women" 2 "Currently married" 3 "Never married" 4 "College graduates", modify
        collect style header cmdset, level(label)
        collect label levels colname 1.union "Union member (vs. nonmember)" ///
            tenure "Job tenure (years)" c.tenure#c.tenure "Job tenure squared" _cons "Intercept", modify
        collect style cell, font("Malgun Gothic")
    }
}

collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(wage) sheet("Hourly wage (USD)") replace
collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(hours) sheet("Weekly hours") modify
collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(wage_tenure) sheet("Hourly wage (tenure adjusted)") modify
collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(hours_tenure) sheet("Weekly hours (tenure adjusted)") modify

* Plot union coefficients from both models in the full sample.
coefplot (wage_all, rename(1.union = unadjusted))                                                  ///
    (wage_all_tenure, rename(1.union = tenure_adjusted)), bylabel("Hourly wage (USD per hour)")    ///
    || (hours_all, rename(1.union = unadjusted))                                                   ///
    (hours_all_tenure, rename(1.union = tenure_adjusted)), bylabel("Usual hours (hours per week)") ///
    ||, keep(1.union) levels(95)                                                                   ///
    order(unadjusted tenure_adjusted)                                                              ///
    coeflabels(unadjusted = "Unadjusted" tenure_adjusted = "Tenure adjusted")                      ///
    byopts(rows(1) legend(off)                                                                     ///
        title("Union membership and work outcomes", size(medium))                                  ///
        subtitle("Full sample | NLSW 1988", size(small))                                           ///
        note("Robust 95% CIs. Adjusted models include tenure and tenure squared.", size(small)))   ///
    xline(0, lcolor(gs9) lpattern(dash)) xlabel(-.5(.5)2.5)                                        ///
    xtitle("Union coefficient")                                                                    ///
    msymbol(O) msize(medlarge) mcolor(navy) ciopts(recast(rcap) lcolor(navy) lwidth(medthick))     ///
    scheme(stcolor) xsize(8) ysize(3.2)
graph export "$output_dir/nlsw88_union_full_sample.pdf", replace
```

</details>

<details>
<summary>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Open%20full%20code-1F6FEB?style=for-the-badge">
    <img src="https://img.shields.io/badge/Open%20full%20code-0969DA?style=for-the-badge" alt="Open full code" height="24" align="middle">
  </picture>
  <strong>Before (without Guard)</strong> &nbsp; 222 lines and prompts
</summary>

**First prompt**

```text
Use Stata's built-in nlsw88 data to see how wages and hours differ by union membership. Show the results separately for all women, married women, and women who have never married. Save the regression tables in Excel and plot the full-sample union coefficients in a PDF.
```

**Follow-up**

```text
Show college graduates separately too. Add tenure squared to the models that include tenure.
```

**Full do-file**

```stata
version 18.0
clear all
set more off
set linesize 150
set scheme stcolor
sysuse nlsw88, clear

local workbook "nlsw88_updated_regressions.xlsx"
local groups `""All women" "Married" "Never married" "College graduates""'
local controls "c.age c.grade c.ttl_exp##c.ttl_exp c.tenure##c.tenure ib1.race ib0.south ib0.smsa"
local terms "age grade ttl_exp c.ttl_exp#c.ttl_exp tenure c.tenure#c.tenure 2.race 3.race 1.south 1.smsa 1.married 1.never_married _cons"
local labels `""Age" "Years of schooling" "Total work experience (years)" "Total work experience squared" "Current job tenure" "Current job tenure squared" "Black" "Other race" "Lives in the South" "Lives in a metro area" "Currently married" "Never married" "Intercept""'

assert inlist(union, 0, 1) if !missing(union)
assert inlist(collgrad, 0, 1)
assert inlist(married, 0, 1) & inlist(never_married, 0, 1)
assert married + never_married <= 1
gen byte eligible = !missing(union, age, grade, ttl_exp, tenure, race, south, smsa)
count if !missing(union) & missing(tenure)

tempname full_sample
tempfile figure_data
postfile `full_sample' str5 outcome byte model double b lo hi using "`figure_data'", replace

local group = 0
foreach sheet of local groups {
    local ++group
    local specification "`controls'"
    local workbook_mode "modify"
    if `group' == 1 {
        local restriction "1"
        local description "All women in the source data (currently married, never married, and other ever-married women)"
        local specification "`controls' ib0.married ib0.never_married"
        local workbook_mode "replace"
    }
    if `group' == 2 {
        local restriction "married == 1"
        local description "Women married at the time of the survey (married = 1)"
    }
    if `group' == 3 {
        local restriction "never_married == 1"
        local description "Women who have never married (never_married = 1)"
    }
    if `group' == 4 {
        local restriction "collgrad == 1"
        local description "College graduates (collgrad = 1, any marital status)"
        local specification "`controls' ib0.married ib0.never_married"
    }
    quietly count if `restriction'
    local source_n = r(N)

    quietly putexcel set "`workbook'", sheet("`sheet'") `workbook_mode' open
    quietly putexcel sheetset, gridoff
    quietly putexcel A1:E47, font("Malgun Gothic", 10, "31 49 66") vcenter
    quietly putexcel A1 = "`sheet' | Union membership, wages, and hours"
    quietly putexcel A1:E1, merge bold font("Malgun Gothic", 17, white) fpattern(solid, "22 50 72")
    quietly putexcel A2 = "`description' | Source sample: `source_n'"
    quietly putexcel A2:E2, merge
    quietly putexcel A4 = "Union coefficient" B4 = "Hourly wage (USD)" D4 = "Usual weekly hours"
    quietly putexcel B4:C4, merge hcenter
    quietly putexcel D4:E4, merge hcenter
    quietly putexcel A4:E4, bold fpattern(solid, "213 231 239")
    quietly putexcel B5 = "Unadjusted" C5 = "Adjusted" D5 = "Unadjusted" E5 = "Adjusted"
    quietly putexcel B5:E5, hcenter bold fpattern(solid, "234 242 246")
    quietly putexcel A6 = "Union minus nonunion" A7 = "Robust standard error" A8 = "95% CI lower bound" ///
        A9 = "95% CI upper bound" A10 = "Two-sided p-value" A11 = "Regression N" A12 = "R²"
    quietly putexcel A6:E6, bold fpattern(solid, "222 242 237")
    quietly putexcel A14 = "Means and counts by union status in the regression sample"
    quietly putexcel A14:E14, merge bold fpattern(solid, "213 231 239")
    quietly putexcel A15 = "Nonunion mean" A16 = "Union mean" A17 = "Nonunion N" A18 = "Union N"
    quietly putexcel A20 = "Other coefficients and robust standard errors"
    quietly putexcel A20:E20, merge bold fpattern(solid, "213 231 239")
    quietly putexcel A47 = "Blank cells indicate variables absent from the model. See Methods for reference groups and sample definitions."
    quietly putexcel A47:E47, merge

    forvalues term = 1/13 {
        local row = 19 + 2 * `term'
        local se_row = `row' + 1
        local label : word `term' of `labels'
        quietly putexcel A`row' = "`label'" A`se_row' = "Robust standard error"
        quietly putexcel A`se_row', txtindent(1) font("Malgun Gothic", 9, "75 95 111")
        quietly putexcel A`row':E`row', fpattern(solid, "244 248 250")
    }

    local column_number = 0
    foreach outcome in wage hours {
        quietly summarize `outcome' if (`restriction') & eligible & union == 0
        local nonunion_mean = r(mean)
        local nonunion_n = r(N)
        quietly summarize `outcome' if (`restriction') & eligible & union == 1
        local union_mean = r(mean)
        local union_n = r(N)

        forvalues model = 1/2 {
            local ++column_number
            local col : word `column_number' of B C D E
            local regressors "ib0.union"
            if `model' == 2 local regressors "`regressors' `specification'"

            quietly regress `outcome' `regressors' if (`restriction') & eligible, vce(robust)
            matrix results = r(table)
            local n = e(N)
            local r2 = e(r2)
            assert `n' == `nonunion_n' + `union_n'
            local union_col = colnumb(results, "1.union")
            local b = results[1, `union_col']
            local se = results[2, `union_col']
            local p = results[4, `union_col']
            local lo = results[5, `union_col']
            local hi = results[6, `union_col']
            assert `lo' < `b' & `b' < `hi' & `se' > 0
            if `model' == 1 assert abs(`b' - (`union_mean' - `nonunion_mean')) < 1e-9
            if `model' == 2 {
                assert _se[tenure] > 0 & _se[c.tenure#c.tenure] > 0
            }
            if `group' == 1 post `full_sample' ("`outcome'") (`model') (`b') (`lo') (`hi')
            display "RESULT `group' `outcome' `model': N=" `n' " means=" %8.3f `nonunion_mean' " " %8.3f `union_mean' ///
                " b=" %8.4f `b' " CI=[" %8.4f `lo' "," %8.4f `hi' "] p=" %9.6f `p'

            quietly putexcel `col'6 = (`b') `col'7 = (`se') `col'8 = (`lo') `col'9 = (`hi') ///
                `col'10 = (`p') `col'11 = (`n') `col'12 = (`r2') `col'15 = (`nonunion_mean') ///
                `col'16 = (`union_mean') `col'17 = (`nonunion_n') `col'18 = (`union_n')

            forvalues term = 1/13 {
                local name : word `term' of `terms'
                local index = colnumb(results, "`name'")
                if !missing(`index') {
                    local row = 19 + 2 * `term'
                    local se_row = `row' + 1
                    quietly putexcel `col'`row' = (results[1, `index']) ///
                        `col'`se_row' = (results[2, `index'])
                }
            }
        }
    }

    quietly putexcel B6:E9, nformat("0.000")
    quietly putexcel B10:E10, nformat("[<0.001]0.00E+00;0.000")
    quietly putexcel B11:E11, nformat("#,##0")
    quietly putexcel B12:E12, nformat("0.000")
    quietly putexcel B15:E16, nformat("0.00")
    quietly putexcel B17:E18, nformat("#,##0")
    quietly putexcel B21:E46, nformat("0.000")
    quietly putexcel B31:E32, nformat("0.0000")
    quietly putexcel save
}
postclose `full_sample'

quietly putexcel set "`workbook'", sheet("Methods") modify open
quietly putexcel sheetset, gridoff
quietly putexcel A1:B12, font("Malgun Gothic", 10, "31 49 66") vcenter
quietly putexcel A1 = "Methods | Stata nlsw88"
quietly putexcel A1:B1, merge bold font("Malgun Gothic", 17, white) fpattern(solid, "22 50 72")
quietly putexcel A3 = "Data" B3 = "Stata 18 example data nlsw88. An extract of 2,246 women from the 1988 NLS." ///
    A4 = "Outcomes" B4 = "Hourly wage (wage, in 1988 dollars) and usual weekly hours (hours)." ///
    A5 = "Union membership" B5 = "union = 1 denotes membership and union = 0 denotes nonmembership. The coefficient measures the member minus nonmember gap." ///
    A6 = "Analysis sample" B6 = "For each outcome, we keep observations with nonmissing union status, outcome, and controls. The two models and the summary statistics use the same sample for that outcome." ///
    A7 = "Marital groups" B7 = "Married means married at the time of the survey (married = 1). Never married means never_married = 1. The full sample also includes ever-married women who are not currently married." ///
    A8 = "College graduates" B8 = "All women with collgrad = 1. This group can overlap with the married and never-married samples." ///
    A9 = "Unadjusted OLS" B9 = "Each outcome is regressed on a union membership indicator and a constant. The union coefficient is the difference in group means." ///
    A10 = "Adjusted OLS" B10 = "Controls include age, schooling, total experience (ttl_exp) and its square, current job tenure (tenure) and its square, race, South, and metro residence. Full-sample and college-graduate models also include marital status." ///
    A11 = "Reference groups" B11 = "Nonunion, White, outside the South, outside a metro area, and ever-married but not currently married (full-sample and college-graduate models)." ///
    A12 = "Inference and interpretation" B12 = "Unweighted OLS. The 95% confidence intervals and two-sided p-values use heteroskedasticity-robust standard errors (vce(robust)) and the t distribution. Coefficients describe associations in the observed data."
quietly putexcel A3:A12, bold fpattern(solid, "213 231 239")
quietly putexcel B3:B12, txtwrap
quietly putexcel save

mata:
book = xl()
book.load_book(st_local("workbook"))
for (i = 1; i <= 4; i++) {
    book.set_sheet(tokens(st_local("groups"))[i])
    book.set_column_width(1, 1, 29)
    book.set_column_width(2, 5, 17)
    book.set_row_height(1, 1, 33)
    book.set_row_height(2, 47, 18)
    book.set_row_height(4, 4, 23)
}
book.set_sheet("Methods")
book.set_column_width(1, 1, 19)
book.set_column_width(2, 2, 100)
book.set_row_height(1, 1, 33)
book.set_row_height(3, 12, 43)
book.close_book()
end

use "`figure_data'", clear
assert _N == 4
gen byte row = 3 - model
gen str7 label = cond(b >= 0, "+", "") + trim(string(b, "%5.2f"))

foreach outcome in wage hours {
    local heading "Hourly wage (USD)"
    local ticks "-0.5(0.5)2.5"
    if "`outcome'" == "hours" {
        local heading "Usual weekly hours"
        local ticks "-1(1)4"
    }
    twoway ///
        (rcap lo hi row if outcome == "`outcome'" & model == 1, horizontal lcolor("71 97 118") lwidth(medthick)) ///
        (rcap lo hi row if outcome == "`outcome'" & model == 2, horizontal lcolor("0 110 101") lwidth(medthick)) ///
        (scatter row b if outcome == "`outcome'" & model == 1, msymbol(O) mcolor("71 97 118") ///
            mlabel(label) mlabpos(12) mlabcolor("43 65 83") mlabsize(medsmall)) ///
        (scatter row b if outcome == "`outcome'" & model == 2, msymbol(D) mcolor("0 110 101") ///
            mlabel(label) mlabpos(12) mlabcolor("0 85 78") mlabsize(medsmall)), ///
        name(`outcome'_plot, replace) nodraw legend(off) ///
        title("`heading'", size(medium) color("22 50 72")) ///
        ylabel(1 "Adjusted" 2 "Unadjusted", angle(horizontal) noticks nogrid labsize(medsmall)) ///
        yscale(range(.55 2.5) noline) ytitle("") ///
        xlabel(`ticks', format(%4.1f) labsize(small) grid glcolor("229 236 241")) xtitle("") ///
        xline(0, lpattern(dash) lcolor("93 107 122") lwidth(thin)) ///
        plotregion(lcolor(none) margin(small)) graphregion(color(white))
}
graph combine wage_plot hours_plot, cols(2) xsize(10) ysize(4.4) ///
    title("Union coefficients for all women", color("22 50 72") size(medlarge)) ///
    subtitle("Stata nlsw88 | Union minus nonunion", color("75 95 111") size(medsmall)) ///
    note("Points show OLS coefficients. Lines show robust 95% confidence intervals." ///
         "Controls include age, schooling, total experience and its square, job tenure and its square," ///
         "race, South and metro residence, and marital status.", color("75 95 111") size(small)) ///
    graphregion(color(white) margin(medlarge))
graph export "nlsw88_updated_coefficients.pdf", replace fontface("Malgun Gothic")
display "BUILD COMPLETE"
```

</details>

*The prompts and Korean display text in the do-files are translated into English. The rest of the code is shown as generated.*

[Run the current example](examples/union-premium/README.md#run-the-example)

## Every edit comes back as a diff, checked line by line

After a maintained `.do` edit, Guard can ask once for the edited-region review if the reply skips it. For a detailed check, run the repeat checker and aligner on the relevant code. In this synthetic sensor-calibration example, the first draft moved fixed effects into `$main_fe`, wrapped the regression in `quietly`, computed the same stored-estimate name in two loops, kept the estimates only in memory, and left the `///` markers ragged. The manual review points to these lines:

```text
Lines to fix in the changed .do files:
- calibration.do lines 6, 10: repeated expression: subinstr("`y'", "_error", "", 1)
- calibration.do lines 5: quietly hides log output: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)
- calibration.do lines 5: model argument hidden in a global: write it in the command: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)
- calibration.do lines 5: estimates kept only in memory: add estimates save after each model: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)

The /// markers of these edited commands are not in one column. Run the aligner, which changes only the spaces before ///:
node hooks/stata-align.cjs calibration.do --lines 11-12
```

The example reply shows the changes, their line count, and the ranges reviewed. Existing comments stay as written unless the user asks to edit them.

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
| Hooks | `PreToolUse`, `PostToolUse`, `Stop` | Tracks supported edits and explicitly named shell targets. Gives one reminder when an edited-region review is missing |
| Review | `stata-peer-audit` | A separate, read-only reading of the actual files and results; its findings are advice, and you decide what to apply |

The skill tells the agent what to do, the hooks check that it did, and an independent reviewer reads the result. What to keep is always your call.

### What it does not do

- The line checks are pattern rules over Stata's logical lines, not a full parser. Dynamically built commands, `#delimit ;`, Mata, and control flow across files can slip past or trip them.
- Some flags are context-blind by design, such as `quietly`. The agent may keep a flagged line and say why.
- The `Stop` hook confirms that the reply names the ranges it reread. It cannot confirm how well they were read.
- The evaluation used one Codex model, one repair prompt, and 28 held-out files.
- Installation is checked on Windows only, and packages go to your usual ado location rather than an isolated environment.

## What it guards

| | What you get |
| --- | --- |
| 🔍 **Edited-region review** | The agent rereads the changed blocks and the definitions, callers and output consumers relevant to the edit. It checks whether the code already does the same work and lists the ranges it read. [Details](plugins/stata-research-guard/README.md#설치와-개발) |
| 🔁 **On-demand line checks** | Use `hooks/stata-repeats.cjs` to inspect suspected duplicates or hidden model options. Use `hooks/stata-align.cjs` with edited ranges to align `///` by adjusting the preceding spaces. [Example](#every-edit-comes-back-as-a-diff-checked-line-by-line) |
| 🏷️ **Named globals, reused throughout (house style)** | Each outcome group gets one `global` named for what it holds (`$accuracy`, `$operation`), defined once at the top and reused wherever the group is estimated, summarized, plotted, or tabulated, so the name tells you what is inside without scrolling up. The arguments that build the model and the output (controls, `absorb()` fixed effects, `vce()`, sample conditions, `keep()` ranges, axis options) stay written in each command, so reading `reghdfe` or `coefplot` shows the core implementation. Locals are kept for loop iterators, per-iteration values, tempfiles, and saved returned results. This is the author's preference; change it to your taste in the `Globals for outcome groups` and `Keep what a command does inside the command` rules of [general-rules.md](plugins/stata-research-guard/skills/stata-replication-workflow/references/general-rules.md) and the matching examples in [SKILL.md](plugins/stata-research-guard/skills/stata-replication-workflow/SKILL.md) and [code-examples.md](plugins/stata-research-guard/skills/stata-replication-workflow/references/code-examples.md). |
| 🧾 **Diffs you can check** | The writing skill shows file-by-file before/after diffs and line counts for maintained `.do` edits. For large changes, it summarizes them and links to the files. |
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
| Expanded documentation | 69 command entries extracted from official Stata 18 PDF manuals and 1 author supplement |
| Paper examples | 167 original code blocks with selected-command context |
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

To enable edit review reminders, review and trust the plugin's hooks in **Settings → Hooks** or with `/hooks` in the CLI. Review them again after plugin updates. Shell tracking checks named `.do` targets and explicit filename patterns in their directory. [Codex hook trust](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks)

After updating the plugin, refresh Codex and call the tool in a new task. If the connection still fails, inspect app startup logs and retry after a restart.

</details>

<details>
<summary>Claude Code: MCP launch and hooks</summary>

The Claude Code manifest (`.claude-plugin/plugin.json`) starts the MCP server with `node` directly. Set `STATA_PATH` if live help should use a specific Stata executable. The hooks track maintained `.do` edits made with `Edit`, `Write`, and `MultiEdit`, and check explicit `.do` targets of `Bash` or `PowerShell` commands. Hook state is kept in the plugin data directory. [Claude Code plugins](https://code.claude.com/docs/en/plugins)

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

Build `0.7.1+codex.2026121101` passed all 193 Node.js tests and verification of the 369-file plugin bundle.

These checks cover tool calls, source delivery, and bundle integrity. The equivalence tests also run isolated fixtures when Stata is available. Judge research validity from the actual code, logs, tables, and figures.

</details>

## License

The original plugin software is [MIT](LICENSE). Bundled paper excerpts, Stata documentation, maintainer help, and other third-party material keep their own terms, including any noncommercial restrictions; see the [third-party notices](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md).
