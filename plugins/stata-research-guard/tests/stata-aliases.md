# Hook spelling checks on Stata 18

The hooks compare selected source terms. This table records checks on Windows Stata/MP 18. It does not describe other Stata versions or promise that a command is installed. No source help files or ado code are needed at hook runtime.

## Command names

For each built-in name, the probe passed each leading substring to `unabcmd` and checked the resolved name. A minimum below includes all longer prefixes through the full command. Separate forwarding commands were checked in the installed base ado directory. The map applies at command positions only. An unknown name remains unchanged.

| Evidence | Commands and verified minimum or exact spellings |
| --- | --- |
| Built-in estimation names | regress (reg), logit (logi), probit (prob), mlogit (mlog), ologit (olo), oprobit (opr), tobit (tob) |
| Built-in commands and prefixes | generate (g), summarize (su), use (u), save (sa), local (loc), global (gl), forvalues (forv), capture (cap), quietly (qui), noisily (n), bysort (bys), tempfile (tempfil), run (ru), input (inp), program (pr), display (di), macro (ma), ereturn (eret), assert (as), matrix (mat), while (wh), sort (so) |
| Other resolved names | scalar (sca), which (whic), confirm (conf), count (cou), return (ret), tabulate (ta), list (l), set (se), encode (en), decode (dec), exit (ex) |
| Base forwarding commands with consecutive spellings | merge (mer), append (ap), estimates (est), rename (ren) |
| Base forwarding commands with exact spellings only | bootstrap (bs), graph (gr), twoway (tw, two), scatter (sc), xtpoisson (xtpois), didregress (didreg), xtdidregress (xtdidreg) |
| Full estimation names only | areg, xtreg, ivregress, xtivreg, glm, stcox, heckman, logistic, poisson, nbreg, qreg, xtlogit, xtprobit |
| Installed community commands, full names only | reghdfe, ivreg2, ivreghdfe, ppmlhdfe, csdid, sdid, rdrobust, eststo, esttab, estout, coefplot, estadd |
| Existing estimator without local resolution | jwdid retains literal recognition only |
| Other literal commands or syntax | replace, egen, recast, recode, destring, tostring, keep, drop, collapse, tabstat, mvdecode, mvencode, joinby, foreach, xi, by, svy, mi, etable, tempname, tempvar, do, cd, chdir, log, file, args, include, frame, clear, margins, predict, if, else, end, unab, duplicates, findfile, ado, postfile, export, import, label, preserve, restore, compress, reshape, contract |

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

## Result comparison on Windows Stata/MP 18

These checks used a synthetic panel and separate input, workbook and estimation files. An option in this table applies only in its indicated position.

