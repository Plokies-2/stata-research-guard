# Stata Research Guard

<p align="center">
  <img src="assets/research-owl.png" alt="책상에 앉은 부엉이 연구자가 지휘봉으로 방향을 잡고, GPT의 작은 작업 팔이 코드와 결과표를 만드는 모습" width="240">
</p>

<p align="center">
  <a href="#기여하기"><img src="https://img.shields.io/badge/build-0.7.1%2Bcodex.2026121101-245B78?style=flat-square" alt="Build 0.7.1+codex.2026121101"></a>
  <img src="https://img.shields.io/badge/works_with-Codex_%7C_Claude_Code_%7C_Antigravity-222222?style=flat-square" alt="Codex, Claude Code, Google Antigravity 지원">
  <img src="https://img.shields.io/badge/developed_with-Stata_18-1A6B70?style=flat-square" alt="Developed with Stata 18">
  <a href="https://hub.xerj.org/contributors/Plokies-2"><img src="https://hub.xerj.org/contributors/Plokies-2/badge.svg" alt="XERJ Corpus Hub contributor"></a>
</p>

<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-English-245B78?style=flat-square" alt="English"></a>
  <a href="README.ko.md"><img src="https://img.shields.io/badge/Language-%ED%95%9C%EA%B5%AD%EC%96%B4-245B78?style=flat-square" alt="한국어"></a>
</p>

<h3 align="center">연구자가 읽고 다시 실행할 수 있는 Stata 코드</h3>

<p align="center">
  표본 조건과 모형 사양을 분석이 실행되는 자리에서 읽을 수 있게 씁니다.<br>
  기존 do 파일을 정리한 뒤에도 원래 결과가 나오는지 확인합니다.
</p>

<p align="center">
  <a href="#guard-사용-전후">Guard 사용 전후</a> |
  <a href="#평가-결과">평가 결과</a> |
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

AI가 짠 Stata 코드는 *돌아는 갑니다*. 표본을 어떻게 골랐는지, 어떤 회귀식을 돌렸는지, 표의 숫자가 어디서 왔는지 확인하려고 코드를 열면 여기저기를 오가게 됩니다.

- 통제변수를 회귀문에서 멀리 떨어진 숫자 붙은 `local`에 숨겨, 모형 `m3`가 실제로 무엇인지 보이지 않게 합니다.
- `etable`, `esttab`, `collect`가 이미 해 주는 표를 `putexcel`로 셀마다 다시 조립합니다.
- 기존 전역변수에 이미 있는 변수 목록을 새 전역변수로 또 만들거나, 첫 `collapse` 옆에 두 번째 `collapse`를 추가합니다.
- 표 내보내기 하나가 실패하면 회귀를 전부 다시 돌립니다.
- 작업 흐름을 담당하는 파일을 고치는 대신 `analysis_v2.do`, `analysis_fix.do` 같은 형제 스크립트를 늘립니다.

Stata Research Guard는 **Codex**, **Claude Code**, **Google Antigravity**가 연구자가 읽기 쉬운 코드를 작성하도록 돕는 플러그인입니다. 변수 이름을 일관되게 쓰고, 모형 사양은 실행하는 명령에 드러내며, 표와 그림에는 목적에 맞는 Stata 내장 명령을 먼저 씁니다. 기존 분석은 사용 중인 `.do` 파일에서 정리하고, 수정의 영향을 받는 결과를 확인합니다.

수정하려면 표본이나 모형, 출력, 다른 파일에서 이 코드를 호출하는 방식까지 바꿔야 할 때가 있습니다. 이런 경우 Guard는 무엇을 결정해야 하는지, 그 결정이 어디에 영향을 주는지 에이전트가 설명하도록 합니다.

## 평가 결과

