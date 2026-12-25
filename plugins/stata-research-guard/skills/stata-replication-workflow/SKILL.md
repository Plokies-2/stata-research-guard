---
name: stata-replication-workflow
description: Use only to write, extend, run, repair, or clean up Stata research code. The request or context must establish a Stata analysis task. Exclude general coding, bug lists, and plugin development. For read-only review of Stata research code or its results, use stata-peer-audit.
---

# Stata Research Workflow

Resolve every `scripts/` or `hooks/` example against the installed plugin root (two parent directories from this skill directory). Quote the absolute script path and keep the working directory and input paths in the research project.

First identify the requested work. A Stata-related repository, a passing mention of Stata, or a generic review request alone does not activate either skill. For mixed tasks, apply these instructions only to the Stata analysis. Route read-only review of Stata research code or its results to [peer review](../stata-peer-audit/SKILL.md). For edits to external or maintained Stata do-files, use [maintenance](references/maintained-files.md). Check the request, caller, inputs and prior results.

Read the [common rules](references/general-rules.md) in full before the first edit. Read main_rules separately from help, check for missing sections and retrieve any cut text. For material command choices call `get_stata_command_evidence` with `selected_commands` and `include_paper_flow: false`. Start with only the commands needed now. For batches set `deduplicate_help: true` and omit `help_view`. Read the relevant body. To locate an option or method, use `help_find` (e.g. `"nformat()"`). It returns navigation only. For catalogs request only needed commands and exact `help_sections` IDs, including applicable defaults and warnings. Use `whole-source` for an unmapped command, or request full help separately if context is missing. Pass `known_rules_sha256` only for complete visible rules. If complete rules are not visible, including after context loss, set `include_rules: true` even on a shared server. See [command evidence](references/command-evidence.md) for source-specific or paper questions. Follow content_ref to the actual help text.

Use the Stata command that expresses the research step directly. Before adding Mata, Python, shell code or a custom helper, identify the required operation that ordinary Stata commands and the project's tools cannot perform. Omit the extra layer when they suffice.

### Change a shared choice once

Extend the original analysis. Reuse a fit when the data, sample, specification and required results still match. Keep distinct adjustments visible side by side. Loop over independent dimensions without hiding fits in helper programs. Lay out distinct fits separately and let native commands collect terms.

Keep a one-off result record beside the command that produces it. Do not wrap it in `program define`. For repeated records, use one shared collection or `post` step inside a loop, up to two levels for independent dimensions. Avoid copying a `post` line per fit.

Build new tables with `etable` or `collect` and set precision with `nformat()`. Follow an existing project's `esttab` or `outreg2` convention, including its output format. If that command is missing, report the installation needed and leave that export pending without substituting another implementation. Apply Excel styling only on request and never add Mata `xl()` for it. Preserve existing Mata and computational uses.

### Keep labels with estimates

Track each result by outcome, sample and specification. Carry its label and fit together through sorting, additions and deletions. Save requested fits while active. When reading a combined file, choose `number()`. Compute sample statistics before reloading, because `estimates use` resets `e(sample)`.

For axes, tick labels, legends and panel titles, use variable labels, value labels or the request's wording. Check each displayed name against the actual outcome, transformation, direction and group coding, even when a supplied label looks plausible. Describe the measure and group in words instead of printing a variable name or a name-value pair. Keep code identifiers unchanged.

Separate lists such as `local outcomes wage hours` and `local labels Earnings Hours` can drift apart when reordered. Here each variable carries its own label. With `nlsw88` loaded, both directories defined and `coefplot` available, add another comparable outcome only to the group.

```stata
global labor_outcomes wage hours
foreach y of global labor_outcomes {
    regress `y' union, vce(robust)
    estimates title: Basic
    estimates store Basic
    estimates save "$ster_dir/`y'.ster", replace

    regress `y' union age grade tenure, vce(robust)
    estimates title: Adjusted
    estimates store Adjusted
    estimates save "$ster_dir/`y'.ster", append

    local measure : variable label `y'
    etable, estimates(Basic Adjusted) column(estimates) keep(union) ///
        cstat(_r_b, nformat(%9.4f)) cstat(_r_se, nformat(%9.4f))    ///
        mstat(N, nformat(%9.0f)) title("`measure'")                 ///
        export("$output_dir/labor.xlsx", modify sheet("`y'", replace))

    coefplot Basic Adjusted, keep(union) levels(95)             ///
        xlabel(0, add) xline(0)                                 ///
        title("`measure'") xtitle("Union coefficient (95% CI)") ///
        legend(position(6) rows(1))
    graph export "$output_dir/`y'.pdf", replace
}
```

## Verify the final source

Review the changed code against the research request. Preserve existing output settings. Check continuation alignment as specified in the common rules.

Consult [workflow boundaries](references/workflow-taxonomy.md) before splitting a file and [project workflows](references/project-workflows.md) for a master. Check the [codebook decision](references/codebook.md) before the first research run and when changing definitions.

## Open the finished outputs

Read [output checks](references/output-checks.md) for saved fits, tables or figures. Default to Excel when no table format is established, PDF figures and `ster` for requested outputs. For actual `.xlsx` workbooks run `node scripts/stata-excel.cjs --variables=income,age --rows=1,2 table.xlsx` with actual names and header rows. For extensions, [snapshot before replacing saved results](references/output-checks.md) and compare model and table coverage after the run. Trace one earlier result and one changed result to its displayed name, value and interval. Check whether nonzero estimates display as zero. Keep numbers numeric. Report what ran and any missing verification.

See [execution](references/execution-and-results.md) for runner choice. For maintenance also review the edited region.

## Before sending the final reply

After editing existing `.do` files, check the actual diff for this request. Unless the user specifies another format, report `file.do: +added -removed (net N)` for each edited file, even when omitting the diff.

- Under 200 changed lines across existing files, show each file's fenced `diff` above its counts.
- At 200 or more, state why the diff was omitted, summarize the changes and link the files. Count additions and deletions together.
- For new files, name each and summarize its stages. If the original is unavailable, say so and report only verified changes.

Follow the [reporting details](references/after-editing.md#show-the-edits-in-the-final-reply), including Points to confirm.
