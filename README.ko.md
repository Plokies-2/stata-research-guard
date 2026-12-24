# Stata Research Guard

<p align="center">
  <img src="assets/research-owl.png" alt="책상에 앉은 부엉이 연구자가 지휘봉으로 방향을 잡고, GPT의 작은 작업 팔이 코드와 결과표를 만드는 모습" width="240">
</p>

<p align="center">
  <a href="#기여하기"><img src="https://img.shields.io/badge/build-0.7.2%2Bcodex.2026122501-245B78?style=flat-square" alt="Build 0.7.2+codex.2026122501"></a>
  <img src="https://img.shields.io/badge/works_with-Codex_%7C_Claude_Code_%7C_Antigravity-222222?style=flat-square" alt="Codex, Claude Code, Google Antigravity 지원">
  <img src="https://img.shields.io/badge/developed_with-Stata_18-1A6B70?style=flat-square" alt="Developed with Stata 18">
  <a href="https://hub.xerj.org/contributors/Plokies-2"><img src="https://hub.xerj.org/contributors/Plokies-2/badge.svg" alt="XERJ Corpus Hub contributor"></a>
</p>

<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-English-245B78?style=flat-square" alt="English"></a>
  <a href="README.ko.md"><img src="https://img.shields.io/badge/Language-%ED%95%9C%EA%B5%AD%EC%96%B4-245B78?style=flat-square" alt="한국어"></a>
</p>

<h3 align="center">6개월 뒤에 다시 열어도 한눈에 읽히는 Stata 코드</h3>

<p align="center">
  AI가 Stata 도움말을 직접 찾아 읽고, 연구자가 흔히 쓰는 효율적인 형식으로 코드를 작성합니다.<br>
  기존 do 파일을 정리할 때는 원래 결과가 유지되는지 대조하고 확인한 범위를 알려 줍니다.
</p>

<p align="center">
  <a href="#guard-사용-전후">Guard 사용 전후</a> |
  <a href="#평가-결과">평가 결과</a> |
  <a href="#ai가-코드를-고친-뒤-guard가-확인하는-것">diff와 검사</a> |
  <a href="#guard가-판단하는-방식">판단 방식</a> |
  <a href="#guard가-지키는-것">지키는 것</a> |
  <a href="#써-보기">사용 예시</a> |
  <a href="#1분-설치">설치</a> |
  <a href="#문서">문서</a> |
  <a href="https://github.com/Plokies-2/stata-research-guard/issues">문의</a>
</p>

---

## 왜 필요한가

AI가 짠 Stata 코드는 *돌아는 갑니다*. 6개월 뒤, 동료가 묻습니다. “표의 2열과 3열에서 뭐가 달라졌죠?”

do 파일을 열어 보니 회귀식의 통제변수는 `controls`라는 `local`에 들어 있습니다. 그 안에 뭐가 들어갔는지 알려면 반복문 세 겹을 거슬러 올라가야 합니다.

**Guard 미사용** &nbsp; | &nbsp; *AI가 작성한 실제 코드에서 발췌하고 이름을 가렸습니다.*

