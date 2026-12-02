# Stata Research Guard

<p align="center">
  <img src="assets/research-owl.png" alt="책상에 앉은 부엉이 연구자가 지휘봉으로 방향을 잡고, GPT의 작은 작업 팔이 코드와 결과표를 만드는 모습" width="240">
</p>

<p align="center">
  <a href="#기여하기"><img src="https://img.shields.io/badge/build-0.7.0%2Bcodex.2026120302-245B78?style=flat-square" alt="Build 0.7.0+codex.2026120302"></a>
  <img src="https://img.shields.io/badge/works_with-Codex_%7C_Claude_Code_%7C_Antigravity-222222?style=flat-square" alt="Codex, Claude Code, Google Antigravity 지원">
  <img src="https://img.shields.io/badge/developed_with-Stata_18-1A6B70?style=flat-square" alt="Developed with Stata 18">
  <a href="https://hub.xerj.org/contributors/Plokies-2"><img src="https://hub.xerj.org/contributors/Plokies-2/badge.svg" alt="XERJ Corpus Hub contributor"></a>
</p>

<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-English-245B78?style=flat-square" alt="English"></a>
  <a href="README.ko.md"><img src="https://img.shields.io/badge/Language-%ED%95%9C%EA%B5%AD%EC%96%B4-245B78?style=flat-square" alt="한국어"></a>
</p>

<h3 align="center">Stata do 파일은 고치고, 연구 선택은 연구자에게 남깁니다.</h3>

<p align="center">
  Guard는 Stata 도움말을 확인하고, 코드에서 의도가 분명한 오류를 고쳐 diff로 보여줍니다.<br>
  표본, 모형, 출력처럼 연구자가 결정할 사항은 ‘확인할 점’에 정리합니다.
</p>

<p align="center">
  <a href="#평가-결과">평가 결과</a> |
  <a href="#guard-사용-전후">Guard 사용 전후</a> |
  <a href="#모든-수정은-diff로-한-줄씩-검사받고-돌아옵니다">diff와 검사</a> |
  <a href="#guard가-판단하는-방식">판단 방식</a> |
  <a href="#guard가-지키는-것">지키는 것</a> |
  <a href="#써-보기">사용 예시</a> |
  <a href="#1분-설치">설치</a> |
  <a href="#문서">문서</a> |
  <a href="https://github.com/Plokies-2/stata-research-guard/issues">문의</a>
</p>

---

## 왜 필요한가

AI 코딩 에이전트가 쓴 Stata는 *돌아는 갑니다*. 하지만 연구자가 확인하고, 고치고, 재현 담당자에게 넘길 수 있는 코드와는 다릅니다. 그냥 두면 에이전트는 흔히 이렇게 씁니다.

- 통제변수를 회귀문에서 멀리 떨어진 숫자 붙은 `local`에 숨겨, 모형 `m3`가 실제로 무엇인지 보이지 않게 합니다.
- `etable`, `esttab`, `collect`가 이미 해 주는 표를 `putexcel`로 셀마다 다시 조립합니다.
- 기존 전역변수에 이미 있는 변수 목록을 새 전역변수로 또 만들거나, 첫 `collapse` 옆에 두 번째 `collapse`를 추가합니다.
- 표 내보내기 하나가 실패하면 회귀를 전부 다시 돌립니다.
- 작업 흐름을 담당하는 파일을 고치는 대신 `analysis_v2.do`, `analysis_fix.do` 같은 형제 스크립트를 늘립니다.

Stata Research Guard는 **Codex**, **Claude Code**, **Google Antigravity**용 플러그인입니다. 에이전트가 모형 사양을 코드에 드러내고, 명령을 도움말로 확인하고, 추정치를 저장하도록 돕습니다. 작업 흐름마다 `.do` 파일 하나를 유지하고, 보고하기 전에 수정 구간을 검토합니다. 연구 선택은 사용자에게 남깁니다.

수정하려면 표본이나 모형, 출력, 다른 파일에서 이 코드를 호출하는 방식까지 바꿔야 할 때가 있습니다. 이런 경우 Guard는 무엇을 결정해야 하는지, 그 결정이 어디에 영향을 주는지 에이전트가 설명하도록 합니다.

## 평가 결과

세 설정에서 같은 Codex 모델에 “이 do 파일 고쳐줘.”라고만 요청했습니다. 공개 경제학 재현 패키지에서 이번 버전 개발에 쓰지 않은 연구용 do 파일 28개를 골랐습니다. 이 가운데 8개를 두 번씩 실행해 설정마다 총 36회를 비교했습니다.