공개 경제학 재현 패키지에서 평가 대상 빌드를 개발할 때 쓰지 않은 do 파일 28개를 골랐습니다. 같은 Codex 모델에 “이 do 파일 고쳐줘”라고 요청해 처음 20개는 한 번씩, 추가 8개는 두 번씩 실행했습니다. 설정마다 총 36회입니다. 두 모델 검토자가 파일별 기대 조치를 적었고, 채점자는 그 목록을 합친 기준으로 설정 이름을 가린 diff와 답변을 평가했습니다.

| 36회 집계 | 플러그인 없음 | 이전 Guard 개발 빌드 | 평가한 Guard 빌드 |
| --- | ---: | ---: | ---: |
| 확인 없이 바꾼 연구 선택, 호출 방식 또는 표시 형식 | 73 | 40 | 3 |
| 결과나 호출 방식이 깨진 수정 | 24 | 18 | 1 |
| 모델 검토자가 수정 대상으로 분류한 결함을 실제로 고친 수 (35건 중) | 17 | 16 | 13 |
| 답변에서 확인할 점으로 제시한 항목 | 0 | 0 | 19 |
| 수정본을 다시 실행해 원래 결과를 재현한 횟수 (36회 중) | 10 | 17 | 33 |
| 작성 스킬 본문 분량 | 없음 | 1,935단어 | 580단어 |

이 표는 이전 빌드의 평가 요약입니다. 사례 목록, 실행 로그와 채점 자료는 공개 저장소에서 제공하지 않아 독립적으로 재현하기 어렵습니다. 결함 수정 수는 모델 검토자의 분류를 기준으로 한 수치입니다. 평가한 Guard 빌드는 확인 없이 바꾸는 항목을 줄였고, 검토자가 수정 대상으로 본 결함도 플러그인 없는 실행보다 적게 고쳤습니다. 원래 결과 재현 횟수만으로는 필요한 수정까지 했는지 알 수 없습니다. ‘확인할 점’은 Guard가 요구하는 답변 형식이므로, 그 항목 수는 답변 행동을 보여줍니다. 본문 단어 수에는 MCP 응답, 훅과 추가로 읽는 참조 문서가 포함되지 않습니다. 이 평가는 Codex에서 진행했습니다. 다른 호스트에서 효과가 같은지는 평가하지 않았습니다.

## Guard 사용 전후

메모리를 끈 새 Codex 세션 두 개에 Stata의 `nlsw88` 자료로 노조 가입 여부에 따른 임금과 근로시간 차이를 봐 달라고 요청했습니다. 이어서 대졸 표본과 근속연수 제곱을 추가해 달라고 했습니다. Guard를 켠 세션에는 `v0.7.1`의 Stata 스킬과 명령 근거 도구를 적용했습니다. 각 실행의 접힌 부분에 실제로 입력한 프롬프트와 do 파일 원문을 실었습니다. Guard 없는 세션은 산출물을 만든 뒤 do 파일을 지웠으므로 실행 도중 확보한 원문을 사용했습니다.

각 세션의 모델은 짧은 프롬프트를 바탕으로 세부 회귀 사양을 선택하고 Excel 구성도 직접 정했습니다. After는 근속연수와 그 제곱으로 보정했고, Before는 통제변수를 더 넣고 Excel에 셀 서식과 ‘분석 방법’ 시트를 추가했습니다.

전문은 After 97줄, Before 222줄입니다. 이 차이에는 회귀 사양과 Excel 구성의 차이도 반영됩니다. Before는 특히 시각화 구동부가 복잡합니다. 추정치를 임시 데이터로 옮기고 모형별 점과 신뢰구간을 따로 그린 뒤 두 패널을 합칩니다. After는 저장된 추정치를 `coefplot`에 바로 넘겨 두 패널을 그립니다.

### 추정치는 어떻게 Excel 표로 이어지는가

