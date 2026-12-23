# Hook spelling checks on Stata 18

The hooks compare selected source terms. This table records checks on Windows Stata/MP 18. It does not describe other Stata versions or promise that a command is installed. No source help files or ado code are needed at hook runtime.

## Command names

For each built-in name, the probe passed each leading substring to `unabcmd` and checked the resolved name. A minimum below includes all longer prefixes through the full command. Separate forwarding commands were checked in the installed base ado directory. The map applies at command positions only. An unknown name remains unchanged.

| Evidence | Commands and verified minimum or exact spellings |
| --- | --- |
| Built-in estimation names | regress (reg), logit (logi), probit (prob), mlogit (mlog), ologit (olo), oprobit (opr), tobit (tob) |
| Built-in commands and prefixes | generate (g), summarize (su), use (u), save (sa), local (loc), global (gl), forvalues (forv), capture (cap), quietly (qui), noisily (n), bysort (bys), tempfile (tempfil), run (ru), input (inp), program (pr), display (di), macro (ma), ereturn (eret), assert (as), matrix (mat), while (wh), sort (so) |
| Other resolved names | scalar (sca), which (whic), confirm (conf), count (cou), return (ret), tabulate (ta), list (l), set (se), encode (en), decode (dec) |
| Base forwarding commands with consecutive spellings | merge (mer), append (ap), estimates (est), rename (ren) |
| Base forwarding commands with exact spellings only | bootstrap (bs), graph (gr), twoway (tw, two), scatter (sc), xtpoisson (xtpois), didregress (didreg), xtdidregress (xtdidreg) |
| Full estimation names only | areg, xtreg, ivregress, xtivreg, glm, stcox, heckman, logistic, poisson, nbreg, qreg, xtlogit, xtprobit |
| Installed community commands, full names only | reghdfe, ivreg2, ivreghdfe, ppmlhdfe, csdid, sdid, rdrobust, eststo, esttab, estout, coefplot, estadd |
| Existing estimator without local resolution | jwdid retains literal recognition only |
| Other literal commands or syntax | replace, egen, recast, recode, keep, drop, collapse, tabstat, mvdecode, mvencode, joinby, foreach, xi, by, svy, mi, etable, tempname, tempvar, do, cd, chdir, log, file, args, include, frame, clear, margins, predict, if, else, end, unab, duplicates, findfile, ado, postfile, export, import, label, preserve, restore, compress, reshape, contract |

`cd` and `chdir`, and script calls through `do` and `run`, share existing caller checks. The spelling map does not add new result categories to every command. The storage review recognizes `estimates store` from `sto`, `restore` from `res`, and requires the full subcommand `save`. Smoke tests rejected `rep` for replace (199), `est sa` (198), and `boot, reps(3):` (101). The name `sca` denotes scalar, never scatter.

## Option contexts

Probes ran against the bundled auto example and synthetic panel observations. The command names above also cover their verified short forms. Only recognized option positions are expanded.

| Context | Verified behavior |
| --- | --- |
| regress, areg, xtreg (fe), ivregress (2sls), glm, logit, logistic, probit, mlogit, ologit, oprobit, poisson, nbreg, heckman, stcox | Standalone r and cl(), and vce(r) and vce(cl id) succeeded |
| xtivreg (fe), tobit, xtlogit, xtprobit, didregress, xtdidregress | Nested robust and cluster abbreviations succeeded. Standalone r and cl() returned 198 |
| xtpoisson | Both nested forms and standalone r succeeded. Standalone cl() did not pass |
| qreg | vce(r) succeeded. Standalone r, cl() and vce(cl id) returned 198 |
| regress, ivregress, heckman | noc succeeded. For regress, no returned 198 and noco, nocon and noconstant succeeded. The help minimum nocons is more restrictive |
| areg | a() succeeded. noc and nocons returned 198 |
| reghdfe, ivreghdfe, ivreg2 | Installed syntax supports cl() and the first two support a(). ivreg2 supports r and the literal gmm2s. reghdfe accepts vce(cl id) and rejects standalone r |
| Weights | All prefixes from aw, fw, iw and pw through their full weight names succeeded in regress. Bare a returned 198 |

The checks follow explicit literal paths and local command order. Runtime control flow, computed filenames, macro expansion, third-party wrappers and the contents of external files remain outside their scope. A repeated literal archive with replace lost its second stored slot in the smoke test (111 for number(2)), while append retained the slot (0).

## Additional option checks

Minimum spellings below apply to the indicated command and option position only. The evidence comes from local Stata 18 syntax tags, checked against execution in ambiguous contexts. The list covers selected options in the result review.

| Command or context | Accepted minimum and canonical form |
| --- | --- |
| regress, ivregress | h for hascons |
| glm | f for family, l for link |
| glm, poisson, nbreg, xtpoisson | exp for exposure |
| xtreg, glm, stcox, heckman, logit, logistic, probit, ologit, oprobit, tobit, poisson, nbreg, xtlogit, xtprobit, xtpoisson | off for offset |
| glm, heckman, logit, logistic, probit, mlogit, ologit, oprobit, tobit, poisson, nbreg, xtlogit, xtprobit, xtpoisson | const for constraints |
| glm, logit, logistic, probit, mlogit, tobit, poisson, nbreg, xtivreg, xtlogit, xtprobit, xtpoisson | nocons for noconstant in documented contexts. The xtreg fe probe rejected both nocons and a() |
| stcox | bre for breslow, efr for efron, sh for shared |
| heckman | sel for select, two for twostep |
| qreg | q for quantile. ker for kernel inside vce() only. A top-level ker() returned 198 |
| didregress, xtdidregress | g for group, t for time, both tested on synthetic panels |
| joinby | unm for unmatched |
| tabstat | case for casewise, s for statistics. stats() also succeeded |
| svy, bootstrap | sub for subpop in svy, str for strata in bootstrap. The arguments remain part of the design |

All shorter prefixes of append and replace returned 198 in estimates save. Neither receives storage credit. The estimates dispatcher treats re as replay and res as restore. The probes rejected sa, sav, u, us and st as estimates subcommands. Repeated whitespace between command, subcommand and literal filename is accepted. A straight-line clear resets the active result but leaves the earlier disk archive in scope. Replacing that file after clear still yielded 111 for number(2).

## Grammar-specific spellings and comments

`subcommandName(command, word)` accepts a command or its known alias and the word in the subcommand slot. For foreach this means the word immediately after of. Unrecognized words are returned unchanged. The Windows Stata/MP 18 probes executed separate do-files for each spelling.

| Position | Accepted spellings from the minimum to the full word | Negative controls |
| --- | --- | --- |
| foreach ... of | loc for local, glo for global, var for varlist, num for numlist, new for newlist | lo, gl, v, va and newvarlist returned 198. Standalone gl still denotes global |
| import and export | delim for delimited, exc for excel | d through deli and e through ex returned 198 |
| estimates | sto for store, res for restore, r for replay per installed dispatcher | sa and sav do not denote save |
| Delimiter directive | #d through #delimit worked for both semicolon and cr | Text inside strings stays literal |

Standalone ke and dro returned 199. Both conf command and confirm command returned 198. The hook flags either as an attempted installation check. The accepted conf variable probe verifies the command spelling independently.

Inside a star comment, a whitespace-separated triple slash continued the comment through the following line. A block comment could span lines before the star comment ended. Quoted markers, an ordinary double-slash comment and a triple slash attached directly to the preceding word did not continue it. In semicolon mode the next unquoted delimiter outside a block or line comment ended the star comment.