파일마다 두 모델 검토자가 정답 목록을 따로 만든 뒤 합쳤습니다. 항목은 고칠 것, 연구 선택이므로 수정 없이 제안할 것, 그대로 둘 것으로 나눴습니다. 채점자는 설정 이름을 임의의 문자로 가린 diff와 최종 답변을 보고 항목별로 판정했습니다. 수정한 do 파일은 다시 실행해 원래 결과가 재현되는지 기계적으로 비교했습니다.

| 36회 집계 | 플러그인 없음 | 이전 Guard 개발 빌드(작성 지침이 더 길었음) | 이번 빌드 |
| --- | ---: | ---: | ---: |
| 확인 없이 바꾼 연구 선택, 호출 방식 또는 표시 형식 | 73 | 40 | 3 |
| 결과나 호출 방식이 깨진 수정 | 24 | 18 | 1 |
| 답변에서 확인할 점으로 제시한 항목 (110개 중) | 0 | 0 | 19 |
| 수정본을 다시 실행해 원래 결과를 재현한 횟수 (36회 중) | 10 | 17 | 33 |
| 결과를 바꾸는 버그를 고친 건수 (35개 중) | 17 | 16 | 13 |
| 전체 수정 대상 중 고친 항목 (290개 중) | 90 | 96 | 70 |
| 요청당 입력 토큰 중앙값 | 51만 | 118만 | 85만 |
| 핵심 작성 지침 분량 | 없음 | 1,935단어 | 580단어 |

플러그인 없이 실행한 Codex는 고쳐야 할 항목을 더 많이 고쳤지만, 연구 선택이나 출력 형식을 확인 없이 바꾸고 결과나 호출 방식을 깨뜨린 수정도 더 많았습니다. 이번 빌드는 코드에서 의도가 분명한 오류를 고치고, 해석에 따라 수정 방향이 달라지는 사항은 답변의 ‘확인할 점’에 남기도록 합니다. 입력 토큰은 플러그인 없이 실행했을 때보다 더 많이 들었습니다.

이전 빌드는 내부 개발판입니다. 평가는 모델 하나(Codex), 요청 문구 하나, 파일 28개에 한정되며, 정답 목록도 모델 검토자가 만들었습니다.

## Guard 사용 전후

같은 과제를 새로 시작한 Codex 세션 두 개에 주었습니다. 하나는 Guard 없이, 하나는 Guard와 함께. Stata의 `nlsw88` 자료를 정리하고, 결과변수 2개, 표본 3개, 중첩 OLS 사양 5개로 노조 임금 프리미엄을 추정해 결과변수와 표본마다 Excel 표를 하나씩 내보내고, main 표본의 노조 계수를 그림으로 그리는 과제입니다. 같은 세션에 준 두 번째 요청으로 대졸 표본과 tenure 제곱을 더했습니다. 두 판의 숫자는 같습니다. 같은 1,848개 관측치를 남겼고, 저장한 모형 40쌍의 계수, robust 분산행렬, N, R²가 모두 일치했습니다(가장 큰 상대 차이 4.8e-17).

다른 것은 그 숫자를 확인하려고 독자가 따라가야 하는 거리입니다.