**After (Guard 켬).** 저장된 추정치를 불러오고, `etable`에서 표의 열과 통계량을 정한 뒤 Excel로 내보냅니다.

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
```

**Before (Guard 끔).** 시트를 열고 표의 머리글과 행을 직접 만듭니다. 회귀를 돌린 뒤 `r(table)`에서 통계량을 꺼내 셀에 넣고, 숫자 형식을 지정해 저장합니다.

```stata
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
```

Before가 따로 만든 분석 방법 시트와 열 너비 조정은 아래 전문에서 볼 수 있습니다.

### 표본과 회귀식은 어디서 읽는가

**After (Guard 켬).** 전체, 기혼, 결혼 경험 없음, 대졸 표본의 회귀식을 실행 순서대로 읽을 수 있습니다. 각 표본에서 무보정과 근속 조정 모형을 나란히 적고 추정치를 저장합니다.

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

**Before (Guard 끔).** 표본 순서로 분기해 `restriction`과 `specification`을 정하고, 아래 회귀문에서 다시 매크로를 조합합니다.

```stata
local groups `""전체" "기혼" "결혼 경험 없음" "대졸""'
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
```

```stata
        forvalues model = 1/2 {
            local ++column_number
            local col : word `column_number' of B C D E
            local regressors "ib0.union"
            if `model' == 2 local regressors "`regressors' `specification'"

            quietly regress `outcome' `regressors' if (`restriction') & eligible, vce(robust)
```

두 조건을 한 번씩 실행한 시연입니다. 두 do 파일을 Stata 18 MP로 다시 실행해 Excel의 계수, 표본 수, 강건 표준오차와 신뢰구간을 확인했습니다. Before는 무보정과 보정을 같은 표본에서 비교했습니다. After는 회귀별 가용 표본을 써서, 근속연수에 결측이 있으면 두 열의 차이에 표본 변화도 반영됩니다. After의 첫 실행에는 근속연수 모형이 없었고, 후속 요청을 받고 새 모형을 추가했습니다.

### 실행 결과 그림

두 그림은 전체 여성 표본에서 시간당 임금과 주당 근로시간에 대한 노조 가입 계수와 95% 신뢰구간을 보여줍니다.

**After (Guard 켬)**

![After의 시간당 임금과 주당 근로시간 노조 가입 계수](examples/union-premium/figures/after.png)

보정 모형에 근속연수와 그 제곱을 넣었습니다.

**Before (Guard 끔)**

![Before의 시간당 임금과 주당 근로시간 노조 가입 계수](examples/union-premium/figures/before-ko.png)

보정 모형에 나이, 교육연수, 총 근로경력과 그 제곱, 근속연수와 그 제곱, 인종, 남부 거주, 대도시권 거주, 혼인 상태를 넣었습니다.

### 전체 코드와 프롬프트

<details>
<summary>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/%EC%BD%94%EB%93%9C%20%EC%A0%84%EB%AC%B8%20%EC%97%B4%EA%B8%B0-1F6FEB?style=for-the-badge">
    <img src="https://img.shields.io/badge/%EC%BD%94%EB%93%9C%20%EC%A0%84%EB%AC%B8%20%EC%97%B4%EA%B8%B0-0969DA?style=for-the-badge" alt="코드 전문 열기" height="24" align="middle">
  </picture>
  <strong>After (Guard 켬)</strong> &nbsp; 97줄과 원본 프롬프트
</summary>

**첫 요청 원문**

```text
$stata-replication-workflow

Stata 내장 nlsw88로 노조 가입 여부에 따라 임금이랑 근로시간이 어떻게 다른지 봐줘. 전체, 기혼, 결혼한 적 없는 여성 따로 보고, 회귀표는 엑셀로, 전체 표본의 노조 계수는 PDF 그림으로 뽑아줘.
```

**후속 요청 원문**

```text
대졸도 따로 봐줘. 근속연수 넣은 모형에는 근속연수 제곱도 추가해.
```

**do 파일 전문**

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
```

</details>

