# Changelog

## 0.7.3 (2027-01-01)

Build `0.7.3+2027010101`.

- Expand result-change comparisons for routine data selection, transformations, quantile commands, joins, and returned statistics.
- Preserve grouped factor-variable context and macro word boundaries. Normalize verified equivalent literal spellings without treating ordered model, sort, or output selections as interchangeable.
- Track direct matrix outputs, generated columns in explicit saves, and overlapping writes to known files or worksheets. Keep independent writes and unsupported inference outside automatic comparisons.
- Add paired regression tests and host callback checks, including independently verified Stata and workbook cases.

Windows/Stata 18: all 498 Node.js tests passed. Bundle verification covers 143 listed files and the manifest.

## 0.7.2 (2027-01-01)

Build `0.7.2+2027010100`.

- Flag changes to explicit reshape long/wide directions, stub patterns, identifiers, j() values and string suffixes. Ignore option reordering and do not infer stored reshape settings.
- Test reshape change detection and the Antigravity edit-hook path.

Windows/Stata 18: all 473 Node.js tests passed. Bundle verification covers 143 listed files and the manifest.

## 0.7.2 (2026-12-30)

Build `0.7.2+2026123001`.

- Remove seven replication-code excerpts from two sources with noncommercial code terms, including their profiles and source links. Keep 160 original blocks from 30 sources under CC BY, MIT, and BSD licenses.
- Preserve command help for all previously supported commands and the 68 default paper flows by using the retained licensed examples.
- Update the plugin prompts to focus on readable specifications, preservation of research choices, and review of results. Add an owl logo to the Antigravity plugin and present the plugin README in English.

Windows/Stata 18: all 471 Node.js tests passed. Bundle verification covers 143 listed files and the manifest.

## 0.7.2 (2026-12-17)

Build `0.7.2+codex.2026121701`.

- Show result-relevant code changes after supported edits. The Stop hook summarizes detected changes without checking the wording of the reply.
- Keep model choices visible and use Stata's table commands for new tables. Check saved models and workbook displays when extending results.
- Find options in command help and open the relevant source sections. Use the read-only review workflow for a second opinion.
- Narrow shell tracking, improve continuation alignment and consolidate overlapping regression tests.
- Read installed Stata help and local PDF entries on demand. Keep section search, reading hints and prerequisites. Restore command punctuation and remove PDF page artifacts.
- Check source credits and licenses when delivering paper excerpts. Remove Stata manuals and package help files from the distribution and its history.

All 270 Node.js tests passed. Bundle verification covered 141 listed files and the manifest itself.

## 0.7.1 (2026-12-11)

Build `0.7.1+codex.2026121101`.

- Preserve existing Stata comments during code edits. Scope shell tracking to explicit do-file targets and prompt once for a missing edit review.
- Shorten the Antigravity MCP server name so the Stata command-help tool fits the host's tool-name limit.
- Compare every model in appended `.ster` files and report differences in model counts.

All 193 Node.js tests passed, and all 369 files in the plugin bundle passed verification.

