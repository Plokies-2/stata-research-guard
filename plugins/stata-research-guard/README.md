# Stata Research Guard

연구자가 자료 준비부터 표본, 회귀 사양, 저장 결과와 표 및 그림까지 직접 따라갈 수 있도록 Stata 코드를 작성하고 고치는 플러그인입니다. 명령 도움말, 실제 논문 코드와 독립 검토를 활용하며 연구 선택은 사용자와 모델이 합니다.

프로젝트에서 “Stata 고쳐줘”나 “자료 병합에서 나는 오류를 고쳐줘”라고 말하면 됩니다. Guard는 실제 `.do`와 연결된 자료를 읽고, 문제가 생긴 단계에서 저장 결과까지 따라가며 코드를 수정하고 확인합니다.

“표에 이상한 값이 있는데 원인만 짚어줘”라고 하면 AI가 파일을 수정하지 않고 어느 줄에서 값이 바뀌었는지 설명합니다. “검토하고 잘못된 데 있으면 고쳐줘”라고 하면 작성자가 해당 파일을 수정합니다. 설치 방법과 코드 비교 예시는 공개 저장소에 있습니다. [공개 README](https://github.com/Plokies-2/stata-research-guard)

[짧은 코드 비교 예시](skills/stata-replication-workflow/references/code-examples.md)는 사양을 드러내는 반복, native 예측, 반환값과 해당 결과의 연결, 작은 수정의 범위를 설명합니다. 모형별 요약과 의도한 공통 통계량을 구분하면서 요청한 표본 정책을 보존합니다. 구현을 선택할 때 관련 예시를 참고할 수 있습니다.

## 연구 코드 작성 흐름

`stata-replication-workflow`는 AI가 실제 파일과 호출 관계를 읽고 필요한 근거를 확인한 뒤 코드를 작성하고 실행 결과를 검토하도록 안내합니다. 검토만 요청하면 `stata-peer-audit` 지침을 따릅니다. 별도 의견이 필요하면 새 세션에서 이 검토를 요청할 수 있습니다.

기존 분석에는 작업 단위마다 유지하는 `.do` 하나를 두고 그 파일을 편집·확장·재실행·필요한 범위에서 리팩터링합니다. 아래 역할은 새 작업의 이름을 고를 때 도움이 될 뿐, 기존 분석을 쪼개거나 결과 갱신마다 새 파일을 만들라는 규칙이 아닙니다.

논문 비교를 요청받았거나 현재 코드에 구현 선택이 남아 있으면, 모델이 해당 사례를 골라 자료와 표본이 어떻게 추정치와 표, 그림으로 이어지는지 읽습니다. 예를 들어 결과를 어느 시점에 저장하는지 확인할 때는 저자의 추정 명령과 그 결과를 불러오는 코드를 함께 봅니다. 코드나 설정을 추가하기 전에 현재 도구의 기본값과 지원 옵션을 확인하고, 사용자가 정한 사양과 출력 양식을 유지합니다. [논문 코드 읽기](skills/stata-replication-workflow/references/paper-workflow-reading.md)

- `cleaning_data.do`: 자료 불러오기, 병합, 변수·표본 구성과 통합 분석 패널 저장
- `summary.do`: 기초통계, 결측·표본 설명, 기초 표와 그림
- `regression.do`: 본 회귀, 추정치 저장, 회귀 표와 그림
- `robustness.do`: 요청받은 강건성 분석과 산출물

작은 분석은 한 파일에 둡니다. 명령·outcome·표·그림마다 파일을 만들지 않습니다. 적절한 기존 이름은 유지하고, 별도 파일이 필요하면 독립 입력·interface·실제 재시작 비용 또는 사용자의 명시적 지시처럼 구체적인 이유를 설명합니다. 이 경계는 파일 수를 자동으로 검사하는 규칙이 아닙니다.

기계적인 반복은 짧은 목록을 머리에 직접 적은 얕은 loop로 정리하고, estimator와 서로 다른 연구 사양은 본문에 보이게 둡니다. 이미 이해하는 `foreach`·`forvalues`·블록 `if`·기본 local 확장에는 도움말 조회를 요구하지 않으며, 선택적 조회 실패 때문에 모델 블록을 복사해 늘리지 않습니다. 실제로 불확실한 동작과 loop 안의 연구 명령·출력 인터페이스에는 필요한 근거를 확인합니다. 줄 수 감소나 DRY만으로 helper를 만들지 않으며, 기존 helper도 실제 외부 호출이나 사용자 요구가 필요한지 검토합니다. Native command와 exporter의 기능을 먼저 쓰고 지원되지 않는 후처리만 직접 작성합니다. Native command가 요구하는 좁은 callback을 피하려고 permutation 등의 알고리즘을 수동 재구현하지 않습니다.

짧은 outcome·통제변수 목록과 일반 옵션은 분석 명령이나 바로 둘러싼 반복문에서 읽히게 합니다. 파일 위의 global·local을 찾아가야 하는 편의용 별칭은 줄이며, 두 번 참조했다는 이유만으로 유지하지 않습니다. 실제 공동 설정, 여러 단계가 공유하는 긴 목록, 필요한 반복 변수와 반환값은 목적에 맞게 보존합니다. 동료는 연구자가 변수나 표본을 바꿀 위치를 직접 찾아보고 불필요한 간접 참조와 최소 수정안을 설명합니다.

유지하는 표, 그림이나 데이터가 바뀌면 그 결과를 원고나 후속 코드에서 실제로 어떻게 쓰는지 확인합니다. 변경의 영향을 받는 경로를 따라 추정치, 표본, 관측단위 또는 입력 자료까지 필요한 만큼 확인합니다. 기존에 읽은 근거는 재사용하고, 불확실한 부분만 관련 도움말로 확인합니다.

## 제공하는 근거

명령을 조회하면 수록 사례가 있는 경우 저자가 실제로 쓴 명령 중 일부를 원문 순서대로 보여 줍니다. 해당 블록을 열면 원래 코드와 출처, 연결된 경우 실행 로그를 읽을 수 있습니다. 과거의 편집 예시는 번들에 보존합니다. [출처와 라이선스 고지](THIRD_PARTY_NOTICES.md)

| 자료 | 내용 |
| --- | --- |
| Command index | 115개 명령의 이름, family, 단계와 역할 |
| Command help | 기본 주제 5개를 포함해 118개 주제에 로컬 원문 연결 정보가 있습니다. 2개는 확인한 기본 도움말이 없습니다. |
| Live exact help | 사전 밖의 주제도 설치본에서 조회합니다. 실제 제공 범위는 설치 버전과 패키지에 따라 달라집니다. |
| Expanded documentation | 설치된 PDF에서 명령 69개의 항목을 찾아 읽습니다. 저자 보충 자료 1개는 별도로 제공합니다. |
| Paper example | 명령 78개의 논문 원문 블록 167개. 이 중 68개 명령에 기본 흐름 제공 |
| Raw log/artifact | 직접 연결된 12개 원문 실행 기록 또는 산출물 정보 |

명령별 블록과 별개로 [workflow 읽기 안내](skills/stata-replication-workflow/references/paper-workflow-reading.md)에서 원문 파일을 직접 따라갈 수 있습니다. *Revealing Stereotypes*의 코드 3개와 README는 학교 단위 재배정부터 분포 그림까지 읽는 선택 자료이며, 전체 코드의 모범 인증이나 자동 선택 기준은 아닙니다. 개별 명령의 도움말·출처·설치 버전 차이는 해당 응답에서 확인합니다.

`estimates_save`, `post`, `macro`, `estimates`, `estimates_store`는 115개 명령 사전 밖에서도 바로 조회할 수 있습니다. `estimates use`, `postfile`, `local` 같은 별칭도 같은 원문을 사용합니다.

## 필요한 만큼 읽기

도구는 `get_stata_command_evidence` 하나입니다. 명령이 명확하면 Phase 2로 바로 갑니다.

```json
{"request":"Read the relevant regression syntax","selected_commands":["regress"],"include_paper_flow":false}
```

명령을 정하지 못한 경우만 `request`로 Phase 1 사전을 읽습니다. 명령의 기능만 확인할 때는 위 예시처럼 `include_paper_flow: false`를 씁니다. 논문에 관한 질문이 있거나 구체적인 구현 사례가 필요하면 `true`로 요청합니다. 이 옵션을 생략한 기존 호출에서도 사례가 있으면 `paper_flow.steps`가 저자의 명령을 원문 순서대로 보여 줍니다. 이 순서는 해당 사례를 설명합니다. 현재 작업의 순서는 연구 요청과 자료의 의존 관계에 따라 정합니다. 예를 들어 `predict …, residuals`에서 모델은 이 코드가 잔차를 만든다는 점을 바로 확인할 수 있습니다. 화살표 사이에는 다른 명령이, 말줄임표 자리에는 같은 줄의 코드가 생략될 수 있습니다. 원문이 필요하면 같은 명령에 `expanded: true`를 지정하고 `paper_flow.block_id`를 `selected_block_ids`에 넣습니다. 응답에서 원본 파일 경로와 줄 범위를 함께 확인할 수 있습니다. 긴 도움말은 `expanded_commands`로 선택합니다.

다른 논문 사례가 필요하면 모델이 Phase 2에서 `include_paper_catalog: "brief"`로 사례명과 원문 ID만 받아 선택합니다. 제목이 비슷해 구분하기 어려울 때는 `true`로 상세 설명을 읽습니다. 여러 명령의 도움말을 함께 읽을 때는 Phase 2와 3에서 `deduplicate_help: true`를 사용하면 동일한 본문을 한 번만 전달하고, 나머지 항목의 `content_ref`가 같은 응답 안의 본문을 가리킵니다. 명령별 출처와 구획 정보는 유지합니다.

도움말과 확장 매뉴얼이 24,000자(Unicode 문자)를 넘으면 먼저 목차를 제공합니다. 작은 도움말은 기본적으로 전문을 보냅니다. 여러 자료를 합쳐 48,000자를 넘으면 선택하지 않은 전문을 목차로 바꿉니다. 모델은 제목과 연구 문맥을 보고 필요한 구간을 고릅니다. 선택한 구간은 길이에 맞춰 자르지 않습니다.

```json
{
  "request":"Find current source sections for stored-estimate and Excel output",
  "selected_commands":["outreg2"],
  "include_paper_flow":false,
  "help_view":"catalog"
}
```

모델은 catalog의 제목과 `read_when`을 보고 필요한 구간을 고릅니다. `required_sections`는 함께 제공할 원문 구간입니다. 예를 들어 `estout`의 파일 출력만 고르면 구문, 설명, 출력 기본값을 함께 받습니다. 표의 계수나 숫자 형식도 바꾸는 경우에는 해당 구간까지 고릅니다. 현재 ID를 알면 바로 요청할 수 있고, 짧은 도움말은 기본 응답에서 전문을 읽을 수 있습니다.

Phase 2는 `help_sections`, Phase 3 확장 매뉴얼은 `expanded_sections`로 선택합니다. `help_view: "full"`이면 전체 원문을 명시적으로 요청하고, `catalog`이면 목록을 요청합니다. 현재 검토된 경계가 없는 live help나 source map이 오래된 문서는 원문 전체를 `whole-source` 하나의 선택 단위로 남깁니다. 자동 추정으로 자르거나 조용히 큰 본문으로 돌아가지 않습니다. Catalog는 본문을 읽었다는 증거가 아닙니다.

공통 규칙은 기본적으로 서버 세션의 첫 응답에서 한 번 받습니다. 모델이 규칙 전문을 여전히 읽을 수 있으면 새 연결에서 `known_rules_sha256`에 이전 응답의 `main_rules.sha256`을 보내 같은 본문의 재전송을 줄일 수 있습니다. 문맥이 압축되어 전문이 사라졌으면 `include_rules: true`로 다시 받습니다. 규칙 분량은 도움말 크기 기준(48000자)에서 제외합니다. 선택한 논문 원문에는 제목, DOI, 원본 파일과 줄 위치가 표시됩니다. 자료별 라이선스는 THIRD_PARTY_NOTICES.md에서 확인합니다.

도움말은 설치된 Stata에서 읽습니다. 성공한 조회는 메모리에 보관하고 사용한 파일의 해시가 달라지면 다시 읽습니다. 패키지 설치나 검색 경로 변경 후에는 `refresh_live_help: true`로 갱신합니다. `help_source: "installed"`는 별도 폴더의 자료를 쓰지 않고 Stata 검색 경로로 제한합니다. 파일 누락과 순환 참조를 표시하고 불완전한 응답은 저장하지 않습니다. Stata 조회 제한은 대기 시간을 포함해 55초입니다.

`execution_sources`로 실행 기록에서 확인한 ADO의 경로·hash와 선택 원문 구간을 함께 읽을 수 있습니다. 설치 도움말과 ADO가 서로 다를 수 있으므로 모델이 사용 옵션의 근거를 대조합니다. 파일 hash 일치는 동일성 정보이며 실행 성공이나 문법·연구 결과의 타당성 판정이 아닙니다. `workflow_notes`는 요청한 경우에만 import 후 실제 변수명·32자 제한·원래 이름 매핑, 통제 학습표본, 비교 표본의 관측단위와 해석 안내를 제공합니다. 출력 단계 실패에는 반복문 매크로의 수명·확장된 경로와 완료된 추정을 구분해 읽고, 적절한 저장 결과로 출력만 복구하도록 안내합니다. 기존 호출·기본 응답은 유지하며 자동 rename·rank gate·DID 재구현은 추가하지 않습니다. 입력과 exact ID는 [command-evidence.md](skills/stata-replication-workflow/references/command-evidence.md)를 따릅니다.

선택한 논문 블록은 명령의 앞뒤 원문과 연결된 실행 로그를 제공합니다. 현재 프로젝트의 호출 경로와 결과를 만드는 코드에서 구현이 정해지면 그 흐름을 사용합니다. 새 명령이나 바뀐 옵션의 동작은 관련 공식 도움말로 확인합니다. 논문 코드 비교는 사용자가 요청했거나, 추정 결과 저장 방식이나 파일을 나눌 위치처럼 아직 남은 구현 판단에 도움이 될 때 사용합니다.

## 설치와 개발

플러그인을 지원하는 Codex와 Node.js를 설치한 뒤 PowerShell에서 다음을 실행합니다.

```powershell
codex plugin marketplace add Plokies-2/stata-research-guard --ref main
codex plugin add stata-research-guard@stata-research-guard-team
```

새 Codex 채팅에서 플러그인을 활성화하고 `get_stata_command_evidence`로 `regress` 도움말을 요청해 실제 연결을 확인합니다. 현재 설치와 MCP 실행 스크립트는 Windows에서 확인했으며 macOS 호환은 기여를 받고 있습니다. 마켓플레이스 식별자 `stata-research-guard-team`은 공개 배포에서도 그대로 사용합니다.

Claude Code에서는 같은 저장소를 마켓플레이스로 등록하고 설치합니다.

```powershell
claude plugin marketplace add Plokies-2/stata-research-guard
claude plugin install stata-research-guard@stata-research-guard-team
```

Claude Code와 Codex는 `hooks/hooks.json`의 훅을 사용합니다. Claude Code는 `Edit`, `Write`, `MultiEdit`를, Codex는 패치와 Code Mode의 완료된 파일 변경을 확인합니다. 셸에서는 명령에 직접 지정된 `.do` 경로와 단일 폴더의 파일 패턴을 추적합니다. 단순 조회와 알려진 읽기 파이프는 제외합니다. 동적으로 구성한 경로나 임의의 스크립트 내부에서 일어난 쓰기는 놓칠 수 있습니다.

Gemini / Antigravity에서는 `plugin.json`, `mcp_config.json`, `hooks.json`을 사용합니다. 도움말 서버 이름은 `stata`입니다. 편집 도구에서 확인한 변경을 기록하고 종료 시 남은 결과 변경을 요약합니다. 셸로만 수정하면 원문을 알 수 없어 자동 비교하지 않습니다. 최종 답변 형식은 검사하지 않습니다. 도구 실행 권한은 호스트 설정을 따릅니다.

로컬 정본을 Antigravity에 다시 설치하려면 저장소 루트에서 실행합니다. 설치 경로는 `~/.gemini/config/plugins/stata-research-guard`이며, 설치 후 새 Antigravity 대화에서 훅을 확인합니다.

```powershell
agy plugin validate ./plugins/stata-research-guard
agy plugin install ./plugins/stata-research-guard
agy plugin list
```

Codex의 훅 설정에 신뢰가 필요하다고 표시되면 해당 훅을 확인하고 신뢰 여부를 선택합니다. 호스트와 편집 방식에 따라 중간 알림 없이 종료 시점에 변경 사항을 검토하기도 합니다.

편집 직후 훅은 연구용 `.do` 파일의 변경 구간에서 `///` 정렬과 결과 변경 줄을 알려 줍니다. 반복을 합치거나 표를 재구성하라는 제안은 자동으로 띄우지 않습니다. 시험 입력과 임시 검증 파일은 검토 대상에서 뺍니다. 편집할 때에는 변경한 명령과 관련 정의를 직접 읽고 같은 작업이 실제로 반복됐는지 확인합니다. Stop 훅은 남은 결과 변경만 요약합니다. 파일을 수정하거나 최종 답변 재작성을 요구하지 않습니다.

새 분석의 경로와 결과변수군은 맨 위나 마스터에 내용별 global로 한 번 정의합니다. 이름을 나열한 목록은 `foreach y of global scores`로 순회하고, 변수 범위나 와일드카드는 자료를 연 뒤 `foreach y of varlist $scores`로 펼칩니다. 회귀식과 표본, 표와 그림 옵션은 각 명령에서 확인할 수 있어야 합니다. 기존 분석에서 쓰던 로그는 보존합니다. 기존 코드의 출력 설정과 호출 조건은 유지합니다.

출력 억제, 결과군과 경로 표기, 세 겹 반복, `merge m:m`, 임시 경로의 따옴표 등은 필요할 때만 플러그인 루트에서 `node hooks/stata-repeats.cjs --checks-only <파일.do>`로 직접 확인할 수 있습니다.

반복되는 계산이나 저장 누락을 확인할 때 필요에 따라 `node hooks/stata-repeats.cjs --writing <파일.do>`를 실행합니다. 이 명령은 메모리에 보관하거나 출력에 전달한 추정 결과를 어느 줄에서 확인할지 알려 줍니다. 모델은 그 결과를 실제로 쓰는 표나 그림과 저장 위치를 대조합니다. 예측값만 쓰는 회귀에는 별도의 추정 파일이 필요하지 않을 수 있습니다.

병합 코드를 고칠 때는 매칭된 행, 원자료에만 있는 행, 결합할 자료에만 있는 행 중 어느 행이 표본에 들어가는지 모델이 확인합니다. 필터에 앞서 미매칭 건수를 집계한다면 그 진단도 보존합니다. `merge, assert()`에는 프로젝트에서 실제로 요구하는 병합 결과만 지정합니다.

`node hooks/stata-align.cjs <파일.do> --check`는 파일 전체를 읽기 전용으로 검사합니다. 정렬이나 직접 검토가 필요하면 종료 코드 1을 반환합니다. `--lines 120-134`를 붙이면 그 범위만 검사합니다. `node hooks/stata-align.cjs <파일.do> --lines 120-134`는 지정한 줄의 `///` 앞 공백만 조정합니다. 문자열과 주석 속 표식, 세미콜론 구간, 줄바꿈 형식은 보존합니다. 탭이 섞였거나 기존 열에 맞출 수 없는 경우 해당 명령을 안내합니다.

편집 전후 비교는 표본, 가중치, `absorb()` 고정효과, 분산 추정 옵션 등과 명시적인 `foreach ... in` 목록 변경을 알립니다. 목록에서 첫 `in` 뒤에 다시 나오는 `in`은 실제 항목일 수 있습니다. 매크로를 실행해 목록을 추론하지 않습니다. 저장된 모형과 표의 누락은 [산출물 검사](skills/stata-replication-workflow/references/output-checks.md)로 별도 확인합니다.

플러그인 활성화만으로 패키지 설치를 허용한 것으로 간주하지 않습니다. 사용자와 실행 환경이 허용한 범위에서 AI가 SSC 또는 공식 배포처의 필요한 패키지만 주 Stata 환경의 일반 공유 ado 폴더에 설치합니다. 설치는 분석 코드와 분리합니다.

새 회귀표는 `etable`이나 `collect`로 작성합니다. 기존에 `esttab`이나 `outreg2`를 사용한다면 그 방식을 따릅니다. 필요한 명령이 없을 때는 설치가 필요하다고 알리고 해당 내보내기를 보류합니다.

도표는 연구 맥락 안에서 읽습니다. 변수·사양·축·통계량·집단을 구분하는 짧은 표지만 남기고, 정의와 상세한 방법은 본문이나 README에 둡니다. 구체적인 오독을 막을 때만 짧은 주석을 쓰며 중복 제목과 과대한 글자를 피합니다.

Node.js가 필요하며 Stata 18에서 개발했습니다. Windows용 Codex 실행기는 `CODEX_MCP_NODE_PATH`로 Node를 지정할 수 있습니다. 도움말과 동등성 검사는 `STATA_EXE`, `STATA_PATH` 순서로 지정된 실행 파일의 절대경로를 사용합니다. 둘 다 없으면 자동으로 찾습니다. 설치된 Stata가 없어도 명령 색인과 작성 지침, 논문 용례를 사용할 수 있습니다.

공식 매뉴얼을 요청하면 설치 폴더의 `docs`와 Poppler의 `pdftotext`를 사용합니다. 자동으로 찾지 못하면 `STATA_DOCS`에 폴더를, `STATA_PDFTOTEXT`에 실행 파일을 절대경로로 지정하세요. 판본이 다르면 제목을 다시 확인하며, 원문이 달라졌을 때 이전 줄 번호를 쓰지 않습니다. 수식과 복잡한 표는 표시된 PDF 페이지에서 확인하세요.

패키지의 도움말이 Stata 검색 경로에 없으면 `~/.stata-research-guard/help` 또는 `STATA_HELP_DIR`로 지정한 별도 폴더에서 `명령.sthlp`나 `명령.hlp`를 찾습니다. 참고 자료를 읽어도 패키지가 설치되지는 않습니다. 조회 서버는 외부에서 파일을 받지 않습니다. 응답은 AI 호스트로 전달되므로 원문을 보낼 때 해당 자료의 이용 조건과 호스트의 데이터 처리 설정을 확인하세요.

필요한 패키지 도움말만 미리 받으려면 이 플러그인 폴더에서 다음 선택 명령을 실행하세요. 저자 저장소와 SSC에서 검토한 해시에 맞는 도움말과 포함 파일만 받습니다. SSC는 HTTP를 사용합니다. 기존 파일은 덮어쓰지 않습니다. `--help`로 지원 목록을 확인할 수 있습니다.

```sh
node scripts/prepare_package_help.cjs rangestat asdoc
```

Live help는 작업 폴더 기준의 상대경로로 do-file을 실행하므로 Windows TEMP 경로에 중괄호나 공백이 있어도 경로 설정을 바꿀 필요가 없습니다.

플러그인 갱신 뒤에는 Codex를 새로고침하고 새 작업에서 실제 도구 호출을 확인합니다. CLI 설치 성공이나 파일 readback만으로 실행 중인 앱이 새 MCP를 로드했다고 판단하지 않습니다. 새 작업에서도 초기 연결이 실패하면 앱 로그의 시작 오류를 확인하고, 재시작 후 다시 호출합니다. 연구 코드 작성·실행 확인은 이 연결 확인과 구분합니다.

- [연구 workflow](skills/stata-replication-workflow/SKILL.md)
- [공통 작성 원칙](skills/stata-replication-workflow/references/general-rules.md)
- [실행과 결과 확인](skills/stata-replication-workflow/references/execution-and-results.md)
- [조회·재사용·선택 구획 사용법](skills/stata-replication-workflow/references/command-evidence.md)
- [독립 검토](skills/stata-peer-audit/SKILL.md)

변경이 모인 뒤 해당 transport와 bundle을 확인합니다. 예를 들어 서버·live help 변경은 다음 명령으로 검사합니다.

현재 번들 빌드는 `0.7.2+codex.2026122601`입니다.

```powershell
node --test tests/*.test.cjs
node scripts/verify_plugin_bundle.cjs
```

위 명령은 도구 호출, 원문 전달, 설치 구성을 확인합니다. 전체 테스트를 실행하면 Stata가 설치된 환경에서 격리된 예제의 수정 전후 결과도 비교합니다. 코드의 가독성과 연구 타당성은 실제 코드, 로그, 표, 그림을 읽어 판단합니다.

## 라이선스

자체 작성한 플러그인 소프트웨어에는 [MIT 라이선스](LICENSE)를 적용합니다. Stata 매뉴얼과 Stata 및 패키지 도움말 본문은 배포하지 않습니다. 논문 코드와 별도 보충 자료에는 자료별 조건이 적용됩니다. 두 출처의 비상업 조건을 포함한 내역은 [제3자 고지](THIRD_PARTY_NOTICES.md)에서 확인합니다.