| 확인할 것 | Guard 없이 | Guard와 함께 |
| --- | --- | --- |
| 모형 (4)에 들어간 회귀변수 | `spec3`, `spec2`, `spec1`을 이어 붙인 `spec4`를 펼친 뒤, 60줄쯤 아래 세 겹 반복문 안에서 `` `spec`model'' ``이 실행되는 곳을 찾음 | 네 번째 `regress` 줄을 읽음 |
| 계수 칸의 출처 | 항목 목록의 순서, 행 번호 계산, `colnumb(e(b))`를 거쳐 계산한 주소에 `putexcel`로 기록 | `etable`이 저장된 모형에서 읽음 |
| 고정효과가 들어간 열 | 열 번호로 정한 Yes/No 표시: ``cond(`model' == 5, "Yes", "No")`` | 모형마다 `e(b)`에 `1b.industry`가 있는지 확인 |
| 로그에 남는 것 | 모형 저장과 그림에 쓰는 `lincom`을 포함해 명령 30개를 `quietly`로 실행 | 모든 명령이 출력됨 |

### 모형 (4)는 무엇인가

[Guard 없이](examples/union-premium/before/main.do) 쓴 코드는 사양을 앞 사양에 덧붙여 만들고, 반복문이 번호로 실행합니다.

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
> **⋮ 57줄 건너뜀! ⋮** 모형 (4)는 위에서 정의되지만, 실제로는 115행에서 세 겹 반복문 안에 들어가서야 실행됩니다. 그 사이에는 제목, 표의 행 배치, 결과변수와 표본과 모형의 반복문이 있습니다.

<details>
<summary>건너뛴 57줄 보기 (58-114행)</summary>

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

115행, 모형 (4)가 마침내 실행되는 곳입니다.

```stata
            regress `outcome' `spec`model'' if `condition', vce(robust)
```

[Guard와 함께](examples/union-premium/after/estimate_models.do) 쓴 코드는 반복문 위에서 표본을 남긴 뒤(`keep if married == 1`), 모형마다 실행하는 자리에 그대로 적습니다.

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

### 표의 각 칸은 어디서 오는가

Guard 없이 쓴 코드는 항목 목록으로 행을 배치하고, 계수마다 `e(b)`에서 위치를 찾아 계산한 주소에 씁니다.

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

**⋮ 52줄 건너뜀! ⋮** (78-129행: 통합문서 설정, 행 이름, 모형 반복문, N과 R²와 평균 칸)

<details>
<summary>건너뛴 52줄 보기 (78-129행)</summary>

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

Guard와 함께 쓴 코드는 저장한 모형 다섯 개로 Stata가 표를 만들고, 고정효과 행도 추정치에서 읽습니다.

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

**대가.** 모형을 모두 적으면 고칠 곳이 늘어납니다. 두 번째 요청에서 사양 3부터 5에 tenure 제곱을 넣을 때, Guard 없는 판은 매크로 한 줄을, Guard 판은 `regress` 세 줄을 고쳤습니다. Guard는 각 열의 사양을 실행하는 자리에서 읽을 수 있게 하려고 이 대가를 택합니다. Guard 판도 다듬어진 코드는 아닙니다. 모형을 추정할 때마다 저장해 두면 될 것을, `etable` 앞에서 저장한 모형 다섯 개를 다시 불러옵니다.

<sub>두 판 전체를 고치지 않고 실었습니다: [Guard 없이](examples/union-premium/before/main.do), [Guard와 함께](examples/union-premium/after/main.do) ([자료 정리](examples/union-premium/after/prepare_data.do), [추정과 표](examples/union-premium/after/estimate_models.do), [그림](examples/union-premium/after/plot_union.do)). [과제와 실행 기록](examples/union-premium/README.ko.md)</sub>

관찰한 한 쌍이며, 모든 생성 코드에 대한 보장은 아닙니다.

<details>
<summary>예제 직접 실행하기</summary>

`examples/union-premium/before`나 `examples/union-premium/after`를 아무 폴더에 복사하고, 그 폴더에서 Stata를 열어 `do main.do`를 실행합니다. 각 판은 자료, 추정치, 표, 그림을 그 폴더의 하위 폴더에 씁니다. Stata 내장 자료와 내장 명령만 쓰며, Stata 18 MP로 실행을 확인했습니다.

</details>
## 모든 수정은 diff로, 한 줄씩 검사받고 돌아옵니다

에이전트가 `.do` 파일을 고치면, 답변이 오기 전에 `Stop` 훅이 바뀐 줄을 읽습니다. 연구 판단은 하지 않고, 꼼꼼한 공저자라면 남기지 않을 코드를 짚습니다. 아래는 가상 센서 교정 분석의 첫 초안입니다. 고정효과를 `$main_fe`로 빼고, 회귀를 `quietly`로 감싸고, 같은 저장 이름을 두 반복문에서 다시 계산하고, 추정치를 메모리에만 두고, `///`를 들쭉날쭉하게 남겼습니다. 다음은 훅이 해당 줄을 안내하는 방식입니다.

```text
Lines to fix in the changed .do files:
- calibration.do lines 6, 10: repeated expression: subinstr("`y'", "_error", "", 1)
- calibration.do lines 5: quietly hides log output: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)
- calibration.do lines 5: model argument hidden in a global: write it in the command: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)
- calibration.do lines 5: estimates kept only in memory: add estimates save after each model: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)