| Context | Observed behavior |
| --- | --- |
| xtreg, xtivreg, xtlogit, xtpoisson, xtprobit | Omitting re gave the same coefficient and standard error as explicit re. The first four accepted fe. xtprobit rejected fe, xtivreg accepted fd and xtreg rejected fd. |
| xtset, tsset | del() through delta() selected the time step. de() failed. |
| xtreg | With an unbalanced panel, re sa and be wls changed the defaults. pa used exchangeable correlation. c() through corr() accepted ind through independent and exc through exchangeable. in and ex failed. The default VCE for re, fe, be and pa was conventional. |
| xtlogit, xtprobit | Random effects used 12 quadrature points and mvaghermite by default. intp() through intpoints() and intm() through intmethod() were accepted. int() failed. |
| svyset, stset | str() through strata() worked for survey strata. st() failed. f() through failure() worked for the event indicator. |
| Prefixes | frame, collect, version 18 and jackknife ran the supplied regress command. The frame and the jackknife cluster affected results. IF followed immediately by (1)reg without a separator returned 133. |
| Variables | With variable abbreviations enabled, dropping proxy left regress y proxy able to fit proxy_raw. In an ordinary regress varlist c.(x z) matched x z. In a generated expression log(w) matched ln(w). |
| ivregress | 2sls, gmm and liml worked. Splitting 2sls into two words or truncating it to 2, 2s or 2sl returned 198. |
| Sample size | With regress and aw or pw, e(N) was 192 for 192 marked observations and stayed 192 after four rows were dropped. With fw or iw the same weights gave e(N) of 384 before any observations were dropped. |
| Postestimation | Regress predictions defaulted to xb, and r through residuals gave residuals. Logit, logistic and probit predictions defaulted to pr, also accepted as p. Poisson and nbreg defaulted to n, glm to mu. |
| Display | logit or and logistic gave odds ratios. logistic coef displayed the stored coefficient. poisson and nbreg accepted ir and irr. glm accepted ef through eform. These options changed the table even when e(b) stayed the same. |
| Intervals | l() through level() worked with regress, logit, logistic, probit, poisson, nbreg, lincom, nlcom and margins. glm required le() through level() because l() is link(). |
| Tests | test x matched test x=0. After test x, test z with a through accumulate tested both terms. testparm rejected accumulate. nlcom with post replaced the active estimate. |
| reghdfe | absorb(id year) and absorb(i.id i.year) returned the same slope and standard error despite the spelling in e(absvars). id#c.year matched i.id#c.year. id##c.year changed the slope. areg rejected absorb(i.id) with 101. |
| regress | hc and hc2 matched vce(hc2), hc3 matched vce(hc3). Standalone robust or cluster() took precedence over a bare hc2 or hc3. ms and mse matched mse1. The option m gave a different standard error. A numeric l() set level() and b requested beta. Unweighted vce(ols) matched the default. With pw it returned 198. |
| regress weights | w through weight and cell through cellsize gave aw. freq through frequency gave fw. cel, fre and individual a, f, i, p returned 198. The default was robust for pw and ols for aw, iw and fw. In logit the same w meant fw. |
| Sample expressions | Double parentheses around the entire condition and ~mi(x) gave the same observations as !missing(x). |
| merge | keepus() through keepusing() worked, keepu() failed. keep(1 3) selected the same rows as keep(match master). update replace overwrote a conflicting value, while update retained the master value. Shortened update and replace failed. |
| egen, recode | total(), m through missing changed an all-missing group from zero to missing. egen sum() and rsum() matched total() and rowtotal(), including missing. generate sum() was cumulative. pctile() defaulted to p(50). recode accepted g() for generate(). |
| generate, replace, recast | str03 and str3 truncated the same keys. str used the input width. nop through nopromote kept a byte target and truncated fractional values. n and no failed. recast needed full force for a lossy conversion. |
| destring, tostring | Both accepted g() through generate(). destring accepted i() through ignore(), tostring u through usedisplayformat. The default tostring format matched %12.0g. Full force and replace were required, as were destring float, percent, dpcomma and tostring format(). |
| egen | m through missing matched for rowtotal(), group() and tag(). std() defaulted to mean(0) sd(1), also with decimal zeros. m(100) s(10) matched mean(100) sd(10). |
| egen cut() | at() accepted spaces or commas. g() through group() implied icodes. ic through icodes worked, i failed. l through label gave the same codes, but exports with labels showed interval text. |
| Active estimates | Reversing two fits before predict, generating e(sample), estimates save or lincom changed their inputs. Keeping each predict beside its fit preserved both predictions. Repeated cstat() and mstat() determined row order in etable. |
| import excel | sh(), cellra(), first were accepted, while s(), cellr(), firs were rejected. |
| putexcel set | The filename defaulted to .xlsx. sh() through sheet() and mod through modify worked. s(), mo and shortened replace failed. Workbook replace discarded other sheets. With modify, sheet(Model, replace) cleared only Model. |
| label, format | la de, lab val and labe var worked. d and va failed. form and forma accepted both format orders. fo and for failed. Value labels affected CSV and Excel unless nolabel was set. Excel firstrow(varlabels) used variable labels. CSV datafmt used display precision. Excel treated %d and %td as dates and wrote 44917 for Stata day 23001. |
| export excel, export delimited | Excel used .xlsx and delimited used .csv when omitted. Excel accepted first(var) for variable names, first(varl) for labels, and nol for nolabel. Delimited required nolab for nolabel and novar for novarnames. |
| import/export delimited | Both defaulted to .csv. With no variable list, using was optional. Shortest accepted options included varn(), rowr(), colr(), stringc(), numericc(), delim() and export dataf. Under %8.1f, datafmt wrote 0.1 for .085822761. |
| import excel, import delimited | case(l), case(u) and case(pre) were accepted, case(pr) failed. Defaults were preserve for Excel and lower for delimited. Excel accepted all with and without a format for allstring. Swapping two assigned input columns exchanged their values. |
| export excel, export delimited | Both accepted if before or after using. The CSV bytes matched. An explicit _all matched an omitted list (CSV bytes and Excel data signatures). With x before id in memory, drop z then export wrote x,id, while export with id x wrote id,x and left z in memory. |
| exit | ex and exi stopped the current file just like exit. An unconditional exit 9 returned 9 to the caller. Under capture, exit 9 continued to the next line while exit 0 stopped the file. |
| save, use, import/export delimited | A shared .txt name worked for matching commands. Importing a Stata dataset as delimited text could succeed with the same dimensions but lose variable names. In Windows paths, one backslash before a macro stopped expansion while two backslashes or a forward slash allowed it. The name .sample stayed unchanged. |
| save, do, run, include | sa and save added .dta. Saving over an existing data file required replace. rep and replac failed. The three script commands ran a .do file when the extension was omitted. |
| do with CRLF input on Windows | The same regression ran on 144 observations as plain UTF-8. Adding a UTF-8 BOM or saving as UTF-16LE with a BOM returned 199, including with a leading comment or blank line. |
| lincom, esttab, etable | eform transformed both the linear combination and its standard error. esttab se(3) reported standard errors and t(3) reported t statistics. etable accepted cstat(_r_se), cstat(_r_p), mstat(N) and mstat(r2). |
| estimates use, etable | num() through number() worked. n() and nu() failed. The default slot was 1. etable accepted est() through estimates() and required the full keep(). |