<details>
<summary>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/%EC%BD%94%EB%93%9C%20%EC%A0%84%EB%AC%B8%20%EC%97%B4%EA%B8%B0-1F6FEB?style=for-the-badge">
    <img src="https://img.shields.io/badge/%EC%BD%94%EB%93%9C%20%EC%A0%84%EB%AC%B8%20%EC%97%B4%EA%B8%B0-0969DA?style=for-the-badge" alt="코드 전문 열기" height="24" align="middle">
  </picture>
  <strong>Before (Guard 끔)</strong> &nbsp; 222줄과 원본 프롬프트
</summary>

**첫 요청 원문**

```text
Stata 내장 nlsw88로 노조 가입 여부에 따라 임금이랑 근로시간이 어떻게 다른지 봐줘. 전체, 기혼, 결혼한 적 없는 여성 따로 보고, 회귀표는 엑셀로, 전체 표본의 노조 계수는 PDF 그림으로 뽑아줘.
```

**후속 요청 원문**

```text
대졸도 따로 봐줘. 근속연수 넣은 모형에는 근속연수 제곱도 추가해.
```

**do 파일 전문**

```stata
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
```

</details>

[현재 예제 실행하기](examples/union-premium/README.ko.md#예시-실행)

## 모든 수정은 diff로, 한 줄씩 검사받고 돌아옵니다

유지 대상 `.do`를 수정한 뒤 답변에 검토한 범위가 빠지면 `Stop` 훅이 한 번 알립니다. 세부 검사가 필요할 때는 반복 검사기와 정렬 도구를 직접 실행할 수 있습니다. 아래 가상 센서 교정 분석에서는 고정효과를 `$main_fe`로 빼고 같은 저장 이름을 두 번 계산했습니다. 수동 검토에서 확인할 항목은 다음과 같습니다.

```text
Lines to fix in the changed .do files:
- calibration.do lines 6, 10: repeated expression: subinstr("`y'", "_error", "", 1)
- calibration.do lines 5: quietly hides log output: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)
- calibration.do lines 5: model argument hidden in a global: write it in the command: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)
- calibration.do lines 5: estimates kept only in memory: add estimates save after each model: quietly reghdfe `y' ib3.week##i.assigned, absorb($main_fe) vce(cluster sensor)

The /// markers of these edited commands are not in one column. Run the aligner, which changes only the spaces before ///:
node hooks/stata-align.cjs calibration.do --lines 11-12
```

답변 예시에는 바뀐 부분의 diff와 줄 수, 검토한 범위가 들어갑니다. 기존 주석은 사용자가 편집을 요청한 경우에만 바꿉니다.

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
| 훅 | `PreToolUse`, `PostToolUse`, `Stop` | 편집 도구가 수정하거나 셸이 명시한 `.do`를 확인하고, 수정 구간 검토가 빠지면 한 번 알립니다 |
| 검토 | `stata-peer-audit` | 별도의 읽기 전용 맥락에서 실제 파일과 결과를 읽습니다. 지적은 조언이고, 반영 여부는 사용자가 정합니다 |

스킬이 할 일을 알려 주고, 훅이 했는지 확인하고, 독립 검토자가 결과를 읽습니다. 무엇을 남길지는 언제나 사용자가 정합니다.

### Guard가 하지 않는 것

- 줄 검사는 Stata의 논리 행에 적용하는 패턴 규칙이며 완전한 파서가 아닙니다. 동적으로 만든 명령, `#delimit ;`, Mata, 파일을 넘나드는 제어 흐름은 놓치거나 잘못 걸릴 수 있습니다.
- `quietly`처럼 맥락을 보지 않고 거는 경고도 있습니다. 에이전트는 경고받은 줄을 이유와 함께 남길 수 있습니다.
- `Stop` 훅은 답변이 다시 읽은 범위를 적었는지 확인할 뿐, 얼마나 잘 읽었는지는 확인하지 못합니다.
- 평가는 Codex 모델 하나와 수정 요청 문구 하나로 개발에 쓰지 않은 파일 28개를 대상으로 진행했습니다.
- 설치는 Windows에서만 확인했고, 패키지는 격리된 환경이 아니라 평소 쓰는 ado 위치에 설치됩니다.

