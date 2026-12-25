# Editing Maintained Stata Files

Use this workflow to repair or clean up an external or maintained Stata research do-file. For read-only review of that do-file or its analysis results, use [stata-peer-audit](../../stata-peer-audit/SKILL.md).

Read the [common rules](general-rules.md) and [command evidence](command-evidence.md) before editing. Keep existing output settings and caller contracts.

## Simplify the code and verify the results

Read the entire target do-file before editing. Look first for repeated implementations, scattered paths, unused variables, redundant temporary variables, dead code, unnecessary workarounds and hidden options. Trace candidate removals to their callers and output consumers. Leave inactive code inactive.

Use native bulk syntax and shallow loops for mechanical repetition. Keep distinct specifications, samples and inference explicit at the command. Do not add programs or helpers to shorten the code. During cleanup, replace manual calculations or custom exporters only when a direct command preserves the results, caller and requested format. Leave unrelated working code alone.

For requests to tidy, simplify or improve readability, preserve behavior and report each substantive suspected bug in one line under “Points to confirm”. When the user asks for a fix, keep the repair concise. Fix only bugs confirmed in Stata with actual inputs and caller state when the code uniquely specifies the replacement. Cite the defining code or consumer. Typical issues include incorrect conditions, grouping or merge keys, hidden failures and overwritten results. For a broad fix request, complete clear in-scope fixes first. Present unresolved choices under “Points to confirm” with the location, impact and options. Do not invent failing inputs to justify defensive code for either request.

Keep the code as written and propose a change when another interpretation is plausible or the edit changes one of these choices:

- **Caller contract.** Prepare test data and startup settings in the verification run. Propose adding or uncommenting `use ..., clear` or `profile.do`, changing directory or log scope, requiring a program option or forcing an ado path.
- **Research choices.** Propose changes to samples, denominators, aggregation units or statistics such as `(first)` to `(firstnm)`, missing values and timing, tie handling, cutoffs, baselines, weights and model specifications.
- **Storage and presentation.** Propose changing storage types, display formats, labels or wording, graph settings, row order, table columns, caller-visible names or return values, and existing `quietly`.

Read the [common rules](general-rules.md) and preserve estimates, saved data, tables and any final active results read by downstream code, including added scalars. Protect source data and baselines. Minor differences in rendered figures are acceptable.

Review inputs before running the comparison. Staging copies does not isolate processes. Computed macro paths can access files outside the copies. Run only trusted code and check destinations first.

For live estimates the comparison checks sample membership in the current row order when available. Verify stable IDs separately when order or underlying data can change. Saved `.ster` files cannot establish sample membership. XLSX comparison checks all package parts, including styles and images, ignoring ZIP packaging. Changes inside XML, including metadata, still count. PDFs are compared byte for byte.

After editing, compare the original and revised code with `scripts/stata-equivalence.cjs` using the actual entry point and inputs. Check changed `r()` scalars in the notes against what the caller reads, even on an equivalent run. The tool handles project packages, root `profile.do` and rendered native graphs. Inspect graph differences before accepting them. For a repair, verify the intended correction and check unaffected outputs. Report what you verified and any limits. Keep verification copies and logs in OS temporary space and clean them up. For a narrow edit, align only the affected ranges. Use the manual repeat diagnostic when it helps trace affected logic.

## Editing and hook feedback

Use a targeted edit for the maintained do-file. Keep a flagged repair only if it meets the bug rule above. Otherwise restore the behavior and propose the change.

After editing, [check the diff and per-file net line counts](../SKILL.md#before-sending-the-final-reply) and follow [the comparison and reporting format](after-editing.md), including “Points to confirm” (“확인할 점” in Korean). The optional edit hook points to alignment and result-relevant changes. Verify those against actual code and execution.

For project-level work see [workflow taxonomy](workflow-taxonomy.md) and [project workflows](project-workflows.md). For bounded changes, preserve established file roles, calls, returns and output destinations. Check direct consumers before renaming or deleting a file or interface.