Additional Stata 18 synthetic comparisons:

| Forms | Observed behavior |
| --- | --- |
| keep, drop | Reordering literal variable selections did not change the data; spaces around a range were immaterial. `keep x*` selected a different set of columns from `keep x *`. |
| Numeric expressions and time operators | `1.0` matched `1`, `1e3` matched `1000`, and `.5` matched `0.5`. `L1.x`, `L.x`, and `l.x` matched; first-order F, D, and S had the same explicit and implicit order. Do not infer equal values from rounded floating-point literals or expand macros. |
| encode, decode, recode | encode accepted l() for label() and noext through noextend; noe and noex returned 198. decode accepted maxl() through maxlength() but not max(). recode accepted pre() and copy, but pr() and cop failed. |
| egen | rank() accepted field/track/unique. anycount() accepted v() for values(); concat() accepted f(), d, p(), and maxl(), but max() failed. mode() accepted min and nu(); max() accepted miss but rejected m and mis. |
| pctile, xtile, _pctile | n() for nquantiles(), c() for cutpoints(), g() for genp(), p() for percentiles(), and alt for altdef were accepted in the respective commands; al failed. |
| merge, append, joinby | merge and append required gen() through generate(), and nol through nolabel; merge accepted nogen through nogenerate. joinby without unmatched() and with unmatched(none) generated no marker; explicitly requesting _merge(_merge) generated a marker. unmatched(both) generated _merge even without naming it. |
| sort, order, reshape, contract | gsort accepted +id and + id as ascending id; g() and m were accepted. order accepted seq and alpha, but se and alph failed. reshape accepted s for string. contract accepted f(), cf(), p(), cp(), and z. |
| table, tabulate | table accepted stat() and mis, but sta() failed. tabulate accepted co, m, nof, g(); c and no failed. |
| import delimited | enc(), bindq(), bindquotes(), emptyl(), maxquotedr(), asflo and asdoub worked. The corresponding one-character-shorter forms failed. |
| export excel | Stata 18 accepted sheetreplace/sheetmodify and sheetrep/sheetmod as well as sheet(S, replace/modify). A one-cell export after a 3-row, 2-column export cleared the old sheet with replace and preserved the remaining cells with modify. |
| by and loops | by id, s: accepted the same sorting option as by id, sort:. forvalues 1/4, 1(1)4 and 1 2 to 4 produced the same sequence. Quoted literal foreach items and simple compound quotes produced the same list as the unquoted one-word inputs. |
| Verified defaults | split s and split s, gen(s) created identical variables and values; explicit parse(" ") was not the same as the default on consecutive spaces. separate y, by(id) matched explicit gen(y). egen ends() defaulted to head. levelsof with separate(" ") returned the same compound-quoted string list as the default. tabstat defaulted to mean; table's default statistic is frequency. |
| Factor groups | With x having three levels, changing i.g##(c.x c.z) to i.g##(x c.z) changed model rank from 6 to 8. i.g##(c.x) matched i.g##c.x, and i.g##(c.x c.z) matched i.g##c.(x z). |
| Macro adjacency | When local a was firm, a literal suffix joined to the reference produced firmz; a space produced two variables, firm and z. This changed the merge values, kept/exported columns, and model rank when the joined input appeared inside a local RHS definition. |
| Matrix and saved outputs | putexcel matrix(V) wrote multiple cells; changing its anchor or matrix name changed the workbook, and names/rownames/colnames changed the region. r(table) survived putexcel set. Reversing overlapping writes to the same literal file/sheet changed the final workbook; distinct files or sheet-only replacements on different sheets preserved their values. Moving a freshly generated lag past save removed that column. |
| Summary returns | After summarize x, r(Var) was present but r(var) was not. meanonly removed r(Var); neither the default nor meanonly supplied r(p50). detail was required for the percentile. |

The hook compares visible definitions, spellings and order. It does not expand arbitrary macros or establish which branch ran. A unique direct store on each side ties the name to the fit. Reused names follow ordinary model matching. Label and format checks cover literal settings next to matching exports with the same column lists. Reading a saved fit with estimates use reset e(sample) to zero even when the active sample had 192 members before saving.