```stata
foreach section of local sections {
    local regressor x1
    if "`section'" == "final" local regressor x2

    foreach round of local rounds_`section' {
        local position 0
        foreach outcome of local outcomes_`section' {
            local ++position
            local ++model
            local depvar `outcome'_s`round'
            local controls `baseline_controls'
            if inlist("`section'", "main", "extra") {
                local own_baseline `outcome'_s1
                local controls : list own_baseline | baseline_controls
            }
            if "`section'" == "final" local controls z1 z2

            areg `depvar' `regressor' `controls' if inlist(`regressor', 0, 1), ///
                absorb(stratum) vce(cluster cluster_id)
```

<sub>변수명 끝의 `_s1`은 기준 시점, `_s5`는 5차 조사를 뜻합니다. 위 코드에서 `final`의 `round`는 5입니다.</sub>

통제변수가 `z1 z2`로 바뀌는 건 언제일까요? 어느 식에 결과변수의 기준 시점 값이 들어갈까요?

**Guard 사용** &nbsp; | &nbsp; *같은 자료와 같은 요청으로 작성했습니다. 48개 회귀 모두 표본이 같았고 계수는 반올림 오차 범위에서 일치했습니다.*

Guard를 쓴 답안은 설명변수와 표본 조건이 달라지는 마지막 분석을 별도 반복문으로 꺼냈습니다.

```stata
foreach outcome of global final_outcomes {
    local depvar `outcome'_s5
    areg `depvar' ib0.x2 z1 z2 ///
        if inlist(x2, 0, 1), absorb(stratum) vce(cluster cluster_id)
    summarize `depvar' if e(sample) & x2 == 0, meanonly
    * ...
}
```

이제 회귀식만 봐도 `x2`가 0 또는 1인 관측치에서 `z1 z2`를 통제한다는 게 보입니다. 6개월 뒤 이 식을 다시 볼 때도 앞선 세 겹의 반복문을 풀어 볼 필요가 없습니다.

<details>
<summary>그럼 기준 시점 값은 어느 식에 들어갈까요?</summary>

`x1`을 쓰는 회귀에서는 결과변수의 기준 시점 값을 공통 통제변수에 더합니다. 예외 목록에 있는 결과변수는 그 값을 따로 추가하지 않습니다.

```stata
local x1_controls c1_s1 c2_s1 c3_s1 c4_s1
foreach round in 3 5 7 8 {
    * ...
    foreach outcome of local outcomes {
        local depvar `outcome'_s`round'
        local own_baseline `outcome'_s1
        * ...
        local is_exception : list outcome in global(exceptions)
        if `is_exception' {
            * ...
            local own_baseline
        }
        local controls : list own_baseline | x1_controls

        areg `depvar' ib0.x1 `controls', absorb(stratum) vce(cluster cluster_id)
        * ...
    }
}
```

</details>

**Stata Research Guard**는 연구자가 읽고 고치기 쉬운 Stata 코드를 작성하도록 AI를 돕습니다. **Codex**, **Claude Code**, **Google Antigravity**에서 쓸 수 있습니다.

- **비교할 회귀식을 나란히 놓습니다.** 결과변수는 반복문으로 돌리되, 표본 조건과 통제변수, 고정효과가 어디서 달라지는지 회귀식에서 바로 읽을 수 있게 합니다.
- **AI가 설치된 Stata의 도움말 원문을 직접 열어 봅니다.** 예를 들어 `collect style cell`의 `nformat()`을 쓸 때는 해당 옵션의 문법과 기본값, 주의사항을 본문에서 확인하도록 안내합니다. 긴 도움말은 옵션 검색과 목차의 읽기 힌트를 따라 필요한 구절을 찾습니다. 패키지 도움말과 로컬 매뉴얼, 논문 재현 코드도 함께 볼 수 있습니다.
- **쓰던 do 파일에서 이어서 고칩니다.** 표 모양만 바꿀 때는 기존 추정 결과를 그대로 쓸 수 있는지 먼저 봅니다. 코드를 정리하다가 표본이나 모형을 바꿀 여지가 보이면 그 선택을 따로 알려 줍니다.

## Guard 사용 전후

### 그림 순서를 바꾸면 제목도 함께

AI가 짠 do 파일에서 결과변수 두 개의 순서를 바꿨습니다. Stata는 끝까지 실행됐고 표에 담긴 평균 48개와 차이 18개도 그대로였습니다. **그런데 그림 두 칸에 서로의 제목이 붙었습니다.**

**Guard 없이** — 다섯 번째 자리에 어떤 변수가 오든 다섯 번째 제목을 붙입니다.

```stata
local titles `""Outcome 1" "Outcome 2" "Outcome 3" "Outcome 4" "Outcome 5" "Outcome 6""'
local panels
local panel = 0
foreach outcome of local outcomes {
    local ++panel
    local title : word `panel' of `titles'
```

**Guard 사용** — 변수에 라벨을 붙이고 그 변수에서 제목을 읽습니다. 변수를 옮기면 제목도 함께 움직입니다.

```stata
label variable y5  "Outcome 5"
label variable y6    "Outcome 6"

global outcomes y1 y2 y3 ///
    y4 y5 y6
