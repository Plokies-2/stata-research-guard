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
            mstat(N, label("관측치 수") nformat(%9.0fc))                      ///
            mstat(r2, label("결정계수") nformat(%9.3f))                       ///
            note("괄호는 이분산 강건 표준오차, 대괄호는 95% 신뢰구간.")                       ///
            note("각 모형은 해당 회귀에 쓰인 변수의 결측 관측치를 제외.")                       ///
            notestyles(font("Malgun Gothic"))
        collect label levels cmdset 1 "전체" 2 "현재 기혼" 3 "결혼 경험 없음" 4 "대졸", modify
        collect style header cmdset, level(label)
        collect label levels colname 1.union "노조 가입 (미가입 대비)" ///
            tenure "근속연수 (년)" c.tenure#c.tenure "근속연수 제곱" _cons "상수항", modify
        collect style cell, font("Malgun Gothic")
    }
}

collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(wage) sheet("시간당 임금 (달러)") replace
collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(hours) sheet("주당 근로시간 (시간)") modify
collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(wage_tenure) sheet("시급 (근속 조정, 달러)") modify
collect export "$output_dir/nlsw88_union_regressions.xlsx", ///
    name(hours_tenure) sheet("주당 근로시간 (근속 조정, 시간)") modify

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
