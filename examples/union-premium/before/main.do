version 18.0
clear all
set more off

foreach directory in output output/estimates output/tables output/figures {
    capture mkdir "`directory'"
}

* Prepare a common set of complete cases for both outcomes and all models.
sysuse nlsw88, clear
quietly count
display as text _newline "Observations loaded" _col(42) as result %8.0fc r(N)
display as text "Sequential exclusions" _col(42) " Removed"

foreach variable in wage hours {
    quietly count if missing(`variable')
    display as text "  Missing `variable'" _col(42) as result %8.0fc r(N)
    quietly drop if missing(`variable')

    quietly count if `variable' <= 0
    display as text "  Nonpositive `variable'" _col(42) as result %8.0fc r(N)
    quietly drop if `variable' <= 0
}

local controls union age grade ttl_exp tenure race south smsa c_city industry occupation
foreach variable in `controls' married never_married collgrad {
    quietly count if missing(`variable')
    display as text "  Missing `variable'" _col(42) as result %8.0fc r(N)
    quietly drop if missing(`variable')
}

generate double ln_wage = ln(wage)
generate int age_sq = age^2
generate double tenure_sq = tenure^2
label variable ln_wage "Natural log of hourly wage"
label variable age_sq "Age squared (years squared)"
label variable tenure_sq "Job tenure squared (years squared)"

assert wage > 0 & hours > 0
assert !missing(wage, hours, ln_wage, age_sq, tenure_sq, union, age, grade, ttl_exp, tenure, ///
    race, south, smsa, c_city, industry, occupation, married, never_married, collgrad)
assert !(married == 1 & never_married == 1)
quietly count
display as text "Observations retained" _col(42) as result %8.0fc r(N)
save "output/analysis_data.dta", replace

* Define the nested models and the rows shown in the workbooks.
local spec1 "union"
local spec2 "`spec1' age age_sq grade"
local spec3 "`spec2' ttl_exp tenure tenure_sq"
local spec4 "`spec3' ib1.race south smsa c_city"
local spec5 "`spec4' i.industry i.occupation"

local sample_if_main "1"
local sample_if_married "married == 1"
local sample_if_never_married "never_married == 1"
local sample_if_college_grad "collgrad == 1"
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

            if "`sample'" == "main" {
                quietly lincom union, level(95)
                frame post union_effects ("`outcome'") (`model') (r(estimate)) (r(lb)) (r(ub))
            }
        }

        if "`sample'" == "never_married" {
            local note_row = `mean_row' + 2
            quietly putexcel A`note_row':F`note_row', merge
            quietly putexcel A`note_row' = ("Stata omits the farm laborers occupation in (5) because of collinearity."), italic
        }
        quietly putexcel save
        mata: workbook = xl()
        mata: workbook.load_book(st_local("workbook"))
        mata: workbook.set_sheet("OLS estimates")
        mata: workbook.set_row_height(1, 1, 22)
        mata: workbook.set_column_width(1, 1, 29)
        mata: workbook.set_column_width(2, 6, 14)
        mata: workbook.close_book()
    }
}

* Plot the main-sample estimates and the 95% robust t confidence intervals.
frame change union_effects
isid outcome specification
assert _N == 10
assert ci_low < coefficient & coefficient < ci_high
sort outcome specification
format coefficient ci_low ci_high %10.7f
list outcome specification coefficient ci_low ci_high, noobs sepby(outcome) abbreviate(13)
foreach outcome in ln_wage hours {
    local figure_title "`figure_title_`outcome''"
    local y_ticks "`figure_ticks_`outcome''"
    twoway ///
        (rcap ci_high ci_low specification if outcome == "`outcome'", lcolor("34 89 122") lwidth(medthick)) ///
        (scatter coefficient specification if outcome == "`outcome'", mcolor("15 59 89") msymbol(O) msize(medlarge)), ///
        title("`figure_title'", size(medium)) ///
        subtitle("All women | 95% confidence intervals", size(small)) ///
        xtitle("Specification") xlabel(1(1)5, nogrid) xscale(range(0.7 5.3)) ///
        ytitle("Coefficient on union") ylabel(`y_ticks', angle(horizontal) format(%6.2f)) ///
        yline(0, lcolor(gs9) lpattern(dash)) legend(off) ///
        graphregion(color(white)) scheme(stcolor) xsize(8) ysize(4.6)
    graph export "output/figures/`outcome'_union.pdf", as(pdf) replace
}
frame change default

display as text _newline "Analysis complete."