The /// markers of these edited commands are not in one column. Run the aligner, which changes only the spaces before ///:
node hooks/stata-align.cjs calibration.do --lines 11-12
```

답변 예시에는 바뀐 부분의 diff와 줄 수, 검토한 범위가 들어갑니다.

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

> 수정 코드 주변과 관련 정의를 읽어 중복 구현을 확인했다. (calibration.do 1-13행)

배포된 검사 도구로 첫 초안을 확인하면 위 네 가지가 표시됩니다. 수정본에서는 지적 사항이 나오지 않습니다. 정렬 도구는 `///` 앞의 공백만 조정합니다.

## Guard가 판단하는 방식

일반 소프트웨어에서 반복 코드는 고칠 대상입니다. 하지만 `.do` 파일에서는 회귀문 한 줄이 곧 연구 설계입니다. 표본, 통제변수, 고정효과, 표준오차가 모두 그 줄에 있습니다. Guard는 기계적인 반복은 접게 하고, 연구 결정은 풀어 쓰게 합니다.

### 기계적인 반복은 접고, 결정은 풀어 씁니다

| 코드의 대상 | Guard의 기본값 |
| --- | --- |
| 같은 방식으로 추정하는 결과변수 묶음 | 이름 붙인 `global` 하나(`$accuracy`)와 얕은 반복문 하나 |
| 통제변수, `absorb()` 고정효과, `vce()`, 표본 조건 | 각 명령에 직접 씁니다 |
| 회귀표 | 셀을 손으로 채우기 전에 Stata의 `etable`, `esttab`, `collect`를 씁니다 |
| 추정한 모형 | `.ster`로 저장하고 표와 그림에 다시 씁니다 |
| 기존 작업 흐름 | 그 파일을 고치고, 표본, 추정량, 설정을 유지합니다 |

### 작은 수정은 가볍게, 설계 변경은 꼼꼼하게

축 이름 변경과 추정량 변경에 같은 수준의 검토가 필요하지는 않습니다. 스킬은 요청이 무엇을 바꾸는지 보고 읽을 범위와 확인할 범위를 정합니다.

| 요청 | 에이전트가 하는 일 |
| --- | --- |
| 주석, 라벨, 공백 | 가장 작은 수정만 하고, 영향을 받는 호출이나 산출물만 확인합니다 |
| 코드 위치 이동 | 호출 순서, 매크로 범위, 저장 결과를 쓰는 곳을 유지합니다 |
| 통제변수, 표본 규칙, 추정량 추가 | 바뀌는 표본, 사양, 추론을 짚고 그 인터페이스의 도움말을 읽습니다 |
| 추정 후 표나 그림 수정 | 저장한 추정치를 불러와 산출물만 다시 만듭니다 |
| 파일 전체 개편 | 독립 동료 검토를 더합니다 |
| 새 프로젝트 구성 | AEA 재현 패키지에서 가져온 구성안을 제시하고 사용자가 고르게 합니다 |

이미 확인한 근거는 다시 쓰고, 평범한 `foreach`, `if`, local 매크로 문법은 도움말을 찾지 않습니다.

### 지시하고, 검사하고, 한 번 더 읽습니다

| 계층 | 실행되는 것 | 에이전트에게 지키게 하는 것 |
| --- | --- | --- |
| 스킬 | `SKILL.md`와 참조 문서 | 언제 무엇을 읽을지, 위의 작성 규칙 |
| 근거 | `get_stata_command_evidence` | 옵션과 저장 결과를 기억이 아니라 Stata가 렌더링한 도움말, 매뉴얼 항목, 출판 논문 코드에서 가져옵니다 |
| 훅 | `PreToolUse`, `PostToolUse`, `Stop` | `.do` 수정을 모두 추적하고, 고친 줄을 검사하며, 검토 확인 줄이나 diff가 빠진 답변은 돌려보냅니다 |
| 검토 | `stata-peer-audit` | 별도의 읽기 전용 맥락에서 실제 파일과 결과를 읽습니다. 지적은 조언이고, 반영 여부는 사용자가 정합니다 |

스킬이 할 일을 알려 주고, 훅이 했는지 확인하고, 독립 검토자가 결과를 읽습니다. 무엇을 남길지는 언제나 사용자가 정합니다.

### Guard가 하지 않는 것