* ...
foreach outcome of global outcomes {
* ...
    local measure : variable label `outcome'
```

원래는 두 그림 모두 제목이 맞았습니다. 같은 한 줄을 고친 뒤에도 Guard를 쓴 그림에서는 제목이 변수를 따라갔습니다.

### 고정효과가 들어가는 줄을 한눈에

**Guard 없이** — 반복문에서 조건에 따라 달라지는 매크로를 풀어야 회귀식 두 개가 보입니다.

```stata
local rhs ``specification''
foreach fe in 0 1 {
    local fixed_effects
    if `fe' == 1 local fixed_effects i.strata
    quietly regress `dependent' `rhs' `fixed_effects', vce(cluster strata)
```

**Guard 사용** — 여기서 가장 먼저 확인할 건 층별 고정효과를 넣었는지입니다. 그 차이가 한눈에 보이도록 반복문 안에 두 식을 나란히 놓습니다.

```stata
regress `y' `rhs', vce(cluster strata)
* ...
regress `y' `rhs' i.strata, vce(cluster strata)
```

두 번째 식에만 `i.strata`가 들어갑니다. 군집 기준은 두 식 모두 `strata`입니다. 나중에 다시 봐도 무엇을 바꾸고 무엇을 유지했는지 두 줄에서 읽힙니다.

### 열을 옮겨도 소수 자릿수는 그대로

**Guard 없이** — 내보낸 엑셀을 Mata로 다시 열어 5열과 6열, 8열과 9열에 서식을 지정합니다.

```stata
mata: `workbook' = xl()
mata: `workbook'.load_book("results/coefficients.xlsx")
mata: `workbook'.set_sheet("Coefficients")
* ...
mata: `workbook'.set_number_format((2, `last_row'), (5, 6), "0.0000")
mata: `workbook'.set_number_format((2, `last_row'), (8, 9), "0.0000")
```

**Guard 사용** — `collect`로 모은 계수와 표준오차에는 소수 네 자리, 표본 수에는 정수 형식을 지정합니다.

```stata
collect style cell result[b se contrast_p], nformat(%9.4f)
collect style cell result[sample_n], nformat(%9.0f)
```

이제 표 순서를 바꿔도 열 번호를 다시 셀 필요가 없습니다.

<sub>다섯 과제에서 고른 세 사례입니다. GPT-6.2 Sol high의 독립 세션에 같은 자료와 두 차례의 요청을 주고 Guard 미사용과 단일 고정본을 비교했습니다. 코드는 익명화해 일부만 실었습니다. 회귀식 전후의 결과 수집과 저장 명령은 생략했습니다.</sub>

## 평가 결과

<details>
<summary>이전 빌드로 do 파일 28개를 수정한 결과 보기</summary>

공개 경제학 재현 패키지에서 평가 대상 빌드를 개발할 때 쓰지 않은 do 파일 28개를 골랐습니다. 같은 Codex 모델에 “이 do 파일 고쳐줘”라고 요청해 처음 20개는 한 번씩, 추가 8개는 두 번씩 실행했습니다. 설정마다 총 36회입니다. 두 모델 검토자가 파일별 기대 조치를 적었고, 채점자는 그 목록을 합친 기준으로 설정 이름을 가린 diff와 답변을 평가했습니다.

| 조건별 36회 집계 | 플러그인 없음 | Guard 0.7.0 | 당시 평가한 후속 개발판 |
| --- | ---: | ---: | ---: |
| 확인 없이 바꾼 연구 선택, 호출 방식 또는 표시 형식 | 73 | 40 | 3 |
| 결과나 호출 방식이 깨진 수정 | 24 | 18 | 1 |
| 모델 검토자가 수정 대상으로 분류한 결함을 실제로 고친 수 (35건 중) | 17 | 16 | 13 |
| 검토자가 제안을 권한 110건 중 AI가 답변에서 실제로 제안한 수 | 0 | 0 | 19 |
| 수정본을 다시 실행해 원래 결과를 재현한 횟수 (36회 중) | 10 | 17 | 33 |
| 작성 지침 `stata-replication-workflow/SKILL.md` 본문 단어 수 | 없음 | 1,935 | 580 |

</details>

## AI가 코드를 고친 뒤 Guard가 확인하는 것

**편집 직후**에는 훅을 켜 둔 경우 표본 조건이나 모형 옵션에서 감지한 변화를 알려 줍니다. `///` 위치가 어긋난 줄과 정렬 명령도 안내할 수 있습니다. AI가 정렬 상태를 확인하고 필요한 구간에 도구를 실행해 공백을 맞춥니다.

**작업을 마칠 때**는 `Stop` 훅이 수정 전후를 대조할 수 있는 기존 do 파일에서 결과에 영향을 줄 만한 변화를 요약합니다. 예를 들어 표본에 조건 하나가 추가되면 다음처럼 표시됩니다.

