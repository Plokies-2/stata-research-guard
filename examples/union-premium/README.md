# Union membership, wages, and hours

**English** | [한국어](README.ko.md) | [Before and after in the main README](../../README.md#see-the-difference)

We ran the same short request in two separate Codex sessions with memory disabled. Both used GPT-6.2 Sol with high reasoning effort. The After session used the Stata skill and command-evidence tool from Guard `v0.7.1`. The Before session ran without Guard. We captured its do-file during execution because it deleted the script after exporting.

## The task

First request

> Use Stata's built-in nlsw88 data to see how wages and hours differ by union membership. Show the results separately for all women, married women, and women who have never married. Save the regression tables in Excel and plot the full-sample union coefficients in a PDF.

The After session received `$stata-replication-workflow` on a separate line above that request. The same follow-up went to both sessions.

> Show college graduates separately too. Add tenure squared to the models that include tenure.

Both runs used the requested outcomes. The estimates differ because the two sessions chose different additional controls and missing-data rules.

*The prompts on this page are translated into English. The linked do-files contain the generated code, including its original display labels.*

## Run the example

Run each script in a separate clean folder with Stata 18 and its bundled `nlsw88` data. Copy one `main.do` into the folder and run `do main.do` from there.

| Script | What you get |
| --- | --- |
| [After (with Guard)](after/main.do) | `results/nlsw88_union_regressions.xlsx`, `results/nlsw88_union_full_sample.pdf`, and 16 model files in `results/ster/`. The figure uses the user-written `coefplot` command. |
| [Before (without Guard)](before/main.do) | `nlsw88_updated_regressions.xlsx` and `nlsw88_updated_coefficients.pdf` in the working folder. |

## Observed results

The After script shows the sample filters and tenure terms in the regression commands, then builds the workbook from saved estimates using `etable`. It keeps the first run's unadjusted models and adds specifications with tenure and tenure squared. The Before script assembles the regressors from macros, extracts statistics from `r(table)`, and writes the workbook with `putexcel`. Its adjusted models include additional controls and use the same observations as the unadjusted models for a given outcome. The After models use the available observations for each regression.

We reran both scripts in Stata 18 MP. We checked the union coefficients, sample sizes, robust standard errors, and confidence intervals in the Excel workbooks and rendered both PDFs. The figures reflect the different controls and samples chosen by each run.
