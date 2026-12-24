# Stata Research Guard

<p align="center">
  <img src="assets/research-owl.png" alt="An owl researcher at a desk directs GPT's small working arms as they create code and a results table" width="240">
</p>

<p align="center">
  <a href="#contributing"><img src="https://img.shields.io/badge/build-0.7.2%2Bcodex.2026122501-245B78?style=flat-square" alt="Build 0.7.2+codex.2026122501"></a>
  <img src="https://img.shields.io/badge/works_with-Codex_%7C_Claude_Code_%7C_Antigravity-222222?style=flat-square" alt="Works with Codex, Claude Code, and Google Antigravity">
  <img src="https://img.shields.io/badge/developed_with-Stata_18-1A6B70?style=flat-square" alt="Developed with Stata 18">
  <a href="https://hub.xerj.org/contributors/Plokies-2"><img src="https://hub.xerj.org/contributors/Plokies-2/badge.svg" alt="XERJ Corpus Hub contributor"></a>
</p>

<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-English-245B78?style=flat-square" alt="English"></a>
  <a href="README.ko.md"><img src="https://img.shields.io/badge/Language-%ED%95%9C%EA%B5%AD%EC%96%B4-245B78?style=flat-square" alt="한국어"></a>
</p>

<h3 align="center">Stata code you can still read six months later.</h3>

<p align="center">
  Help your AI read Stata’s own documentation and make sample rules and model choices visible.<br>
  When you clean up a do-file, the assistant checks that the results still match and reports what it could verify.
</p>

<p align="center">
  <a href="#see-the-difference">Before and after</a> ·
  <a href="#evaluation">Evaluation</a> ·
  <a href="#what-guard-checks-after-an-edit">Diffs and checks</a> ·
  <a href="#how-it-decides">How it decides</a> ·
  <a href="#what-it-guards">What it guards</a> ·
  <a href="#try-it">Example requests</a> ·
  <a href="#install-in-one-minute">Install</a> ·
  <a href="#documentation">Docs</a> ·
  <a href="https://github.com/Plokies-2/stata-research-guard/issues">Issues</a>
</p>

---

## Why

AI-written Stata code *runs*. Six months later, a colleague asks, “What changed between columns 2 and 3?”

You open the do-file. The regression uses a local macro called `controls`. To see what went into it, you have to trace three nested loops.

**Without Guard** &nbsp; · &nbsp; *From an AI-written do-file, with names anonymized*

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

<sub>The suffix `_s1` marks baseline and `_s5` marks survey round 5. In the loop above, `round` is 5 for `final`.</sub>

When do the controls switch to `z1 z2`? Which models include the outcome’s baseline value?

**With Guard** &nbsp; · &nbsp; *Same data, same requests. Across all 48 regressions, the samples matched and the coefficients agreed to rounding.*

The final analysis changes both the regressor and the sample rule. The assistant gave it its own loop.

```stata
foreach outcome of global final_outcomes {
    local depvar `outcome'_s5
    areg `depvar' ib0.x2 z1 z2 ///
        if inlist(x2, 0, 1), absorb(stratum) vce(cluster cluster_id)
    summarize `depvar' if e(sample) & x2 == 0, meanonly
    * ...
}
```

You can see the sample (`x2` equals 0 or 1) and both controls (`z1 z2`) right in the regression. Six months later, you can read this model without tracing the three nested loops above.

<details>
<summary>Which models include the baseline outcome?</summary>

The `x1` regressions add the outcome’s baseline value to the shared controls, except for outcomes on the exceptions list.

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

**Stata Research Guard** helps **Codex**, **Claude Code** and **Google Antigravity** write Stata code you can read, revise and rerun.

- **See the research choices.** Loop over outcomes. Put the regressions you want to compare side by side, with the sample restrictions, controls and fixed effects in view.
- **Give your assistant the actual help file.** For a choice like `nformat()` in `collect style cell`, Guard directs the assistant to open the relevant section of your installed Stata help and check syntax, defaults and caveats. Search long entries by option, follow a reading hint to its source, or consult package help, a local manual and published replication code.
- **Keep working in the same do-file.** For a change in presentation, the assistant reuses saved estimates when they still fit the analysis. If a cleanup exposes a choice about the sample or model, it flags the choice for you.

## See the difference

### Move an outcome. Keep its title.

We swapped two outcomes in an AI-written do-file. Stata ran to completion. All 48 means and 18 contrasts stayed the same. **Two panels now had each other’s titles.**

**Without Guard** — The fifth title goes to the fifth outcome, whatever it is.

```stata
local titles `""Outcome 1" "Outcome 2" "Outcome 3" "Outcome 4" "Outcome 5" "Outcome 6""'
local panels
local panel = 0
foreach outcome of local outcomes {
    local ++panel
    local title : word `panel' of `titles'