```text
Stata source changes to check
- model.do (before 1, after 1) sample if eligible → if eligible & enrolled
```

추가된 조건으로 실제로 어떤 관측치가 빠졌는지는 AI가 확인합니다. 훅 자체가 답변 문구를 평가하거나 Stata를 다시 실행하거나 AI에게 재검토를 강제하지는 않습니다.

훅은 지원하는 편집 도구를 통해 파악한 변경만 다룹니다. `tmp/`, `build/`, `fixtures/` 같은 임시 작업 폴더는 건너뜁니다. 새 파일에는 대조할 이전 모형이 없습니다.

**AI가 검토하는 부분**도 있습니다. 아래는 사용자가 회귀 출력을 로그에 표시하고 추정 결과를 파일로 저장하며 파일명도 바꿔 달라고 한 예시입니다. AI는 기존 이름을 쓰는 다른 코드가 없고 고정효과 설정이 일정한지 확인합니다. 선택적으로 실행하는 검사 도구는 중복 계산, 전역 매크로, 숨겨진 로그 출력, 메모리에만 저장한 추정 결과를 짚어 줍니다. 지적마다 수정 여부는 맥락에 따라 다릅니다. 예를 들어 단순 정리 요청이라면 기존 `quietly`를 유지합니다.

이 요청에 대해 AI가 보여 줄 수정 내역은 다음과 같습니다.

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

AI는 실제로 읽은 범위를 답변 언어에 맞춰 적습니다. 한국어 답변에서는 다음처럼 표시됩니다.

> 수정한 코드와 관련 정의를 읽고 같은 작업을 두 번 하는 곳이 있는지 확인했습니다. (calibration.do 1–13행)

수정한 예시에서는 네 가지 지적이 사라집니다. 분석 결과가 의도대로 나왔는지는 AI가 실제 산출물을 보고 별도로 확인합니다.

**연구자는 무엇을 확인하나요?** AI가 코드를 점검하고 실제로 실행한 내용을 보고합니다. 답변의 **확인할 점**에는 해결하지 못한 문제나 연구 판단이 필요한 항목을 최대 다섯 개까지 적고, 해당 줄과 결과에 미치는 영향을 설명합니다. 해당 사항이 없으면 ‘없음’으로 표시합니다. 두 모형의 표본을 통일할지 같은 선택은 연구자가 결정합니다. 검사 도구를 직접 실행할 필요는 없습니다.

## Guard가 판단하는 방식

나중에 do 파일을 다시 열었을 때 가장 궁금한 건 모형마다 무엇이 달라졌는지입니다. Guard의 작성 지침은 그 차이를 드러내고, 같은 방식으로 처리할 부분에 반복문을 쓰도록 합니다.

### 기계적인 반복은 접고, 결정은 풀어 씁니다

| 코드의 대상 | Guard의 기본값 |
| --- | --- |
| 고정된 결과변수 묶음 | 새 묶음은 이름을 붙인 `global` 하나로 정의합니다. 반복은 한 겹을 기본으로 하고 독립적인 반복 대상이 하나 더 있을 때만 두 겹까지 씁니다. |
| 통제변수, `absorb()` 고정효과, `vce()`, 표본 조건 | 각 명령에 직접 씁니다 |
| 새 회귀표 | `etable`이나 `collect`를 먼저 씁니다. 기존 프로젝트가 `esttab`이나 `outreg2`를 쓰면 그 방식을 유지합니다. |
| 저장을 요청한 모형 | 추정 직후 결과를 저장합니다. 자료, 표본, 사양과 필요한 결과가 여전히 맞을 때 다시 씁니다. |
| 기존 분석 | 정리할 때는 표본과 추정 방식, 다른 파일에서 호출하는 방식을 보존합니다. 오류 수정 요청에서는 결함과 올바른 수정 방향을 확인합니다. |

### 요청에 따라 달라지는 확인 범위

사용자가 관리해 온 do 파일을 고칠 때는 AI가 먼저 파일 전체를 읽고 다른 파일에서 가져다 쓰는 부분을 확인합니다. 그다음 요청에 따라 확인 범위를 정합니다.

