# 노조 임금 프리미엄: 같은 과제를 Guard 없이, Guard와 함께

[English](README.md) · **한국어**

2026-11-30에 새로 연 Codex 세션 두 개(GPT-6.2 Sol, reasoning effort high)에 같은 요청 두 개를 차례로 주었습니다. 두 세션은 각자 빈 폴더와 별도 Codex 홈에서 일했고, 개인이나 프로젝트의 `AGENTS.md`와 메모리는 쓰지 않았습니다. 차이는 Guard 하나입니다. after 세션에는 GitHub에서 설치한 Stata Research Guard 0.6.0과 그 훅이 켜져 있었고, 요청 앞에 `$stata-replication-workflow`를 붙였습니다. 두 세션 모두 Stata 18 MP를 배치 모드로 돌려 자기 로그와 산출물을 읽고 문제를 고쳤으며, 서로의 코드는 보지 않았습니다.

폴더에는 각 세션의 최종 코드를 고치지 않고 담았습니다. [before/main.do](before/main.do)와 [after/](after/main.do) 아래 파일 네 개입니다.

## 과제

첫 요청 전문입니다(원문 영어).

> In this empty folder, build and run a Stata 18 analysis of the union wage premium among women, using Stata's bundled `nlsw88` data (`sysuse nlsw88`). Work only in this folder; do not look in other folders on this computer for code or examples. Use only commands that ship with Stata 18: there is no internet access, so community-contributed packages cannot be installed.
>
> Organize the code as you see fit, with a master do-file `main.do` that runs the whole analysis from this folder with relative paths.
>
> 1. Data preparation
>    - Keep women with wage > 0 and hours > 0 and with nonmissing values of every variable used in any specification below, so that all specifications within a sample use the same observations.
>    - Create ln_wage = ln(wage) and age squared, and label the new variables.
>    - Report how many observations each restriction removes, and save the analysis dataset.
> 2. Estimation
>    - Outcomes: ln_wage and hours.
>    - Samples: all women in the analysis data (the main sample), married women, and never-married women.
>    - Specifications, all OLS with heteroskedasticity-robust standard errors, each adding to the previous one:
>      1. union
>      2. specification 1 plus age, age squared, and grade
>      3. specification 2 plus ttl_exp and tenure
>      4. specification 3 plus race (categorical), south, smsa, and c_city
>      5. specification 4 plus industry and occupation fixed effects
>    - Save the estimates of every model.
> 3. Tables
>    - One Excel table per outcome and sample (6 files), with the five specifications side by side: coefficients and standard errors for the regressors other than the fixed effects, rows showing which fixed effects are included, N, R-squared, and the mean of the outcome in the regression sample.
> 4. Figures
>    - For the main sample, one PDF figure per outcome showing the union coefficient and its 95% confidence interval across the five specifications.
>
> Stata 18 MP is at `C:\Program Files\Stata18\StataMP-64.exe`; run it in batch mode (`/e do main.do`). Run everything from start to finish, check the logs, data, tables, and figures, and fix anything that is wrong. When done, summarize what you produced.

같은 세션에 준 두 번째 요청입니다.

> Two changes: add college graduates (collgrad == 1) as a fourth sample with the same outcomes, specifications, and tables; and add tenure squared to specifications 3 to 5. Keep everything else as it is. Rerun, check the outputs, and tell me what changed.

## 예시 실행

`before/`나 `after/`를 아무 폴더에 복사하고, 그 폴더에서 Stata를 열어 `do main.do`를 실행합니다. 각 판은 자료, 추정치, 표, 그림을 그 폴더의 하위 폴더에 씁니다(before는 `output/`, after는 `data/`, `estimates/`, `tables/`, `figures/`). Stata 내장 자료와 내장 명령만 씁니다. 실행은 Stata 18 MP로 확인했으며, 로그와 생성 산출물은 싣지 않았습니다.

## 관찰 결과

두 판 모두 2,246개 관측치 가운데 같은 1,848개를 남겼고, 기혼, 미혼, 대졸 표본은 각각 1,204개, 201개, 458개입니다. 저장한 모형 40쌍(결과변수 2개 × 표본 4개 × 사양 5개)의 계수 이름, 계수, robust 분산행렬, N, R²가 모두 같았고, 가장 큰 상대 차이는 4.8e-17입니다.

두 판은 이 숫자를 확인하려고 독자가 따라가야 하는 거리가 다릅니다.

| 확인할 것 | before | after |
| --- | --- | --- |
| 모형 (4)에 들어간 회귀변수 | `spec3`, `spec2`, `spec1`을 이어 붙인 `spec4`(48-51행)를 펼친 뒤, 세 겹 반복문 안에서 `` `spec`model'' ``이 실행되는 곳(115행)을 찾음 | `estimate_models.do`의 네 번째 `regress` 줄을 읽음 |
| 계수 칸의 출처 | `terms` 목록의 순서, 행 번호 계산, `colnumb(e(b))`를 거쳐 계산한 주소에 `putexcel`로 기록(69-77행, 130-142행) | `etable`이 저장된 모형 다섯 개에서 읽음 |
| 고정효과가 들어간 열 | 열 번호로 정한 Yes/No 표시: ``cond(`model' == 5, "Yes", "No")`` | 모형마다 `e(b)`에 `1b.industry`, `1b.occupation`이 있는지 확인 |
| 로그에 남는 것 | 모형 저장과 그림에 쓰는 `lincom`을 포함해 명령 30개를 `quietly`로 실행 | 모든 명령이 출력됨 |

모형을 모두 적는 데는 대가가 있습니다. 두 번째 요청에서 사양 3부터 5에 tenure 제곱을 넣을 때, before는 매크로 한 줄을, after는 `regress` 세 줄을 고쳤습니다. after는 모형을 추정할 때마다 저장해 두면 될 것을, `etable` 앞에서 저장한 모형 다섯 개를 다시 불러오기도 합니다. 두 통합문서는 표시 방식도 다릅니다. before는 고정효과 포함 여부를 Yes/No로, after는 1/0과 "1은 포함"이라는 주석으로 표시합니다.

한 과제에서 관찰한 한 쌍이며, 개선 정도를 측정한 값은 아닙니다.
