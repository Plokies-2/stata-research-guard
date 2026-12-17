# 노조 가입과 임금 및 근로시간

[English](README.md) | **한국어** | [메인 README의 전후 비교](../../README.ko.md#guard-사용-전후)

메모리를 끈 새 Codex 세션 두 개에 같은 짧은 요청을 주었습니다. 두 세션 모두 GPT-6.2 Sol의 높은 추론 설정을 썼습니다. After에는 Guard `v0.7.1`의 Stata 스킬과 명령 근거 도구를 적용했습니다. Before는 Guard 없이 실행했습니다. Before가 산출물을 만든 뒤 do 파일을 지웠으므로 실행 도중 확보한 원문을 실었습니다.

## 과제

첫 요청 원문입니다.

> Stata 내장 nlsw88로 노조 가입 여부에 따라 임금이랑 근로시간이 어떻게 다른지 봐줘. 전체, 기혼, 결혼한 적 없는 여성 따로 보고, 회귀표는 엑셀로, 전체 표본의 노조 계수는 PDF 그림으로 뽑아줘.

After 첫 요청에는 이 문장 위에 `$stata-replication-workflow`를 한 줄 추가했습니다. 두 세션에 같은 후속 요청을 주었습니다.

> 대졸도 따로 봐줘. 근속연수 넣은 모형에는 근속연수 제곱도 추가해.

요청한 결과변수는 같았지만, 두 세션이 추가 통제변수와 결측치 처리 방식을 다르게 선택해 추정치가 달라졌습니다.

## 예시 실행

두 코드를 각각 다른 빈 폴더에서 Stata 18로 실행합니다. `main.do` 한 개를 폴더에 복사한 뒤 그 폴더에서 `do main.do`를 실행하면 Stata 내장 `nlsw88` 자료를 불러옵니다.

| 실행 파일 | 산출물 |
| --- | --- |
| [After (Guard 켬)](after/main.do) | `results/nlsw88_union_regressions.xlsx`, `results/nlsw88_union_full_sample.pdf`, `results/ster/`의 모형 파일 16개. 그림에는 사용자 작성 명령인 `coefplot`이 필요합니다. |
| [Before (Guard 끔)](before/main.do) | 작업 폴더의 `nlsw88_updated_regressions.xlsx`와 `nlsw88_updated_coefficients.pdf`. |

## 관찰 결과

After는 회귀문에 표본 조건과 근속연수 항을 적고, 저장된 추정치로 `etable`에서 표를 만듭니다. 첫 실행의 무보정 모형을 유지하면서 근속연수와 그 제곱을 넣은 모형을 추가했습니다. Before는 매크로를 조합해 추정하고 `r(table)`에서 통계량을 꺼내 `putexcel`로 씁니다. Before는 통제변수를 더 넣었고, 같은 결과변수에 대해서는 무보정과 보정 모형의 표본을 고정했습니다. After는 각 회귀에 쓸 수 있는 관측치를 사용했습니다.

두 코드를 Stata 18 MP에서 다시 실행했습니다. Excel의 노조 계수, 표본 수, 강건 표준오차와 신뢰구간을 대조하고 PDF 두 개를 렌더링해 확인했습니다. 그림의 수치는 각 실행이 선택한 통제변수와 표본을 반영합니다.