```

**With Guard** — Each title belongs to a variable. Move the variable and its label goes with it.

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

Both original figures were correct. We made the same one-line edit to each copy. Only the second kept the titles attached to the right data.

### See exactly where fixed effects enter.

**Without Guard** — Follow a switch through the loop to reconstruct each model.

```stata
local rhs ``specification''
foreach fe in 0 1 {
    local fixed_effects
    if `fe' == 1 local fixed_effects i.strata
    quietly regress `dependent' `rhs' `fixed_effects', vce(cluster strata)
```

**With Guard** — Here the key question is whether the model includes stratum fixed effects. The loop handles the repetition and the two regression lines show the choice.

```stata
regress `y' `rhs', vce(cluster strata)
* ...
regress `y' `rhs' i.strata, vce(cluster strata)
```

Look at `i.strata`. The second model adds stratum fixed effects. Both models cluster by stratum. You can see both decisions without reconstructing the loop.

### Format the statistic once.

**Without Guard** — Reopen the exported workbook in Mata and format columns 5–6 and 8–9.

```stata
mata: `workbook' = xl()
mata: `workbook'.load_book("results/coefficients.xlsx")
mata: `workbook'.set_sheet("Coefficients")
* ...
mata: `workbook'.set_number_format((2, `last_row'), (5, 6), "0.0000")
mata: `workbook'.set_number_format((2, `last_row'), (8, 9), "0.0000")
```

**With Guard** — Once the results are in `collect`, give coefficients and standard errors four decimals and keep counts as integers.

```stata
collect style cell result[b se contrast_p], nformat(%9.4f)
collect style cell result[sample_n], nformat(%9.0f)
```

Now you can move the columns without counting them again.

<sub>Three selected examples from five paired tasks. Separate GPT-6.2 Sol high sessions received the same data and two requests, with and without one fixed Guard build. Excerpts are anonymized and shortened. The paired regression lines omit the surrounding collection and storage commands.</sub>

## Evaluation

<details>
<summary>See how earlier builds performed on 28 do-files</summary>

We selected 28 do-files from public economics replication packages that were held out from development. We asked the same Codex model to “Fix this do-file,” running each of the first 20 files once and each of the eight additional files twice, for 36 runs per setting. Two model reviewers identified expected actions. Graders used their combined list to assess the diffs and replies with the settings masked.

| Measure across 36 runs per setting | No plugin | Guard 0.7.0 | Later development build in that evaluation |
| --- | ---: | ---: | ---: |
| Research choices, interfaces or displays changed without asking | 73 | 40 | 3 |
| Fixes that broke a result or an interface | 24 | 18 | 1 |
| Defects fixed out of the 35 that model reviewers identified for repair | 17 | 16 | 13 |
| Suggested changes raised in the reply out of 110 identified for discussion | 0 | 0 | 19 |
| Re-running the edited file reproduces the original results (of 36) | 10 | 17 | 33 |
| Words in `stata-replication-workflow/SKILL.md` (main instructions) | none | 1,935 | 580 |

</details>

## What Guard checks after an edit

**After a supported edit**, an optional hook can flag changes to a sample restriction or model option. If `///` markers are out of line, it can point out the lines and suggest an alignment command. The assistant checks alignment and runs the tool to adjust spacing where needed.

**At the end of the turn**, the `Stop` hook summarizes changes that may affect results when it can compare the earlier and edited code. For example, this message points to a new sample restriction.

```text
Stata source changes to check
- model.do (before 1, after 1) sample if eligible → if eligible & enrolled
```

The assistant checks which observations the new condition excludes. The hook itself does not evaluate the final answer, rerun Stata or require more edits.

