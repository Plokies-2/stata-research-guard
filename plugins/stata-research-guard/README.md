# Stata Research Guard

Write and revise Stata code so that researchers can follow the entire analysis themselves, from data preparation and sample construction to regression specifications, stored results, tables, and figures. Guard uses command help, actual replication code, and independent review. Research choices remain with the user and model.

Ask Guard to write a readable Stata do-file for an analysis, keeping sample restrictions, controls, fixed effects, and inference visible in the models. When revising an existing analysis, Guard reads the actual `.do` files and connected data, follows the relevant steps through to the saved results, and makes and checks the requested changes.

For a read-only review, ask Guard to trace the issue in a table without editing files. If you ask it to review and correct errors, the writing agent edits the affected file. Installation instructions and code comparisons are in the public repository. [English README](https://github.com/Plokies-2/stata-research-guard) | [한국어 README](https://github.com/Plokies-2/stata-research-guard/blob/main/README.ko.md)

[Short code comparisons](skills/stata-replication-workflow/references/code-examples.md) cover loops that keep specifications visible, native prediction commands, links between returned values and results, and the scope of small edits. They distinguish model-specific summaries from intentionally shared statistics and preserve the requested sample policy. Consult the relevant examples when choosing an implementation.

## Research coding workflow

`stata-replication-workflow` guides the AI to read actual files and their call relationships, check the necessary evidence, write code, and review execution results. For review-only requests, follow `stata-peer-audit`. For a second opinion, request a review in a separate session.

For existing analyses, maintain one `.do` file per working unit and edit, extend, rerun, or refactor that file as needed. The roles below help name files in a new analysis; they do not require splitting existing analyses or creating a new file for each result update.

When a paper comparison is requested or an implementation decision remains open, the model selects a relevant example and follows how its data and sample lead to estimates, tables, and figures. For example, to understand when authors save results, read both their estimation command and the code that restores those results. Before adding code or settings, check the current tools' defaults and supported options, and preserve the user's research specification and output format. [Reading paper workflows](skills/stata-replication-workflow/references/paper-workflow-reading.md)

- `cleaning_data.do`: import and merge data, construct variables and samples, and save the consolidated analysis panel.
- `summary.do`: descriptive statistics, missingness and sample descriptions, basic tables and figures.
- `regression.do`: main regressions, stored estimates, regression tables and figures.
- `robustness.do`: requested robustness analyses and outputs.

Keep small analyses in one file. Do not create a file for every command, outcome, table, or figure. Keep suitable existing names. If a separate file is necessary, explain a concrete reason, such as an independent input, an interface, the actual cost of restarting a stage, or the user's explicit instruction. This is not an automatic file-count rule.

Use shallow loops with short, explicit lists for mechanical repetition, while leaving estimators and different research specifications visible in the body of the code. Guard does not require a help lookup for familiar `foreach`, `forvalues`, block `if`, or basic local-macro expansion, and it does not duplicate model blocks simply because an optional lookup fails. Check the necessary evidence for uncertain behavior, research commands inside loops, and output interfaces. Do not introduce helpers solely to reduce line count or achieve DRY; review whether existing helpers serve real external calls or user requirements. Use native commands and exporters first, and write only the post-processing they do not support. Do not manually reimplement algorithms such as permutation tests merely to avoid a narrow callback required by a native command.

Keep short outcome and control lists and ordinary options readable within the analysis command or its immediately enclosing loop. Reduce convenience aliases that require searching globals and locals at the top of the file; do not keep an alias solely because it is referenced twice. Preserve genuine shared settings, long lists shared by several stages, necessary loop variables and returned values. A peer reviewer checks where a researcher would change variables or the sample and explains unnecessary indirection and the smallest useful edit.

When maintaining a table, figure, or dataset, check how the changed result is actually used in the manuscript or downstream code. Follow the affected path through estimates, sample, observation unit, or input data as necessary. Reuse evidence already read, and consult relevant help only for uncertain points.

## Available evidence

When an indexed command has a paper example, Guard shows a selection of the authors' actual commands in their original order. Open the block to read the original code and its source, along with linked execution logs when available. The bundle retains earlier editorial adaptations. [Source credits and licenses](THIRD_PARTY_NOTICES.md)

| Material | Coverage |
| --- | --- |
| Command index | Names, families, stages, and roles for 115 commands |
| Command help | Local source references for 118 topics, including five foundational topics. Two have no verified basic help. |
| Live exact help | Installed help lookup for topics outside the index. Actual coverage depends on the installed version and packages. |
| Expanded documentation | Entries for 69 commands in installed PDF manuals; one separately provided author supplement |
| Paper example | 160 original paper-code blocks for 77 commands, including default flows for 68 commands |
| Raw log/artifact | 12 directly linked original execution records or artifact descriptions |

In addition to command-specific blocks, use the [paper workflow reading guide](skills/stata-replication-workflow/references/paper-workflow-reading.md) to follow original files. Three code files and the README from *Revealing Stereotypes* provide optional reading from school-level reassignment to distribution plots. They are not an endorsement of the entire codebase or an automatic selection rule. Check the response for each command's help, original source, and differences between installed versions.

`estimates_save`, `post`, `macro`, `estimates`, and `estimates_store` can be queried directly outside the 115-command index. Aliases such as `estimates use`, `postfile`, and `local` use the same source.

## Read only what you need

The tool is `get_stata_command_evidence`. When the command is already known, go directly to Phase 2.

```json
{"request":"Read the relevant regression syntax","selected_commands":["regress"],"include_paper_flow":false}
```

Read the Phase 1 index with `request` only when you have not identified the command. For command behavior alone, use `include_paper_flow: false` as above. For a paper-specific question or a concrete implementation example, request `true`. Existing calls that omit this option also return `paper_flow.steps` in the authors' original command order when an example exists. This order describes the example; determine the current task's order from the research request and data dependencies. For example, `predict …, residuals` immediately tells the model that the code produces residuals. Arrows may omit intervening commands, and ellipses may omit code on the same line. To read the original, request `expanded: true` for the same command and put `paper_flow.block_id` in `selected_block_ids`. The response includes the original file and line range. Select longer documentation with `expanded_commands`.

If another paper example is needed, the model can request `include_paper_catalog: "brief"` in Phase 2 to select from example titles and exact IDs. Use `true` for descriptions when similar titles are difficult to distinguish. When reading help for several commands, use `deduplicate_help: true` in Phase 2 or 3 to receive each identical body once; other entries refer to it with `content_ref` within that response. Command-specific sources and section information are preserved.

If help or expanded manual content exceeds 24,000 Unicode characters, return its catalog first. Short help is sent in full by default. When several sources together exceed 48,000 characters, replace unselected full bodies with catalogs. The model selects relevant sections by title and research context. Selected sections are not truncated to fit these thresholds.

```json
{
  "request":"Find current source sections for stored-estimate and Excel output",
  "selected_commands":["outreg2"],
  "include_paper_flow":false,
  "help_view":"catalog"
}
```

The model uses catalog titles and `read_when` to select sections. `required_sections` identifies original sections delivered together. Selecting only `estout` file output also returns its syntax, explanation, and output defaults. If changing table coefficients or number formats, select the corresponding sections too. Known section IDs can be requested directly, and brief help can be read in full in the default response.

Select Phase 2 help sections with `help_sections` and Phase 3 expanded manual sections with `expanded_sections`. Use `help_view: "full"` to request the complete text explicitly or `catalog` to request the index. For live help without reviewed section boundaries, or documents with an outdated source map, preserve the full text as a single selectable `whole-source` unit. Guard does not guess section boundaries or silently fall back to a larger body. A catalog is not evidence that the original has been read.

The server normally sends the common rules once, in its first response. If the model still has the complete rules, send the previous response's `main_rules.sha256` as `known_rules_sha256` on a new connection to avoid retransmitting identical text. After context compression removes the full rules, request them again with `include_rules: true`. The rules do not count toward the 48,000-character help threshold. Selected paper excerpts include their title, DOI, original file, and line location. See THIRD_PARTY_NOTICES.md for source-specific licenses.

Help is read from the installed Stata. Successful requests are cached in memory and reread when the source file's hash changes. After installing a package or changing search paths, refresh with `refresh_live_help: true`. `help_source: "installed"` restricts lookup to Stata's search path, excluding separately configured help folders. Missing files and circular references are reported, and incomplete responses are not cached. The Stata lookup timeout is 55 seconds, including waiting time.

Use `execution_sources` to read selected source sections and the path and hash of an ADO identified in execution evidence. Installed help and the ADO may differ, so the model compares the evidence for the option used. A matching file hash establishes identity, not successful execution or valid syntax or research results. On request, `workflow_notes` provides guidance on actual post-import variable names, the 32-character limit, original name mapping, control training samples, observation units for comparison samples, and interpretation. For output-stage failures, distinguish loop-macro lifetime, expanded paths, and completed estimation, then recover just the output using appropriate saved results. Existing calls and default responses are preserved; no automatic renaming, rank gate, or DID reimplementation is introduced. See [command-evidence.md](skills/stata-replication-workflow/references/command-evidence.md) for inputs and exact IDs.

Selected paper blocks supply surrounding source code and linked execution logs. If the current project's call path and result-producing code already determine the implementation, follow that workflow. Check new commands or changed options against the relevant official help. Compare paper code when the user requests it or when it helps resolve an open implementation choice, such as saving estimation results or deciding where to split files.

## Installation and development

Install a Codex version that supports plugins and Node.js, then run the following in PowerShell.

```powershell
codex plugin marketplace add Plokies-2/stata-research-guard --ref main
codex plugin add stata-research-guard@stata-research-guard-team
```

Enable the plugin in a new Codex chat and request `regress` help with `get_stata_command_evidence` to verify the connection. Installation and the MCP launcher have been checked on Windows; contributions to macOS compatibility are welcome. The marketplace identifier `stata-research-guard-team` is unchanged in the public distribution.

For Claude Code, register the same repository as a marketplace and install the plugin.

```powershell
claude plugin marketplace add Plokies-2/stata-research-guard
claude plugin install stata-research-guard@stata-research-guard-team
```

Claude Code and Codex use the hooks in `hooks/hooks.json`. Claude Code checks `Edit`, `Write`, and `MultiEdit`; Codex checks completed file changes made through patches and Code Mode. Shell tracking covers directly named `.do` paths and file patterns in one directory. Simple reads and known read-only pipes are excluded. Dynamically constructed paths or writes inside arbitrary scripts can be missed.

Gemini / Antigravity use `plugin.json`, `mcp_config.json`, and `hooks.json`. The help server is named `stata`. Guard records changes observed in editing tools and summarizes remaining result changes at the end. For shell-only edits where the original text is unavailable, it does not automatically compare before and after. It does not check the final reply's format. Tool permissions follow host settings.

To reinstall the local canonical plugin in Antigravity, run the following from the repository root. It installs at `~/.gemini/config/plugins/stata-research-guard`. After installation, verify the hooks in a new Antigravity conversation.

```powershell
agy plugin validate ./plugins/stata-research-guard
agy plugin install ./plugins/stata-research-guard
agy plugin list
```

If Codex shows that a hook requires trust, inspect the hook and choose whether to trust it. Depending on host and edit method, Guard may review changes at the end without showing an intermediate notification.

Immediately after an edit, hooks identify `///` alignment and result-changing lines within changed regions of research `.do` files. They do not automatically propose combining loops or restructuring tables. Test inputs and temporary verification files are excluded from review. Review changed commands and relevant definitions directly to establish whether the same work genuinely repeats. The Stop hook summarizes remaining result changes only; it does not edit files or require a rewritten final reply. Explicit reshape long/wide edits flag changes to direction, stub patterns, identifiers, the j() variable and values, or the string suffix option. Reordering options alone is not flagged; stored reshape settings are not inferred. Comparisons also cover explicit variable selections, routine transformations and quantile options, join operands, grouped factor terms, returned statistics, and literal saved or matrix outputs. Verified equivalent spellings stay quiet; macro expansion and unknown output ranges are not inferred.

Define paths and outcome groups for new analyses once, using purpose-specific globals at the top or in a master. Iterate an explicitly named list with `foreach y of global scores`. Expand variable ranges or wildcards after opening the data using `foreach y of varlist $scores`. Regression formulas, samples, and table and figure options should remain visible at each command. Preserve existing analysis logs, output settings, and call conditions.

If necessary, run `node hooks/stata-repeats.cjs --checks-only <파일.do>` directly from the plugin root to check output suppression, result group and path notation, triple loops, `merge m:m`, or quoting temporary paths.

To inspect repeated calculations or missing saves, run `node hooks/stata-repeats.cjs --writing <파일.do>` as needed. It identifies lines where estimates kept in memory or passed to output should be checked. The model compares those results with the actual table or figure and save locations. A regression used only for prediction may not need a separate saved-estimates file.

When revising merges, the model checks which matched rows, master-only rows, and using-only rows enter the sample. Preserve diagnostics that count unmatched rows before filtering. Specify only the merge outcomes actually required by the project in `merge, assert()`.

`node hooks/stata-align.cjs <파일.do> --check` checks the entire file read-only. If alignment or manual review is needed, it returns exit code 1. Add `--lines 120-134` to check only that range. `node hooks/stata-align.cjs <파일.do> --lines 120-134` changes only spaces before `///` on the specified lines. It preserves markers within strings and comments, semicolon-delimited regions, and line endings. If mixed tabs or existing columns prevent alignment, the command is identified for review.

Before-and-after edit comparison reports changes to samples, weights, `absorb()` fixed effects, variance-estimation options, and explicit `foreach ... in` lists. Another `in` after the first `in` can be an actual list item. Guard does not execute macros to infer a list. Check missing saved models or tables separately with [output checks](skills/stata-replication-workflow/references/output-checks.md).

Enabling the plugin does not authorize package installation by itself. Within user and environment permissions, the AI installs only needed packages from SSC or official sources into the primary Stata environment's usual shared ado directory. Keep installation separate from analysis code.

Write new regression tables with `etable` or `collect`. If an existing analysis uses `esttab` or `outreg2`, keep that method. If a required command is unavailable, tell the user it needs installation and defer that export.

Read tables and figures in their research context. Use short labels distinguishing variables, specifications, axes, statistics, and groups; keep definitions and detailed methods in the manuscript or README. Use short annotations only to prevent specific misreadings, avoiding duplicate titles and oversized text.

Node.js is required. Development used Stata 18. On Windows, set `CODEX_MCP_NODE_PATH` to select Node for the Codex launcher. Help and equivalence checks use executable paths specified by `STATA_EXE` and then `STATA_PATH`, in that order. If neither is set, the tools search automatically. Without installed Stata, the command index, writing guidelines, and paper examples remain available.

For official manual requests, the plugin uses the installation's `docs` folder and Poppler's `pdftotext`. If automatic discovery fails, set `STATA_DOCS` to the folder and `STATA_PDFTOTEXT` to the absolute executable path. Recheck entry titles for a different version. Do not reuse former line numbers if the source changes. For equations and complex tables, refer to the indicated PDF pages.

When package help is absent from Stata's search path, look for `command.sthlp` or `command.hlp` in `~/.stata-research-guard/help` or a folder specified by `STATA_HELP_DIR`. Reading a help file does not install the package. The lookup server does not download files from external sources. Responses are delivered to the AI host; check each source's use conditions and the host's data-handling settings before sending original material.

To prefetch needed package help only, run the following optional command inside the plugin folder. It retrieves author-repository and SSC help files and included files with reviewed hashes. SSC uses HTTP. It does not overwrite existing files. Use `--help` to see supported packages.

```sh
node scripts/prepare_package_help.cjs rangestat asdoc
```

Live help runs do-files with paths relative to the working folder, so Windows TEMP paths containing braces or spaces do not require configuration changes.

After updating the plugin, refresh Codex and verify an actual tool call in a new task. CLI installation success or file readback alone does not establish that the running app has loaded the new MCP server. If the initial connection still fails in a new task, inspect the app's startup errors, restart it, and retry the call. Verifying research code and its execution is separate from verifying this connection.

- [Research workflow](skills/stata-replication-workflow/SKILL.md)
- [Common writing principles](skills/stata-replication-workflow/references/general-rules.md)
- [Execution and results](skills/stata-replication-workflow/references/execution-and-results.md)
- [Command evidence and section selection](skills/stata-replication-workflow/references/command-evidence.md)
- [Independent review](skills/stata-peer-audit/SKILL.md)

After related changes, verify the affected transport and bundle. For example, check server and live-help changes with the commands below.

The current bundle build is `0.7.3+2027010101`.

```powershell
node --test tests/*.test.cjs
node scripts/verify_plugin_bundle.cjs
```

These commands check tool calls, original source delivery, and installation configuration. The full test run also compares results before and after edits in isolated examples when Stata is installed. Assess readability and research validity from the actual code, logs, tables, and figures.

## License

The original plugin software uses the [MIT License](LICENSE). The distribution does not include Stata manuals or Stata and package help text. See [third-party notices](THIRD_PARTY_NOTICES.md) for the sources and applicable terms of paper code and separately included supplementary materials.
