# Stata Research Guard

연구자가 자료와 표본에서 회귀 사양, 추정치 저장, 표·그림까지 직접 따라갈 수 있는 Stata 코드를 작성하도록 돕는 Codex 플러그인입니다. 명령 사전, 공식·maintainer 도움말, 실제 논문 코드와 독립 검토를 제공합니다. 연구 선택은 사용자와 모델이 합니다.

**0.4.0**은 연구자가 읽기 쉬운 분석 흐름과 원문 근거를 제공하는 배포입니다. 연구 워크플로우는 `stata-replication-workflow` 하나에서 시작하며, 실행·결과 확인 지침은 필요할 때만 읽습니다. 기존 Stata 실행 환경을 사용하며, 원문 도움말·논문 자료와 현재 문맥에 남아 있는 근거의 재사용 원칙을 유지합니다.

처음 설치하거나 전체 분석 비교 예제를 보려면 [공개 저장소의 영어·한국어 README](https://github.com/Plokies-2/stata-research-guard)를 참고합니다. 이 문서는 플러그인 내부의 자료·도구·개발 안내입니다. 기존 코드나 유지보수가 필요한 분석은 `$stata-peer-audit`으로 읽기 전용 검토를 요청할 수 있습니다.

[짧은 코드 비교 예시](skills/stata-replication-workflow/references/code-examples.md)는 사양을 드러내는 반복, native 예측, 반환값과 해당 결과의 연결, 작은 수정의 범위를 설명합니다. 모형별 요약과 의도한 공통 통계량을 구분하면서 요청한 표본 정책을 보존합니다. 구현을 선택할 때 관련 예시를 참고할 수 있습니다.

## 연구 코드 작성 흐름

`stata-replication-workflow`는 실제 파일과 호출 관계를 읽은 뒤 필요한 근거를 확인하고, 코드를 작성·실행해 결과를 읽도록 안내합니다. 새 분석 구역이나 자료·표본·추정·출력 연결을 실질적으로 재구성한 작업은 초안과 자체 확인 뒤 독립된 동료가 한 번 읽습니다. 작은 값·문구·서식 변경이나 동일 흐름의 기계적 추가에는 의무 검토를 붙이지 않습니다. 사용자 요청을 우선하며, 사전·사후 두 차례 검토를 고정하지 않습니다.

기존 분석에는 작업 단위마다 유지하는 `.do` 하나를 두고 그 파일을 편집·확장·재실행·필요한 범위에서 리팩터링합니다. 아래 역할은 새 작업의 이름을 고를 때 도움이 될 뿐, 기존 분석을 쪼개거나 결과 갱신마다 새 파일을 만들라는 규칙이 아닙니다.

중대규모 작성·구조 변경에서는 명령 도움말과 별개로 실제 논문의 자료→표본→추정→표·그림 흐름을 읽습니다. [논문 workflow 읽기](skills/stata-replication-workflow/references/paper-workflow-reading.md)에 따라 모델이 관련 코드셋을 고르고 현재 구현과 비교합니다. 기존 수록본이나 유명 저널을 정답으로 취급하지 않으며 더 적합한 코드가 있으면 바꿉니다. 코드나 설정을 추가하기 전에 현재 도구의 기본값·고유 기능·지원 옵션이 요구를 충족하는지 확인하고, 충분하면 그대로 사용하며 지원되지 않는 부분만 구현합니다. 명시적인 사용자 요구와 필수 프로젝트·템플릿 설정은 보존합니다. 동료 검토를 선택했다면 이 비교도 함께 다루며 Python 검증기·점수·추가 감사 단계를 만들지 않습니다.

- `cleaning_data.do`: 자료 불러오기, 병합, 변수·표본 구성과 통합 분석 패널 저장
- `summary.do`: 기초통계, 결측·표본 설명, 기초 표와 그림
- `regression.do`: 본 회귀, 추정치 저장, 회귀 표와 그림
- `robustness.do`: 요청받은 강건성 분석과 산출물

작은 분석은 한 파일에 둡니다. 명령·outcome·표·그림마다 파일을 만들지 않습니다. 적절한 기존 이름은 유지하고, 별도 파일이 필요하면 독립 입력·interface·실제 재시작 비용 또는 사용자의 명시적 지시처럼 구체적인 이유를 설명합니다. 이 경계는 파일 수를 자동으로 검사하는 규칙이 아닙니다.

기계적인 반복은 짧은 목록을 머리에 직접 적은 얕은 loop로 정리하고, estimator와 서로 다른 연구 사양은 본문에 보이게 둡니다. 이미 이해하는 `foreach`·`forvalues`·블록 `if`·기본 local 확장에는 도움말 조회를 요구하지 않으며, 선택적 조회 실패 때문에 모델 블록을 복사해 늘리지 않습니다. 실제로 불확실한 동작과 loop 안의 연구 명령·출력 인터페이스에는 필요한 근거를 확인합니다. 줄 수 감소나 DRY만으로 helper를 만들지 않으며, 기존 helper도 실제 외부 호출이나 사용자 요구가 필요한지 검토합니다. Native command와 exporter의 기능을 먼저 쓰고 지원되지 않는 후처리만 직접 작성합니다. Native command가 요구하는 좁은 callback을 피하려고 permutation 등의 알고리즘을 수동 재구현하지 않습니다.

짧은 outcome·통제변수 목록과 일반 옵션은 분석 명령이나 바로 둘러싼 반복문에서 읽히게 합니다. 파일 위의 global·local을 찾아가야 하는 편의용 별칭은 줄이며, 두 번 참조했다는 이유만으로 유지하지 않습니다. 실제 공동 설정, 여러 단계가 공유하는 긴 목록, 필요한 반복 변수와 반환값은 목적에 맞게 보존합니다. 동료는 연구자가 변수나 표본을 바꿀 위치를 직접 찾아보고 불필요한 간접 참조와 최소 수정안을 설명합니다.

유지하는 표, 그림이나 데이터가 바뀌면 그 결과를 원고나 후속 코드에서 실제로 어떻게 쓰는지 확인합니다. 변경의 영향을 받는 경로를 따라 추정치, 표본, 관측단위 또는 입력 자료까지 필요한 만큼 확인합니다. 기존에 읽은 근거는 재사용하고, 불확실한 부분만 관련 도움말로 확인합니다.

## 제공하는 근거

논문 원문과 출처를 보존하고, 일부 구체적인 전달 오류에는 별도로 표시한 `editorial_adaptation`을 함께 제공합니다. 수정 내용과 적용 가정을 확인해 현재 연구에 맞게 판단하며, 원문 실행 로그를 수정 예시의 실행 결과로 해석하지 않습니다. 원문·수정 예시 재사용에는 [출처와 라이선스 고지](THIRD_PARTY_NOTICES.md)가 적용됩니다.

| 자료 | 내용 |
| --- | --- |
| Command index | 115개 명령의 이름, family, 단계와 역할 |
| Command help | Stata가 렌더링한 공식·maintainer 도움말: 기본 topic 5개를 포함해 118개 available, 2개 unavailable |
| Live exact help | 저장된 도움말이 없는 exact topic 또는 명시한 installed 조회를 선택된 Stata 설치에서 수행 |
| Expanded documentation | 69개 공식 Stata 18 PDF entry와 1개 저자 보충문서 |
| Paper example | 166개 원문 코드 블록과 선택 명령의 사용 문맥 |
| Raw log/artifact | 직접 연결된 12개 원문 실행 기록 또는 산출물 정보 |

명령별 블록과 별개로 [workflow 읽기 안내](skills/stata-replication-workflow/references/paper-workflow-reading.md)에서 원문 파일을 직접 따라갈 수 있습니다. *Revealing Stereotypes*의 코드 3개와 README는 학교 단위 재배정부터 분포 그림까지 읽는 선택 자료이며, 전체 코드의 모범 인증이나 자동 선택 기준은 아닙니다. 개별 명령의 도움말·출처·설치 버전 차이는 해당 응답에서 확인합니다.

`estimates_save`, `post`, `macro`, `estimates`, `estimates_store`는 115개 명령 사전을 늘리지 않고 기존 guide에 연결한 기본 도움말입니다. `estimates use`, `postfile`, `local` 같은 기존 alias도 같은 원문을 사용합니다. 설치 버전의 원문이 필요하면 `help_source: "installed"`를 명시합니다.

## 필요한 만큼 읽기

도구는 `get_stata_command_evidence` 하나입니다. 명령이 명확하면 Phase 2로 바로 갑니다.

```json
{"request":"Read the relevant regression syntax","selected_commands":["regress"]}
```

명령을 정하지 못한 경우만 `request`로 Phase 1 사전을 읽습니다. Help로 해결되지 않는 질문에는 Phase 3의 `expanded_commands`로 긴 문서를, `selected_block_ids`로 논문 블록을 선택합니다. 두 선택은 독립적이며 모든 자료를 확장할 필요는 없습니다.

명령별 논문 목록은 기본으로 생략되며, 논문 예시가 필요할 때만 `include_paper_catalog: true`로 받습니다. 여러 명령의 도움말을 함께 읽을 때는 Phase 2·3에서 `deduplicate_help: true`를 사용하면 동일한 본문을 한 번만 전달하고, 나머지 항목의 `content_ref`가 같은 응답 안의 본문을 가리킵니다. 명령별 출처·제약·구획 정보는 유지하며, 옵션을 생략한 기존 호출의 응답은 바뀌지 않습니다. 공통 규칙은 아래의 `known_rules_sha256` 재사용 조건을 따릅니다.

원문 24,000자(Unicode 문자)를 초과하는 모든 도움말은 먼저 구획 목록을 제공합니다. 일반 도움말·설치된 live help·확장 매뉴얼에 같은 기준을 적용합니다. 작은 도움말은 전체 본문이 기본입니다. 이 값은 토큰 수나 본문 절단 길이가 아니라 먼저 선택할지 정하는 기준입니다. 모델이 원문 제목과 연구 문맥을 보고 필요한 구획을 선택하며 서버가 관련성을 판단하지 않습니다.

```json
{
  "request":"Find current source sections for stored-estimate and Excel output",
  "selected_commands":["outreg2"],
  "help_view":"catalog"
}
```

현재 catalog의 제목과 제공된 `read_when` 안내를 보고 필요한 ID를 선택합니다. 명시한 옵션뿐 아니라 기본 동작·모형·표본·반환값·후속 사용에 필요한 구획도 모델이 판단해야 합니다. `required_sections`는 공통 기초를 함께 붙일 뿐 조건부 필요를 대신 결정하지 않습니다. 이미 현재 ID를 읽었다면 catalog를 다시 요청할 필요가 없으며, 짧은 도움말은 전체 본문을 유지합니다.

Phase 2는 `help_sections`, Phase 3 확장 매뉴얼은 `expanded_sections`로 선택합니다. `help_view: "full"`이면 전체 원문을 명시적으로 요청하고, `catalog`이면 목록을 요청합니다. 현재 검토된 경계가 없는 live help나 source map이 오래된 문서는 원문 전체를 `whole-source` 하나의 선택 단위로 남깁니다. 자동 추정으로 자르거나 조용히 큰 본문으로 돌아가지 않습니다. Catalog는 본문을 읽었다는 증거가 아닙니다.

공통 규칙은 세션의 첫 응답에만 본문을 싣고, 이후 응답에는 이미 보냈다는 표시만 남깁니다. 규칙 분량은 도움말 크기 기준(48000자)에 넣지 않습니다. 압축 등으로 본문이 문맥에서 사라졌으면 `include_rules: true`로 한 번 다시 받습니다. 응답에는 해시, 원본 파일 목록, 라이선스 같은 출처 정보를 싣지 않으며, 이 정보는 번들 데이터와 THIRD_PARTY_NOTICES.md에 남아 있습니다. 논문 예시에는 인용에 필요한 제목과 DOI만 남깁니다.

Live help는 성공한 설치 시점의 snapshot을 재사용합니다. 이 live 조회는 `refresh_live_help: true`로 다시 읽을 수 있습니다. 등록된 명령과 기본 topic 5개는 기본적으로 bundled 문서를 반환하며, Phase 2 `help_source: "installed"`를 명시한 경우만 설치 도움말을 읽습니다. 실패와 partial 응답은 캐시하지 않고, 누락·순환 INCLUDE를 명시합니다. 조회 작업은 대기를 포함해 55초로 제한하고 다른 bundled 요청을 막지 않습니다.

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

Claude Code는 `.claude-plugin/plugin.json`을 읽어 MCP 서버를 `node`로 바로 시작하고, `hooks/hooks.json`의 같은 훅을 사용합니다. 훅은 Codex 이벤트(turn id가 있음)와 Claude Code 이벤트를 구분해 처리합니다. Claude Code에서는 `Edit`, `Write`, `MultiEdit`로 고친 `.do` 파일과, `Bash`나 `PowerShell` 명령 전후로 수정 시각이 바뀐 작업 폴더의 `.do` 파일을 감지합니다. Codex에서는 `apply_patch` 편집과, 턴 안의 셸이나 Code Mode 명령이 `.do` 파일을 언급했을 때 그 턴이 시작된 뒤 수정 시각이 바뀐 `.do` 파일을 감지합니다.

Gemini / Antigravity에서는 플러그인 루트의 `plugin.json`, `mcp_config.json`, `hooks.json`을 통해 MCP 서버(`STATA_GUARD_HOST=gemini`)와 훅을 불러옵니다. 도구 실행 권한은 Antigravity 설정을 따릅니다. `PostToolUse`는 `edit_file`, `write_file`, `mcp_agy-fast_fast_apply_edits`의 편집을 기록합니다. `run_command`와 `mcp_agy-fast_fast_run_checks`가 `.do`를 언급하면 대화 로그에 기록된 호출 시각 이후에 수정된 `.do` 파일을 찾습니다. 셸 편집의 정확한 변경 줄 수는 답변에서 확인합니다. `Stop`은 `transcript_full.jsonl`(또는 `transcript.jsonl`)에서 최종 답변을 읽어 검토 규칙에 맞지 않으면 보완을 요청합니다.

로컬 정본을 Antigravity에 다시 설치하려면 저장소 루트에서 실행합니다. 설치 경로는 `~/.gemini/config/plugins/stata-research-guard`이며, 설치 후 새 Antigravity 대화에서 훅을 확인합니다.

```powershell
agy plugin validate ./plugins/stata-research-guard
agy plugin install ./plugins/stata-research-guard
agy plugin list
```

Codex는 신뢰가 저장된 훅만 실행하고, 훅 파일 내용이 바뀌면 저장된 신뢰가 맞지 않아 경고 없이 건너뜁니다. 플러그인을 갱신한 뒤에는 Codex 앱에서 이 훅을 다시 신뢰하고, `.do` 파일 하나를 고쳐 최종 답변 전에 훅 안내가 들어오는지 확인합니다.

Stop 훅을 활성화하면, 감지된 유지 대상 `.do` 파일이 300줄 이하면 전체를, 그보다 길면 각 변경 구간과 앞뒤 50줄을, 그 구간에서 쓰는 매크로와 변수의 정의 위치를 최종 수정 뒤에 읽습니다. 변경한 작업의 입력과 결과를 따라가며 기존 코드나 명령이 같은 일을 처리할 수 있는지 확인합니다. 필요하면 그 입력을 만들거나 결과를 쓰는 코드까지 찾아 읽고, 중복 단계를 없앴을 때 필요한 동작이 유지되는지 확인합니다. 최종 답변에는 수정 구간과 관련 정의를 읽고 중복 구현을 확인했다는 한 줄을 답변 언어로 쓰고, 끝에 `(model.do 1-60행, controls 정의 3-5행)`처럼 `.do` 파일부터 읽은 줄 범위를 괄호로 적습니다. 이 줄이 빠지면 훅이 한 번 더 검토를 요청합니다. Stop 훅은 바뀐 `.do` 파일에 `hooks/stata-repeats.cjs`도 실행합니다. 같은 식으로 다시 계산한 값(`local base = subinstr(...)` 등), 같은 순서로 반복되는 명령, 다른 매크로와 겹치거나 리터럴로 다시 적힌 매크로 값을 줄 번호와 함께 돌려주고, 모델은 한 번 정의해 재사용하거나 따로 둬야 하는 이유를 답변에 적습니다. 추정이나 그림 명령마다 반복되는 `absorb()`, `vce()`, `keep()`, 축 옵션은 각 명령에 그대로 있어야 하므로 잡지 않습니다. 탐지기는 글자 그대로 반복된 코드만 찾으므로, 다른 문법으로 같은 일을 하는 중복은 코드를 읽은 모델이 판단합니다. 훅이 없는 환경에서는 `node hooks/stata-repeats.cjs <파일.do>`로 직접 실행합니다. 훅은 이번 턴에 고친 줄과 관계된 것만 알립니다. 반복 말고도 반복문 항목을 `if`나 문자열 일치로 묶음과 대조하는 분기, `quietly`, global로 뺀 `absorb()`/`vce()`/`relocate()`, `merge m:m`, `keep if _merge == 3`, 패키지 확인 명령, `if`가 든 변수 목록 global, 세 겹 반복문, `if` 안의 `if` 블록, 추정 결과를 표나 그림에 쓰면서 `estimates save`가 없는 파일, `e(b)`/`e(V)`를 행렬로 옮긴 저장 결과, 반복문 변수로 이름을 만든 매크로, `use ... if ... using`을 알립니다. 답변의 diff 아래에는 `file.do: +추가 -삭제 (net N)` 줄 수를 적고, 훅은 이번 턴의 수정에서 센 줄 수와 다르면 바로잡게 합니다. 파일 전체를 정리하는 요청은 `stata-peer-audit` 검토로 시작하며, 이 검토는 탐지기와 정렬 검사를 파일 전체에 돌립니다.

`hooks/stata-align.cjs`는 이어지는 명령의 `///`를 한 열로 맞춥니다. `///` 앞의 공백만 바꾸므로 코드와 `///` 뒤 주석은 그대로입니다. `#delimit`이 있는 파일, 탭이 들어간 코드, 주석 줄과 `/* */` 안, 문자열 안의 `///`는 건드리지 않습니다. Stop 훅은 이번 턴에 고친 명령이 맞춰져 있지 않으면 실행할 명령(`node hooks/stata-align.cjs <파일.do> --lines 120-134`)을 알려 줍니다.

스킬은 결과변수 묶음을 `global`로 이어 쓰는 방식을 기본으로 합니다. 묶음마다 내용을 드러내는 짧은 이름(센서의 측정 정확도 `$accuracy`와 작동 지표 `$operation`)을 붙여 do 파일 맨 위에서 한 번 정의하고, 추정, 기초통계, 그림, 표에서 그 이름을 계속 불러 씁니다. 이름만 보고 내용을 짐작할 수 있으니 정의를 찾아 위로 올라갈 일이 줄어듭니다. 통제변수, `absorb()` 고정효과, `vce()`, 표본 조건, `keep()` 계수 범위, 축 옵션처럼 모형과 산출물을 만드는 인자는 global로 빼지 않고 각 명령에 그대로 적어, 명령만 보고 핵심 구현을 알 수 있게 합니다. `local`은 반복문 변수, 반복마다 계산하는 값, tempfile, 보관할 반환 결과에만 씁니다. 이것은 작성자의 선호이므로 입맛에 맞게 바꿔 쓰면 됩니다. `skills/stata-replication-workflow/references/general-rules.md`의 `Globals for outcome groups`와 `Keep what a command does inside the command` 규칙과, `SKILL.md`와 `references/code-examples.md`의 관련 예시를 고치세요.

이 플러그인을 설치하고 활성화하면 지원하는 user-written 명령과 실행에 필요한 의존 패키지를 SSC 또는 공식 maintainer 출처에서 필요할 때 내려받아 주 Stata 환경의 일반 공유 ado 위치에 설치·사용하는 데 동의한 것으로 취급합니다. 사용자가 범위를 제한하면 그 지시를 따릅니다. 명령 전체를 미리 설치하거나 격리된 ado 환경을 만들지 않으며, 이 승인 범위의 설치를 반복 확인하지 않습니다. Codex 자체의 승인 제어를 해제하는 설정은 아닙니다.

연구 결과표는 요청한 출력에 맞고 결과와 추론을 보존하는 문서화된 표·내보내기 인터페이스를 선택합니다. 계수·표준오차 행을 직접 조립하기 전에 선택한 명령의 표 작성 기능을 사용합니다. 선택한 명령의 미설치 자체는 추정·추론 방식을 바꾸는 이유가 아닙니다.

도표는 연구 맥락 안에서 읽습니다. 변수·사양·축·통계량·집단을 구분하는 짧은 표지만 남기고, 정의와 상세한 방법은 본문이나 README에 둡니다. 구체적인 오독을 막을 때만 짧은 주석을 쓰며 중복 제목과 과대한 글자를 피합니다.

Node.js가 필요하며 Stata 18에서 개발했습니다. `CODEX_MCP_NODE_PATH`로 Node 실행 파일을, `STATA_PATH`로 live help용 Stata 실행 파일을 지정할 수 있습니다. 분석 실행에는 현재 환경에서 허용된 기존 실행 스크립트, Stata 배치 실행 또는 공식 Python 연동 등을 사용합니다. 실행 수단 자체가 없으면 가능한 코드 작성·검토를 진행하고 실제 실행하지 못한 범위를 명확히 보고합니다.

Live help는 작업 폴더 기준의 상대경로로 do-file을 실행하므로 Windows TEMP 경로에 중괄호나 공백이 있어도 경로 설정을 바꿀 필요가 없습니다.

플러그인 갱신 뒤에는 Codex를 새로고침하고 새 작업에서 실제 도구 호출을 확인합니다. CLI 설치 성공이나 파일 readback만으로 실행 중인 앱이 새 MCP를 로드했다고 판단하지 않습니다. 새 작업에서도 초기 연결이 실패하면 앱 로그의 시작 오류를 확인하고, 재시작 후 다시 호출합니다. 연구 코드 작성·실행 확인은 이 연결 확인과 구분합니다.

- [연구 workflow](skills/stata-replication-workflow/SKILL.md)
- [공통 작성 원칙](skills/stata-replication-workflow/references/general-rules.md)
- [실행과 결과 확인](skills/stata-replication-workflow/references/execution-and-results.md)
- [조회·재사용·선택 구획 사용법](skills/stata-replication-workflow/references/command-evidence.md)
- [독립 검토](skills/stata-peer-audit/SKILL.md)

변경이 모인 뒤 해당 transport와 bundle을 확인합니다. 예를 들어 서버·live help 변경은 다음 명령으로 검사합니다.

```powershell
node --test tests/server.test.cjs tests/live-help.test.cjs tests/help-sections.test.cjs tests/optional-evidence.test.cjs tests/plugin_bundle_manifest.test.cjs tests/stata-diff.test.cjs
node scripts/verify_plugin_bundle.cjs
```

이 검사는 호출·원문 전달·설치 구성을 확인합니다. 일반 테스트 실행이 Stata를 직접 실행해 연구 표의 수치·행 구성을 정답과 비교하지 않도록 과거 runtime fixture는 활성 테스트와 배포 묶음에서 분리했습니다. 코드의 가독성이나 연구 타당성은 실제 코드·로그·표·그림을 읽어 판단하며 자동 점수나 합격 판정으로 바꾸지 않습니다.

## 라이선스

자체 작성한 플러그인 소프트웨어에는 [MIT 라이선스](LICENSE)를 적용합니다. 수록 논문 코드·Stata 문서·maintainer 도움말 등 제3자 자료는 비상업적 이용 제한을 포함한 각 원래 조건을 따르며, MIT로 재허가하지 않습니다. 자료별 조건과 출처는 [제3자 고지](THIRD_PARTY_NOTICES.md)에서 확인합니다.