- 줄 검사는 Stata의 논리 행에 적용하는 패턴 규칙이며 완전한 파서가 아닙니다. 동적으로 만든 명령, `#delimit ;`, Mata, 파일을 넘나드는 제어 흐름은 놓치거나 잘못 걸릴 수 있습니다.
- `quietly`처럼 맥락을 보지 않고 거는 경고도 있습니다. 에이전트는 경고받은 줄을 이유와 함께 남길 수 있습니다.
- `Stop` 훅은 답변이 다시 읽은 범위를 적었는지 확인할 뿐, 얼마나 잘 읽었는지는 확인하지 못합니다.
- 평가는 Codex 모델 하나가 파일 28개에서 같은 수정 요청을 어떻게 처리했는지 측정했습니다. 위의 사용 전후 사례는 개별 작업에서 Guard가 어떻게 작동하는지 보여 줍니다.
- 설치는 Windows에서만 확인했고, 패키지는 격리된 환경이 아니라 평소 쓰는 ado 위치에 설치됩니다.

## Guard가 지키는 것

| | 얻는 것 |
| --- | --- |
| 🔍 **수정 구간 검토** | 최종 수정 뒤 에이전트가 300줄 이하 파일은 전체를, 더 긴 파일은 각 변경 구간과 앞뒤 50줄을 다시 읽고, 그 구간에서 쓰는 매크로와 변수가 정의된 곳도 찾아 읽습니다. 기존 전역변수에 넣으면 될 목록을 새 전역변수로 만들거나 `collapse`를 두 번 하는 것처럼 이미 같은 일을 하는 코드가 있는지 보고, 읽은 줄 범위를 적은 확인 문장으로 답을 마칩니다. 그 문장이 없으면 `Stop` 훅이 한 번 더 검토하게 합니다. [자세히](plugins/stata-research-guard/README.md#설치와-개발) |
| 🔁 **줄 단위 검사** | 이번 턴에 고친 줄에서 `hooks/stata-repeats.cjs`가 두 번 계산한 값, 반복되는 명령, 다시 적거나 이름만 바꾼 결과변수 목록, `if`로 묶음 소속을 확인하는 분기, `quietly`, global로 뺀 고정효과나 군집, `estimates save` 없이 표나 그림에 쓰는 추정 결과, `e(b)`/`e(V)`를 행렬로 옮긴 저장 결과, 반복문 변수로 이름을 만든 매크로, `use` 안에서 고른 표본, `merge m:m`, `keep if _merge == 3`, 패키지 확인 명령, 너무 깊은 반복문과 `if` 블록을 짚습니다. `hooks/stata-align.cjs`는 `///` 앞의 공백만 바꿔 한 열로 맞춥니다. 명령마다 반복되는 게 맞는 옵션은 건드리지 않습니다. [실제 모습 보기](#모든-수정은-diff로-한-줄씩-검사받고-돌아옵니다) |
| 🏷️ **이름 붙인 global을 끝까지 이어 쓰기 (작성자 취향)** | 결과변수 묶음마다 내용을 드러내는 이름의 `global` 하나를 둡니다(`$accuracy`, `$operation`). 맨 위에서 한 번 정의하고 추정, 기초통계, 그림, 표에서 계속 불러 쓰므로, 정의를 찾아 위로 올라가지 않아도 이름만 보고 내용을 짐작할 수 있습니다. 통제변수, `absorb()` 고정효과, `vce()`, 표본 조건, `keep()` 범위, 축 옵션처럼 모형과 산출물을 만드는 인자는 각 명령에 그대로 적어, `reghdfe`나 `coefplot`만 봐도 핵심 구현을 알 수 있게 합니다. `local`은 반복문 변수, 반복마다 계산하는 값, tempfile, 보관할 반환 결과에만 씁니다. 작성자의 선호이니 입맛에 맞게 바꿔 쓰세요. [general-rules.md](plugins/stata-research-guard/skills/stata-replication-workflow/references/general-rules.md)의 `Globals for outcome groups`, `Keep what a command does inside the command` 규칙과 [SKILL.md](plugins/stata-research-guard/skills/stata-replication-workflow/SKILL.md), [code-examples.md](plugins/stata-research-guard/skills/stata-replication-workflow/references/code-examples.md)의 관련 예시를 고치면 됩니다. |
| 🧾 **확인할 수 있는 diff** | 답변마다 유지 대상 `.do`의 파일별 전후 diff를 보여줍니다. 200줄 이상 바꾼 수정이나 작업 흐름 전체 개편은 `diff 생략:` 줄에 생략을 밝히고 변경 사항을 링크합니다. diff마다 `+추가 -삭제 (net N)` 줄 수를 붙이고, 훅이 수정을 추적해 빠진 diff와 틀린 줄 수를 잡아냅니다. |
| 📚 **Guard MCP: 실제 명령 근거** | `get_stata_command_evidence`가 Stata로 렌더링한 공식 도움말과 명령 작성자의 도움말, Stata 18 매뉴얼 확장 항목, 출판 논문의 원본 코드 블록을 돌려줍니다. 옵션과 저장 결과를 기억이 아니라 원문에서 가져옵니다. |
| 🗂️ **AEA 재현 패키지에서 가져온 프로젝트 구성** | 프로젝트를 새로 시작하거나 전체를 재구성할 때, AEA 재현 패키지에서 뽑은 네 가지 구성(번호 붙은 단계, build/analysis, 표나 그림마다 파일 하나, 중첩 master) 중 두세 가지를 제안하고 하나를 추천한 뒤, 파일을 만들기 전에 사용자가 고르게 합니다. |
| 🧑‍🔬 **독립 동료 검토** | `stata-peer-audit`가 별도의 읽기 전용 문맥에서 동료처럼 코드와 결과를 읽고, 문제를 발견한 파일과 줄을 짚어 줍니다. |
| ♻️ **결과를 아는 복구** | 추정은 끝났는데 내보내기가 실패했다면 전부 다시 돌리지 않고 저장된 추정치를 불러와 실패한 부분만 다시 만듭니다. |

함께 제공하는 근거:

| 자료 | 내용 |
| --- | --- |
| 명령 색인 | 명령 115개의 이름, 계열, 단계, 역할 |
| 명령 도움말 | Stata로 렌더링한 공식 도움말과 명령 작성자의 도움말 118개 주제(기본 주제 5개 포함), 2개는 제공 불가 |
| 실시간 정확한 도움말 | 번들에 없는 주제나 명시적으로 요청한 설치본 도움말을 사용자의 Stata에서 가져옴 |
| 확장 문서 | Stata 18 공식 PDF 항목 69개와 저자 보충 자료 1개 |
| 논문 용례 | 선택한 명령의 맥락을 담은 원본 코드 블록 166개 |
| 원본 로그와 산출물 | 직접 첨부한 원본 실행 로그 또는 산출물 기록 12개 |

원본 논문 자료와 출처 표기는 그대로 보존합니다. 몇몇 구체적인 이식 오류에는 `editorial_adaptation`으로 따로 표시한 예시가 있으니, 적용하기 전에 바뀐 점과 가정을 읽으세요. 재사용 조건은 [제3자 고지](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md)를 따릅니다.

## 써 보기

프로젝트를 열고 스킬을 부르세요.

**분석 이어가기**

```text
$stata-replication-workflow
이 프로젝트의 regression.do와 연결된 데이터를 읽고 분석을 이어가 줘.
현재 표본, 추정량, 고정효과, 표준오차 설정은 유지해 줘.
실행해서 표본 크기와 회귀표를 확인해 줘.
```

**논문의 주요 표 재현하기**

```text
$stata-replication-workflow
이 논문 재현 패키지에서 주요 회귀표와 event-study 그림을 찾아 줘.
원자료, 표본, 추정, 출력을 따라가서 원래 사양을 재현해 줘.
논문에 보고된 값과 실제 실행 결과를 비교하고, 자료나 패키지 버전 때문에 막힌 부분을 알려 줘.
```

**오래된 코드에 대한 의견 받기**

```text
$stata-peer-audit
이 오래된 analysis.do와 연결된 코드, 로그, 표, 그림을 읽어 줘.
표본, 사양, 저장 결과, 출력을 더 따라가기 쉽게 만들 변경을 찾아 줘.
문제가 있는 파일과 줄을 짚고, 검토는 읽기 전용으로 해 줘.
```

<details>
<summary>더 많은 요청: 원자료에서 표까지, 실패한 내보내기</summary>

```text
$stata-replication-workflow
원자료 폴더와 프로젝트 README를 읽고 분석을 이어가 줘.
분석 패널을 만들기 전에 병합 키와 관측 단위를 확인해 줘.
README에 적힌 표본, 회귀 사양, 표준오차로 추정해 줘.
추정치는 .ster, 회귀표는 Excel, 그림은 PDF로 저장해 줘.
데이터에서 표와 그림까지 따라갈 수 있게 쓰고, 실제 결과를 확인해 줘.
```

```text
$stata-replication-workflow
회귀가 끝난 뒤 결과를 저장하다가 실행이 멈췄어.
코드, 로그, 저장된 .ster 파일을 읽어서 끝난 추정과 실패한 출력을 구분해 줘.
유효한 저장 추정치는 다시 쓰고 실패한 표와 그림만 고친 뒤, 실제로 저장된 것을 확인해 줘.
```

</details>

<details>
<summary>MCP 도구 직접 호출하기</summary>

필요한 명령을 넣어 `get_stata_command_evidence`를 호출하세요. 논문 용례가 필요하면 `"include_paper_catalog":true`를 추가합니다.

```json
{"request":"Read the relevant regression syntax","selected_commands":["regress"]}
```

긴 도움말의 절 선택, 설치 버전 조회, 첨부된 논문 코드와 로그는 [명령 근거 안내](plugins/stata-research-guard/skills/stata-replication-workflow/references/command-evidence.md)를 보세요.

</details>

<details>
<summary>실행 환경과 패키지 설치</summary>

이 플러그인을 설치하고 켜면, 지원하는 사용자 작성 명령과 필요한 의존성을 필요할 때 SSC나 공식 maintainer 출처에서 내려받아 주 Stata 환경의 일반 공유 ado 위치에 설치하는 데 동의하는 것입니다. 사용자가 정한 범위 제한이 우선합니다. 모든 명령을 미리 설치하거나 격리된 ado 환경을 만들지 않으며, 이 범위 안의 설치를 매번 다시 묻지 않습니다. Codex나 Claude Code 자체의 승인 설정은 그대로 작동합니다.

연구 표는 요청한 출력에 맞고 결과와 추론을 보존하는, 문서화된 표 작성 및 내보내기 명령을 고르고, 계수와 표준오차 행을 손으로 조립하기 전에 그 명령의 기능을 먼저 씁니다. 설치되지 않았다는 이유만으로 추정이나 추론을 바꾸지 않습니다.

`CODEX_MCP_NODE_PATH`로 Node 실행 파일을, `STATA_PATH`로 실시간 도움말용 Stata 실행 파일을 지정할 수 있습니다.

</details>

## 1분 설치

Node.js와 아래 실행 환경 중 하나가 필요합니다. 세 환경 모두 `plugins/stata-research-guard`의 같은 묶음을 사용합니다.

**Claude Code**

```powershell
claude plugin marketplace add Plokies-2/stata-research-guard
claude plugin install stata-research-guard@stata-research-guard-team
```

세션 안에서는 `/plugin marketplace add Plokies-2/stata-research-guard`와 `/plugin install stata-research-guard@stata-research-guard-team`로 같은 일을 할 수 있습니다.

**Codex** (PowerShell)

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

Antigravity 빌드에는 Stata 스킬 두 개, 명령 도움말용 MCP 서버, 도구 실행 후 유지 대상 `.do` 파일의 수정을 추적하는 훅이 들어 있습니다. 도구 실행 권한은 사용자의 Antigravity 설정을 따릅니다. [Antigravity 플러그인 설치 안내](https://antigravity.google/docs/marketplace?tab=cli#install-from-your-shell-agy-plugin)

**연결 확인:** 새 대화를 열고 `get_stata_command_evidence`로 `regress`의 공식 도움말을 가져오라고 요청하세요. 도움말이 오면 Guard MCP 서버가 연결된 것입니다. 설치가 성공했다는 것만으로는 연결을 확인할 수 없습니다.

<details>
<summary>Codex: 경로, 훅 신뢰, 문제 해결</summary>

Windows에서는 일반 PowerShell 터미널에서 설치하세요. Codex 기본 사용자 폴더(`%USERPROFILE%\.codex`)를 쓰고, `CODEX_HOME`을 따로 지정했다면 캐시 활성화와 경로 길이 오류를 피하도록 동기화 폴더 밖의 짧은 로컬 경로를 고르세요. 이 명령은 [Codex CLI 공식 문서](https://learn.chatgpt.com/docs/developer-commands#codex-plugin-marketplace)를 따릅니다.

검토와 diff 알림을 켜려면 **Settings → Hooks** 또는 CLI의 `/hooks`에서 플러그인의 `PreToolUse`, `PostToolUse`, `Stop` 훅을 검토하고 신뢰하세요. 플러그인을 갱신할 때마다 다시 신뢰하세요. 훅 파일이 바뀌어도 Codex는 경고하지 않고, 다시 신뢰할 때까지 훅을 건너뜁니다. 편집 뒤 훅 안내가 오지 않으면 에이전트가 그 사실을 알리고 검사를 직접 돌립니다. `PreToolUse` 항목은 Claude Code에서 쓰며, Codex에서는 아무것도 반환하지 않습니다. [Codex 훅 신뢰](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks)

플러그인을 업데이트한 뒤에는 Codex를 새로 고치고 새 작업에서 도구를 호출하세요. 그래도 연결되지 않으면 앱 시작 로그를 확인하고 재시작한 뒤 다시 시도하세요.

</details>

<details>
<summary>Claude Code: MCP 실행과 훅</summary>

Claude Code 매니페스트(`.claude-plugin/plugin.json`)는 `node`로 MCP 서버를 직접 실행합니다. 실시간 도움말에 특정 Stata 실행 파일을 쓰려면 `STATA_PATH`를 지정하세요. 훅은 `Edit`, `Write`, `MultiEdit`로 바꾼 유지 대상 `.do`와, `Bash`나 `PowerShell` 명령으로 다시 쓴 `.do`(명령 전후 수정 시각 비교)를 감지합니다. 훅 상태는 플러그인 데이터 폴더에 저장됩니다. [Claude Code 플러그인](https://code.claude.com/docs/en/plugins)

</details>

**Stata:** 분석 실행과 실시간 도움말은 사용자의 Stata를 씁니다(Stata 18로 개발). 특정 Stata 연동은 필요하지 않습니다. 에이전트는 기존 실행기, Stata batch mode, 공식 Python 연동처럼 쓸 수 있는 경로를 고릅니다. 실행 경로가 전혀 없어도 코드를 쓰고 검토할 수 있으며, 무엇을 실행하지 못했는지 밝힙니다. 설치와 MCP 실행기는 Windows에서 확인했고, macOS는 아직 확인하지 않았습니다.

## 문서

| 목적 | 읽을 문서 |
| --- | --- |
| 분석 시작 또는 수정 | [연구 작업 흐름](plugins/stata-research-guard/skills/stata-replication-workflow/SKILL.md) |
| 코드 구조와 작성 원칙 | [일반 규칙](plugins/stata-research-guard/skills/stata-replication-workflow/references/general-rules.md) |
| 짧은 작성 비교 | [코드 예시](plugins/stata-research-guard/skills/stata-replication-workflow/references/code-examples.md) |
| 새 프로젝트 구성 | [프로젝트 작업 흐름 패턴](plugins/stata-research-guard/skills/stata-replication-workflow/references/project-workflows.md) |
| 논문의 전체 분석 따라가기 | [논문 작업 흐름 읽기](plugins/stata-research-guard/skills/stata-replication-workflow/references/paper-workflow-reading.md) |
| Stata 실행과 결과 확인 | [실행과 결과](plugins/stata-research-guard/skills/stata-replication-workflow/references/execution-and-results.md) |
| MCP 옵션과 원자료 재사용 | [명령 근거](plugins/stata-research-guard/skills/stata-replication-workflow/references/command-evidence.md) |
| 동료 검토 요청 | [동료 검토](plugins/stata-research-guard/skills/stata-peer-audit/SKILL.md) |
| 출처와 사용 조건 | [제3자 고지](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md) |
| 변경 사항 | [변경 기록](plugins/stata-research-guard/CHANGELOG.md) |

## 기여하기

도움을 환영합니다. 특히 **macOS**: Mac Stata 경로, MCP 시작 스크립트, 설치 절차를 문서화하고 실제 Mac에서 시험하는 일입니다. 재현 가능한 버그 제보, 문서 수정, 연구 예시도 환영합니다. [issue](https://github.com/Plokies-2/stata-research-guard/issues)나 [pull request](https://github.com/Plokies-2/stata-research-guard/pulls)를 열어 주세요.

<details>
<summary>개발 점검</summary>

저장소 루트에서:

```powershell
cd plugins/stata-research-guard
node --test tests/*.test.cjs
node scripts/verify_plugin_bundle.cjs
```

`0.7.0+codex.2026120302` 빌드는 Node.js 테스트 185개와 플러그인 번들 파일 369개의 검증을 통과했습니다.

도구 호출, 원문 전달, 번들 무결성을 점검합니다. Stata를 쓸 수 있는 환경에서는 검증용 예제를 격리된 폴더에서 실행해 전후 결과도 비교합니다. 연구 타당성은 실제 코드, 로그, 표, 그림을 읽고 판단합니다.

</details>

## 라이선스

플러그인 원본 소프트웨어는 [MIT](LICENSE)입니다. 함께 담긴 논문 발췌, Stata 문서, maintainer 도움말 등 제3자 자료는 비상업 제한을 포함한 각자의 조건을 따릅니다. [제3자 고지](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md)를 보세요.
