version 18.0

foreach outcome of global outcomes {
    local outcome_label : variable label `outcome'
    preserve
    clear
    set obs 5
    generate byte specification = _n
    generate double union_coef = .
    generate double ci_lower = .
    generate double ci_upper = .

    forvalues spec = 1/5 {
        estimates use "$ster_dir/`outcome'_main.ster", number(`spec')
        lincom union, level(95)
        replace union_coef = r(estimate) in `spec'
        replace ci_lower = r(lb) in `spec'
        replace ci_upper = r(ub) in `spec'
    }

    twoway (rcap ci_lower ci_upper specification, horizontal lcolor(navy)) ///
        (scatter specification union_coef, msymbol(O) mcolor(navy)),       ///
        ylabel(1 "1  Union only" 2 "2  + Age terms and grade"              ///
            3 "3  + Experience and tenure terms"                           ///
            4 "4  + Race and location"                                     ///
            5 "5  + Industry and occupation fixed effects", angle(0)       ///
            labsize(small) nogrid noticks)                                 ///
        yscale(reverse range(0.6 5.4)) ytitle("")                          ///
        xscale(range(0)) xline(0, lcolor(gs10) lpattern(dash))             ///
        xlabel(0, add labsize(small)) xtitle("Union coefficient")          ///
        title("`outcome_label'", size(medlarge))                           ///
        subtitle("All women", size(medsmall))                              ///
        note("Whiskers show 95% confidence intervals.", size(small))       ///
        legend(off) scheme(stcolor) xsize(8) ysize(4.5)

    graph export "$figure_dir/union_`outcome'_main.pdf", replace
    restore
}