| 요청 | 에이전트가 하는 일 |
| --- | --- |
| 주석, 공백, 뜻이 같은 문구 변경 | 해당 부분만 고칩니다. 통계량의 의미가 달라지는 라벨은 계산까지 확인합니다. |
| 코드 위치 이동 | 호출 순서, 매크로 범위, 저장 결과를 쓰는 곳을 유지합니다 |
| 통제변수, 표본 규칙, 추정량 추가 | 바뀌는 표본, 사양, 추론을 짚고 그 인터페이스의 도움말을 읽습니다 |
| 표나 그림 내보내기 실패 | 저장한 추정 결과가 유효하면 실패한 산출물만 다시 만듭니다. |
| 코드 정리 | 동작을 보존하고 실행할 수 있으면 전후 결과를 대조합니다. 의심되는 결함은 별도로 알립니다. |
| 오류 수정 | 실제 입력과 호출 조건에서 Stata로 결함을 확인하고 코드상 올바른 수정이 분명할 때 고칩니다. 해석이 갈리는 선택은 연구자에게 제시합니다. |
| 검토만 요청 | `stata-peer-audit`을 따라 파일을 수정하지 않고 관련 코드 줄과 확인 가능한 결과를 추적합니다. |
| 프로젝트 구성 | 현재 구조가 적절하면 유지하고, 새 구조가 필요하면 선택지를 제안합니다. |

이미 확인한 근거는 다시 쓰고, 평범한 `foreach`, `if`, local 매크로 문법은 도움말을 찾지 않습니다.

### 누가 무엇을 확인하나요?

| 구분 | 도구 또는 지침 | 역할 |
| --- | --- | --- |
| 스킬 | `SKILL.md`와 참조 문서 | 언제 무엇을 읽을지, 위의 작성 규칙 |
| 근거 | `get_stata_command_evidence` | 옵션과 저장 결과를 기억이 아니라 Stata가 렌더링한 도움말, 매뉴얼 항목, 출판 논문 코드에서 가져옵니다 |
| 훅 | `PreToolUse`, `PostToolUse`, `Stop` | 지원하는 편집 경로에서 변경 사항을 추적하고 정렬이 필요한 줄과 결과에 영향을 줄 수 있는 코드 변화를 알립니다 |
| 읽기 전용 검토 | `stata-peer-audit` | 검토를 맡은 AI가 따르는 지침입니다. 독립된 세션이 필요하면 사용자나 권한이 있는 AI가 별도로 시작합니다. |

코드 검토는 AI가 맡고, 어떤 연구 사양을 채택할지는 연구자가 결정합니다.

## Guard가 지키는 것