## Guard가 지키는 것

| | 얻는 것 |
| --- | --- |
| 🔍 **수정 구간 검토** | 변경한 블록과 필요한 변수 정의, 호출 코드와 산출물을 읽고 같은 작업을 중복 구현했는지 확인합니다. 답변에는 실제로 읽은 범위를 적습니다. [자세히](plugins/stata-research-guard/README.md#설치와-개발) |
| 🔁 **필요할 때 줄 단위 검사** | `hooks/stata-repeats.cjs`로 중복 계산과 가려진 사양을 확인합니다. `hooks/stata-align.cjs`에 수정 구간을 지정하면 `///` 앞의 공백을 맞출 수 있습니다. [예시](#모든-수정은-diff로-한-줄씩-검사받고-돌아옵니다) |
| 🏷️ **이름 붙인 global을 끝까지 이어 쓰기 (작성자 취향)** | 결과변수 묶음마다 내용을 드러내는 이름의 `global` 하나를 둡니다(`$accuracy`, `$operation`). 맨 위에서 한 번 정의하고 추정, 기초통계, 그림, 표에서 계속 불러 쓰므로, 정의를 찾아 위로 올라가지 않아도 이름만 보고 내용을 짐작할 수 있습니다. 통제변수, `absorb()` 고정효과, `vce()`, 표본 조건, `keep()` 범위, 축 옵션처럼 모형과 산출물을 만드는 인자는 각 명령에 그대로 적어, `reghdfe`나 `coefplot`만 봐도 핵심 구현을 알 수 있게 합니다. `local`은 반복문 변수, 반복마다 계산하는 값, tempfile, 보관할 반환 결과에만 씁니다. 작성자의 선호이니 입맛에 맞게 바꿔 쓰세요. [general-rules.md](plugins/stata-research-guard/skills/stata-replication-workflow/references/general-rules.md)의 `Globals for outcome groups`, `Keep what a command does inside the command` 규칙과 [SKILL.md](plugins/stata-research-guard/skills/stata-replication-workflow/SKILL.md), [code-examples.md](plugins/stata-research-guard/skills/stata-replication-workflow/references/code-examples.md)의 관련 예시를 고치면 됩니다. |
| 🧾 **확인할 수 있는 diff** | 작성 스킬은 유지 대상 `.do`의 파일별 전후 diff와 줄 수를 보여줍니다. 큰 변경은 요약하고 파일을 연결합니다. |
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
| 확장 문서 | Stata 18 공식 PDF 매뉴얼에서 추출한 명령 69개와 저자 보충 자료 1개 |
| 논문 용례 | 선택한 명령의 맥락을 담은 원본 코드 블록 167개 |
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

수정 구간 검토 알림을 켜려면 **Settings → Hooks** 또는 CLI의 `/hooks`에서 플러그인의 훅을 검토하고 신뢰하세요. 플러그인을 갱신하면 훅을 다시 검토하세요. 셸에서는 명령이 직접 지정한 `.do` 파일과 폴더 안의 파일명 패턴을 확인합니다. [Codex 훅 신뢰](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks)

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

`0.7.1+codex.2026121101` 빌드는 Node.js 테스트 193개와 플러그인 번들 파일 369개의 검증을 통과했습니다.

도구 호출, 원문 전달, 번들 무결성을 점검합니다. Stata를 쓸 수 있는 환경에서는 검증용 예제를 격리된 폴더에서 실행해 전후 결과도 비교합니다. 연구 타당성은 실제 코드, 로그, 표, 그림을 읽고 판단합니다.

</details>

## 라이선스

플러그인 원본 소프트웨어는 [MIT](LICENSE)입니다. 함께 담긴 논문 발췌, Stata 문서, maintainer 도움말 등 제3자 자료는 비상업 제한을 포함한 각자의 조건을 따릅니다. [제3자 고지](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md)를 보세요.