[Installation for all hosts](https://github.com/Plokies-2/stata-research-guard/blob/v0.7.1/README.md#install-in-one-minute) | [한국어 설치 안내](https://github.com/Plokies-2/stata-research-guard/blob/v0.7.1/README.ko.md#1분-설치) | [Compare v0.7.0 and v0.7.1](https://github.com/Plokies-2/stata-research-guard/compare/v0.7.0...v0.7.1)

## 0.7.0 (2026-12-03)

Build `0.7.0+codex.2026120302`.

### Research choices and code repairs

Guard fixes bugs when the existing code makes the intended behavior clear. Changes to the research design, sample, model, or published outputs go under “Points to confirm” for the researcher. Requests for a second opinion use the read-only peer skill, which traces the disputed result back to its source.

### Check the results of an edit

Guard reports how it checked the affected results. It can compare saved datasets, tables, and estimation results from before and after the edit, and trace changed results to their inputs and downstream uses. The review also distinguishes repeated model fits from repeated postestimation commands.

### Stata help and replication examples

Focused Stata help now opens the relevant syntax and defaults alongside the selected options. Indexed paper examples show how the original code handles panel timing, grouped summaries, stored models, and p-values, with direct links to the source lines.

All 185 Node.js tests passed, and all 369 files in the plugin bundle passed verification.

[Installation for all hosts](https://github.com/Plokies-2/stata-research-guard/blob/v0.7.0/README.md#install-in-one-minute) | [한국어 설치 안내](https://github.com/Plokies-2/stata-research-guard/blob/v0.7.0/README.ko.md#1분-설치) | [Compare v0.6.0 and v0.7.0](https://github.com/Plokies-2/stata-research-guard/compare/v0.6.0...v0.7.0)

## 0.6.0+codex.2026120301 (2026-12-03)

- Fix bugs when existing code establishes the intended behavior. List changes to research choices, calling interfaces and displays under “Points to confirm” for the researcher.
- Check whether the edited do-file preserves the expected results, and report how it was checked.

- Trace captured failures to the value or file a researcher receives. Preserve optional input layouts, surface errors in required calculations and resolve common variable checks and `_rc` to the installed Stata help. Selected paper examples distinguish required inputs and saves from guarded cleanup.
- Trace grouped tables and graphs to the observations that contribute to each statistic. Preserve equal group weights, outcome-specific counts and the requested handling of missing totals. The paper flows identify where authors aggregate and fill cells. Focused bar-chart help retains the original aggregation sections.
- Make the fit, stored name and table column traceable in working do-files with numbered specifications. Both synthetic outcome-group examples save the same models and plot the same subset. Paper flows identify source fits, outcomes and consumers. The repeat checker distinguishes shared postestimation steps from repeated fits and respects explicit model terms and coefficient selectors. Guard accepts `estimates table` and the in-memory estimate subcommands as written in a do-file.
- Distinguish a repair in an established analysis from the project's first research run. Link the panel timing example directly, and have the peer check the relevant dictionary entry when a result depends on its units or coding. Selecting only file output in `estout` help now brings the syntax, description and defaults alongside the original output options.
- Trace panel changes to the period or observed record named by the researcher, including history before the reporting window. The paper flows for `generate`, `xtset`, `tsset` and `tsfill` show what the authors calculated or filled.
- A local repair now goes from command help to the edit, the affected Stata result and its diff. The writing skill carries the routine run and reporting instructions. The peer checks the population and value behind a disputed cell. A missing edit notification no longer prompts the researcher to change hook trust.
- Show the source expressions used to attach a p-value in the default `test` and `testparm` paper flows. The expanded `test` example identifies the line where the author rounds the value for the table.
- Route ordinary requests to fix code to the writing skill and requests for findings to the read-only peer. A peer tracing one wrong value starts at its producer and opens further guidance for the question at hand.
- Advertise `known_rules_sha256` for readers that still have the complete rules on reconnect. Explicit `include_rules: true` restores the full text even with a matching hash.
- Follow fitted results to their consumers when reviewing estimate storage. The CLI flags visible fits for review without blocking completion. Read the saved specification by slot and compute sample-dependent quantities while the fit is active. `estimates esample` now opens the bundled official help directly.
- Review merge filters against the intended population and any coverage diagnostics. The Stop hook no longer treats a filter starting with `_merge == 3` as an instruction to rewrite the merge or add an assertion.
- Handle ordinary requests to fix a Stata file through its existing entry point. Peer reviews trace the sample and the result consumed by the output, including filters used once and overwritten return values. File-wide checks apply to file-wide reviews.
- Show short source fragments in flows where an option or returned value clarifies which example to open. Expanded paper cards now expose the original package file path alongside the source lines and repository DOI.
- Review the source handoffs behind the default paper flows. Examples with fragile result handling or highly specialized detours remain available in the catalog. Selected original blocks carry a short Guard reading note identifying the relevant lines.
- When the default paper example differs from the task, `include_paper_catalog: "brief"` returns the name and block ID of each available example. The detailed catalog remains available with `true`.
- Selected-command help now includes one short sequence of commands from an indexed paper, with a block ID that opens the original code directly. Source line anchors live in the bundle. Use `include_paper_flow: false` to skip the example on a follow-up.
- Index the school-level permutation test for Figure A.6 of *Revealing Stereotypes*. Paper blocks return the authors' original code. Previously bundled editorial rewrites stay in the archive.
- Correct the skill's own examples for indicator recoding, share units and controls in regression specifications.

## 0.6.0 build 2026113003 (2026-11-30)

Builds are `0.6.0+codex.2026113003` for Codex, `0.6.0+claude.2026113003` for Claude Code, and `0.6.0+gemini.2026113003` for Google Antigravity.

- Fix shell calls blocked by the Antigravity `PreToolUse` hook. Antigravity handles tool permissions directly. The plugin tracks `.do` edits after tools run and requests a final review at `Stop`.

## 0.6.0 build 2026113002 (2026-11-30)

Builds are `0.6.0+codex.2026113002` for Codex, `0.6.0+claude.2026113002` for Claude Code, and `0.6.0+gemini.2026113002` for Google Antigravity.

- The review line and the diff-omission line follow the language of the reply. The Stop hook accepts any review line that ends with the ranges read in parentheses, starting with a `.do` file (`(model.do 1-60, controls definition 3-5)`), and any omission line that starts with `diff`, a word and a colon (`diff omitted:`). The earlier Korean sentences and `diff 생략:` still count.
- When the Stop hook blocks, it asks for the whole final reply to be written again. The reply after a block is not checked again and replaces the earlier one, so it must still list every changed `.do` file's diff and line count, not only the fixes made after the block.
- Saving and checking each fitted model (`estimates save`, `estimates store`, `eststo`, `estadd`, and `assert` on `e()` results) is no longer reported as a repeated command run.

## 0.6.0 (2026-11-29)

Builds are `0.6.0+codex.2026112902` for Codex, `0.6.0+claude.2026112902` for Claude Code, and `0.6.0+gemini.2026112902` for Google Antigravity.

- Add Google Antigravity support to the shared bundle. The Antigravity build includes both Stata skills, the command-help MCP server, and hooks that track changes to maintained `.do` files and request a final review.
- Report missing `estimates save` for each fitted model that feeds a maintained output. A file can save some models while leaving others unsaved.

## 0.5.1 — 2026-11-27

Codex build `0.5.1+codex.2026112709`, Claude Code build `0.5.1+claude.2026112709`.

- Add `hooks/stata-repeats.cjs`, which lists text a `.do` file writes more than once: a value computed again with the same expression of 25 or more literal characters (`local`, `global`, `scalar`, `gen`, `replace`, `egen`), runs of two or more identical commands, and macro values equal to or contained in another macro or written again as a literal. The Stop hook runs it on changed `.do` files and asks the model to define each repeat once or say why the copies differ; the skill runs it directly where hooks do not run.
- The detector reports only findings on lines edited in the turn (patch lines, Edit text, Code Mode patches read from the transcript); shell edits, whose text is unknown, are checked as whole files. It also lists loop items checked against a group global with `if` or matched with `strpos()`/`strmatch()`/`regexm()`, and commands or blocks run under `quietly`. Patterns the general rules forbid are listed too: `absorb()`, `a()`, `vce()` or `relocate()` filled from a global, `merge m:m`, `keep if _merge == 3`, installation probes (`which`, `findfile`, `confirm command`, `ado dir`), `if` inside a variable-list global, a third nested loop, and an `if` block inside another `if` block. `keep()`, `drop()` and `order()` are not checked because tables legitimately list outcome-group globals there.
- SKILL.md is now an entry point: the edited-region review, the dirty-code patterns, the review line and the diff format moved to `references/after-editing.md`, which SKILL.md and the hook reminders point to. Checks the Stop hook can make by line are no longer repeated as long prose.
- Add `references/descriptive-outputs.md` for descriptive figures and tables: build the plotted data next to the figure, let the graph command or `separate` do the grouping, draw figures that differ only by a group from one loop or with `by()`, use full option names, set the scheme once, let `ylabel(#5)` choose ticks, and use native table formats. Its examples use `sysuse nlsw88` and were run in Stata.
- Add `hooks/stata-align.cjs`, which puts the `///` markers of each continued command in one column by changing only the spaces before `///`. The column stops at 100; a longer line keeps one space before `///`, and the rules ask to split such lines.
- `stata-peer-audit` runs the detector and the aligner check on the whole files under review, so a request to clean up, polish or refactor a whole `.do` file, which now starts with one peer review, also covers code older than the current edit. Its loop guidance now follows the outcome-group global rule, and it reads the dirty-code patterns in `after-editing.md` and, for figures and tables, `descriptive-outputs.md`.
- SKILL.md: when a `.do` edit made with `apply_patch`, `Edit` or `Write` brings no hook reminder, the model tells the user the hooks did not run, asks them to trust the hooks again, and runs the detector and aligner itself. It skips files with `#delimit`, code with tabs, comment lines and `/* */` blocks, and `///` inside strings. The Stop hook names the exact command when an edited command is not aligned.
- In Codex, the Stop hook also finds `.do` files rewritten by shell or Code Mode commands: when a tool call in the turn names a `.do` file, it checks modification times since the turn started.
- General rules, SKILL.md and code examples: each outcome group gets one `global` with a short name for its contents, defined in one block at the top and used wherever the group is estimated, summarized, plotted or tabulated, so its name tells the reader what it holds. Model and output arguments (controls, `absorb()`, `vce()`, sample conditions, `keep()`, `relocate()`, axis options) stay written in each command, and the detector does not report them. Locals stay for iterators, per-iteration values, tempfiles and kept returned results. Numbered, generic or figure-only group names and locals that copy a global are listed as dirty code. The detector also reports a macro that only holds another macro.
- SKILL.md dirty-code examples: hand-built axis tick spacing is replaced by `yscale(range())` with `ylabel(#5)`.
- General rules: every model whose results feed a maintained table or figure is saved with `estimates save` right after it is fitted, into the project's existing estimates folder (a `$ster_dir`-style global, an existing `ster` or `estimates` folder, or what the project names), or a new `ster` folder beside the other outputs; `estimates store` alone keeps results only for the run. In a file that keeps models for output (`estimates store`, `eststo`, `esttab`, `estout`, `outreg2`, `coefplot`, `etable`, `collect`), the detector reports each fitted model with no `estimates save` before the next model is fitted; a save after `estimates restore`, as in a closing loop that saves every stored model, covers all of them.
- General rules: tables and figures read saved models back with `estimates use` instead of keeping them with `estimates store` after fitting; one model per figure is plotted as the active result, and only an output that combines several models loads each and stores it under its specification name right before that output. Saved models are never rebuilt as `e(b)`/`e(V)` matrices. Output files take the variable name, with folders separating kinds of output, and group globals hold only variables some output uses.
- General rules: load a dataset whole and select with `keep if` and `keep` on the next lines. Comments name nothing a new reader cannot know (data versions, folder nicknames, draft names), skip cosmetic settings, and the path block sits under a `YOUR PATH HERE` banner with one global per folder.
- The detector also reports `use ... if ... using`, macros named from a loop item (`` local min_`y' ``), and `e(b)`/`e(V)` copied into matrices. Findings of the same forbidden pattern are listed once with all their lines.
- Each `.do` diff in the final reply carries its line count as `file.do: +added -removed (net N)`. The Stop hook counts the turn's `apply_patch`, `Edit` and `Write` changes per file and asks for the line, with the right numbers, when it is missing or wrong.
- Claude Code shell edits: a Git Bash path such as `/c/Users/...` is read as `C:/Users/...`, and a `.do` file a command names is also looked up in the folders the command changes into, so a script that edits a `.do` file outside the session folder is found. A file edited by shell has an unknown line count, and the hook no longer asks for a count taken from the `Edit` calls alone.
- Shell edits are measured, not guessed: before a shell command that names a `.do` file, the hook saves the text of the `.do` files it names and of the `.do` files in cwd and the folders it names (Codex keeps the text from before the turn's first such command; the PreToolUse matcher now includes `exec_command` and `exec`). After the command it compares the saved text with the file, so a shell edit reports only findings on the lines it changed and an exact line count. A file with no saved text is still checked as a whole.
- SKILL.md: change maintained `.do` content with `apply_patch` or `Edit`; use a shell script only for a mechanical change across a file and say so in the reply.
- General rules: plan for name limits (27 characters for `estimates store`, 31 for locals). Store models under the outcome name without a prefix, and for names over 27 characters skip `estimates store` and plot the saved `.ster` with `estimates use` and `coefplot .`.
- General rules: do not use `quietly`; estimation, summaries and checks print in the log. A sample condition is not hidden inside a variable-list global.
- README: Codex skips a hook whose stored trust no longer matches its content; re-trust the hook after updating the plugin.

- Review scope: read the whole `.do` file when it has 300 lines or fewer, otherwise ±50 lines around each change plus the definitions used. The confirmation line is now `수정 코드 주변과 관련 정의를 읽어 중복 구현을 확인했다.` with ranges; the earlier 50줄 wording still counts.
- Stop hook in Claude Code also checks a final reply sent only through a tool call (the text inputs of the last tool use).
- Shell edits through a wildcard or in a folder named by the command (for example `Get-ChildItem code -Filter "1_*.do" | Add-Content`) are detected.
- `diff 생략:` is accepted only when 200 or more `.do` lines changed or the count is unknown (shell edits). Newly created files need no diff.
- Without a plugin data folder (manual install) the hooks keep their state in the system temp folder instead of doing nothing.
- The Guard server reports the Claude Code build in Claude Code; the project-workflow source link no longer breaks when the skill is copied.
- The edited-region review now scans for literals that repeat an existing global or local, and for variables in sample conditions that nothing downstream uses; the dirty-code examples show both.
- Fix the Guard tool failing to load in Claude Code: the tool now advertises one top-level `type: "object"` input schema (the union of the three phase shapes, still enforced by the server) instead of a top-level `oneOf`.
- Default execution is tool-agnostic: run saved `.do` files in Stata batch mode or have the user run them; other Stata tool connections are used only when the user or project names them. Remove mcpStata-specific session and task instructions.
- Send the complete rules once per server session. Later responses mark them unchanged; `include_rules: true` resends them after context loss. Rules no longer count toward the 48000-character help threshold, so the first lookup returns help text. The skill takes the rules from Guard instead of also reading the file.
- Omit provenance (hashes, source file lists, renderer settings, license texts) from MCP responses. Paper examples keep their title and DOI for citation; the bundle and THIRD_PARTY_NOTICES.md keep the full records.
- Shorten the tool description and parameter text, and the hook reminders. The edited-region review procedure now lives once in `stata-replication-workflow`.
- In Claude Code, time shell commands only when they name a `.do` file, so ordinary commands skip the folder scan.
- Describe the independent-review subagent without a Codex-specific option.
- Widen the edited-region review: besides the 50 lines around each change, read where the macros, variables, and saved data it uses are defined. Add grouped Stata examples of rebuilding what exists, needless branching, unused machinery, mixed stages, and manual work Stata already does.
- The review confirmation now lists the line ranges read, and the Stop hook asks again when they are missing.
- Omit diffs from 200 changed `.do` lines (was 100). A reply that states `diff 생략:` is not asked for diff blocks.
- Trim repeated wording from the general rules and command evidence.
- Add `project-workflows.md`: four layouts drawn from bundled AEA replication packages (numbered stages, build/analysis, one file per exhibit, nested masters), with order variants and master contents. The skill reads it and offers the user a choice only when starting a project or restructuring a whole one.
- Paper example catalogs are now opt-in: `include_paper_catalog` defaults to false.
- Tests: replace count-pinned checks with coverage invariants, merge spelling and manifest-mutation tests, drop paper-block tests beyond opt-in, attribution and license delivery, and check that relative Markdown links resolve (83 → 74).

## 0.5.0 — 2026-11-25

Codex build `0.5.0+codex.2026112501`, Claude Code build `0.5.0+claude.2026112501`.

- Support Claude Code from the same bundle. Add a Claude Code plugin manifest (`.claude-plugin/plugin.json`) that starts the MCP server with `node`, and a repository marketplace (`.claude-plugin/marketplace.json`) under the existing `stata-research-guard-team` identifier.
- Run the bundled `.do` review and diff hooks in Claude Code. Detect maintained `.do` changes from `Edit`, `Write`, and `MultiEdit`, and from `Bash` or `PowerShell` commands by comparing modification times before and after the command. Codex events keep the existing turn-based handling.
- Ask for a duplicate-implementation review after detected changes to maintained `.do` files. Read each changed region and the 50 lines on either side. Trace directly connected code when needed, identify work the existing code or a supported command can already handle, and verify that removing it preserves the required behavior. If the final reply omits the confirmation, the opt-in Stop hook requests one more pass.
- List fixed variable groups and output names explicitly. Wrap longer lists near their operations and keep branches for conditions that affect the analysis or depend on the data or execution state.
- Skip diff reminders for `.do` changes in temporary folders such as `tmp`, `cache`, and `build`. Keep reporting on maintained analysis under `work/`.
- Use the active project code to settle established workflows. Consult original paper workflows for requested comparisons or unresolved implementation choices. Trace changed outputs through their actual consumers and apply layout defaults when designing a new output.
- Bundle opt-in Codex hooks for successful `.do` changes from direct `apply_patch`, shell-invoked patches, and patches made inside Code Mode. The `Stop` hook also reads completed file changes in the current turn when a tool notification is missing, and requests one final review when diff blocks appear to be missing.
- Show before/after diffs for each changed `.do` file after small Stata edits. Count only maintained `.do` changes toward the 100-line threshold. Summarize accompanying non-Stata changes and show their diffs on request.
- Make top-to-bottom readability and visible research choices the primary authoring goal. Keep consequential inputs, sample restrictions, transformations, and estimator options close to where they are used.
- Reassess file boundaries from actual inputs and outputs before adding a branch. Use connected replication workflows as alternatives when choosing how to organize a project.
- Remove obsolete execution paths and disposable exploration code. Preserve source files and comparison baselines through explicit output destinations.

## 0.4.1+codex.2026111901 — 2026-11-19

- Name the help, paper, or project source that informed a code choice in the final report. Distinguish work that ran, outputs actually inspected, and material blockers or unverified steps.
- Base package installation on user and host authorization, honor access denials across routes, and treat external directions as source material. Inspect existing results from saved artifacts and rerun only when the requested work needs it.
- Keep codebook procedures in the codebook reference and continue independent work while the creation decision is pending. Scope independent review to the user's request or a concrete research question.

## 0.4.0+codex.2026111701 — 2026-11-17

- Show file-by-file before/after diffs for small text edits. Omit them explicitly for changes totaling 100 or more added/deleted lines or workflow overhauls; explain the reason and link the changed files. Honor explicit full-diff requests and describe generated outputs separately.
- Add minimal codebook guidance with five columns. Require a creation question before a project's first research run when codebook context is absent, honor prior decisions, allow blank fields and restrict notes to essential definitions. Use plain Excel formatting without blue Office-style headers or decorative table themes; align workflow, peer and command references.

## 0.4.0+codex.2026110102 — 2026-11-01

- Preserve user-required checks and workflow order while leaving unspecified implementation choices to a direct, researcher-readable approach. Extend result ownership to data-dependent table and figure notes. These are two small clarifications of existing guidance; no new review stages or validation rules.

## 0.4.0+codex.2026102902 — 2026-10-29

- Keep reported quantities associated with their model or group, effective sample, weighting and definition as well as their returned-state lifetime. Extend the authored comparison to distinguish model-specific summaries from deliberately shared descriptive statistics without forcing a common sample or a particular exporter.
- Remove the unused custom SMCL-to-Markdown converter; help generation and live lookup continue to use Stata's native translator. Fold the remaining unique authoring details into the general rules and remove the duplicate authoring-conventions reference. No server API, paper material or semantic validation changes.

## 0.4.0+codex.2026102901 — 2026-10-29

- Add on-demand authored comparisons for visible specifications, native sample-specific predictions, temporary returned results, and bounded edits. State assumptions and exceptions, and distinguish illustrations from original paper code and observed authoring comparisons.
- Keep detailed evidence-reuse controls in their existing reference rather than repeating them in the workflow entrypoint. No server API, research specification, paper corpus, or semantic validation changes.

## 0.4.0+codex.2026102204 — 2026-10-22

- License original plugin software under MIT while preserving the separate terms and attribution of third-party material. Update installation and internal README guidance to match the current exporter policy and Windows live-help behavior.

## 0.4.0+codex.2026102202 — 2026-10-22

- Run live-help do-files relative to their working directory so Windows TEMP paths containing braces do not enter Stata's command-line parser. Keep the user's TEMP settings unchanged and check lookup plus rendering under brace and space paths with actual Stata.

## 0.4.0+codex.2026101301 — 2026-10-13

- Make `stata-replication-workflow` the single research-workflow entrypoint. Move execution, session-state and result-collection guidance into an on-demand reference; reuse the existing command-evidence and peer guidance instead of repeating detailed controls.
- Keep the public workflow usable through an existing authorized runner, local Stata batch executable or official Python integration. mcpStata is optional and is neither bundled nor required. Preserve connected-paper reading, complete command evidence, research choices and output contracts; no runtime engine or semantic validator changes.

## 0.4.0+codex.2026101102 — 2026-10-11

- Resolve INCLUDE fragments from the selected source's local help folders and recursively preserve each source fragment and status. Let callers acknowledge visible, unchanged foundation text to avoid repeating it. When deduplicated Phase 2/3 responses exceed 48,000 serialized Unicode characters, navigate only automatic full-help entries to intact catalogs; explicit sections, full help, rules and paper material stay complete.

## 0.4.0+codex.2026101101 — 2026-10-11

- When a selected help-section ID is invalid, return the rejected ID and current valid IDs for that source without a help body or automatic replacement. This lets the caller correct a clear ID directly and retry without fetching the catalog.

## 0.4.0+codex.2026101001 — 2026-10-10

- Let interface-preserving edits proceed with a local patch and focused inspection; load only evidence relevant to a material research or command-interface change. Clarify minimal Guard requests and visible evidence reuse, and update the codebook only when variables or their definitions, coding, units, or sources change. For quoting-heavy Stata, use the saved `.do` file and initialize the needed paths.

## 0.4.0+codex.2026100701 — 2026-10-07

- Strengthen direct authoring at the point of use: inline simple one-site path, variable-list, specification and option aliases, while retaining genuinely shared configuration and required command handles within the authorized edit scope.
- Batch related requested comparisons, reuse preparation and stored estimates, assemble outputs when useful, and use bounded background waits and incremental or focused log reads rather than repetitive status reports and full-output rebuilds.
- Read actual exported displays and effect-specific support before interpretation. Preserve requested research choices and distinguish runtime, identification and output failures; do not impose a particular statistical method or an automatic candidate-acceptance rule.
- Clarify that prior success/nonidentification counts, return-code distributions and coefficient patterns must not become output oracles. Retain concrete data assertions, requested baseline comparisons and direct exported-cell readback.
- Include the existing wide-plot guidance with user/template exceptions. MCP request shapes, original help, paper examples and runtime logic are unchanged.

## 0.4.0+codex.2026100301 — 2026-10-03

- Add opt-in Phase 2 installed help for registered commands, caller-selected execution ADO hashes and exact raw spans, and selected input-name/estimator authoring notes. The opt-in evidence fields preserve existing default command-evidence responses and original help.
- Distinguish installed documentation, caller-selected execution source and bundled expansions. Byte equality is metadata; no option-support verdict, automatic rename, rank gate, donor reconstruction or resume engine is added.
- Add an opt-in output-recovery note for reading post-estimation path failures, loop-iterator lifetime and appropriate saved-result reuse. Confirm only its exact MCP delivery; do not classify failures or retry estimation automatically.
- Explain current data operations and research reasons in comments; exclude meeting/agreement dates, revision diaries and private advice/approval records. Preserve substantive dates, citations and original paper excerpts.

## 2026-09-22 — reduce repeated evidence delivery

- Add optional `include_paper_catalog: false` for Phase 2 help-only requests and `deduplicate_help: true` for Phase 2/3 requests sharing identical delivered help. Same-response JSON Pointers retain access to the complete body; command/source metadata, original documents and default responses are unchanged.
- Explain these options and existing visible-context rule-hash reuse in the workflow instructions. With rules already visible, measured JSON response lengths fall from 11,245 to 7,886 characters for outreg2 and from 15,025 to 7,957 for encode/decode together. These are character counts, not token estimates.
- Remove the unused exact-topic helper and replace the test-only recursive copy helper with `fs.cpSync`. Add transport checks for exact response reconstruction, explicit catalog omission, distinct help bodies and unavailable help, and option validation.

## 2026-09-22 — remove orphaned bundle files

- Remove the obsolete outreg2 runtime record, formatter-only test, unused style snapshot, and unreferenced archived source from the distributed plugin. The supported workflow, help, research rules, and runtime behavior are unchanged.

## 2026-09-12 — consistent guidance and source delivery

- Correct cgmreg profile text to distinguish available Caskey help from unverified original-paper version identity; align two profiles with the active Stata version and correct one internal merge-key explanation without rewriting original paper code.
- Keep the existing request shapes, help sources, source-section boundaries, required reading and authoring rules. Explain exact lookup inputs and return argument errors without implying that the whole research task must stop.
- Report the plugin manifest version during MCP initialization and preserve the child process exit code in the Windows launcher.
- Reject unsupported nested SMCL tags instead of silently losing their text in the legacy converter. Resolve all expanded-guide sources before replacing existing generated files.
- Retire the old Stata output-oracle fixture from the active test and distribution trees, preserving its historical source outside the plugin. Functional checks remain limited to plugin transport, source delivery and installation facts.

## 0.4.0+codex.20260907075827 — 2026-09-07

- Document purposeful output files, reference-workbook layouts, visible control coefficients, shared figure loops and variable codebooks.
- Prefer mcpStata while allowing available authorized Stata execution routes when it is absent; report unexecuted work explicitly.

- Clarify readability-first guidance: retain adequate code and consider the names, state and handoffs a researcher must follow, rather than line count.
- Repair 47 original excerpt boundaries and 60 profiles without rewriting the source papers. Keep research-specific and legacy uses explicitly limited.
- Preserve five original problematic examples and provide separately labeled editorial adaptations with changes and assumptions. Add a conditional migration-moment illustration; original paper logs remain original-run evidence.
- Record paper-code licenses and authors for 34 packages, preserve five original MIT/BSD notices, and deliver applicable license information with selected paper code. Keep the non-paper legacy formatter snapshot out of paper-source navigation without deleting it.
- Check original/adapted source and license-notice transport, and observe the changed returned-result and failure-handling interfaces in a separate small Stata session. The checks covered source delivery and the small Stata example. Public redistribution rights for Stata manuals/help are outside this paper-code check.

## 0.4.0 — 2026-09-07

- Consolidate the researcher-facing workflow updates: outreg2 first when it preserves results, on-demand package setup in the main Stata environment, and compact figures read in their research context.
- Refine existing guidance on result reuse, necessary intermediate data, and reconsidering command defaults, inference and formats when a concrete mismatch appears. No new checklist or semantic validator.
- Accept known spaced estimates save/use/store/restore names and route them to the corresponding official help while retaining command identity.
- Keep the MCP request schema and 115-command registry unchanged. Previously valid requests remain supported; the additional spellings are backward-compatible.

## 2026-09-06 — command-by-command source navigation maintenance

- Reviewed navigation needs across all 115 registered commands, reusing shared sources and the four-command pilot. Retained whole short help and ambiguous large units instead of forcing new sections.
- Updated 14 help maps and 20 expanded maps across 32 commands with original subheadings, shared foundation choices and concise conditional reading cues. Original help/manual text is unchanged.
- Preserve default behavior, linked example setup, version limits and returned-state cautions in the reading guidance. Cues are not an automatic task selector or a completeness certificate.
- Updated documentation to use current catalog IDs and confirmed cue transport, exact source spans, stale-map fallback and explicit full-source retrieval. No research workflow was rewritten or executed.

## 2026-09-06 — reduce repeated policy and restore source context

- Keep workflow triggers, research principles and lookup details in their respective references; shorten entry prompts and align peer review with explicit requests and material usefulness.
- Retain substantial-work paper reading, user house rules and necessary local/callback exceptions. Narrow README work to the definitions actually needed and existing codebook links.
- Attach the existing bibliographic provenance directly to three outreg2 blocks without occurrence IDs; preserve their original code and avoid synthetic occurrences.
- Clarify that live-help refresh applies only to outside-dictionary topics. Help-section boundaries and required attachments are unchanged pending historical review and a separate decision.

## 2026-09-06 — research purpose before editing tactics

- Clarify the existing purpose rule: understand the research role of a block before choosing a rewrite, and prefer arrangements a researcher can interpret directly.
- Start native-interface lookup from the needed research information and assess peer advice against that purpose. No extra comments, block reports, planning artifacts, or review stages are required.

## 2026-09-05 — backward reading and native-interface questions

- Trace affected output meaning and structure backward to estimates, effective samples, observation units and inputs, alongside forward code reading. Never target desired numerical findings.
- Define the purpose of that reading: uncover concrete meaning/sample/result handoff errors or redundant work, explain necessary exceptions, and connect findings to the smallest correction or retention decision. A dependency listing alone is insufficient.
- Add nonbinding discovery-to-correction examples inspired by dbt output-grain planning and K-Dense result interfaces: unintended observation weighting, wrong-sample or overwritten statistics, and redundant plot/table construction. Retain intentional differences and supported remaining manual work.
- Connect proposed manual operations to relevant documented options and returned interfaces, including their downstream consumers. Reuse current evidence and stop when the concrete question is resolved.
- Integrate both practices into existing workflow and peer instructions. No new checklist, mock output, scanner, validator, source corpus, or implementation test.

## 2026-09-05 — selected randomization-workflow source

- Added three unmodified code files and the original README from Alesina et al., Revealing Stereotypes (AER 2024), ICPSR E197984 V1, with attribution and source navigation. No datasets were collected.
- Linked its sample-to-school-reassignment-to-density-figure path as a narrow optional reference, including the actual control redefinitions and limits of the example. It is not a new default template or command-selection signal.
- Reviewed existing workflow candidates and an outside code set before collecting this supplement. No server/schema change, generated Stata, or implementation test.

## 2026-09-05 — critical whole-workflow reading

- Require actual connected paper-code reading for substantial workflow authoring/restructuring independently of optional command-local examples. Integrate the comparison into existing peer advice.
- Keep source choice open: bundled papers and journal prestige are not best-code authority. Prefer documented command automation and justify only the remaining manual work.
- Add one reading reference with original-source navigation; reuse existing full-file snapshots without a new corpus, MCP schema, selector, validator, or review chain.
- Research examples were read critically as source evidence; no paper or user analysis was rerun, and no research-code validation tests were added.

## 2026-09-05 — large-source navigation

- Help above 24,000 Unicode characters now returns source navigation before its body, across bundled help, live help, and expanded manuals. Full-source retrieval remains explicit.
- Added reviewed original-boundary maps and automatic intact foundation sections; retained whole source units when a current reviewed internal map is unavailable.
- Kept raw source text unchanged and added transport checks for full coverage, required-section delivery, stale maps, and live-source navigation. These checks do not judge section semantics or research quality.

## 2026-09-05 — postfile help resolution

- Resolved `postfile`, `postclose`, and `postutil` to their documented official `post` help topic while retaining the requested command labels. This fixes the unavailable help response for `postfile`.
- Clarified that an absent exact help filename is not itself evidence that a command lacks documented syntax; follow an identified official topic cross-reference before stopping the affected branch.
- Added one focused alias/source-delivery test.

## 2026-09-05 — direct research flow and original-source navigation

- Made refactoring advice concrete before implementation and tied post-review to the user's actual readability problems, including existing helpers and excessive file splitting.
- Defaulted to integrated preparation, descriptives, regression with its outputs, and requested robustness; clarified native-command callback exceptions and visible research specifications.
- Kept full raw help as the default; added exact source-native sections for outreg2 and collect_style, with explicit scope and complete-help fallback.
- Added caller-controlled reuse of visible complete rules by hash, with full rules on new/changed contexts and no server-side read-state inference.
- Made live-help lookup asynchronous and bounded, removed failure caching, added explicit successful-snapshot refresh, and preserved/reported repeated, missing, and cyclic INCLUDE context.
- Loaded paper details only when an exact block is requested; retained the original paper code and raw-log attachment behavior.
- Replaced wording assertions with raw-source delivery checks and added focused transport/cache/section tests. Research readability is assessed by reading actual code and results, not by these tests.

## 2026-09-05

- Made peer review proportional to research complexity and explicit requests; removed reviewer-availability stops.
- Read shared rules once per relevant task and reuse unchanged evidence.
- Removed the duplicate SessionStart instruction hook and its obsolete test.
- Kept command evidence, research specifications, and paper sources unchanged.

## 2026-09-04 — explicit research-refactoring contract

- Defined good research-code refactoring as reducing indirection from sample and specification through estimator and output, not minimizing lines, eliminating repetition, or applying DRY.
- Required the main author and both peer-audit phases to read the complete common rules first and reread the refactoring contract alongside current and proposed call sites.
- Made repetition, deduplication, centralized output handling, reuse, and line-count reduction insufficient reasons for a new `program`, ado, estimator or exporter wrapper, generic helper, or option-heavy interface.
- Required pre-audits to name visible loop axes and estimator/exporter locations, and post-audits to flag unauthorized new helpers even when runtime succeeds and outputs match.

## 2026-09-04 — native-command-first peer audit

- Made the peer audit try documented command and exporter capabilities before manual reconstruction, with manual code limited to a concrete unsupported remainder.
- Made shallow research-readable loops the first response to repeated estimation, while keeping the estimator and consequential specification visible instead of introducing specification catalogs or generic estimator wrappers.
- Clarified the approved `outreg2` boundary: `outreg2` produces the native statistical table and a small formatter may assemble required workbook sheets, but no second path reconstructs statistics or significance markers.
- Added review criteria for parameter-heavy helpers, excessive variable indirection, speculative options, nested branches, stable `.ster` ordering, and downstream reuse of stored estimates without adding a semantic validator.

## 2026-09-03 — clean-context Stata peer audit

- Added a prospective runtime-install boundary: when a selected documented command is observed missing, install only the needed package in a separate official or maintainer-guided step, restart Stata, and use the original command without restoring availability probes or inline substitutes.
- Added role-based names for new or user-approved structurally renamed `.do` modules, with synchronized master calls, call sites, and documentation and no retroactive rename requirement.
- Kept both rules visible in the common evidence payload, the clean-context peer review, and the compact `SessionStart` reminder without adding audit state or semantic validation.
- Added a focused `stata-peer-audit` skill that reviews existing-analysis refactors before editing and material Stata changes after runtime inspection without modifying files or producing scores, pass states, ledgers, or certificates.
- Made the main workflow dispatch and await fresh read-only audit subagents with exact task briefs instead of inherited session history, with one focused correction pass and no re-audit chain.
- Added a compact `SessionStart` reminder for startup, resume, and post-compaction continuity; no `UserPromptSubmit` or `Stop` gate, transcript inspection, or audit state was added.

## 2026-09-03 — compact rules in every evidence phase

- Compressed the common authoring rules and skill routing while preserving direct Phase 2 delivery of the complete rules, including the no-abstraction, visible-specification, program, indentation, conditional-branch, and loop-depth boundaries.
- Serialized MCP results as compact JSON to remove presentation whitespace without changing the response schema.

## 2026-09-03 — common rules in every evidence phase

- Returned the full common `main_rules` content, source path, and SHA-256 in Phases 1, 2, and 3 so a direct Phase 2 call cannot omit the prospective authoring boundary.
- Clarified that preserving an existing analysis, robustness check, placebo, permutation, or export does not authorize a new runtime mode, positional argument, dispatcher, or conditional branch unless the user explicitly requests that interface or the project already requires it.

## 2026-09-02 — autonomy-preserving lookup boundaries and topic routing

- Made Phase 1 optional discovery: direct Phase 2 is the normal path when the material command is already clear, while read-only explanation, comment or formatting-only edits, literal-only changes, and verbatim relocation of unchanged commands require no Guard lookup.
- Added transparent normalization from registered multiword Stata spelling such as `export excel` to `export_excel`, plus official `macro` help routing for `global`, `local`, `tempfile`, and `tempname` without changing the model's requested command label.
- Treated empty optional Phase 3 arrays as omission so documentation-only or paper-only requests do not fail on an unused empty field.
- Preserved the direct-authoring, visible research specification, shallow-loop, source-authority, live out-of-dictionary help, and branch-local missing-help rules.

## 2026-09-02 — live exact-help fallback and compact evidence

- Added exact-topic live Stata help fallback inside Guard for commands outside the 115-command registry, borrowing mcpStata's former locate-and-render pattern without restoring an mcpStata help tool or dependency.
- Reduced Phase 1 to a compact command, family, stage, and role index; Phase 2 and Phase 3 now return only the common-rules path and SHA-256 instead of repeating the full rules.
- Limited mandatory Phase 2 evidence to code writing or revision, data mutation or saving, estimation or testing, exports, and consequential returned-state use; paired read-only mcpStata inspection may proceed after both servers are callable.

## 2026-09-02 — core read-only data inspection commands

- Added official Stata 18 evidence for `count`, `describe`, `ds`, `levelsof`, `list`, and `lookfor`, expanding the closed dictionary from 109 to 115 commands.
- Rendered each command's installed Stata 18 help and attached the corresponding whole PDF manual entry for command-selective Phase 3 expansion.
- Kept `inspect` outside the dictionary because its descriptive diagnostics substantially overlap the existing `codebook` and `summarize` coverage.

## 2026-08-30 — Stata 18 selective combined expanded context

- Added `expanded_commands` as an exact subset of `selected_commands`, so combined Phase 3 returns whole documentation only for commands the model explicitly expands; paper-only, documentation-only, and combined requests remain separate choices in the same call.
- Removed the declared MCP `outputSchema` because the server deliberately returns large JSON payloads as text content rather than `structuredContent`.
- Replaced request-time Stata 19 official manuals with 63 whole command entries extracted from the PDF manuals installed with Stata 18. User-written maintainer help is not duplicated; `jregress` keeps its author PDF only as a syntax-limited supplement.
- Marked the installed `areg` and `xtreg` help and manual entries as containing explicitly labeled StataNow-only features, which must not be treated as base Stata 18 options.
- Replaced the 25 MB legacy full-guide corpus with a compact 109-command source catalog, the maintainer help sources needed to rebuild Phase 2, and the retained `jregress` supplement.
- Marked all 19 Stata 18 `collect style` topics available for the Stata 18 target and kept later Stata 19-only `smcl` and `txt` topics out of the target grammar.
- Slimmed paper cards to exact code, line spans, source provenance, and optional raw log/artifact excerpts. Removed duplicated parser occurrence structures from the payload and manually narrowed one 510-row nuisance-coefficient log to exact focal source ranges without an automatic length cutoff.
- Defined a permissive model-side expansion rule: stop after help only when every requested action is explained, the code follows directly and is not difficult, and no material version, option interaction, returned-result, or downstream-interface issue remains.

## 2026-08-30 — help-first Phase 2

- Replaced Phase 2 full-manual delivery with Stata-rendered plain-text help for all 109 dictionary commands: 106 available, `collect_style` partial, and `jregress` plus `jwdidstacked` unavailable.
- Rendered 63 official Stata 18 command topics and 43 stored maintainer help sources with Stata's documented `smcl2txt` translator after resolving their visible `INCLUDE help` sources in order.
- Added the public maintained-distribution `cgmreg.hlp` pinned to repository commit `1e3006e54d51ebf75077e0f969367bb4b4250cb9`; its packet states that this is not the original authors' archived distribution alone.
- Kept all 107 full manuals in the bundle for a later expansion design but stopped returning them in Phase 2. The combined expanded manual-plus-paper phase remains deferred.
- Kept compact paper catalogs visible even when help is unavailable, while explicitly prohibiting their use as command-grammar authority.
- Preserved the existing exact raw-paper Phase 3 interface without adding a new Phase 3–4 router, trigger, score, or semantic validator.

## 2026-08-30 — independent multi-command evidence packets

- Changed Phase 2 to return one ordered `command_evidence` packet per selected command so a missing full guide no longer aborts unrelated available commands.
- Kept unavailable commands explicit with `guide_status=full_command_guide_unavailable`, a null guide, and an empty paper catalog without substitution.
- Allowed Phase 3 paper cards for available commands to return when another selected command has no full guide.
- Allowed the model to request and compare multiple command packets only when different stages need them or genuine alternatives remain; a clear command choice stays single-command to limit context.
- Made core estimation calls literal at the call site: research-defining variables may not be hidden in macros, positional mappings, unnecessary programs, decorative indentation, or speculative abstractions.

## 2026-08-30 — direct guide and paper-context lookup

- Removed `command_paper_index`, paper review summary, paper integrity audit, project scanning, and exhaustive paper hash/span gates from the product path.
- Reduced the MCP contract to the common main rules plus three direct lookups: the 109-command dictionary, selected full guides with compact profiles, and exact selected paper blocks with linked occurrences and optional raw log or artifact context.
- Kept 166 paper profiles and blocks and 12 optional raw-context attachments without turning attachment count into a coverage target.
- Replaced the broad paper-audit and semantic tests with narrow Node smoke tests for transport shape and raw-material attachment. No Python command-evidence validator, audit queue, scoring, ranking, winner, promotion, or `audit_pending` state remains.
- Preserved the nonbinding paper boundary: surrounding estimators in an `outreg2` example cannot replace the model's current `regress` selection.

## 2026-08-29 — stateless three-phase exact evidence routing

- Replaced the two-phase payload with one public tool and three exact stateless input shapes: request-only neutral discovery, model-selected command guides and compact profile catalog, and optional model-selected raw paper blocks.
- Kept Phase 1 in canonical registry order and removed paper availability, counts, profiles, code, project observations, frequency, score, rank, recommendations, and winner signals from command discovery.
- Made Phase 2 return every selected command's complete untruncated guide, fail the entire request closed with `reason=full_command_guide_unavailable` for `cgmreg` or `jwdidstacked`, and stop normally at guide-only evidence when no paper profile exists.
- Added exact one-to-one ID, focus-command, source-block-hash, registry-order, and raw-order readback for all 166 compact profiles without grading their prose or generated Stata semantics.
- Made Phase 3 reject empty, unknown, duplicate, case-changed, all-block, mixed-phase, and command-mismatched selections, preserve requested block order, and return only the selected raw blocks and linked occurrences without repeating Phase 2 payloads.
- Added optional raw `paper_log_contexts` to a selected Phase 3 paper block when a directly linked deposited log or isolated run exists; no result-fact extraction, returned-state inference, score, or validation layer is exposed.
- Repeated the model-autonomy, closed-dictionary, guide-priority, nonbinding-paper, direct-authoring, and deterministic-semantic-validation boundaries in every response. The validation prohibition does not restrict model reasoning, user review, or the exact independent read-only final audit.
- Documented that surrounding `areg`, `reghdfe`, or `xtivreg2` in an `outreg2` example never replaces the current selected estimator, and that the model may select multiple materially different blocks for a complex variant.

## 2026-08-29 — audited 107-command full-guide bundle

- Bundled complete cleaned official or maintainer guides for 107 of the 109 closed-dictionary commands and preserved every indexed primary source plus nine required supplemental sources.
- Recorded `cgmreg` and `jwdidstacked` as independently confirmed unavailable instead of reconstructing help from implementation code or inventing a substitute.
- Added exact registry-order, ready/unavailable status, source/content/supplemental hash, UTF-8, final-audit, and authority-file checks at server startup and in regression tests.
- Kept discovery body-free and selected-command delivery untruncated; complete guides remain syntax authority while reviewed paper blocks remain nonbinding high-quality examples rather than templates.

## 2026-08-29 — direct verification boundary

- Prohibited one-off `capture confirm file`/`_rc`/`exit` blocks that manually re-check scratch cleanup or output existence inside project `.do` files; requested verification belongs in runtime or artifact inspection.

## 2026-08-29 — complete selected-command guides

- Added a generic `full_command_guides` response channel that returns a stored complete guide only for exact `selected_commands`, with no character-limit truncation.
- Added the full `reghdfe` v6.14.1 maintainer help pinned to commit `29b2b203`, preserving raw and cleaned hashes while removing SMCL viewer presentation.
- Kept complete guides, short documentation excerpts, paper occurrences, and common general rules as separate evidence roles.
- Made the full-guide index fail closed on noncanonical commands, path escape, invalid authority or format, missing source/content, and raw or cleaned hash mismatch.
- Added deterministic rebuild and coverage checks for syntax, postestimation, examples, stored results, code formatting, and UI-residue removal.

## 2026-08-29 — closed command dictionary and on-demand paper delivery

- Made the command dictionary the hard command boundary while the plugin is in use; unknown, duplicate, or empty selections abort instead of being guessed or substituted.
- Split evidence retrieval into discovery and selected-command phases so guide and paper payloads are returned only for commands the model chose.
- Restored a concise common general-rules contract without restoring generated-code grading, promotion gates, or broad semantic validators.
- Added a locked reviewed-paper bundle with 168 included occurrences, a 109-command exact index, 166 manually bounded high-quality blocks, and a hash-linked review summary.
- Kept paper occurrences unmodified, returned blocks only for the selected focus command, labeled them as high-quality examples rather than templates, and marked surrounding estimators and workflow code as reference context.
- Added exact occurrence/index/block/summary hash and count checks, guide-only fallback for 32 commands without reviewed blocks, and multiple blocks for materially different variants.
- Removed unknown-first-token project-scan fallback and retained exact registry invocation or explicit-alias observations only.

## 2026-08-29 — autonomy-first evidence router

- Replaced the 15-tool selector, promotion, lint, audit, reproduction, and output-checker surface with `get_stata_command_evidence`.
- Removed numeric ranking, semantic pass, automatic selection, template promotion, coverage quotas, and generated-code grading from server responses and plugin data.
- Made official and maintainer documentation excerpts readable to the model and labeled document-derived fixtures as nonverbatim.
- Reduced project scanning to factual path, line, command, option, input/output, call, and estimate-handoff observations.
- Removed legacy mixed-schema paper usage from retrieval and the bundle while preserving the raw source archive and citation/hash provenance.
- Preserved the user-approved `outreg2_xlsx` formatter as a named implementation artifact without a general promotion exception.
- Reduced the skill and references to evidence roles, concise authoring conventions, an optional README contract, and a workflow-stage checklist.
- Replaced form-checking regression tests with transport, schema, path-containment, atom-separation, source-integrity, formatter, runtime-observation, and bundle-integrity tests.

Earlier implementation history remains available in Git.