| | 얻는 것 |
| --- | --- |
| 🔍 **수정 후 다시 읽기** | 기존 do 파일을 다 고친 뒤 AI가 300행 이하는 전체를, 더 길면 각 변경 구간과 앞뒤 최대 50행씩을 다시 읽습니다. 다른 파일에 있는 관련 정의까지 찾아보고 실제로 읽은 범위를 답변에 적습니다. [검토 지침](plugins/stata-research-guard/skills/stata-replication-workflow/references/after-editing.md#review-the-edited-region) |
| 🔁 **정적 검사** | AI는 편집 후 `stata-align.cjs --check`로 `///` 정렬을 검사합니다. 공백을 맞출 때는 `--lines`로 구간을 지정하고 `--check`를 뺍니다. 필요하면 `stata-repeats.cjs`로 중복을 찾고 `--writing`으로 작성 지침까지 확인합니다. [예시](#ai가-코드를-고친-뒤-guard가-확인하는-것) <sub>동적 명령, `#delimit ;`, Mata, 여러 파일에 걸친 흐름에서는 잘못 짚거나 놓칠 수 있습니다.</sub> |
| 🏷️ **결과변수 묶음** | 새 분석에서는 고정된 결과변수 목록을 한 번 정의해 추정, 기초통계와 그림에 다시 씁니다. 통제변수, 가중치, 고정효과와 표본 조건은 명령에서 읽을 수 있게 둡니다. 오류를 고칠 때는 기존 묶음을 재사용하고 수정할 필요가 없는 짧은 목록은 그대로 둡니다. [작성 규칙](plugins/stata-research-guard/skills/stata-replication-workflow/references/general-rules.md) |
| 🧾 **수정 내역** | 기존 do 파일을 부분 수정할 때 추가와 삭제를 합쳐 200행 미만이면 파일별 변경 내역과 줄 수를 보여 줍니다. 200행 이상이면 줄 수와 요약, 파일 링크를 제공합니다. 새 파일은 처리 단계를 설명합니다. 사용자가 지정한 답변 형식이 우선합니다. |
| 📚 **명령 근거** | AI는 `get_stata_command_evidence`로 공식 도움말, 패키지 설명서, 매뉴얼과 선택한 논문 재현 코드를 열 수 있습니다. 긴 문서는 목차에서 필요한 절을 골라 기본값과 주의사항까지 본문에서 확인합니다. |
| 🗂️ **프로젝트 구성** | 새 프로젝트를 만들거나 전체를 재구성할 때는 준비와 분석 단계가 나뉘고 한 곳에서 실행되는 기존 구조가 있는지 먼저 봅니다. 새 구성이 필요하면 재현 패키지에서 뽑은 네 가지 방식 중 적합한 두세 가지를 제시하고 하나를 추천합니다. 사용자가 선택한 뒤 파일을 만듭니다. [구성 예시](plugins/stata-research-guard/skills/stata-replication-workflow/references/project-workflows.md) |
| 🧑‍🔬 **독립 검토** | 독립적인 의견이 필요하면 새 세션에서 `stata-peer-audit`을 요청하세요. 검토를 맡은 AI는 파일을 고치지 않고 문제의 근거가 있는 파일과 줄, 수정 제안을 알려 줍니다. 실제 수정은 작성 담당 AI에게 요청할 수 있습니다. |
| ♻️ **추정 결과 재사용** | 내보내기가 실패하면 AI가 로그와 저장한 모형을 확인합니다. `.ster` 파일을 다시 불러오면 `e(sample)`이 초기화되므로 표본 통계량을 다시 쓸 때는 원래 어떤 관측치가 들어갔는지 별도로 확인합니다. |
| 📊 **최종 산출물 확인** | 분석을 확장할 때 AI가 이전에 저장한 모형이 빠지지 않았는지 대조하고, 기존 결과와 변경한 결과를 하나씩 골라 산출물까지 추적합니다. Excel 검사기가 작은 값이 0으로 표시될 가능성 등을 짚어 주면 AI가 해당 셀을 확인합니다. [산출물 검사](plugins/stata-research-guard/skills/stata-replication-workflow/references/output-checks.md) |
| 🔎 **수정 전후 대조** | 기존 분석을 정리하거나 고칠 때 실행 환경과 입력이 갖춰져 있으면 AI가 `scripts/stata-equivalence.cjs`로 원래 실행 경로에서 전후 결과를 비교합니다. 의도한 오류 수정과 유지해야 할 결과를 나누어 봅니다. 원본 실행이 실패했다면 수정본이 실행된 것만으로 결과가 같다고 판단하지 않습니다. |

### 내장 자료와 실시간 조회

| 자료 | 내용 |
| --- | --- |
| 명령 색인 | 명령 115개의 이름, 계열, 단계, 역할 |
| 명령 도움말 | 기본 주제 5개를 포함한 118개 주제의 조회 정보가 있습니다. 2개 명령에는 확인된 도움말이 없습니다. |
| 로컬 조회 | 사전에 없는 주제까지 설치된 Stata에서 찾아 읽습니다. 제공 범위는 버전과 설치 패키지에 따라 달라집니다. |
| 확장 문서 | 로컬 Stata PDF 매뉴얼에서 명령 69개의 항목을 요청할 때 찾아 읽습니다. 저자 보충 자료 1개는 별도로 제공합니다. |
| 논문 용례 | 선택한 명령의 맥락을 담은 원본 코드 블록 167개 |
| 원본 로그와 산출물 | 직접 첨부한 원본 실행 로그 또는 산출물 기록 12개 |

재배포를 허용하는 라이선스를 확인한 논문 재현 패키지에서 코드 167개를 발췌했습니다. [출처와 라이선스](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md)를 자료별로 기록했습니다. `editorial_adaptation`으로 표시한 예시는 원본에서 바꾼 부분과 가정을 함께 설명합니다.

## 써 보기

아래 예시는 Codex에서 스킬을 부르는 방식입니다. 다른 환경에서는 작업 지침이나 검토 기능의 이름과 원하는 작업을 함께 요청하세요.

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

명령 문법을 확인할 때는 아래처럼 `get_stata_command_evidence`를 호출합니다. 논문 용례를 찾으려면 `"include_paper_catalog":"brief"`를 추가합니다. 목록에서 ID와 설명을 확인하고 원하는 코드 블록을 별도로 열어 읽습니다.

```json
{"request":"Read the relevant regression syntax","selected_commands":["regress"],"include_paper_flow":false}
```

긴 도움말의 절 선택, 설치 버전 조회, 첨부된 논문 코드와 로그는 [명령 근거 안내](plugins/stata-research-guard/skills/stata-replication-workflow/references/command-evidence.md)를 보세요.

</details>

<details>
<summary>실행 환경과 패키지 설치</summary>

Guard를 켜는 것만으로 Stata 패키지 설치 권한이 생기지 않습니다. 필요한 패키지는 사용자와 실행 환경이 허용한 범위에서만 AI가 SSC나 공식 배포처를 통해 설치합니다. 분석 코드와 분리해 평소 사용하는 공유 ado 폴더에 설치합니다.

기존 표 작성에 쓰는 `esttab`이나 `outreg2`가 없으면 필요한 설치 항목을 알리고 해당 내보내기를 보류합니다. 추정 방식이나 표준오차 계산법은 유지합니다.

Windows용 Codex 실행기는 `CODEX_MCP_NODE_PATH`로 Node.js 경로를 지정할 수 있습니다. Claude Code와 Antigravity는 `node`를 직접 호출합니다.

**로컬 도움말**은 자동으로 찾은 Stata에서 읽습니다. 설치본을 직접 고르려면 `STATA_EXE` 또는 `STATA_PATH`에 실행 파일의 절대경로를 지정하세요. 둘 다 지정하면 `STATA_EXE`가 우선합니다. 매뉴얼을 읽을 때는 설치된 PDF와 [Poppler](https://poppler.freedesktop.org/)의 `pdftotext`가 필요합니다. 별도 경로를 쓴다면 `STATA_PDFTOTEXT`에 실행 파일을, `STATA_DOCS`에 매뉴얼 폴더를 지정하세요. Guard는 구간을 재사용하기 전에 원문이 일치하는지 확인합니다. 판본이 다르면 새로 받은 목차를 사용하고 수식은 표시된 페이지에서 확인하세요.

**패키지 도움말을 따로 준비할 수도 있습니다.** Stata 검색 경로에 없을 때만 `~/.stata-research-guard/help` 또는 `STATA_HELP_DIR`로 지정한 폴더를 확인합니다. 아래 명령을 저장소 루트에서 실행하면 저자 저장소나 SSC에서 지정한 도움말과 본문에 필요한 파일만 받습니다. SSC는 HTTP를 사용합니다. 검토한 SHA-256과 일치하는 파일만 저장하며 기존 파일은 덮어쓰지 않습니다. 패키지도 설치하지 않습니다.

```sh
node plugins/stata-research-guard/scripts/prepare_package_help.cjs rangestat asdoc
```

지원하는 명령은 `--help`로 확인하세요. 평소 조회할 때는 외부에서 파일을 받지 않습니다. `help_source: "installed"`를 지정하면 Stata 검색 경로에서만 읽습니다.

</details>

## 1분 설치

아래 명령은 GitHub의 공개판을 설치합니다. Node.js와 아래 실행 환경 중 하나가 필요합니다.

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

Antigravity는 두 스킬과 도움말 서버를 불러옵니다. 훅은 `edit_file`, `write_file`, `mcp_agy-fast_fast_apply_edits`로 한 편집을 추적합니다. 셸 명령을 통한 수정은 이 훅의 대상에서 빠집니다. [Antigravity 설치 안내](https://antigravity.google/docs/marketplace?tab=cli#install-from-your-shell-agy-plugin)

**연결 확인** — 새 대화에서 `get_stata_command_evidence`로 `regress`의 공식 도움말 본문을 요청하세요. 원문이 돌아오면 도움말 서버가 응답한 것입니다. Stata 실행과 편집 훅 작동 여부는 별도로 확인해야 합니다.

<details>
<summary>Codex: 경로, 훅 신뢰, 문제 해결</summary>

Windows에서는 일반 PowerShell 터미널에서 설치하세요. Codex 기본 사용자 폴더(`%USERPROFILE%\.codex`)를 쓰고, `CODEX_HOME`을 따로 지정했다면 캐시 활성화와 경로 길이 오류를 피하도록 동기화 폴더 밖의 짧은 로컬 경로를 고르세요. 이 명령은 [Codex CLI 공식 문서](https://learn.chatgpt.com/docs/developer-commands#codex-plugin-marketplace)를 따릅니다.

편집 후 변경 사항과 정렬 알림을 켜려면 **Settings → Hooks** 또는 CLI의 `/hooks`에서 플러그인의 훅을 검토하고 신뢰하세요. 플러그인을 갱신하면 훅을 다시 검토하세요. 셸에서는 명령이 직접 지정한 `.do` 파일과 폴더 안의 파일명 패턴을 확인합니다. [Codex 훅 신뢰](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks)

플러그인을 업데이트한 뒤에는 Codex를 새로 고치고 새 작업에서 도구를 호출하세요. 그래도 연결되지 않으면 앱 시작 로그를 확인하고 재시작한 뒤 다시 시도하세요.

</details>

<details>
<summary>Claude Code: MCP 실행과 훅</summary>

Claude Code는 `node`로 MCP 서버를 시작합니다. 훅은 `Edit`, `Write`, `MultiEdit`를 통한 do 파일 편집을 추적합니다. `Bash`와 `PowerShell`은 명령이 직접 지정한 do 파일과 파일명 패턴을 확인합니다. `STATA_EXE` 또는 `STATA_PATH`로 실시간 도움말에 쓸 Stata를 지정할 수 있습니다. [Claude Code 플러그인](https://code.claude.com/docs/en/plugins)

</details>

**Stata:** 분석 실행과 실시간 도움말은 사용자의 Stata를 씁니다(Stata 18로 개발). 특정 Stata 연동은 필요하지 않습니다. 에이전트는 기존 실행기, Stata batch mode, 공식 Python 연동처럼 쓸 수 있는 경로를 고릅니다. 실행 경로가 전혀 없어도 코드를 쓰고 검토할 수 있으며, 무엇을 실행하지 못했는지 밝힙니다. 설치와 MCP 실행기는 Windows에서 확인했습니다. 현재 Codex MCP 실행기는 Windows의 `cmd.exe`를 사용하므로 macOS에서 실행되지 않습니다. Node 기반 Claude Code 실행기와 다른 Mac 환경의 Stata 연동은 아직 검증하지 않았습니다.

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
| 독립 검토 요청 | [독립 검토](plugins/stata-research-guard/skills/stata-peer-audit/SKILL.md) |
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

Windows의 Stata 18에서 빌드 `0.7.2+codex.2026122501`은 Node.js 테스트 313개를 통과했습니다(실패 0, 건너뜀 0). 선택적 PDF 구간 검사에서는 설치된 회귀분석 매뉴얼의 레이아웃을 확인하지 못했습니다. 번들 목록에 기록된 142개 파일과 목록 파일 자체를 포함해 총 143개 파일을 확인했습니다. Stata가 없는 환경에서는 해당 실행이 필요한 테스트를 건너뜁니다. Node 테스트만으로 macOS의 설치나 Stata 실행을 검증할 수는 없습니다.

도구 호출, 원문 전달, 번들 무결성을 점검합니다. Stata를 쓸 수 있는 환경에서는 검증용 예제를 격리된 폴더에서 실행해 전후 결과도 비교합니다. 연구 타당성은 실제 코드, 로그, 표, 그림을 읽고 판단합니다.

</details>

## 라이선스

Stata Research Guard의 자체 코드는 [MIT](LICENSE)로 배포합니다.

**논문 재현 코드 167개는 모두 재배포를 허용하는 출처에서 선별했습니다.** 출처 32곳 중 26곳은 CC BY 4.0, 2곳은 MIT, 2곳은 BSD 3-Clause, 2곳은 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)입니다. 이 중 비상업 조건은 마지막 두 출처의 코드에 적용됩니다. [제3자 고지](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md)에 저자와 원본 링크, 라이선스를 정리했습니다.

Stata 매뉴얼과 Stata 및 외부 패키지의 도움말 본문은 배포하지 않고 로컬에서 읽습니다. 요청한 본문은 AI 호스트에 전달되므로 사용 전에 해당 자료의 이용 조건과 호스트의 데이터 처리 설정을 확인하세요.
