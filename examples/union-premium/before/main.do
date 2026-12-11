version 18.0
clear all
set more off
set linesize 150
set scheme stcolor
sysuse nlsw88, clear

local workbook "nlsw88_updated_regressions.xlsx"
local groups `""전체" "기혼" "결혼 경험 없음" "대졸""'
local controls "c.age c.grade c.ttl_exp##c.ttl_exp c.tenure##c.tenure ib1.race ib0.south ib0.smsa"
local terms "age grade ttl_exp c.ttl_exp#c.ttl_exp tenure c.tenure#c.tenure 2.race 3.race 1.south 1.smsa 1.married 1.never_married _cons"
local labels `""나이" "교육연수" "총 근로경력(년)" "총 근로경력의 제곱" "현 직장 근속연수" "현 직장 근속연수의 제곱" "흑인" "기타 인종" "남부 거주" "대도시권 거주" "현재 기혼" "결혼 경험 없음" "상수항""'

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
        local description "원자료의 여성 전체(현재 기혼, 결혼 경험 없음, 그 외 결혼 경험자)"
        local specification "`controls' ib0.married ib0.never_married"
        local workbook_mode "replace"
    }
    if `group' == 2 {
        local restriction "married == 1"
        local description "조사 당시 혼인 중인 여성 (married = 1)"
    }
    if `group' == 3 {
        local restriction "never_married == 1"
        local description "결혼한 적이 없는 여성 (never_married = 1)"
    }
    if `group' == 4 {
        local restriction "collgrad == 1"
        local description "대학을 졸업한 여성 (collgrad = 1, 혼인 상태 무관)"
        local specification "`controls' ib0.married ib0.never_married"
    }
    quietly count if `restriction'
    local source_n = r(N)

    quietly putexcel set "`workbook'", sheet("`sheet'") `workbook_mode' open
    quietly putexcel sheetset, gridoff
    quietly putexcel A1:E47, font("Malgun Gothic", 10, "31 49 66") vcenter
    quietly putexcel A1 = "`sheet' | 노조 가입과 임금·근로시간"
    quietly putexcel A1:E1, merge bold font("Malgun Gothic", 17, white) fpattern(solid, "22 50 72")
    quietly putexcel A2 = "`description' · 원자료 `source_n'명"
    quietly putexcel A2:E2, merge
    quietly putexcel A4 = "노조 가입 계수" B4 = "시간당 임금 (달러)" D4 = "통상 주당 근로시간 (시간)"
    quietly putexcel B4:C4, merge hcenter
    quietly putexcel D4:E4, merge hcenter
    quietly putexcel A4:E4, bold fpattern(solid, "213 231 239")
    quietly putexcel B5 = "무보정" C5 = "보정" D5 = "무보정" E5 = "보정"
    quietly putexcel B5:E5, hcenter bold fpattern(solid, "234 242 246")
    quietly putexcel A6 = "가입 − 미가입" A7 = "강건 표준오차" A8 = "95% 신뢰구간 하한" ///
        A9 = "95% 신뢰구간 상한" A10 = "p값 (양측)" A11 = "회귀 표본 수" A12 = "R²"
    quietly putexcel A6:E6, bold fpattern(solid, "222 242 237")
    quietly putexcel A14 = "회귀 표본의 노조 가입별 평균과 관측치 수"
    quietly putexcel A14:E14, merge bold fpattern(solid, "213 231 239")
    quietly putexcel A15 = "미가입 평균" A16 = "가입 평균" A17 = "미가입 표본 수" A18 = "가입 표본 수"
    quietly putexcel A20 = "그 밖의 회귀계수와 강건 표준오차"
    quietly putexcel A20:E20, merge bold fpattern(solid, "213 231 239")
    quietly putexcel A47 = "빈칸은 해당 모형에 포함되지 않은 변수입니다. 기준 범주와 표본 정의는 ‘분석 방법’ 시트에 있습니다."
    quietly putexcel A47:E47, merge

    forvalues term = 1/13 {
        local row = 19 + 2 * `term'
        local se_row = `row' + 1
        local label : word `term' of `labels'
        quietly putexcel A`row' = "`label'" A`se_row' = "강건 표준오차"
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

quietly putexcel set "`workbook'", sheet("분석 방법") modify open
quietly putexcel sheetset, gridoff
quietly putexcel A1:B12, font("Malgun Gothic", 10, "31 49 66") vcenter
quietly putexcel A1 = "분석 방법 | Stata nlsw88"
quietly putexcel A1:B1, merge bold font("Malgun Gothic", 17, white) fpattern(solid, "22 50 72")
quietly putexcel A3 = "자료" B3 = "Stata 18 예제 자료 nlsw88. 1988년 NLS 여성 표본의 발췌 자료(2,246명)." ///
    A4 = "결과변수" B4 = "시간당 임금(wage, 1988년 달러)과 통상 주당 근로시간(hours)." ///
    A5 = "노조 가입" B5 = "union = 1은 노조 가입, union = 0은 미가입입니다. 계수는 가입자와 미가입자의 차이입니다." ///
    A6 = "분석 표본" B6 = "결과변수별로 노조 가입 여부, 해당 결과변수, 보정 변수에 결측이 없는 관측치를 사용했습니다. 같은 결과변수의 무보정·보정 모형과 기술통계는 같은 표본을 씁니다." ///
    A7 = "혼인 집단" B7 = "기혼은 조사 당시 혼인 중(married = 1)입니다. 결혼 경험 없음은 never_married = 1입니다. 전체에는 현재 혼인 중이 아닌 결혼 경험자도 포함됩니다." ///
    A8 = "대졸 집단" B8 = "collgrad = 1인 모든 여성입니다. 대졸 표본은 기혼 표본 및 결혼 경험이 없는 표본과 겹칠 수 있습니다." ///
    A9 = "무보정 OLS" B9 = "종속변수를 노조 가입 지표와 상수항에 회귀했습니다. 노조 계수는 두 집단의 평균 차이입니다." ///
    A10 = "보정 OLS" B10 = "나이, 교육연수, 총 근로경력(ttl_exp)과 그 제곱, 현 직장 근속연수(tenure)와 그 제곱, 인종, 남부 거주, 대도시권 거주를 포함했습니다. 전체 및 대졸 모형에는 혼인 상태도 포함했습니다." ///
    A11 = "기준 범주" B11 = "노조 미가입, 백인, 남부 외 지역, 대도시권 외 지역, 현재 혼인 중이 아닌 결혼 경험자(전체 및 대졸 모형)." ///
    A12 = "추론과 해석" B12 = "가중치 없는 OLS입니다. 이분산에 강건한 표준오차(vce(robust))와 t 분포를 사용해 95% 신뢰구간 및 양측 p값을 계산했습니다. 계수는 관찰자료의 연관성을 나타냅니다."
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
book.set_sheet("분석 방법")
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
    local heading "시간당 임금 (달러)"
    local ticks "-0.5(0.5)2.5"
    if "`outcome'" == "hours" {
        local heading "통상 주당 근로시간 (시간)"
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
        ylabel(1 "보정" 2 "무보정", angle(horizontal) noticks nogrid labsize(medsmall)) ///
        yscale(range(.55 2.5) noline) ytitle("") ///
        xlabel(`ticks', format(%4.1f) labsize(small) grid glcolor("229 236 241")) xtitle("") ///
        xline(0, lpattern(dash) lcolor("93 107 122") lwidth(thin)) ///
        plotregion(lcolor(none) margin(small)) graphregion(color(white))
}
graph combine wage_plot hours_plot, cols(2) xsize(10) ysize(4.4) ///
    title("전체 여성의 노조 가입 계수", color("22 50 72") size(medlarge)) ///
    subtitle("Stata nlsw88 · 노조 가입자와 미가입자의 차이", color("75 95 111") size(medsmall)) ///
    note("점은 OLS 계수, 가로선은 강건 표준오차 기준 95% 신뢰구간입니다." ///
         "보정 변수는 나이, 교육, 총 근로경력과 그 제곱, 현 직장 근속연수와 그 제곱," ///
         "인종, 남부·대도시권 거주, 혼인 상태입니다.", color("75 95 111") size(small)) ///
    graphregion(color(white) margin(medlarge))
graph export "nlsw88_updated_coefficients.pdf", replace fontface("Malgun Gothic")
display "BUILD COMPLETE"
