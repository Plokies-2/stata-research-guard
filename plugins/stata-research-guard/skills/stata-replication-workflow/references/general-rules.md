# General Rules

## Research choices

The researcher determines the estimand, treatment, timing, denominator, sample, merge keys, controls, fixed effects, weights, inference, event axis, outputs and workflow order. Resolve routine implementation details from context. Ask before an unresolved choice changes the question or scope. Explain consequential assumptions. Preserve the estimator, caller interface, existing comments and logs. Never use a coefficient sign, p-value, previous fit count or automated score to decide which results to retain. Report failures, missing results and unfavorable findings.

Read inputs in place. Protect submitted work and baselines by file, using separate output paths and `replace` only where authorized. Trace a changed output from its consumer back to the producing estimate, sample and data. Before dropping unmatched rows or replacing returned state, inspect what would be lost. Compare actual saved artifacts when requested.

### Data and time

- Load the full dataset with `use "$input_dir/panel.dta", clear`. Put variable and sample selection on separate lines. Show formulas, merge keys and restrictions at the data step. Define and label persistent variables together. Preserve imported labels. Never force deduplication.
- Verify observation units, keys, cardinality, unmatched records, missingness and range. Keep diagnostics beside the transformation. Use `assert()` for required match states and select the intended population separately. Do not use `merge m:m`.
- Calculate changes from eligible history before restricting the reporting window. Verify unique panel-time keys and gaps. With declared time steps use `D.` for period changes. A sorted within-panel `[_n-1]` selects the previous observed record, which may be a different period.

## House rules

Use direct Stata commands and established project tools for routine work. Use factor notation for interactions, `lincom` for a linear contrast and `margins` for supported predictions. Keep the sample, scale and inference unchanged. Do not reconstruct these results from matrices, parse logs or generate commands as strings when a direct command suffices.

Add Mata, Python, shell code or a helper only for a specific unmet requirement, such as a custom numerical algorithm. Keep that part local. Leave the specification and sample visible in Stata. Preserve working project interfaces and existing computational code.

Put one global per fixed project folder at the top or in the master. Define a shared root once and respect caller paths and the launch directory. Mark the path block clearly.

```stata
* * * * * * * * * *
* YOUR PATH HERE
global project_dir "C:/project"
global input_dir   "$project_dir/data"
global output_dir  "$project_dir/result"
global ster_dir    "$output_dir/ster"
* * * * * * * * * *
```

Define one content-named global per fixed outcome group, even a short loop list. Define shared variable lists once. Combine groups with `global outcomes "$accuracy $operation"`. Reuse them directly in estimation, summaries, tables and plots. Keep sample conditions out of variable-list globals. Use `foreach y of global scores` for names and `foreach y of varlist $scores` for ranges or wildcards after loading data. Wrap long lists with `///`. Avoid numbered groups, computed macro names, positional matches and branching on names or `strpos()`. Use locals for loop items, values calculated within an iteration, temporary handles and returned results. Do not copy a group into a local alias. In repairs reuse existing groups and leave unchanged short explicit lists alone.

Show outcome, treatment, controls, sample, weights, fixed effects and clustering on each estimation command. Keep display options with the output. Prefer native bulk commands or one flat loop. Use at most two loop levels, the second only for an independent mechanical dimension. Keep distinct fits and exceptions visible. Avoid nested block conditionals and mode branches around loops. Use a sample filter or a local `continue` when appropriate. Do not duplicate estimation and export blocks per outcome or hide them in helpers.

Do not add `qui` or `quietly` to new commands or blocks. Keep estimates and tests visible in the log. Preserve existing `qui` and `quietly`. Propose exposing hidden output when the researcher needs it. Use native options such as `summarize, meanonly` when they return everything needed.

Align `///` within each continued command at or before column 100. Run `node hooks/stata-align.cjs file.do --check` once after editing. Add `--lines 12-18` for a partial edit, using the actual changed ranges. On failure, fix only those lines and recheck.

## Workflow and commands

Maintain one do-file per coherent work unit. Extend it for a new outcome, option or display. Avoid parallel versions and forwarding scripts. Split only for independent input-to-output stages, required interfaces, real restart boundaries or explicit requests. For a bounded edit change only direct dependencies. Keep required programs and update callers after authorized renames. Remove obsolete code only after checking consumers. Preserve active checkpoints and reproducible research records.

Check native defaults, factor and time-series operators, postestimation and export options before writing wrappers or manual calculations. Verify material interfaces with [command evidence](command-evidence.md). If verification fails, pause only the affected branch. Choose the command for the research design. Install only authorized missing dependencies from SSC or the official maintainer, separately from analysis code in the main installation's normal shared ado location. Never change the estimator or inference to avoid installation. Do not add `which`, `capture which`, `findfile`, `ado dir`, `confirm command` probes or hidden fallbacks.

Run requested mechanical comparisons together. Reuse unchanged fits and update affected sheets. Do not expand the specification search. Separate estimation, collection, formatting and execution errors. Use quoted `tempfile` paths for transient data and the project's work, tmp, cache or build area for other intermediates. Keep intermediates only for downstream use, costly restarts or explicit requests. Inspect actual destinations and remove spent scratch files. Follow the project's [codebook decision](codebook.md) and update affected definitions.

## Evidence and outputs

Before changing a maintained output, trace its actual consumer and preserve its contract. Read [saved output checks](output-checks.md) **before producing or changing** tables, figures or saved models. Keep each estimate, standard error, sample statistic and note with its own fit, population, weighting and definition. Equal observation counts do not prove identical samples. Preserve original coefficient names and omitted/base states. Compute sample statistics before reloading. Save requested models while active. Keep full precision and round only for display.

For full regression tables show reportable controls with standard errors. Identify absent versus omitted terms. For selected effects keep the complete estimates. Follow the actual reference workbook or figure template. Set numeric precision independently of styling. Apply Excel styling only when the user requests a template or formatting. For requested Korean styling, use Malgun Gothic where available unless the template specifies otherwise. Preserve established scales, inference, intervals and order outside the change. Open real outputs at reading size and verify headings, units, numbers, labels, intervals and support against the underlying results. Never certify meaning or causal validity from a mechanical check.
