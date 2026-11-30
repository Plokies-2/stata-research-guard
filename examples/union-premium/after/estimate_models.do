version 18.0
use "$data_dir/nlsw88_analysis.dta", clear

foreach sample in main married never_married college_graduates {
    preserve
    local sample_label "all women"
    if "`sample'" == "married" {
        keep if married == 1
        local sample_label "married women"
    }
    if "`sample'" == "never_married" {
        keep if never_married == 1
        local sample_label "never-married women"
    }
    if "`sample'" == "college_graduates" {
        keep if collgrad == 1
        local sample_label "college graduates"
    }

    foreach outcome of global outcomes {
        local outcome_label : variable label `outcome'
        display as text "`outcome_label' for `sample_label' (N = " as result _N as text ")"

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

        * Every specification uses this same regression sample.
        summarize `outcome' if e(sample), meanonly
        local outcome_mean = r(mean)

        estimates use "$ster_dir/`outcome'_`sample'.ster", number(1)
        estimates store spec1
        estimates use "$ster_dir/`outcome'_`sample'.ster", number(2)
        estimates store spec2
        estimates use "$ster_dir/`outcome'_`sample'.ster", number(3)
        estimates store spec3
        estimates use "$ster_dir/`outcome'_`sample'.ster", number(4)
        estimates store spec4
        estimates use "$ster_dir/`outcome'_`sample'.ster", number(5)
        estimates store spec5

        * Each fixed-effect group is identified by its reference level in the estimates.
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

        mata: workbook = xl()
        mata: workbook.load_book("$table_dir/`outcome'_`sample'.xlsx")
        mata: workbook.set_sheet("Sheet1")
        mata: workbook.set_column_width(1, 1, 36)
        mata: workbook.set_column_width(2, 6, 14)

        estimates drop spec1 spec2 spec3 spec4 spec5
    }
    restore
}