The hooks cover supported editing tools. They skip scratch locations such as `tmp/`, `build/` and `fixtures/`. A new file has no previous model to compare.

**The assistant reviews the findings.** In this worked example, the user asked for visible output, saved models and revised file names. The assistant checked that no other code relied on the old names and that the fixed effects were constant. The optional checker flagged a repeated calculation, a global macro, suppressed output and memory-only storage. Each finding needs interpretation. For example, a cleanup should preserve an existing `quietly` unless the user asks for a change.

Here is the diff the assistant would show for that request.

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

The assistant reports what it actually read in the language of the reply. For example, in English it might write

> I read the edited code and related definitions and checked for duplicate work. (calibration.do 1–13)

The revised example clears those four checks. To verify the analysis, the assistant still needs to inspect the actual results.

**What do you need to review?** The assistant checks the code and reports what it ran. In *Points to confirm*, it lists up to five unresolved issues or research choices, with the affected lines and consequences. If there are none, it says so. You decide, for example, whether two models should use a common sample. You do not need to run the code checker yourself.

## How it decides

When you return to a do-file, you often need to see what changed across models. The writing instructions ask the assistant to keep those decisions visible and use loops for the work that stays the same.

### Fold the mechanical, write out the decisions

| In the code | Guard's default |
| --- | --- |
| A fixed group of outcomes | One named `global` for a new group. Prefer a flat loop, with a second level only for an independent dimension. |
| Controls, `absorb()` fixed effects, `vce()`, sample conditions | Written out in each command |
| New regression tables | Start with `etable` or `collect`. Keep established `esttab` or `outreg2` workflows. |
| Requested estimates | Save the fits while active. Reuse them when the data, sample, specification and required results still match. |
| Existing analysis | Keep the original sample, estimator and interfaces during cleanup. For a repair, verify the bug and the intended correction. |

### What the assistant checks for each request

For a do-file you maintain, the assistant reads the file before editing and traces the parts that other files depend on. The change you request determines the checks that follow.

| Request | What the agent does |
| --- | --- |
| Comment, spacing or a change in wording only | Makes a focused edit. A label that changes the meaning of a statistic needs a substantive check. |
| Moving code | Keeps call order, macro scope, and the consumers of stored results |
| A new control, sample rule, or estimator | Names the changed sample, specification, or inference and reads the help for that interface |
| Failed table or graph export | Checks the saved results and rebuilds just the affected output when the estimates can be reused. |
| Cleanup | Preserves behavior, compares old and new results where execution is available and flags suspected bugs separately. |
| Bug fix | Fixes a defect when a Stata run with the actual inputs and caller confirms it and the code establishes the intended fix. Leaves ambiguous choices for you. |
| Read-only review of Stata research code or results | Uses `stata-peer-audit` to trace the question to the relevant files, lines and available results without editing. |
| Project structure | Keeps a working layout when it fits. Otherwise offers a choice of project layouts. |

Evidence already in view is reused, and plain `foreach`, `if`, and local-macro syntax needs no lookup.

### Who does what

| Component | Tool or instruction | Role |
| --- | --- | --- |
| Skill | `SKILL.md` and its references | When to read what, and the authoring rules above |
| Evidence | `get_stata_command_evidence` | Options and stored results from Stata-rendered help, manual entries, and published paper code, not from memory |
| Hooks | `PreToolUse`, `PostToolUse`, `Stop` | Track supported edits, flag alignment issues and summarize code changes that may affect results |
| Read-only review of Stata research code or results | `stata-peer-audit` | Guides an AI reviewer. A separate session needs to be started explicitly by the user or an authorized assistant. |

The assistant reviews the code. You decide which research choices to keep.

## What it guards

