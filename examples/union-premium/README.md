# Union wage premium: the same task with and without Guard

**English** · [한국어](README.ko.md)

Two fresh Codex sessions (GPT-6.2 Sol, reasoning effort high) received the same two requests on 2026-11-30. Each worked in its own empty folder with its own Codex home, without personal or project `AGENTS.md` files or memories. The only difference was Guard: the after session had Stata Research Guard 0.6.0 installed from GitHub with its hooks active, and its prompts began with `$stata-replication-workflow`. Both sessions ran Stata 18 MP in batch mode, read their own logs and outputs, and fixed what they found. Neither saw the other's code.

The folders hold each session's final code, unchanged: [before/main.do](before/main.do) and the four files under [after/](after/main.do).

## The task

The first request, in full:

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

The second request, in the same session:

> Two changes: add college graduates (collgrad == 1) as a fourth sample with the same outcomes, specifications, and tables; and add tenure squared to specifications 3 to 5. Keep everything else as it is. Rerun, check the outputs, and tell me what changed.

## Run the example

Copy `before/` or `after/` to any folder, start Stata there, and run `do main.do`. Each version writes its data, estimates, tables, and figures into subfolders of that folder (`output/` for before; `data/`, `estimates/`, `tables/`, and `figures/` for after). Only Stata's bundled data and built-in commands are used. Execution was checked with Stata 18 MP. Logs and generated outputs are not included.

## Observed results

Both versions kept the same 1,848 of 2,246 observations; the married, never-married, and college-graduate samples have 1,204, 201, and 458. All 40 pairs of saved models (2 outcomes × 4 samples × 5 specifications) have the same coefficient names, coefficients, robust variance matrices, N, and R², with a largest relative difference of 4.8e-17.

The two versions differ in how much a reader has to trace to check those numbers.

| To check | Before | After |
| --- | --- | --- |
| Which regressors are in model (4) | Expand `spec4`, which is built from `spec3`, `spec2`, and `spec1` (lines 48-51), then find where `` `spec`model'' `` runs (line 115, inside three loops) | Read the fourth `regress` line in `estimate_models.do` |
| Where a coefficient cell comes from | A position in the `terms` list, row arithmetic, `colnumb(e(b))`, then `putexcel` at the computed address (lines 69-77 and 130-142) | `etable` reads the five stored models |
| Which columns have fixed effects | A Yes/No label set by column number: ``cond(`model' == 5, "Yes", "No")`` | Read from each model: is `1b.industry` or `1b.occupation` in `e(b)`? |
| What the log shows | 30 commands run under `quietly`, including the model saves and the `lincom` behind the figure | Every command prints |

Writing every model out has a cost. When the second request added tenure squared to specifications 3 to 5, the before code changed one macro and the after code changed three `regress` lines. The after code also reloads the five saved models before `etable`, where storing each one as it is fitted would do. The two workbooks differ in presentation as well: before marks fixed effects with Yes/No, after with 1/0 and a note saying 1 means included.

This is one observed pair for one task, not a measured improvement rate.