| | What you get |
| --- | --- |
| 🔍 **Review after an edit** | After the last edit to an existing do-file, the assistant rereads the full file up to 300 lines. For longer files it reads each change with up to 50 lines on either side. It also follows relevant definitions across files and reports the ranges read. [Review instructions](plugins/stata-research-guard/skills/stata-replication-workflow/references/after-editing.md#review-the-edited-region) |
| 🔁 **Static checks** | The assistant checks `///` alignment with `stata-align.cjs --check` after edits. To adjust spacing, it specifies `--lines` and omits `--check`. It can also run `stata-repeats.cjs` for duplicates and `--writing` for authoring advice. [Example](#what-guard-checks-after-an-edit) <sub>Pattern checks can miss or misread dynamic commands, `#delimit ;`, Mata and logic spread across files.</sub> |
| 🏷️ **Outcome groups** | For a new analysis, define a fixed outcome list once and reuse it in estimates, summaries and plots. Keep controls, weights, fixed effects and sample conditions visible at the command. When repairing a file, reuse existing groups and leave unchanged short lists alone. [Writing conventions](plugins/stata-research-guard/skills/stata-replication-workflow/references/general-rules.md) |
| 🧾 **What changed** | For routine edits to existing do-files under 200 added and removed lines in total, the assistant shows a diff and counts per file. At 200 or more, it gives counts, a summary and links. New files get a description of their stages. Your requested format takes precedence. |
| 📚 **Command sources** | The assistant can open official and package help, expanded manual entries or selected replication code through `get_stata_command_evidence`. For long documents it selects relevant sections and reads the actual text, including defaults and warnings. |
| 🗂️ **Project layout** | For a new project or full restructuring, the assistant first looks for an existing workflow with one entry point and separate preparation and analysis. If a new layout is needed, it recommends one of two or three suitable options drawn from four replication patterns and waits for your choice before creating files. [Layouts](plugins/stata-research-guard/skills/stata-replication-workflow/references/project-workflows.md) |
| 🧑‍🔬 **Read-only second opinion** | Ask for `stata-peer-audit` in a fresh session for an independent reading. The reviewer traces the issue to specific files and lines and suggests corrections. The writing assistant handles any requested edits. |
| ♻️ **Reuse estimates** | After a failed export, the assistant checks the logs and saved fits. Reloading a `.ster` file resets `e(sample)`. The assistant checks sample membership separately before reusing sample statistics. |
| 📊 **Check the output** | For an extension, the assistant compares saved model coverage and traces an earlier result and a changed result into the output. The Excel checker flags possible display errors, such as a small nonzero estimate shown as zero. The assistant inspects the flagged cells. [Output checks](plugins/stata-research-guard/skills/stata-replication-workflow/references/output-checks.md) |
| 🔎 **Compare before and after** | For maintenance, the assistant uses `scripts/stata-equivalence.cjs` with the original entry point and inputs when available. It checks intended fixes and unaffected results separately. If the original fails, a successful rerun alone cannot establish agreement. |

### Reference material and live lookup

| Resource | Contents |
| --- | --- |
| Command index | Names, families, stages, and roles for 115 commands |
| Command help | Lookup information for 118 topics, including 5 base topics. Two other commands have no verified help file. |
| Local lookup | Reads the exact topic from your Stata installation, including topics outside the index. Availability varies by version and installed packages. |
| Expanded documentation | On-demand lookup for 69 commands in local Stata PDF manuals and one separately licensed author supplement |
| Paper examples | 167 original code blocks with selected-command context |
| Raw logs/artifacts | 12 directly attached original run logs or artifact records |

The 167 code excerpts come from replication packages whose licenses permit redistribution under their stated terms. [Source credits and licenses](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md) identify each source. Examples marked `editorial_adaptation` explain the changes and assumptions.

## Try it

The examples use Codex skill names. In other hosts, ask for the same workflow or review by name.

**Continue an analysis**

```text
$stata-replication-workflow
Read this project's regression.do and connected data, then continue the analysis.
Keep the current sample, estimator, fixed effects, and standard-error settings.
Run it and inspect the sample size and regression table.
```

**Reproduce a paper's main table**

```text
$stata-replication-workflow
Find the main regression table and event-study figure in this paper's replication package.
Trace the raw data, sample, estimation, and output, then reproduce the original specification.
Compare the paper's reported values with the actual run and flag anything blocked by data or package versions.
```

**Get a second opinion on old code**

```text
$stata-peer-audit
Read this older analysis.do, its connected code, and available logs, tables, and figures.
Identify changes that would make the sample, specifications, saved results, and output
easier to follow. Give file/line findings and keep the review read-only.
```

<details>
<summary>More requests: raw data to tables, failed exports</summary>

```text
$stata-replication-workflow
Read the raw-data folder and project README, then continue the analysis.
Check merge keys and observation units before building the analysis panel.
Estimate the sample, regression specifications, and standard errors in the README.
Save estimates as .ster, regression tables as Excel, and figures as PDF.
Make the code traceable from data to tables and figures, and inspect the actual results.
```

```text
$stata-replication-workflow
The run stopped while saving results after the regressions.
Read the code, log, and saved .ster files to distinguish completed estimates
from failed output. Reuse valid saved estimates and repair only the failed
tables and figures, then inspect what was actually saved.
```

</details>

<details>
<summary>Call the MCP tool directly</summary>

For command syntax, call `get_stata_command_evidence` as shown below. To browse replication examples, add `"include_paper_catalog":"brief"`. The catalog gives IDs and labels. Select a block to read the code.

```json
{"request":"Read the relevant regression syntax","selected_commands":["regress"],"include_paper_flow":false}
```

See the [command evidence guide](plugins/stata-research-guard/skills/stata-replication-workflow/references/command-evidence.md) for long-help sections, installed-version lookup, and attached paper code and logs.

</details>

<details>
<summary>Execution environment and package installation</summary>

Enabling Guard does not grant permission to install Stata packages. The assistant installs missing dependencies only within your authorization and the host’s permission settings, separately from the analysis, from SSC or the official maintainer. These installations use your normal shared ado directory.

If an established `esttab` or `outreg2` export requires a missing command, the assistant reports the dependency and leaves that export pending. It preserves the estimator and inference.

For the Windows Codex launcher, `CODEX_MCP_NODE_PATH` selects Node.js. Claude Code and Antigravity call `node` directly.

**Local help.** Guard looks for Stata automatically. Set `STATA_EXE` or `STATA_PATH` to the absolute executable path to choose an installation; `STATA_EXE` takes precedence. Manual lookup also needs [Poppler](https://poppler.freedesktop.org/)’s `pdftotext` and the installed PDF manuals. To override discovery, set `STATA_PDFTOTEXT` to the tool and `STATA_DOCS` to the manuals directory. Guard checks the source before reusing a section map. If the edition differs, use the new catalog and check equations against the indicated pages.

**Optional package references.** If Stata cannot find a package’s help, Guard can read a local reference from `~/.stata-research-guard/help` or the directory in `STATA_HELP_DIR`. From a checkout, this optional command fetches just the named help files and their package includes. It checks each file against a pinned SHA-256 and leaves existing files alone. Sources are the maintainers’ repositories and SSC, which serves files over HTTP. No package is installed.

```sh
node plugins/stata-research-guard/scripts/prepare_package_help.cjs rangestat asdoc
```

Use `--help` for supported commands. Ordinary lookups do not download files. Requests with `help_source: "installed"` use only Stata’s own search path.

</details>

## Install in one minute

These commands install the public release from GitHub. You need Node.js and one of the hosts below.

**Claude Code**

```powershell
claude plugin marketplace add Plokies-2/stata-research-guard
claude plugin install stata-research-guard@stata-research-guard-team
```

Inside a session, `/plugin marketplace add Plokies-2/stata-research-guard` and `/plugin install stata-research-guard@stata-research-guard-team` do the same.

**Codex** (in PowerShell)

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

Antigravity loads both skills and the command-help server. Its hooks track supported file edits (`edit_file`, `write_file` and `mcp_agy-fast_fast_apply_edits`). Shell commands are outside that hook coverage. [Antigravity installation](https://antigravity.google/docs/marketplace?tab=cli#install-from-your-shell-agy-plugin)

**Check the connection.** In a new chat, ask `get_stata_command_evidence` for the official `regress` help. A returned passage confirms that the help server responded. Stata execution and edit hooks are separate checks.

<details>
<summary>Codex: paths, hook trust, and troubleshooting</summary>

On Windows, run installation in a regular PowerShell terminal. Use Codex's default user directory (`%USERPROFILE%\.codex`); if you set `CODEX_HOME` separately, choose a short local path outside synced folders to avoid cache-activation and path-length errors. These commands follow the [official Codex CLI documentation](https://learn.chatgpt.com/docs/developer-commands#codex-plugin-marketplace).

To enable change summaries and alignment alerts, review and trust the plugin's hooks in **Settings → Hooks** or with `/hooks` in the CLI. Review them again after plugin updates. Shell tracking checks named `.do` targets and explicit filename patterns in their directory. [Codex hook trust](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks)

After updating the plugin, refresh Codex and call the tool in a new task. If the connection still fails, inspect app startup logs and retry after a restart.

</details>

<details>
<summary>Claude Code: MCP launch and hooks</summary>

Claude Code starts the MCP server with `node`. The hooks track `Edit`, `Write` and `MultiEdit` on maintained do-files. For `Bash` and `PowerShell` they check explicitly named do-file targets and patterns. Setting `STATA_EXE` or `STATA_PATH` selects the Stata executable for live help. [Claude Code plugins](https://code.claude.com/docs/en/plugins)

</details>

**Stata:** running analyses and live help use your own Stata installation (developed with Stata 18). No particular Stata integration is required: the agent uses whatever route is available, such as an existing runner, Stata batch mode, or official Python integration. With no route at all, it can still write and review code and will say what it could not run. Installation and the MCP launcher are checked on Windows. The current Codex MCP launcher uses Windows `cmd.exe` and does not run on macOS; the Node-based Claude Code launcher and other Mac workflows are not yet verified with Stata.

## Documentation

| Goal | Read |
| --- | --- |
| Start or revise an analysis | [Research workflow](plugins/stata-research-guard/skills/stata-replication-workflow/SKILL.md) |
| Code structure and authoring principles | [General rules](plugins/stata-research-guard/skills/stata-replication-workflow/references/general-rules.md) |
| Short authoring comparisons | [Code examples](plugins/stata-research-guard/skills/stata-replication-workflow/references/code-examples.md) |
| Lay out a new project | [Project workflow patterns](plugins/stata-research-guard/skills/stata-replication-workflow/references/project-workflows.md) |
| Follow a paper's full analysis | [Paper workflow reading](plugins/stata-research-guard/skills/stata-replication-workflow/references/paper-workflow-reading.md) |
| Run Stata and inspect outputs | [Execution and results](plugins/stata-research-guard/skills/stata-replication-workflow/references/execution-and-results.md) |
| MCP options and reuse of original material | [Command evidence](plugins/stata-research-guard/skills/stata-replication-workflow/references/command-evidence.md) |
| Request an independent review | [Peer audit](plugins/stata-research-guard/skills/stata-peer-audit/SKILL.md) |
| Attribution and use conditions | [Third-party notices](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md) |
| What changed | [Changelog](plugins/stata-research-guard/CHANGELOG.md) |

## Contributing

Help is welcome, especially on **macOS**: documenting Mac Stata paths, the MCP startup script, and installation steps, then testing them on a real Mac. Reproducible bug reports, documentation fixes, and research examples are welcome too. Open an [issue](https://github.com/Plokies-2/stata-research-guard/issues) or a [pull request](https://github.com/Plokies-2/stata-research-guard/pulls).

<details>
<summary>Development checks</summary>

From the repository root:

```powershell
cd plugins/stata-research-guard
node --test tests/*.test.cjs
node scripts/verify_plugin_bundle.cjs
```

On Windows with Stata 18, build `0.7.2+codex.2026122501` passed 313 Node.js tests, with 0 failures and 0 skips. The optional PDF section check could not verify the installed regression manual layout. Bundle verification covered 142 listed files and the manifest, 143 files in total. On systems without Stata, tests requiring Stata are skipped. Node tests alone do not verify installation or Stata on macOS.

These checks cover tool calls, source delivery, and bundle integrity. The equivalence tests also run isolated fixtures when Stata is available. The visible path and process checks are static safeguards, not an operating-system sandbox. Judge research validity from the actual code, logs, tables, and figures.

</details>

## License

Stata Research Guard’s own code is available under the [MIT License](LICENSE).

**All 167 replication code excerpts come from sources that permit redistribution under their licenses.** Of the 32 sources, 26 use CC BY 4.0, two use MIT, two use BSD 3-Clause and two use [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). The noncommercial condition applies to code from those last two sources. [Third-party notices](plugins/stata-research-guard/THIRD_PARTY_NOTICES.md) list authors, original sources and licenses.

Stata manuals and Stata or package help files are read locally and excluded from the distribution. The host receives the requested text. Check your license terms and host data settings before sharing it with a model.
