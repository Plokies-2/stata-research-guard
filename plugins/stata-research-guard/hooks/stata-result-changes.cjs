"use strict";

// A text comparison of selected Stata syntax. Macros are kept as written, without expansion.
const { statements, syntax, inlineCommand, estimators, commandName, subcommandName, absorbedTerms } = require("./stata-statements.cjs");
// Standalone r/cl and suboptions inside vce() have different acceptance sets.
const directVce = new Set(("regress areg xtreg ivregress glm logit logistic probit mlogit ologit oprobit " +
  "poisson nbreg heckman stcox").split(" "));
const nestedVce = new Set([...directVce, "xtivreg", "tobit", "xtlogit", "xtprobit", "xtpoisson", "didregress", "xtdidregress"]);
// All five default to re. The valid alternatives differ by estimator.
const panelMethods = new Map([
  ["xtreg", ["fe", "be", "pa", "mle"]], ["xtivreg", ["fe", "be", "fd"]],
  ["xtlogit", ["fe", "pa"]], ["xtpoisson", ["fe", "pa"]], ["xtprobit", ["pa"]],
]);
// Minimum spellings are specific to a command and to bare vs. parenthesized options.
const optionNames = new Map();
for (const [commands, full, min, call = true] of [
  ["regress ivregress", "hascons", 1, false], ["regress ivregress xtreg", "eform", 2],
  ["regress", "mse1", 2, false], ["regress", "hc2", 2, false],
  ["regress logit logistic probit poisson nbreg lincom nlcom margins", "level", 1], ["glm", "level", 2],
  ["regress", "beta", 1, false], ["poisson nbreg xtpoisson", "irr", 2, false],
  ["glm xtreg xtpoisson xtlogit", "eform", 2, false], ["mlogit", "rrr", 2, false],
  ["test", "accumulate", 1, false],
  ["estimates", "number", 3], ["etable", "estimates", 3],
  ["xtset tsset", "delta", 3],
  ["sample", "count", 1, false], ["bsample", "cluster", 2], ["bsample", "idcluster", 2], ["bsample", "weight", 1],
  ["svyset bsample", "strata", 3], ["stset", "failure", 1], ["xtreg", "corr", 1],
  ["xtlogit xtprobit", "intpoints", 4], ["xtlogit xtprobit", "intmethod", 4],
  ["merge", "keepusing", 6], ["recode destring tostring encode decode duplicates", "generate", 1],
  ["merge append", "generate", 3], ["merge", "nogenerate", 5, false],
  ["encode recode", "label", 1], ["encode", "noextend", 5, false], ["decode", "maxlength", 4],
  ["recode", "prefix", 3], ["recode", "copyrest", 4, false],
  ["xtile pctile _pctile", "nquantiles", 1], ["xtile", "cutpoints", 1],
  ["pctile", "genp", 1], ["_pctile", "percentiles", 1],
  ["xtile pctile _pctile", "altdef", 3, false],
  ["contract", "freq", 1], ["contract", "cfreq", 2], ["contract", "percent", 1], ["contract", "cpercent", 2],
  ["contract", "zero", 1, false],
  ["order", "before", 1], ["order", "after", 1],
  ["order", "alphabetic", 5, false], ["order", "sequential", 3, false],
  ["gsort", "generate", 1], ["gsort", "mfirst", 1, false],
  ["expand", "generate", 3], ["split separate", "generate", 1],
  ["split", "parse", 1], ["split", "limit", 1], ["split", "notrim", 3, false],
  ["split", "ignore", 1], ["separate", "sequential", 3, false],
  ["separate levelsof", "missing", 4, false],
  ["levelsof", "local", 1], ["levelsof", "clean", 1, false],
  ["levelsof", "separate", 1], ["levelsof", "hexadecimal", 3, false],
  ["merge append joinby", "nolabel", 3, false],
  ["tabulate", "column", 2, false], ["tabulate", "row", 1, false], ["tabulate", "cell", 2, false],
  ["tabulate", "missing", 1, false], ["tabulate", "chi2", 2, false],
  ["tabulate", "generate", 1], ["tabulate", "nofreq", 3, false],
  ["table", "statistic", 4], ["table", "missing", 3, false],
  ["reshape", "string", 1, false],
  ["destring", "ignore", 1], ["tostring", "usedisplayformat", 1, false], ["replace", "nopromote", 3, false],
  ["excel putexcel", "sheet", 2], ["putexcel", "modify", 3, false],
  ["excel", "sheetreplace", 8, false], ["excel", "sheetmodify", 8, false],
  ["excel", "cellrange", 6], ["excel", "firstrow", 5, false],
  ["excel", "firstrow", 5], ["excel", "nolabel", 3, false],
  ["delimited", "nolabel", 5, false], ["delimited", "novarnames", 5, false],
  ["delimited", "varnames", 4], ["delimited", "rowrange", 4], ["delimited", "colrange", 4],
  ["delimited", "stringcols", 7], ["delimited", "numericcols", 8],
  ["delimited", "delimiter", 5], ["delimited", "datafmt", 5, false], ["excel", "allstring", 3, false],
  ["delimited", "encoding", 3], ["delimited", "emptylines", 6], ["delimited", "stripquotes", 6],
  ["delimited", "bindquote", 5], ["delimited", "maxquotedrows", 10], ["delimited", "parselocale", 6],
  ["delimited", "decimalseparator", 8], ["delimited", "groupseparator", 6],
  ["delimited", "asfloat", 5, false], ["delimited", "asdouble", 5, false],
  ["excel", "allstring", 3],
  ["glm", "family", 1], ["glm", "link", 1],
  ["glm poisson nbreg xtpoisson", "exposure", 3],
  ["xtreg glm stcox heckman logit logistic probit ologit oprobit tobit poisson nbreg xtlogit xtprobit xtpoisson", "offset", 3],
  ["glm heckman logit logistic probit mlogit ologit oprobit tobit poisson nbreg xtlogit xtprobit xtpoisson", "constraints", 5],
  ["glm logit logistic probit mlogit tobit poisson nbreg xtivreg xtlogit xtprobit xtpoisson", "noconstant", 6, false],
  ["stcox", "shared", 2], ["stcox", "breslow", 3, false], ["stcox", "efron", 3, false],
  ["heckman", "select", 3], ["heckman", "twostep", 3, false],
  ["qreg", "quantile", 1], ["didregress xtdidregress", "group", 1], ["didregress xtdidregress", "time", 1],
  ["joinby", "unmatched", 3], ["tabstat", "statistics", 1], ["tabstat", "casewise", 4, false],
]) {
  for (const kind of commands.split(" ")) {
    for (let n = min; n < full.length; n++) optionNames.set(kind + " " + full.slice(0, n) + (call ? "(" : ""), full);
  }
}
optionNames.set("tabstat stats(", "statistics");

const summaryName = /^(?:mean|p\d+|min|max|sd|sum|n|var|skewness|kurtosis|sum_w)$/i;
const postestimationName = /^(?:estimate|se|lb|ub|level|df|t|z|F|chi2|p)$/;
const estimateReference = /\be \( \w+ \)|\b_(?:b|se) \[/;
const postestimation = /^(?:lincom|nlcom|margins|test|testnl|testparm)$/;
const reportedFlags = new Set(["regress beta", "logit or", "logistic coef", "poisson irr", "nbreg irr",
  "glm eform", "ologit or", "mlogit rrr", "stcox nohr", "xtpoisson irr", "xtlogit or", "test accumulate", "nlcom post"]);
const defaultPrediction = { regress: "xb", logit: "pr", logistic: "pr", probit: "pr", poisson: "n", nbreg: "n", glm: "mu" };
const commandAliases = new Map([["chdir", "cd"], ["run", "do"], ["generate", "gen"]]);
const missingValue = /^\.[a-z]?$/;
const comparator = /^(?:==|!=|~=|<=|>=|<|>)$/;
const rewrite = /^(?:gen(?:erate)?|replace|egen|recode|clonevar|xtile|pctile)$/;
const literalName = /^[A-Za-z_]\w*$/;
const localHandle = /^`[A-Za-z_]\w*'$/;
const handleScope = "file-handle scope";
const dataProjection = "data projection";
const mergeCodes = ["", "master", "using", "match", "match_update", "match_conflict"];
const callerContract = "caller contract";
const show = (pieces) => pieces.map(({ text }) => text).join(" ");

// Preserve word boundaries in filenames and foreach lists, even around punctuation.
function words(pieces) {
  const result = [];
  for (let i = 0; i < pieces.length; i++) {
    const previous = pieces[i - 1], part = pieces[i];
    if (previous && previous.offset + previous.text.length === part.offset) result[result.length - 1] += part.text;
    else result.push(part.text);
  }
  return result;
}

function filename(token, extension = "") {
  const value = token.replace(/^"([^"]*)"$/, "$1");
  return !/[`$]/.test(value) && /(?:^|[\\/])[^./\\]+$/.test(value) ? value + extension : value;
}

function startsWeight(pieces, i) {
  return pieces[i].text === "[" && /^(?:[afipw]|[afip]?w(?:eight)?)$/i.test(pieces[i + 1]?.text)
    && pieces[i + 2]?.text === "=";
}

function unwrapped(pieces, from, to, ends, offset = 0) {
  while (to - from > 2 && pieces[from]?.text === "(" && pieces[to - 1].text === ")" &&
      ends.get(from + offset) === to - 1 + offset) {
    from++;
    to--;
  }
  return pieces.slice(from, to);
}

// Compare exactly equal decimal literals without evaluating an expression, macro or name.
function numberKey(text) {
  // A numeric-looking suffix next to a macro can become part of a name or string.
  // Do not normalize anything in an expression whose expansion is unknown.
  if (/[`$]/.test(text)) return text;
  const norm = token => {
    const m = /^(\d*)(?:\.(\d*))?(?:[eE]([-+]?\d+))?$/.exec(token);
    if (!m || !(m[1] || m[2]) || token.length > 40 || Math.abs(Number(m[3] ?? 0)) > 300) return token;
    let digits = (m[1] + (m[2] ?? "")).replace(/^0+/, "");
    if (!digits) return "0";
    const trailing = digits.match(/0+$/)?.[0].length ?? 0;
    const scale = Number(m[3] ?? 0) - (m[2]?.length ?? 0) + trailing;
    if (trailing) digits = digits.slice(0, -trailing);
    return digits + "e" + scale;
  };
  return statements(text).map(line => line.map(p => norm(p.text)).join(" ")).join("\n");
}

function projectionFields(parts) {
  const fields = words(parts);
  // Stata accepts spaces on either side of a literal varlist range.
  for (let i = 0; i < fields.length - 1; i++) {
    if (/^\w+$/.test(fields[i]) && fields[i + 1] === "-" && /^\w+$/.test(fields[i + 2])) {
      fields.splice(i, 3, fields[i] + "-" + fields[i + 2]);
    } else if (/^\w+-$/.test(fields[i]) && /^\w+$/.test(fields[i + 1]) ||
        /^\w+$/.test(fields[i]) && /^-\w+$/.test(fields[i + 1])) {
      fields.splice(i, 2, fields[i] + fields[i + 1]);
    }
  }
  const opaque = field => /[`$]/.test(field) && /^(?:[\w*?-]+|`[A-Za-z_]\w*'|\$\{[A-Za-z_]\w*\}|\$[A-Za-z_]\w*)+$/.test(field);
  return fields.every(field => /^(?:[A-Za-z_*?][\w*?]*)(?:-[A-Za-z_]\w*)?$/.test(field) || opaque(field)) ? fields : null;
}

function guardText(command, from, to) {
  const guard = command.slice(from, to);
  const prefix = guard[0]?.text === "else" && guard[1]?.text === "if" ? 2 : 1;
  const { ends } = syntax(guard);
  return show(guard.slice(0, prefix).concat(unwrapped(guard, prefix, guard.length, ends)));
}

// The three literal forvalues forms use the same ascending arithmetic sequence.
function rangeKey(range) {
  if (!range) return range;
  const text = range.replace(/- (\d)/g, "-$1");
  const slash = /^= (-?\d+) \/ (-?\d+)$/.exec(text);
  const step = /^= (-?\d+) \( (\d+) \) (-?\d+)$/.exec(text);
  const sequence = /^= (-?\d+) (-?\d+) to (-?\d+)$/.exec(text);
  const [start, increment, end] = slash ? [Number(slash[1]), 1, Number(slash[2])] :
    step ? step.slice(1).map(Number) : sequence ? [Number(sequence[1]), Number(sequence[2]) - Number(sequence[1]), Number(sequence[3])] : [];
  return [start,increment,end].every(Number.isSafeInteger) && increment > 0 && end >= start
    ? [start,increment,end].join(":") : range;
}

// Bare regressors are continuous outside an interaction, but categorical inside
// one. Preserve the factor context while equating the two explicit group forms.
function regressRhs(body) {
  const { ends, level } = syntax(body);
  const tokens = [];
  const at = i => body[i]?.text;
  const interacting = (from,to) => at(from - 1) === "#" || at(to + 1) === "#";
  for (let i = 0; i < body.length; i++) {
    if (i > 0 && at(i) === "c" && at(i + 1) === "." && at(i + 2) === "(" && ends.has(i + 2)) {
      const close = ends.get(i + 2);
      const names = body.slice(i + 3, close);
      if (names.length && names.every(p => literalName.test(p.text))) {
        if (interacting(i,close)) {
          if (names.length > 1) tokens.push("(");
          for (const name of names) tokens.push("c", ".", name.text);
          if (names.length > 1) tokens.push(")");
          i = close;
          continue;
        }
        if (!level[i] && at(i - 1) !== ".") {
          tokens.push(...names.map(p => p.text));
          i = close;
          continue;
        }
      }
    }
    if (at(i) === "(" && ends.get(i) === i + 4 && interacting(i,i + 4) &&
        /^(?:c|i)$/.test(at(i + 1)) && at(i + 2) === "." && literalName.test(at(i + 3))) {
      tokens.push(at(i + 1), ".", at(i + 3));
      i += 4;
      continue;
    }
    if (i > 0 && !level[i] && at(i) === "c" && at(i + 1) === "." && at(i + 2) && literalName.test(at(i + 2)) &&
        !interacting(i,i + 2) && at(i - 1) !== ".") {
      tokens.push(at(i + 2));
      i += 2;
      continue;
    }
    tokens.push(at(i));
  }
  return tokens.join(" ");
}

function sampleTerms(pieces, level, ends, offset = 0) {
  const terms = [];
  for (let i = 1; i < pieces.length; i += 1) {
    if (level[i] !== 0 || !/^(?:if|in)$/.test(pieces[i].text)) continue;
    // `if` can be followed by a function call; only top-level markers end its expression.
    let end = i + 1;
    // Observation subscripts such as year[_n-1] belong to the condition.
    while (end < pieces.length && (level[end] || !/^(?:if|in|,|using)$/.test(pieces[end].text)
        && !startsWeight(pieces, end))) end += 1;
    const expression = unwrapped(pieces, i + 1, end, ends, offset).map(p => p.text === "~" ? "!" : p.text);
    terms.push([pieces[i].text, ...expression].join(" "));
    i = end - 1;
  }
  return terms;
}

function resultTerms(command) {
  let start = 0, group, store, condition;
  const design = [];
  while (start < command.length) {
    const prefix = commandName(command[start].text.toLowerCase());
    if (/^(?:capture|quietly|noisily|xi)$/.test(prefix)) {
      start += 1;
      if (command[start]?.text === ":") start += 1;
      continue;
    }
    if (/^(?:if|else)$/.test(prefix) && command.at(-1).text !== "{") {
      const at = prefix === "else" ? start + 1 : inlineCommand(command, start);
      if (at > 0) {
        condition = [condition, guardText(command, start, at)].filter(Boolean).join(" ");
        start = at;
        continue;
      }
    }
    if (!/^(?:eststo|by|bysort|svy|mi|bootstrap|jackknife|frame|version|collect)$/.test(prefix)) break;
    if (prefix === "mi" && command[start + 1]?.text !== "estimate") break;
    const colon = command.findIndex(({ text }, i) => i > start && text === ":");
    if (colon < 0) break;
    const body = show(command.slice(start + 1, colon));
    if (prefix === "eststo") store = body;
    else if (prefix === "by" && / , (?:s|so|sor|sort)$/.test(body)) group = "bysort " + body.replace(/ , (?:s|so|sor|sort)$/, "");
    else if (prefix === "by" || prefix === "bysort") group = prefix + " " + body;
    else {
      const options = command.slice(start + 1, colon);
      const { level } = syntax(options);
      const full = prefix === "svy" ? "subpop" : prefix === "bootstrap" ? "strata" : "";
      for (let i = 0; i < options.length; i++) {
        const word = options[i].text;
        if (!level[i] && word.length >= 3 && full.startsWith(word) && options[i + 1]?.text === "(") {
          options[i] = { ...options[i], text: full };
        }
      }
      design.push((prefix + " " + show(options)).trim());
    }
    start = colon + 1;
  }
  const pieces = command.slice(start);
  if (!pieces.length) return null;
  const verb = commandName(pieces[0].text.toLowerCase());
  const kind = commandAliases.get(verb) ?? verb;
  const estimator = estimators.includes(kind);
  const format = (kind === "import" || kind === "export") && subcommandName(kind, pieces[1]?.text);
  pieces[0] = { ...pieces[0], text: kind };
  if (kind === "estimates" && pieces[1]) pieces[1] = { ...pieces[1], text: subcommandName(kind, pieces[1].text) };
  if (kind === "foreach" && pieces[2]?.text === "of" && pieces[3]) {
    pieces[3] = { ...pieces[3], text: subcommandName(kind, pieces[3].text) };
  }
  // Keep a macro adjoining a name and the leading digit in 2sls in the same word.
  const nameInputs = estimator || /^(?:gen|replace|egen|clonevar|xtile|pctile|_pctile|collapse|summarize|sort|gsort|merge|joinby|keep|drop|use|import|export|reshape|order|rename|contract|fillin|levelsof|split|separate|encode|decode|duplicates|xtset|tsset|append|cross|local|global)$/.test(kind);
  for (let i = pieces.length - 1; nameInputs && i > 1; i--) {
    const left = pieces[i - 1], right = pieces[i];
    if (left.offset + left.text.length === right.offset &&
        (kind === "ivregress" && i === 2 && left.text === "2" && right.text === "sls" ||
         /['}]$/.test(left.text) && /^\w/.test(right.text) || /[\w'}]$/.test(left.text) && /^[`$]/.test(right.text))) {
      pieces.splice(i - 1, 2, { ...left, text: left.text + right.text });
    }
  }
  for (let i = 1; i < pieces.length; i++) {
    if (estimator && pieces[i].text.includes("${") && !pieces[i].text.includes('"')) {
      // Braces stop the following name from becoming part of a global.
      pieces[i] = { ...pieces[i], text: pieces[i].text.replace(/\$\{(\w+)\}(?!\w)/g, (_, name) => "$" + name) };
    }
    if (pieces[i].text === "~=") pieces[i] = { ...pieces[i], text: "!=" };
    // Only normalize an explicit first-order time operator at a dotted reference.
    if ((estimator || /^(?:gen|replace|egen|clonevar|xtile|pctile|_pctile|collapse|summarize)$/.test(kind)) &&
        /^[LFDS]\d*$/i.test(pieces[i].text) && pieces[i + 1]?.text === "." &&
        pieces[i].offset + pieces[i].text.length === pieces[i + 1].offset &&
        literalName.test(pieces[i + 2]?.text)) {
      pieces[i] = { ...pieces[i], text: pieces[i].text.toUpperCase().replace(/^([LFDS])1$/, "$1") };
    }
    if (pieces[i].text === "mi" && pieces[i + 1]?.text === "(") pieces[i] = { ...pieces[i], text: "missing" };
    if (kind === "egen" && pieces[i - 1].text === "=" && /^r?sum$/.test(pieces[i].text) && pieces[i + 1]?.text === "(") {
      pieces[i] = { ...pieces[i], text: pieces[i].text === "sum" ? "total" : "rowtotal" };
    }
    if ((kind === "gen" || kind === "replace") && pieces[i].text === "log" && pieces[i + 1]?.text === "(") {
      pieces[i] = { ...pieces[i], text: "ln" };
    }
    if (pieces[i].text === "[" && pieces[i + 2]?.text === "=") {
      const name = pieces[i + 1].text;
      let short;
      if (/^[afip]w/.test(name) && "weight".startsWith(name.slice(1))) short = name.slice(0, 2);
      if (kind === "regress" && ("weight".startsWith(name) || name.length >= 4 && "cellsize".startsWith(name))) short = "aw";
      if (kind === "regress" && name.length >= 4 && "frequency".startsWith(name)) short = "fw";
      if (short) pieces[i + 1] = { ...pieces[i + 1], text: short };
    }
  }
  const { ends, level } = syntax(pieces);
  const comma = pieces.findIndex(({ text }, i) => text === "," && level[i] === 0);
  const argumentsEnd = comma < 0 ? pieces.length : comma;
  const args = pieces.slice(0, argumentsEnd);
  const terms = {}, pairedTerms = {};
  const keepDrop = /^(?:keep|drop)$/.test(kind);
  const conversion = kind === "destring" || kind === "tostring";
  const quantile = /^(?:xtile|pctile|_pctile)$/.test(kind);
  const coding = /^(?:encode|decode)$/.test(kind);
  const splitting = /^(?:split|separate)$/.test(kind);
  const joining = /^(?:merge|append|joinby|cross)$/.test(kind);

  // Keep model arguments separate from sample, weight and option diagnostics.
  const end = args.findIndex(({ text }, i) => i > 0 && !level[i]
    && (/^(?:if|in)$/.test(text) || startsWeight(args, i)));
  const body = args.slice(1, end < 0 ? args.length : end);
  const setup = kind === "svyset" ? "survey design" : kind === "stset" ? "survival settings" : null;
  if (setup && body.length) terms[setup] = [show(body)];
  if (kind === "frame" && body[0]?.text === "change") terms["data frame"] = [show(body)];
  let identity, expression, unwrappedArgs, macroList, variables, drawWeight, levelLocal;
  if (estimator && body.length) {
    if (design.length) terms["estimation prefix"] = design;
    // An isolated c.x is continuous by default. Bare x inside x#z is categorical.
    const rhs = kind === "regress" ? regressRhs(body) : show(body);
    terms.model = [kind + " " + rhs];
    if (panelMethods.has(kind)) terms["panel model"] = ["re"];
    identity = store ? "eststo " + store : "outcome " + body[kind === "ivregress" || body[0].text === "(" ? 1 : 0]?.text;
  }
  let input, fileTarget;
  const tabular = format === "excel" || format === "delimited";
  const importing = kind === "import" && tabular;
  const exporting = kind === "export" && tabular;
  const readsFile = importing || kind === "use" || joining;
  // Export accepts if/in before or after using. Only the varlist ends at the qualifier.
  const using = readsFile || exporting || kind === "esttab" ? args.findIndex(({ text }, i) => !level[i] && text === "using") : -1;
  const columns = tabular && using > 2 ? show(body.slice(1, using - 1)) : "";
  if (readsFile) {
    if (using > 0 || kind === "use" || importing) {
      const paths = words(args.slice(using > 0 ? using + 1 : importing ? 2 : 1));
      const files = kind === "append" ? paths : paths.slice(0, 1);
      const extension = importing ? (format === "delimited" ? ".csv" : "") : ".dta";
      if (files.length) input = (importing ? format + " " : "") + files.map(file => filename(file, extension)).join(" / ");
    }
    if (kind === "use" && using > 1 && body.length) terms[dataProjection] = [show(body.slice(0, using - 1))];
    if (kind === "joinby" && using > 1) terms["join keys"] = [show(args.slice(1, using))];
  }
  if (kind === "merge" && body.length) {
    terms["merge keys"] = [show(using > 0 ? body.slice(0, using - 1) : body)];
  }
  if (exporting || (kind === "esttab" && using >= 0) || /^(?:save|saveold|erase|copy)$/.test(kind)) {
    const paths = words(using > 0 ? args.slice(using + 1) : body.slice(exporting ? 1 : 0));
    const extension = exporting ? (format === "excel" ? ".xlsx" : ".csv") : /^save/.test(kind) ? ".dta" : "";
    const target = paths.slice(0, kind === "copy" ? 2 : 1).map(p => filename(p, extension)).join(" to ");
    fileTarget = target;
    terms["output file"] = [(exporting ? "export " + format : kind) + " " + (target || "(current file)")];
  }
  if (kind === "putexcel" && body[0]?.text === "set" && body.length > 1) {
    fileTarget = filename(words(body.slice(1))[0], ".xlsx");
    terms["output file"] = ["putexcel set " + fileTarget];
  }
  const macro = /^(?:local|global)$/.test(kind) && args.length > 1 && literalName.test(args[1].text);
  const macroSource = macro ? show(pieces) : undefined;
  if (macro) identity = kind + " " + args[1].text;
  if (macro && comma < 0 && !/^(?:title|subtitle|label|labels|note|caption|format|path|file|output)$/i.test(args[1].text)) {
    // Compare literal lists, numbers and clears without expanding macros or evaluating expressions.
    const value = show(args.slice(2)).replace(/^(?:`)?"([^"]*)"'?$/, "$1").trim()
      .replace(/\s*([.#])\s*/g, "$1").replace(/\s+/g, " ");
    const numeric = /^(?:= )?[-+]?\s*(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(value);
    if (!value || numeric || value.split(" ").every(word => /^[A-Za-z_]\w*(?:(?:\.|##?)[A-Za-z_]\w*)*$/.test(word))) {
      macroList = value;
    }
  }
  let summaries = [];
  if (/^(?:gen|replace|egen|clonevar|xtile|pctile)$/.test(kind)) {
    const equals = body.findIndex(p => p.text === "=");
    if (equals > 0) {
      identity = kind + " " + body[equals - 1].text;
      // args includes the command. A replace target is itself an input.
      const rhs = equals + 2;
      const stop = body.length + 1;
      const value = kind === "egen" ? args.slice(rhs, stop) : unwrapped(args, rhs, stop, ends);
      expression = show(value);
      if (value.length < stop - rhs) unwrappedArgs = args.slice(0, rhs).concat(value, args.slice(stop));
      variables = args.slice(kind === "replace" ? 1 : rhs);
      if (kind === "egen" && !level[rhs - 1] && ends.has(rhs + 1) &&
          /^(?:mean|median|min|max|count|total|pctile|sd|rowmean|rowmedian|rowtotal)$/.test(args[rhs]?.text)) {
        summaries.push(show(args.slice(rhs, ends.get(rhs + 1) + 1)));
      }
    }
  }
  if (group) terms["by group/order"] = [group];
  if (kind === "sort" || kind === "gsort") terms["sort order"] = [
    kind === "gsort" ? show(pieces.filter((p, i) => p.text !== "+" || i > argumentsEnd)) : show(pieces)];
  if (coding && body.length) terms["variable options"] = [kind + " " + show(body)];
  if (splitting && body.length) terms["variable options"] = [kind + " " + show(body)];
  if (kind === "levelsof" && body.length) pairedTerms["level list"] = [show(body)];
  if (kind === "fillin" && body.length) (terms.sample ??= []).unshift("fillin " + show(body));
  if (quantile && body.length) terms["quantile calculation"] = [kind + " " + show(body)];
  if (kind === "contract" && body.length) terms["contract"] = [show(body)];
  if (kind === "tsfill") terms["panel/time settings"] = [kind];
  if (kind === "while" && args.at(-1)?.text === "{") pairedTerms["loop condition"] = [show(unwrapped(args, 1, args.length - 1, ends))];
  if (kind === "order" && body.length) pairedTerms["column order"] = [show(body)];
  if (/^(?:tabstat|tabulate|table)$/.test(kind) && body.length) pairedTerms["reported results"] = [show(body)];
  if (kind === "recode") terms.recode = [show(body)];
  if (kind === "rename") terms.rename = [show(body)];
  if (kind === "set" && body.length > 1) {
    const key = subcommandName(kind, body[0].text), value = show(body.slice(1));
    if (key === "seed" || key === "type") terms[key === "seed" ? "random seed" : "default storage type"] = [value];
    if (key === "level") terms["default confidence level"] = [Number.isFinite(Number(value)) ? String(Number(value)) : value];
    if (/^(?:obs|rng|rngstream|sortseed)$/.test(key)) terms["sample settings"] = [key + " " + value];
  }
  if (kind === "fvset" && body.length > 1) {
    const role = subcommandName(kind, body[0].text);
    if (role === "clear") terms["factor settings"] = [show(body)];
    if (body.length > 2 && (role === "base" || role === "design")) {
      const choice = subcommandName("fvset " + role, body[1].text);
      terms["factor settings"] = [role + " " + choice + " " + show(body.slice(2))];
    }
  }
  if (kind === "predict" && body.length) terms.prediction = [show(body), show(pieces.slice(argumentsEnd + 1))];
  if (postestimation.test(kind) && body.length) {
    const formula = show(body);
    terms["reported results"] = [kind === "test" ? formula.replace(/^(\w+) = 0$/, "$1") : formula];
  }
  if (kind === "estimates" && body.length >= 2) {
    const action = body[0].text;
    const target = words(body.slice(1))[0].replace(/^"([^"]*)"$/, "$1")
      .replace(/(^|[\\/])([^./\\]+)\.ster$/, "$1$2");
    if (action === "use" || action === "restore") terms["estimate source"] = [action + " " + target];
    if (action === "save" || action === "store") terms["estimate storage"] = [action + " " + target];
  }
  if (kind === "esttab" && body.length && body[0].text !== "using") {
    terms["reported results"] = [show(using < 0 ? body : body.slice(0, using - 1))];
  }

  const projection = keepDrop && comma < 0 && args.length > 1 && args.slice(1).every(({ text }) =>
    !/^(?:if|in)$/i.test(text))
    ? projectionFields(args.slice(1)) : null;
  const projectionKey = projection ? kind + " " + (projection.some(x => /[`$]/.test(x)) ? projection :
    projection.map(x => x === "_all" ? "*" : x).sort()).join(" ") : undefined;
  if (projection) terms[dataProjection] = [kind + " " + projection.join(" ")];

  // Compare explicit reshape commands without inferring stored reshape settings.
  const reshape = kind === "reshape" && /^(?:long|wide)$/.test(body[0]?.text);
  if (reshape) {
    terms["reshape direction"] = [body[0].text];
    if (body.length > 1) terms["reshape stubs"] = [words(body.slice(1)).map(stub => stub.replace(/^(\w+)@$/, "$1")).join(" ")];
  }
  if (kind === "collapse") {
    variables = end < 0 ? [] : args.slice(end);
    let statistic = "mean";
    const outcomes = [];
    for (let i = 1; i < args.length && !/^(?:if|in|\[)$/.test(args[i].text); i += 1) {
      const piece = args[i];
      if (piece.text === "(" && ends.has(i)) {
        statistic = show(args.slice(i + 1, ends.get(i))).toLowerCase();
        i = ends.get(i);
      } else {
        const target = [piece.text];
        while (i + 2 < args.length && /^(?:=|\.)$/.test(args[i + 1].text)) {
          target.push(args[i + 1].text, args[i + 2].text);
          i += 2;
        }
        variables.push(args[i]);
        outcomes.push(`(${statistic}) ${target.length === 3 && target[1] === "=" && target[0] === target[2] ? target[0] : target.join("")}`);
      }
    }
    if (outcomes.length) terms["collapse statistic"] = outcomes;
  }

  const assignment = (macro || /^(?:scalar|matrix|putexcel)$/.test(kind)) && literalName.test(args[1]?.text) && args[2]?.text === "=";
  for (let i = 0; !assignment && i < pieces.length - 3; i += 1) {
    if (pieces[i].text === "r" && pieces[i + 1].text === "(" && pieces[i + 3].text === ")"
        && summaryName.test(pieces[i + 2].text)) {
      summaries.push(`r(${pieces[i + 2].text})`);
    }
  }

  const excel = kind === "putexcel" && !condition && !pieces.some(p => /^matrix$|[`$]/.test(p.text));
  let cells, matrixWrite = false;
  const matrixAnchors = [];
  if (assignment) {
    // Independent cells commute. For a repeated cell, putexcel writes the last value.
    const assigned = new Map();
    if (excel) cells = assigned;
    let end = args.length;
    for (let i = end - 2; i >= 2; i--) {
      if (level[i] || args[i].text !== "=") continue;
      const name = kind === "putexcel" ? args[i - 1].text.toUpperCase() : args[i - 1].text;
      const from = i + 1, to = end;
      end = i - 1;
      if (cells && !/^[A-Z]{1,3}[1-9]\d*$/.test(name)) cells = undefined;
      if (!literalName.test(name) || assigned.has(name)) continue;
      const rhs = unwrapped(args, from, to, ends);
      let value = show(rhs).replace(/\br \( (\w+) \)/g, "r($1)");
      const code = value.replace(/"[^"]*"/g, "");
      const returned = [...code.matchAll(/\br\((\w+)\)/g)];
      const summary = returned.some(m => summaryName.test(m[1]));
      const matrixOutput = kind === "putexcel" && rhs[0]?.text === "matrix" && rhs[1]?.text === "(" &&
        syntax(rhs).ends.get(1) === rhs.length - 1;
      matrixWrite ||= matrixOutput;
      if (matrixOutput && /^[A-Z]{1,3}[1-9]\d*$/.test(name)) matrixAnchors.push(name);
      const result = matrixOutput || summary || estimateReference.test(code) || returned.some(m => postestimationName.test(m[1]));
      // Bare _b[x] works. A function or a space can split a putexcel expression and leave a stale cell.
      if (result && !matrixOutput && kind === "putexcel" && rhs.length === to - from &&
          (rhs.some(p => p.text === "(") || words(rhs).length > 1)) value += " (unparenthesized)";
      assigned.set(name, cells && { text: value, result });
      if (summary) {
        summaries.push(kind === "putexcel" ? name + " = " + value : value);
      } else if (result) {
        if (macro) macroList = value;
        else (terms["reported results"] ??= []).push(name + " = " + value);
      }
    }
    if (kind === "putexcel") summaries.sort();
  }

  const display = kind === "display" || macro && args[2]?.text === ":" && commandName(args[3]?.text) === "display";
  if (display || kind === "post" || kind === "frame" && args[1]?.text === "post" ||
      kind === "file" && args[1]?.text === "write") {
    // Printed references ignore surrounding captions and formats. Posted expressions also retain slot order.
    const slots = [];
    let hasStatistic = false;
    for (const [i, j] of ends) {
      if (j >= args.length) continue;
      const statistic = args[i - 1]?.text === "r" && args[i].text === "(" && j === i + 2 &&
        postestimationName.test(args[i + 1].text);
      hasStatistic ||= statistic;
      if (display ? statistic || /^(?:e|_b|_se)$/.test(args[i - 1]?.text) : !level[i] && args[i].text === "(") {
        slots.push(show(args.slice(display ? i - 1 : i, j + 1)));
      }
    }
    const value = slots.join(" ");
    if (hasStatistic || estimateReference.test(value.replace(/"[^"]*"/g, ""))) {
      if (macro) macroList = value;
      else terms["reported results"] = [value];
    } else if (!display && summaries.length) {
      summaries = slots.filter(slot => kind !== "file" || !/^\( `?"[^"]*"'? \)$/.test(slot))
        .map(slot => slot.replace(/\br \( (\w+) \)/g, "r($1)"));
    }
  }

  if (!/^(?:foreach|forvalues|forval|while|if|else|local|global|macro|input|program|display|di)$/.test(kind)) {
    const sample = sampleTerms(args, level, ends);
    // In a parenthesized twoway plot, qualifiers are inside the plot's argument list.
    if (kind === "twoway" || kind === "graph" && args[1]?.text === "twoway") {
      for (const [from, to] of ends) {
        if (from >= argumentsEnd || level[from] !== 0 || pieces[from].text !== "(") continue;
        const plot = pieces.slice(from + 1, to);
        const plotLevel = level.slice(from + 1, to).map((depth) => depth - 1);
        const plotComma = plot.findIndex(({ text }, i) => text === "," && plotLevel[i] === 0);
        sample.push(...sampleTerms(plot.slice(0, plotComma < 0 ? plot.length : plotComma), plotLevel, ends, from + 1));
      }
    }
    if (sample.length) terms.sample = keepDrop ? sample.map((s) => `${kind} ${s}`) : sample;
  }

  const duplicatesDrop = kind === "duplicates" && body[0]?.text === "drop";
  if (duplicatesDrop) (terms.sample ??= []).unshift(show(body));
  const duplicatesTag = kind === "duplicates" && body[0]?.text === "tag";
  if (duplicatesTag) terms["variable options"] = [show(body)];
  const draw = kind === "sample" || kind === "bsample";
  if (draw || kind === "expand") {
    const size = show(args.slice(0, body.length + 1));
    (terms.sample ??= []).unshift(size === "bsample _N" && pieces.length === 2 ? kind : size);
  }
  const missing = [];
  // A dot introducing a time-series reference is not a missing-value literal.
  const missingAt = (parts, i) => {
    const token = parts[i]?.text;
    if (!missingValue.test(token)) return false;
    if (token === "." && /^(?:[LFDS]\d*)+$/.test(parts[i - 1]?.text) &&
        literalName.test(parts[i + 1]?.text)) return false;
    // The lexer can keep ".y" together following L(1/3).y.
    if (parts[i - 1]?.text === ")" && /^\.[a-z]$/.test(token)) {
      for (const [from, to] of ends) {
        if (to === i - 1 && /^(?:[LFDS]\d*)+$/.test(parts[from - 1]?.text) &&
            parts[to].offset + 1 === parts[i].offset) return false;
      }
    }
    return true;
  };
  if (kind === "mvdecode" || kind === "mvencode") {
    missing.push(show(pieces));
  } else {
    for (let i = 1; i < pieces.length; i += 1) {
      const piece = pieces[i].text;
      if (/^(?:missing|mi)$/.test(piece) && pieces[i + 1]?.text === "(" && ends.has(i + 1)) {
        const negated = /^(?:!|~)$/.test(pieces[i - 1]?.text);
        missing.push(`${negated ? "!" : ""}missing ${show(pieces.slice(i + 1, ends.get(i + 1) + 1))}`);
      }
      if (missingAt(pieces, i)) {
        if (comparator.test(pieces[i - 1]?.text)) missing.push(show(pieces.slice(Math.max(0, i - 2), i + 1)));
        if (comparator.test(pieces[i + 1]?.text)) missing.push(show(pieces.slice(i, i + 3)));
      }
    }
    if (rewrite.test(kind) && args.some((_, i) => missingAt(args, i))) missing.push(show(unwrappedArgs ?? args));
  }
  const weights = [];
  const vce = [];
  if (estimator || keepDrop && terms.sample || /^(?:xtset|tsset|summarize|sort|gsort)$/.test(kind)) variables = args.slice(1);
  if (exporting && columns) variables = body.slice(1, using - 1);
  if (variables && group) for (const text of group.split(" ").slice(1)) variables.push({ text });
  let legacyVce, cutCodes;
  for (let i = 1; i < pieces.length; i += 1) {
    if (level[i] !== 0) continue;
    const { text } = pieces[i];
    if (startsWeight(pieces, i) && ends.has(i)) weights.push(show(pieces.slice(i, ends.get(i) + 1)));
    if (i <= argumentsEnd) continue;
    // Only expand documented top-level option names on commands that accept them.
    const call = pieces[i + 1]?.text === "(" && ends.has(i + 1);
    let option = optionNames.get((tabular ? format : kind) + " " + text + (call ? "(" : "")) ?? text;
    if (importing && option === "delimiters") option = "delimiter";
    if (importing && option === "bindquotes") option = "bindquote";
    if (reshape && call && /^(?:i|j)$/.test(option)) {
      terms["reshape " + option] = [show(pieces.slice(i + 2, ends.get(i + 1)))];
    }
    if (reshape && !call && option === "string") terms["reshape suffix type"] = ["string"];
    if (kind === "tabstat" && option === "statistics" && call) {
      const stats = show(pieces.slice(i + 2, ends.get(i + 1)));
      summaries.push(stats);
    }
    if (kind === "tabstat" && option === "casewise" && !call) missing.push("casewise");
    if (kind === "collapse" && option === "cw") missing.push("cw");
    if (call && /^(?:areg|reghdfe|ivreghdfe)$/.test(kind) && "absorb".startsWith(text)) option = "absorb";
    if (call && (directVce.has(kind) || /^(?:reghdfe|ivreghdfe|ivreg2)$/.test(kind))
        && text.length >= 2 && "cluster".startsWith(text)) option = "cluster";
    if (!call && (directVce.has(kind) || /^(?:xtpoisson|ivreg2)$/.test(kind)) && "robust".startsWith(text)) option = "robust";
    if (option === "vce" && call) {
      const type = pieces[i + 2];
      if (kind === "qreg") {
        const end = ends.get(i + 1);
        for (let j = i + 2; j < end; j++) {
          const word = pieces[j].text;
          if (level[j] === 1 && word.length >= 3 && "kernel".startsWith(word)
              && j > i + 2 && pieces[j - 1].text !== "(") {
            pieces[j] = { ...pieces[j], text: "kernel" };
          }
        }
      }
      if ((nestedVce.has(kind) || kind === "qreg") && (ends.get(i + 1) === i + 3 || pieces[i + 3]?.text === ",")
          && "robust".startsWith(type.text)) {
        pieces[i + 2] = { ...type, text: "robust" };
      }
      if ((nestedVce.has(kind) || kind === "reghdfe") && type.text.length >= 2 && "cluster".startsWith(type.text)) {
        pieces[i + 2] = { ...type, text: "cluster" };
      }
    }
    if (/^(?:regress|ivregress|heckman)$/.test(kind) && !call && text.length >= 3 && "noconstant".startsWith(text)) option = "noconstant";
    if (!call && option === "eform" && kind === "xtpoisson") option = "irr";
    if (!call && option === "eform" && kind === "xtlogit" &&
        pieces.some((p, j) => j > argumentsEnd && !level[j] && p.text === "pa")) option = "or";
    if (option !== text) pieces[i] = { ...pieces[i], text: option };
    const optionText = call ? show(pieces.slice(i, ends.get(i + 1) + 1)) : option;
    if (duplicatesDrop && !call && option === "force") (terms.sample ??= []).push("force");
    if (duplicatesTag && call && option === "generate") terms["variable options"].push(optionText);
    if (coding && (call ? /^(?:generate|label|maxlength)$/.test(option) : option === "noextend")) {
      (terms["variable options"] ??= []).push(optionText);
    }
    if (kind === "expand" && call && option === "generate") terms["variable options"] = [optionText];
    if (splitting && (kind === "split" ?
        (call ? /^(?:generate|parse|limit|ignore)$/.test(option) : /^(?:notrim|destring|force|float|percent)$/.test(option)) :
        (call ? /^(?:by|generate)$/.test(option) : /^(?:sequential|missing|shortlabel)$/.test(option)))) {
      if (!(option === "generate" && body.length === 1 && literalName.test(body[0].text) &&
          optionText === "generate ( " + body[0].text + " )")) {
        (terms["variable options"] ??= []).push(optionText);
      }
    }
    if (kind === "levelsof" && (call ? /^(?:local|separate|matcell|matrow)$/.test(option) :
        /^(?:clean|missing|hexadecimal)$/.test(option))) {
      if (optionText !== 'separate ( " " )') (pairedTerms["level list"] ??= []).push(optionText);
      if (call && option === "local" && ends.get(i + 1) === i + 3 && literalName.test(pieces[i + 2]?.text)) {
        levelLocal = "local " + pieces[i + 2].text;
      }
    }
    if (quantile && (call ? /^(?:nquantiles|percentiles|cutpoints|genp)$/.test(option) : option === "altdef")) {
      if (optionText !== "nquantiles ( 2 )") (terms["quantile calculation"] ??= []).push(optionText);
    }
    if (kind === "contract" && (call ? /^(?:freq|cfreq|percent|cpercent)$/.test(option) : /^(?:nomiss|zero)$/.test(option))) {
      if (optionText !== "freq ( _freq )") (terms["contract"] ??= []).push(optionText);
    }
    if (kind === "tsfill" && !call && option === "full") terms["panel/time settings"].push(option);
    if (kind === "order" && (call ? /^(?:before|after)$/.test(option) : /^(?:last|alphabetic|sequential)$/.test(option))) {
      (pairedTerms["column order"] ??= []).push(optionText);
    }
    if (kind === "tabstat" && call && option === "by" ||
        kind === "tabulate" && (call ? /^(?:generate|matcell|matrow|matcol)$/.test(option) :
          /^(?:row|column|cell|chi2|missing|nofreq|expected|exact|lrchi2)$/.test(option)) ||
        kind === "table" && (call ? /^(?:statistic|command|totals|across)$/.test(option) : /^(?:missing|nototals|listwise)$/.test(option))) {
      (pairedTerms["reported results"] ??= []).push(optionText);
    }
    if (kind === "sample" && option === "count" && !call ||
        kind === "bsample" && call && /^(?:strata|cluster|idcluster|weight)$/.test(option)) {
      terms.sample.push(optionText);
      if (option === "weight") drawWeight = pieces[i + 2].text;
      continue; // Bootstrap clusters define the resampling unit.
    }
    if ((kind === "collapse" || kind === "egen" || kind === "sample") && option === "by" && call) {
      const members = pieces.slice(i + 2, ends.get(i + 1));
      variables?.push(...members);
      if (kind === "collapse") terms["collapse groups"] = [optionText];
      else terms["by group/order"] = ["by " + show(members)];
    }
    if (estimator && call && (option === "absorb" || option === "cluster" ||
        option === "vce" && pieces[i + 2].text === "cluster")) {
      variables.push(...pieces.slice(i + (option === "vce" ? 3 : 2), ends.get(i + 1)));
    }
    if (setup && (call ? /^(?:strata|failure|id|fpc|enter|exit|origin|scale)$/.test(option) : option === "clear")) {
      (terms[setup] ??= []).push(optionText);
    }
    if (kind === "xtreg" && !call && /^(?:sa|wls)$/.test(option)) (terms["model options"] ??= []).push(option);
    if (kind === "xtreg" && call && option === "corr") {
      const arg = pieces[i + 2].text;
      const full = ["independent", "exchangeable"].find(word => arg.length >= 3 && word.startsWith(arg));
      if (full !== "exchangeable") (terms["model options"] ??= []).push(full ? "corr ( independent )" : optionText);
    }
    if (/^(?:xtlogit|xtprobit)$/.test(kind) && call && /^(?:intpoints|intmethod)$/.test(option)
        && optionText !== "intpoints ( 12 )" && optionText !== "intmethod ( mvaghermite )") {
      (terms["model options"] ??= []).push(optionText);
    }
    if (kind === "estimates") {
      if (body[0]?.text === "save" && !call && /^(?:append|replace)$/.test(option)) terms["estimate storage"]?.push(option);
      if (body[0]?.text === "use" && option === "number" && call && optionText !== "number ( 1 )") {
        terms["estimate source"]?.push(optionText);
      }
    }
    if (option === "eform" && (kind === "xtreg" || call && /^(?:regress|ivregress)$/.test(kind))) {
      const label = call ? words(pieces.slice(i + 2, ends.get(i + 1))).join(" ").replace(/^(?:\x60)?"(.*)"'?$/, "$1") : "exp(b)";
      if (label) (terms["reported results"] ??= []).push("eform ( " + label + " )");
    }
    if (call && option === "level" && (estimator || postestimation.test(kind)) && Number.isFinite(Number(pieces[i + 2]?.text)) ||
        !call && reportedFlags.has(kind + " " + option) ||
        kind === "lincom" && !call && /^(?:eform|or|hr|shr|irr|rrr)$/.test(option) ||
        kind === "etable" && call && /^(?:estimates|keep)$/.test(option) ||
        kind === "esttab" && call && /^(?:keep|drop)$/.test(option) ||
        kind === "margins" && (call ? /^(?:at|over|predict|dydx|eyex|dyex|eydx|expression)$/.test(option)
          : /^(?:atmeans|post)$/.test(option))) {
      (terms["reported results"] ??= []).push(optionText);
    }
    if (kind === "esttab" && /^(?:se|p|ci|eform)$/.test(option)) (terms["reported results"] ??= []).push(option);
    if (kind === "etable" && call && /^(?:cstat|mstat)$/.test(option)) {
      (terms["reported results"] ??= []).push(option + " " + pieces[i + 2].text);
    }
    if (matrixWrite && !call && /^(?:names|rownames|colnames)$/.test(option)) {
      (terms["reported results"] ??= []).push(option);
    }
    if (kind === "egen") {
      const fn = expression?.split(" ", 1)[0];
      if (option === "p" && call && summaries[0]?.startsWith("pctile ") && optionText !== "p ( 50 )") summaries.push(optionText);
      if (!call && "missing".startsWith(option) && /^(?:total|rowtotal|group|tag)$/.test(fn)) missing.push("missing");
      let value;
      if (fn === "std" && call && ("mean".startsWith(option) || "sd".startsWith(option))) {
        const name = option[0] === "m" ? "mean" : "sd";
        if (ends.get(i + 1) === i + 3 && Number(pieces[i + 2].text) === (name === "mean" ? 0 : 1)) continue;
        value = name + optionText.slice(option.length);
      }
      if (fn === "cut") {
        if (call && option === "at") value = optionText.replaceAll(" , ", " ");
        if (call && "group".startsWith(option)) value = "group" + optionText.slice(option.length);
        if (!call && "label".startsWith(option)) value = "label";
        if (!call && option.length >= 2 && "icodes".startsWith(option)) cutCodes = true;
      }
      if (fn === "rank" && !call) {
        for (const name of ["field", "track", "unique"]) if (name.startsWith(option)) value = name;
      }
      if (fn === "group" && "label".startsWith(option)) value = "label" + (call ? optionText.slice(option.length) : "");
      if (/^(?:anycount|anymatch|anyvalue)$/.test(fn) && call && "values".startsWith(option)) value = "values" + optionText.slice(option.length);
      if (fn === "concat") {
        const full = (call ? [["punct",1], ["format",1], ["maxlength",4]] : [["decode",1]]).find(
          ([name,min]) => option.length >= min && name.startsWith(option))?.[0];
        if (full) value = full + optionText.slice(option.length);
      }
      if (!call && /^(?:min|max|mode)$/.test(fn) && option.length >= 4 && "missing".startsWith(option)) missing.push("missing");
      if (fn === "mode") {
        const full = (call ? ["nummode"] : ["minmode","maxmode"]).find(word => option.length >= (call ? 2 : 3) && word.startsWith(option));
        if (full) value = full + optionText.slice(option.length);
      }
      if (fn === "pc" && option === "prop" && !call) value = option;
      if (fn === "rownonmiss" && !call && "strok".startsWith(option)) value = "strok";
      if (fn === "seq" && call) {
        const full = ["from","to","block"].find(word => word.startsWith(option));
        if (full) {
          value = full + optionText.slice(option.length);
          if (value === "from ( 1 )" || value === "block ( 1 )") value = undefined;
        }
      }
      if (fn === "ends") {
        const full = (call ? [["punct",1]] : [["trim",2],["head",1],["last",1],["tail",1]]).find(
          ([name,min]) => option.length >= min && name.startsWith(option))?.[0];
        if (full) value = full + optionText.slice(option.length);
        if (value === "head" && !pieces.some((p,j) => j > argumentsEnd && !level[j] &&
            /^(?:l|la|las|last|t|ta|tai|tail)$/.test(p.text))) value = undefined;
      }
      if (value) (terms["variable options"] ??= []).push(value);
    }
    if (!call && kind === "replace" && option === "nopromote") terms["variable options"] = [option];
    if (!call && kind === "recast" && option === "force") terms["variable options"] = ["force " + show(body.slice(1))];
    if (conversion && (call ? /^(?:generate|ignore|format)$/.test(option)
      : /^(?:replace|force|float|percent|dpcomma|usedisplayformat)$/.test(option))) {
      const arg = call ? words(pieces.slice(i + 2, ends.get(i + 1))).join(" ") : "";
      const value = option === "ignore" ? arg.replace(/^([^",\s]+)$/, '"$1"') : arg.replace(/^"([^"]*)"$/, "$1");
      if (option !== "format" || value !== "%12.0g") {
        (terms["variable options"] ??= []).push(call ? option + "(" + value + ")" : option);
      }
    }
    if (kind === "recode" && (call ? /^(?:generate|prefix|label)$/.test(option) : option === "copyrest")) terms.recode.push(optionText);
    if (kind === "merge" && (call ? /^(?:keepusing|generate)$/.test(option) : /^(?:update|replace|force|nogenerate|nolabel|nonotes|sorted)$/.test(option))) {
      if (optionText === "generate ( _merge )") continue;
      (terms["merge options"] ??= []).push(optionText);
    }
    if (kind === "append" && (call ? /^(?:keep|generate)$/.test(option) : /^(?:force|nolabel|nonotes)$/.test(option)) ||
        kind === "joinby" && (call ? option === "_merge" : /^(?:update|replace|nolabel)$/.test(option))) {
      (terms[kind + " options"] ??= []).push(optionText);
    }
    if (importing && call && option === "case") {
      const arg = pieces[i + 2].text;
      const full = ["upper", "lower", "preserve"].find(word => word.startsWith(arg) && (word !== "preserve" || arg.length >= 3));
      if (full !== (format === "excel" ? "preserve" : "lower")) (terms["input data"] ??= []).push(full ? "case ( " + full + " )" : optionText);
    }
    if (importing && (format === "excel" ? /^(?:sheet|cellrange|firstrow|allstring)$/.test(option)
        : call ? /^(?:varnames|rowrange|colrange|stringcols|numericcols|delimiter|encoding|bindquote|stripquotes|parselocale|decimalseparator|groupseparator|emptylines|maxquotedrows)$/.test(option)
          : /^(?:asfloat|asdouble)$/.test(option))) {
      if (optionText === "emptylines ( skip )" || optionText === "bindquote ( loose )" || optionText === "maxquotedrows ( 20 )") continue;
      let value = optionText;
      if (/^(?:sheet|encoding)$/.test(option) && call) {
        const fields = words(pieces.slice(i + 2, ends.get(i + 1)));
        const literal = fields.length === 1 && fields[0].replace(/^"([\w.-]+)"$/, "$1");
        if (literal && /^[\w.-]+$/.test(literal)) value = option + " ( " + literal + " )";
      }
      if (optionText === "maxquotedrows ( 0 )") value = "maxquotedrows ( unlimited )";
      (terms["input data"] ??= []).push(value);
    }
    if (terms["output file"] && (call ? /^(?:sheet|firstrow|cell|version|delimiter)$/.test(option) :
        /^(?:replace|append|nolabel|novarnames|datafmt)$/.test(option) || kind === "putexcel" && option === "modify" ||
          exporting && format === "excel" && /^(?:sheetreplace|sheetmodify)$/.test(option))) {
      if (optionText === 'delimiter ( "," )') continue;
      let value = optionText;
      if (option === "sheet") value = value.replace(/^sheet \( "(\w+)"/, "sheet ( $1");
      if (option === "firstrow" && ends.get(i + 1) === i + 3) {
        const arg = pieces[i + 2].text;
        const full = ["variables", "varlabels"].find(word => arg.length >= 3 && word.startsWith(arg));
        if (full) value = "firstrow ( " + full + " )";
      }
      terms["output file"].push(value);
    }
    // Keep display options out of the model and leave VCE and fixed effects to their own rows.
    if (terms.model && !(kind === "areg" && option === "noconstant")
        && !(kind === "qreg" && option === "kernel") && (call
        ? /^(?:family|link|offset|exposure|group|time|ivar|gvar|tvar|method|select|strata|shared|frailty|constraints|quantile|ll|ul|covs|kernel|bwselect|h|p|q|c)$/.test(option)
        : /^(?:noconstant|hascons|asis|twostep|firstdiff|efron|breslow|exactm|exactp|keepsingletons|gmm2s|liml|notyet)$/.test(option))) {
      (terms["model options"] ??= []).push(optionText);
    }
    if (terms.model && !call && panelMethods.get(kind)?.includes(text)) terms["panel model"] = [text];
    if (kind === "regress" && !call && /^(?:hc2|hc3|mse1)$/.test(option)) {
      legacyVce = option === "mse1" ? option : "vce ( " + option + " )";
    }
    if (option === "absorb" && call) terms["fixed effects"] = [absorbedTerms(kind, optionText)];
    if (option === "robust" && !call || /^(?:vce|cluster)$/.test(option) && call) {
      if (option === "robust" && (directVce.has(kind) || kind === "xtpoisson")) vce.push("vce ( robust )");
      else if (option === "cluster" && (directVce.has(kind) || kind === "reghdfe")) {
        vce.push("vce ( cluster " + show(pieces.slice(i + 2, ends.get(i + 1))) + " )");
      } else vce.push(optionText);
    }
    if (/^(?:merge|joinby)$/.test(kind) && /^(?:keep|assert|unmatched)$/.test(option) && call) {
      let selection = optionText;
      if (kind === "joinby" && option === "unmatched" && ends.get(i + 1) === i + 3) {
        const arg = pieces[i + 2].text;
        const full = ["none", "both", "master", "using"].find(word => word.startsWith(arg));
        if (full === "none") continue;
        if (full) selection = "unmatched ( " + full + " )";
      }
      if (kind === "merge" && /^(?:keep|assert)$/.test(option)) {
        const codes = pieces.slice(i + 2, ends.get(i + 1)).map(p => /^[1-5]$/.test(p.text) ? mergeCodes[p.text] : p.text);
        if (codes.every(code => mergeCodes.includes(code))) selection = option + " ( " + codes.sort().join(" ") + " )";
      }
      if (kind === "merge" && option === "assert") {
        (terms["merge options"] ??= []).push(selection);
        continue;
      }
      (terms.sample ??= []).push(selection);
    }
  }
  // group() and label already imply icodes. Only label changes the exported labels.
  if (cutCodes && !terms["variable options"]?.some(v => v === "label" || v.startsWith("group "))) {
    (terms["variable options"] ??= []).push("icodes");
  }
  terms["variable options"]?.sort();
  if (conversion) terms["variable options"]?.unshift(body.length ? show(args) : kind + " _all");
  terms["model options"]?.sort();
  if (kind === "recode" && terms.recode?.length > 2) terms.recode = [terms.recode[0], ...terms.recode.slice(1).sort()];
  if (kind === "gsort") terms["sort order"] = [show(pieces.filter((p,i) => p.text !== "+" || i > argumentsEnd))];
  terms["merge options"]?.sort();
  terms["append options"]?.sort();
  // With unmatched(none), _merge() explicitly requests a new marker.
  if (kind === "joinby" && terms.sample?.some(value => /^unmatched \( (?:both|master|using) \)$/.test(value))) {
    if (terms["joinby options"]) {
      terms["joinby options"] = terms["joinby options"].filter(value => value !== "_merge ( _merge )");
      if (!terms["joinby options"].length) delete terms["joinby options"];
    }
  }
  terms["joinby options"]?.sort();
  for (const name of ["quantile calculation", "contract"]) if (terms[name]?.length > 2) {
    terms[name] = [terms[name][0], ...terms[name].slice(1).sort()];
  }
  if (kind === "bsample") terms.sample.sort();
  const output = terms["output file"];
  // Stata 18 also accepts the legacy sheetreplace/sheetmodify spelling.
  if (exporting && format === "excel" && output) {
    const modes = output.filter(value => /^(?:sheetreplace|sheetmodify)$/.test(value));
    const sheet = output.findIndex(value => value.startsWith("sheet ( ") && !value.includes(" , "));
    if (modes.length === 1 && sheet > 0) {
      output[sheet] = output[sheet].slice(0, -2) + " , " + modes[0].slice(5) + " )";
      output.splice(output.indexOf(modes[0]), 1);
    }
  }
  if (output?.length > 2) terms["output file"] = [output[0], ...output.slice(1).sort()];
  const literalTarget = fileTarget && !/[`$]/.test(fileTarget);
  const savedAll = literalTarget && (/^save(?:old)?$/.test(kind) || exporting && (!columns || /^(?:_all|\*)$/.test(columns)))
    ? (exporting ? format : "dta") + " " + fileTarget : undefined;
  let exportWrite, excelTarget;
  if ((exporting || kind === "putexcel" && body[0]?.text === "set") && literalTarget) {
    const sheet = output.find(value => value.startsWith("sheet ( "));
    const match = /^sheet \( (.+?)(?: , (modify|replace))? \)$/.exec(sheet ?? "");
    const name = match?.[1].replace(/^"([^"]*)"$/, "$1");
    const sheetMode = match?.[2] ?? (output.includes("sheetreplace") ? "replace" : output.includes("sheetmodify") ? "modify" : "");
    const workbookReplace = output.includes("replace");
    const target = {
      path: fileTarget, format, sheet: name ?? "(default sheet)", sheetMode, workbookReplace,
      anchor: output.find(value => value.startsWith("cell ( ")) ?? "cell ( A1 )",
    };
    if (exporting) exportWrite = target;
    else if (!/[`$]/.test(target.sheet)) excelTarget = {path:fileTarget,sheet:target.sheet};
  }
  terms["input data"]?.sort();
  if (pairedTerms["level list"]?.length > 2) {
    pairedTerms["level list"] = [pairedTerms["level list"][0], ...pairedTerms["level list"].slice(1).sort()];
  }
  // Table statistic order is itself visible in the output; row/column flags commute.
  if (kind === "tabulate" && pairedTerms["reported results"]?.length > 2) {
    pairedTerms["reported results"] = [pairedTerms["reported results"][0], ...pairedTerms["reported results"].slice(1).sort()];
  }
  if (kind === "table" && pairedTerms["reported results"]?.filter(value => /^(?:statistic|command) \(/.test(value)).length === 1) {
    pairedTerms["reported results"] = pairedTerms["reported results"].filter(value => value !== "statistic ( frequency )");
  }
  // etable prints repeated cstat and mstat entries in the order requested.
  if (kind === "etable") terms["reported results"]?.sort((a,b) => a.split(" ")[0].localeCompare(b.split(" ")[0]));
  else if (kind !== "margins") terms["reported results"]?.sort();
  if (summaries.length) terms["summary statistic"] = summaries;
  if (missing.length) terms["missing-value handling"] = missing;
  if (weights.length) terms.weights = weights;
  if (legacyVce && !pieces.some((p,i) => i > argumentsEnd && !level[i] && /^(?:robust|cluster)$/.test(p.text))) vce.push(legacyVce);
  if (vce.length && !(kind === "regress" && !weights.length && !design.length &&
      vce.length === 1 && vce[0] === "vce ( ols )")) terms.VCE = vce;
  if ((kind === "xtset" || kind === "tsset") && pieces.length > 1) {
    const options = [];
    for (let i = argumentsEnd + 1; i < pieces.length; i++) {
      const end = ends.get(i + 1) ?? i;
      const value = show(pieces.slice(i, end + 1));
      if (value !== "delta ( 1 )") options.push(value);
      i = end;
    }
    terms["panel/time settings"] = [show(args) + (options.length ? " , " + options.sort().join(" ") : "")];
  }
  const guarded = Boolean(terms.model || terms.sample || expression || reshape || coding || splitting || quantile ||
    input || terms["output file"] || terms.contract);
  if (condition && guarded) terms["execution condition"] = [condition];
  const openFile = kind === "file" && args[1]?.text === "open" && args[3]?.text === "using" && args.length > 4
    ? { handle: args[2].text, destination: args.slice(4).map(({ text }) => text).join("").replace(/^"|"$/g, ""), code: show(pieces) }
    : undefined;
  let loop;
  if (kind === "foreach" && args[2]?.text === "in" && args.at(-1)?.text === "{") {
    const items = words(args.slice(3, -1));
    loop = { macro: args[1].text, list: items.join(" "), values: items.map(word => word.replace(/^(?:`)?"([^"]*)"'?$/, "$1")) };
  }
  const callArguments = (kind === "do" || kind === "include") && args[1] ? words(args.slice(1)) : [];
  const script = callArguments.length ? filename(callArguments[0]) : undefined;
  const scriptArguments = callArguments.slice(1).map(word => word.replace(/^"([^"]*)"$/, "$1"));
  const profile = kind === "do" && /(?:^|[\\/])profile\.do$/i.test(script);
  const loadClear = kind === "use" && args.length > 1 && pieces.some(({ text }, i) =>
    i > argumentsEnd && level[i] === 0 && /^clear$/i.test(text) && pieces[i + 1]?.text !== "(");
  const directory = kind === "cd" && args.length > 1;
  const logClose = kind === "log" && args[1]?.text === "close" && comma < 0 &&
    (args.length === 2 || args.length === 3 && literalName.test(args[2].text))
    ? args[2]?.text ?? "" : undefined;
  const storageType = /^(?:gen|egen|recast)$/.test(kind) && /^(?:byte|int|long|float|double|str(?:0*[1-9]\d*|L))$/.test(args[1]?.text)
    ? args[1].text.replace(/^str0+/, "str") : undefined;
  const storageTarget = storageType && (kind === "recast"
    ? args.length > 2 && args.slice(2).every(({ text }) => literalName.test(text)) && show(args.slice(2))
    : literalName.test(args[2]?.text) && args[3]?.text === "=" && args[2].text);
  let setting;
  if (kind === "label" || kind === "format") {
    const fields = words(body).map(word => word.replace(/^"(\w+)"$/, "$1"));
    const role = kind === "label" ? subcommandName(kind, fields.shift()) : kind;
    if (role === "format" && fields[0]?.startsWith("%")) fields.push(fields.shift());
    if (role === "values" && fields.length === 1) fields.push(".");
    if (/^(?:define|values|variable|format)$/.test(role) && fields.length >= 2) setting = [role, ...fields];
  }
  const randomDraw = draw && (kind === "bsample" || Number(body[0]?.text) !== 100 || terms.sample.includes("count"));
  const comparable = unwrappedArgs ? unwrappedArgs.concat(pieces.slice(argumentsEnd)) : pieces;
  const blockStart = command[0]?.text === "}" ? 1 : 0;
  const blockKind = command[blockStart]?.text;
  const blockGuard = command.at(-1)?.text === "{" && /^(?:if|else)$/.test(blockKind)
    ? guardText(command, blockStart, command.length - 1) : undefined;
  const usesSeed = randomDraw || (expression || terms.sample) && args.some(({ text }, i) =>
    /^(?:runiform|rnormal|rbinomial)$/.test(text) && args[i + 1]?.text === "(");
  const boundary = reshape || input || terms["sort order"] || terms.prediction || expression?.includes("e ( sample )") ||
    keepDrop && !terms[dataProjection] || duplicatesDrop || kind === "recode" && comma < 0 ||
    randomDraw && !drawWeight || kind === "recast" && terms["variable options"] ||
    /^(?:restore|replace|collapse|expand|contract|tsfill|fillin)$/.test(kind);
  // Row indices and running sums depend on the preceding sort. Matrix entries and weights do not.
  const positional = usesSeed || (terms.model || terms.sample || expression) && args.some(({ text }, i) =>
    text === "in" || text === "_n" || text === "sum" && args[i + 1]?.text === "(" && /^(?:gen|replace)$/.test(kind) ||
    i > 0 && text === "[" && ends.has(i) && !startsWeight(args, i) && literalName.test(args[i - 1].text) &&
      !/^_(?:b|se)$/.test(args[i - 1].text) && !args.slice(i, ends.get(i)).some(p => p.text === ","));
  return {
    boundary, positional, drawWeight, usesSeed, setting, cells, excelSet: excel && !!terms["output file"],
    guarded, semanticMatch: keepDrop || coding || exporting, savedAll, exportWrite, excelTarget, matrixAnchors,
    excelClear: kind === "putexcel" && body[0]?.text === "clear",
    foreignFrame: design.some(value => value.startsWith("frame ")),
    kind: keepDrop || draw ? (terms[dataProjection] ? dataProjection : "sample edit") : kind,
    summaryVars: kind === "summarize" && body.length ? show(body) : undefined,
    summaryMode: kind === "summarize" && pieces.slice(argumentsEnd + 1).some(p => "detail".startsWith(p.text)) ? "detail" :
      kind === "summarize" && pieces.slice(argumentsEnd + 1).some(p => p.text.length >= 4 && "meanonly".startsWith(p.text)) ? "meanonly" : "",
    range: kind === "forvalues" && args.at(-1)?.text === "{" ? show(args.slice(2, -1)) : undefined,
    collection: kind === "foreach" && args[2]?.text === "of" && args.at(-1)?.text === "{"
      ? show(args.slice(3, -1)) : undefined,
    identity, expression, macroList, macroSource, input, script, scriptArguments, variables, projectionKey, projection,
    projectionVerb: keepDrop ? kind : undefined,
    renamePair: kind === "rename" && body.length === 2 && body.every(p => literalName.test(p.text)) ? body.map(p=>p.text) : undefined,
    blockGuard, levelLocal,
    columns: tabular && (columns || (exporting ? "_all" : "(file defaults)")),
    defaultVce: kind === "regress" && !design.length
      ? (weights[0]?.startsWith("[ pw ") ? "vce ( robust )" : "vce ( ols )")
      : kind === "xtreg" && !design.length && terms["panel model"]?.[0] !== "mle" ? "vce ( conventional )" : undefined,
    // Identical tokens can hide spaces that split an unparenthesized putexcel expression.
    normalized: terms.model ? null : JSON.stringify([condition, group, store, design, input, loop?.list, projectionKey,
      kind === "putexcel" ? [show(pieces), terms] : show(comparable)]),
    terms, pairedTerms, openFile, loop, profile, loadClear, directory, logClose, storageType, storageTarget,
  };
}

// Bind settings once to a shared adjacent export. Use the old file order on both sides.
function markExportSettings(settings, commands, start, matched, before) {
  const uses = new Map(), labels = new Map();
  for (let i = start; commands[i]?.kind === "export" && commands[i].columns; i++) {
    const output = commands[i], peer = matched.get(output);
    const options = output.terms["output file"], other = peer?.terms["output file"];
    if (!options || !other || output.columns !== peer.columns) continue;
    for (const name of output.columns.split(" ")) {
      const use = role => {
        const key = role + " " + name, first = uses.get(key);
        if (!first || !before && peer.position < matched.get(first).position) uses.set(key, output);
      };
      if (!options.includes("nolabel") && !other.includes("nolabel")) use("values");
      if (options.includes("firstrow ( varlabels )") && other.includes("firstrow ( varlabels )")) use("variable");
      if (options.includes("datafmt") && other.includes("datafmt")) use("format");
      if (options[0].startsWith("export excel ") && other[0].startsWith("export excel ")) use("date");
    }
  }
  for (const { setting, line } of settings) {
    if (setting[0] === "define") labels.set(setting[1], { line, name: setting[1], text: setting.slice(2).join(" ") });
  }
  const consumer = (role, name) => uses.get(role + " " + name) ?? uses.get(role + " _all");
  for (const { setting, line } of settings) {
    const [role, ...fields] = setting;
    if (role === "define") continue;
    const value = fields.pop();
    for (const name of fields) {
      if (!literalName.test(name)) continue;
      const label = role === "values" && labels.get(value);
      let output = consumer(role, name), text = label?.text ?? value;
      if (role === "values" && value === ".") text = "";
      if (role === "format" && !output) {
        // Excel converts dates to serial values but ignores ordinary display precision.
        output = consumer("date", name);
        text = value.replace(/^%d/, "%td").match(/^%t[dcCwmqhy]/)?.[0];
      }
      if (!output) continue;
      const category = role === "values" ? "export labels" : role === "variable" ? "export header" : "export format";
      (output.settings ??= new Map()).set(role + " " + name, { line, category, name, text, label });
    }
  }
}

function fileHandleChanges(oldCommands, newCommands) {
  const before = oldCommands.filter(({ openFile }) => openFile);
  if (!before.some(({ openFile }) => literalName.test(openFile.handle))) return [];
  const after = newCommands.filter(({ openFile }) => openFile);
  const key = ({ openFile }) => JSON.stringify([openFile.handle, openFile.destination]);
  const oldLocalOpens = new Set(before.filter(({ openFile }) => localHandle.test(openFile.handle)).map(key));
  const retainedLiterals = new Set(after.filter(({ openFile }) => literalName.test(openFile.handle)).map(key));
  const localOpens = after.filter((command) => localHandle.test(command.openFile.handle) && !oldLocalOpens.has(key(command)));
  if (!localOpens.length) return [];

  const replacements = new Map(localOpens.map((command) => [command.openFile.destination, command]));
  // A shared open in `foreach model in a b` can replace both former literal opens.
  const newLocalOpens = new Set(localOpens);
  const blocks = [];
  for (const command of newCommands) {
    if (command.code.startsWith("}")) blocks.pop();
    if (command.code.endsWith("{")) blocks.push(command.loop);
    if (!newLocalOpens.has(command)) continue;
    const template = command.openFile.destination.match(/^([^`]*)`([A-Za-z_]\w*)'([^`]*)$/);
    if (!template) continue;
    const [, prefix, name, suffix] = template;
    const loop = blocks.findLast((loop) => loop?.macro === name);
    for (const value of loop?.values ?? []) {
      const destination = prefix + value + suffix;
      if (!replacements.has(destination)) replacements.set(destination, command);
    }
  }

  return before.flatMap((command) => {
    const { openFile, line } = command;
    if (!literalName.test(openFile.handle) || retainedLiterals.has(key(command))) return [];
    const replacement = replacements.get(openFile.destination);
    if (!replacement) return [];
    return [{ oldLine: line, newLine: replacement.line, differences: [{
      category: handleScope, before: openFile.code, after: replacement.openFile.code,
    }] }];
  });
}

// A formerly self-contained stage can now exit successfully without running its loop.
function callerLists(commands, removed) {
  const defined = new Set(), inputs = new Set(), lists = new Map();
  for (const { code, line, collection, levelLocal } of commands) {
    if (code.startsWith("args ")) for (const name of code.split(" ").slice(1)) inputs.add(name);
    const assignment = code.replace(/^\w+/, commandName).match(/^(?:if .+ )?((?:local|global) \w+) .+$/);
    if (assignment) defined.add(assignment[1]);
    if (levelLocal) defined.add(levelLocal);
    const loop = collection?.match(/^((local|global) (\w+))$/);
    if (!loop || defined.has(loop[1]) || lists.has(loop[1])) continue;
    if (loop[2] === "global" || inputs.has(loop[3]) || removed?.has(loop[1])) lists.set(loop[1], line);
  }
  return lists;
}

function findResultChanges(before, after, { oldLine = 1, newLine = 1 } = {}) {
  if (before.includes("\0") || after.includes("\0")) {
    const encoding = text => text.includes("\0") ? "contains NUL bytes" : "text";
    return before === after ? [] : [{ oldLine, newLine, differences: [
      { category: "source comparison unverified", before: encoding(before), after: encoding(after) },
    ] }];
  }
  const read = (text, line) => statements(text, line).map((command) => ({
    ...(resultTerms(command) ?? { kind: "", terms: {} }), code: show(command), line: command[0].line,
  }));
  const oldCommands = read(before, oldLine);
  const newCommands = read(after, newLine);
  const oldFits = new Map(), newFits = new Map(), exportBlocks = [];
  for (const [commands, storedFits] of [[oldCommands, oldFits], [newCommands, newFits]]) {
    const definitions = new Map(), generated = new Map(), savedGenerated = new Map(), blocks = [];
    let settings = [];
    // Only the final, uninterrupted putexcel block. Later writes could mask an earlier change.
    let excelStart = commands.findLastIndex(c => c.kind === "putexcel");
    while (commands[excelStart]?.cells) excelStart--;
    let adjacentFit, adjacentDraw, activeExcel;
    for (let i = 0; i < commands.length; i++) {
      const header = commands[i], previous = commands[i - 1], fit = adjacentFit;
      const stored = header.terms["estimate storage"]?.[0];
      // Only a literal progress message and estimates store preserve this direct link.
      const message = header.kind === "display" && /^\w+(?: as (?:text|txt))? "[^"`$]*"$/.test(header.code);
      if (!message && !/^store /.test(stored) && !header.excelSet) {
        adjacentFit = header.terms.model || header.terms["estimate source"] ? header : undefined;
      }
      header.position = i;
      if (header.kind === "putexcel" && header.terms["output file"] || header.excelClear) activeExcel = header.excelTarget;
      if (header.kind === "putexcel" && activeExcel && header.matrixAnchors?.length === 1) {
        header.exportWrite = {...activeExcel,format:"excel",sheetMode:"modify",workbookReplace:false,
          anchor:"cell ( " + header.matrixAnchors[0] + " )"};
      }
      if (i === excelStart && !blocks.length && header.excelSet && commands[i + 2]?.cells) {
        for (let j = i + 1; commands[j]?.cells; j++) {
          const write = commands[j];
          write.sheetStart = i;
          for (const [name, { text, result }] of write.cells) (header.settings ??= new Map()).set(name, {
            text, result, name: name + " =", category: "reported results", line: write.line, write,
          });
        }
      }
      if (header.setting) settings.push(header);
      else if (!message && settings.length) {
        if (header.kind === "export" && header.columns) exportBlocks.push({ settings, commands, start: i });
        settings = [];
      }
      // A removed name may still resolve as an abbreviation, even in if, weights or VCE.
      if (/^(?:use|import|clear)$/.test(header.kind)) generated.clear();
      if (header.identity && /^(?:gen|egen)$/.test(header.kind)) generated.set(header.identity.split(" ")[1], header);
      // Only trace literal newly created columns into a maintained all-column
      // save/export. Unknown projections or data resets discard this local proof.
      const foreignFrame = header.foreignFrame || blocks.some(g => g?.kind === "frame");
      if (!foreignFrame && /^(?:use|import|clear|restore|collapse|contract|reshape|frame)$/.test(header.kind)) savedGenerated.clear();
      if (!foreignFrame && header.projection) {
        const names = header.projection;
        if (names.every(name => literalName.test(name)) && !names.includes("_all")) {
          for (const name of savedGenerated.keys()) {
            if (header.projectionVerb === "keep" ? !names.includes(name) : names.includes(name)) savedGenerated.delete(name);
          }
        } else if (names.length === 1 && /^(?:_all|\*)$/.test(names[0])) {
          if (header.projectionVerb === "drop") savedGenerated.clear();
        } else savedGenerated.clear();
      }
      if (!foreignFrame && header.kind === "rename") {
        if (header.renamePair) {
          const [from,to] = header.renamePair, def = savedGenerated.get(from);
          savedGenerated.delete(from);
          if (def) savedGenerated.set(to,def);
        } else savedGenerated.clear();
      }
      if (!foreignFrame && header.identity && /^(?:gen|egen|clonevar|xtile|pctile)$/.test(header.kind)) {
        const name = header.identity.split(" ")[1];
        if (literalName.test(name)) savedGenerated.set(name,header);
      }
      if (!foreignFrame && header.savedAll) header.savedGenerated = new Map(savedGenerated);
      // A single name just assigned to a local is visible here. Keep its generated source too.
      const direct = header.terms.model && previous?.kind === "local" &&
        /^local ([A-Za-z_]\w*) ("?)([A-Za-z_]\w*)\2$/.exec(previous.code.replace(/^\w+/, commandName));
      if (direct) {
        const ref = "`" + direct[1] + "'", name = direct[3];
        const model = header.terms.model[0].split(" ");
        if (model.includes(ref)) {
          header.literalModel = model.map(word => word === ref ? name : word).join(" ");
          header.references = new Map([["gen " + name, generated.get(name)]]);
        }
      }
      const vars = header.variables;
      let coefficient = false;
      if (vars) for (const [j, { text, offset }] of vars.entries()) {
        if (text === "[" && /^_(?:b|se)$/.test(vars[j - 1]?.text)) coefficient = true;
        if (text === "]") coefficient = false;
        if (coefficient || !literalName.test(text) || /^(?:if|in)$/.test(text) || (j && startsWeight(vars, j - 1))) continue;
        const next = vars[j + 1];
        if (next?.text === "." || (next?.text === "(" && next.offset === offset + text.length)) continue;
        if (vars[j - 1]?.text === "(" && /^(?:e|r|c|scalar)$/.test(vars[j - 2]?.text)) continue;
        (header.references ??= new Map()).set("gen " + text, generated.get(text));
      }
      if (header.kind === "collapse") generated.clear();
      // weight() shuffles rows and writes frequencies. Only link a direct reader.
      if (!message) {
        const weight = adjacentDraw?.drawWeight;
        if (adjacentDraw?.terms["random seed"] && header.usesSeed || weight && (header.positional ||
            header.references?.has("gen " + weight) || header.terms.weights?.some(w => w.split(" ").slice(3).includes(weight)))) {
          header.drawSource = adjacentDraw;
        }
        adjacentDraw = header.drawWeight || header.terms["random seed"] ? header : undefined;
      }
      if (header.code.startsWith("}")) blocks.pop();
      if (header.code.endsWith("{")) blocks.push(header.blockGuard || header.kind === "frame" ? header : null);
      if (header.identity && /^(?:local|global)$/.test(header.kind)) definitions.set(header.identity, header);
      if (header.levelLocal) {
        definitions.set(header.levelLocal, header);
        header.macroList = header.pairedTerms["level list"].join(" / ");
      }
      if (header.guarded) {
        for (const guard of blocks) {
          if (!guard) continue;
          const text = guard.blockGuard ?? guard.code;
          (header.terms[guard.kind === "frame" ? "data frame" : "execution condition"] ??= []).unshift(text);
          if (!header.terms.model) header.normalized += text;
        }
      }
      // Keep the definition visible at the use site. An undefined local expands to nothing.
      if (/^(?:local|global) \w+$/.test(header.collection)) {
        header.references = new Map([[header.collection, definitions.get(header.collection)]]);
      }
      if (header.terms.model || header.terms.sample || header.expression || header.range || header.input || header.loop ||
          header.terms[dataProjection] || header.terms["variable options"] ||
          header.script || header.terms["output file"] || postestimation.test(header.kind) || header.terms.prediction) {
        for (const ref of header.code.matchAll(/`(\w+)'|\$\{?(\w+)\}?/g)) {
          const key = ref[1] ? "local " + ref[1] : "global " + ref[2];
          const definition = definitions.get(key);
          (header.references ??= new Map()).set(key, definition);
          if (!definition) continue;
          // Spaces in a quoted sample value or path survive macro expansion.
          if (header.code.includes('"') && header.code.slice(0, ref.index).split('"').length % 2 === 0) {
            const literal = /^\w+ \w+ (?:`)?"([^"]*)"'?$/.exec(definition.code);
            if (literal) definition.macroList = literal[1];
          }
          definition.macroList ??= definition.macroSource ?? definition.code;
        }
      }
      // Only an unambiguous store name can identify a relocated fit.
      if (/^store [A-Za-z_]\w*$/.test(stored)) {
        storedFits.set(stored, !storedFits.has(stored) && previous?.terms.model ? previous : null);
      }
      if (!previous) continue;
      const prediction = header.terms.prediction;
      if (prediction && fit && defaultPrediction[fit.kind]) {
        const value = defaultPrediction[fit.kind];
        if (!prediction[1] || value === "pr" && prediction[1] === "p") prediction[1] = value;
        else if (fit.kind === "regress" && "residuals".startsWith(prediction[1])) prediction[1] = "residuals";
      }
      if (header.collection && previous.identity === header.collection) header.literal = previous.macroList;
      if (fit && (prediction || stored || postestimation.test(header.kind) ||
           header.kind === "etable" && !header.terms["reported results"]?.some(term => term.startsWith("estimates ")) ||
           header.kind === "putexcel" && /\bmatrix \( r \( table \) \)/.test(header.code) ||
           estimateReference.test(header.code.replace(/"[^"]*"/g, "")))) header.fit = fit;
      if (previous.summaryVars && header.terms["summary statistic"]?.some(value => /\br\(\w+\)/.test(value))) {
        previous.terms["summary variables"] = [previous.summaryVars];
        // Percentile and higher-moment returns require detail; meanonly suppresses variance/SD.
        if (previous.summaryMode && header.terms["summary statistic"].some(value =>
            previous.summaryMode === "detail" && /\br\((?:p\d+|skewness|kurtosis)\)/.test(value) ||
            previous.summaryMode === "meanonly" && /\br\((?:sd|Var)\)/.test(value))) {
          previous.terms["summary options"] = [previous.summaryMode];
        }
        header.summary = previous;
      }
    }
  }
  for (const [name, fit] of oldFits) {
    const next = newFits.get(name);
    if (fit && next) fit.identity = next.identity = name;
  }
  // Match unchanged or relocated commands first, then the remaining commands of the same kind.
  // The profile flag distinguishes a filename from the same tokens passed as separate arguments.
  function matchKey(command) {
    // Pair verified equivalent spellings before the ambiguous-outcome fallback.
    // This avoids attributing the second of two otherwise similar edits to the first line.
    if (command.terms.model || command.semanticMatch) {
      const terms = { ...command.terms };
      if (command.terms.model && !terms.VCE && command.defaultVce) terms.VCE = [command.defaultVce];
      if (command.projectionKey) terms[dataProjection] = [command.projectionKey];
      for (const category of ["sample","weights","missing-value handling","execution condition"]) {
        if (terms[category]) terms[category] = terms[category].map(numberKey);
      }
      return "semantic:" + JSON.stringify([command.kind, command.identity, command.columns,
        Object.keys(terms).sort().map(category => [category,terms[category]])]);
    }
    return command.profile ? `profile: ${command.code}` : command.normalized ?? command.code;
  }
  const byCode = new Map(), matched = new Map();
  // Match an unchanged suffix first so a later duplicate cannot displace an edited line.
  let sameTail = oldCommands.length === newCommands.length;
  for (let i = newCommands.length - 1; i >= 0; i--) {
    const command = newCommands[i];
    const key = matchKey(command);
    sameTail &&= matchKey(oldCommands[i]) === key;
    // Replacements of the same variable execute in order, even when the text is merely moved.
    if (command.kind === "replace" && command.expression) continue;
    if (sameTail) {
      match(oldCommands[i], command);
      continue;
    }
    if (!byCode.has(key)) byCode.set(key, []);
    byCode.get(key).push(command);
  }
  function match(a, b) {
    matched.set(a, b);
    matched.set(b, a);
  }
  const oldUnmatched = oldCommands.filter((command) => {
    if (matched.has(command)) return false;
    const same = byCode.get(matchKey(command))?.pop();
    if (same) match(same, command);
    return !same;
  });
  const newUnmatched = newCommands.filter((command) => !matched.has(command));
  const pairingKind = (command) => {
    if (command.profile) return "call profile";
    if (command.directory) return "change directory";
    if (command.logClose !== undefined) return "close log";
    return command.identity ?? command.kind;
  };
  const byKind = new Map();
  for (const command of newUnmatched) {
    const key = pairingKind(command);
    if (!byKind.has(key)) byKind.set(key, []);
    byKind.get(key).push(command);
  }
  // Ambiguous repeated outcomes have no reliable order after an insertion.
  const counts = new Map();
  for (const { identity } of oldUnmatched) if (identity) counts.set(identity, (counts.get(identity) ?? 0) + 1);
  const pairs = oldUnmatched.map(command => {
    const candidates = byKind.get(pairingKind(command));
    if (command.terms.model && (counts.get(command.identity) > 1 || candidates?.length > 1)) return [command];
    return [command, candidates?.shift()];
  });
  for (const commands of byKind.values()) for (const command of commands) pairs.push([undefined, command]);

  const changes = pairs.flatMap(([old, current]) => {
    const categories = new Set([...Object.keys(old?.terms ?? {}), ...Object.keys(current?.terms ?? {})]);
    const differences = [];
    // Only compare paired headers. A new loop alone can be a harmless refactor.
    if (old?.kind === "foreach" && current?.kind === "foreach" && (old.loop || current.loop)) {
      const before = old.loop?.list ?? old.code, after = current.loop?.list ?? current.code;
      if (before !== after && !(old.loop && current.loop && JSON.stringify(old.loop.values) === JSON.stringify(current.loop.values))) {
        differences.push({ category: "foreach list", before, after });
      }
    }
    for (const category of categories) {
      const before = old?.terms[category]?.join(" / ") ?? "";
      const after = current?.terms[category]?.join(" / ") ?? "";
      if (category === "model" && old && current && (old.literalModel ?? before) === (current.literalModel ?? after)) continue;
      if (category === "VCE" && old && current && (before || old.defaultVce) === (after || current.defaultVce)) continue;
      if (category === "summary statistic" && old?.kind === "tabstat" && current?.kind === "tabstat" &&
          (before || "mean") === (after || "mean")) continue;
      if (category === dataProjection && old?.projectionKey && old.projectionKey === current?.projectionKey) continue;
      if (/^(?:sample|weights|missing-value handling|execution condition)$/.test(category) && old && current &&
          before !== after && numberKey(before) === numberKey(after)) continue;
      if (before !== after) differences.push({ category, before, after });
    }
    if (old?.input !== current?.input && (old || (oldCommands.length && !current.loadClear))) {
      differences.push({ category: "input data", before: old?.input ?? "", after: current?.input ?? "" });
    }
    if (old?.columns && current?.columns && old.columns !== current.columns) {
      differences.push({ category: old.kind + " columns", before: old.columns, after: current.columns });
    }
    if (old?.script && current?.script && filename(old.script, ".do") !== filename(current.script, ".do")) {
      differences.push({ category: "input data", before: old.script, after: current.script });
    }
    if (old?.script && current?.script && filename(old.script, ".do") === filename(current.script, ".do") &&
        old.scriptArguments.length && current.scriptArguments.length &&
        JSON.stringify(old.scriptArguments) !== JSON.stringify(current.scriptArguments)) {
      differences.push({ category: "script arguments", before: old.code, after: current.code });
    }
    if (old && current) for (const category of new Set([...Object.keys(old.pairedTerms ?? {}), ...Object.keys(current.pairedTerms ?? {})])) {
      const before = old.pairedTerms?.[category]?.join(" / ") ?? "", after = current.pairedTerms?.[category]?.join(" / ") ?? "";
      if (before !== after) differences.push({ category, before, after });
    }
    if (old?.range && current?.range && rangeKey(old.range) !== rangeKey(current.range)) {
      differences.push({ category: "forvalues range", before: old.range, after: current.range });
    }
    if (old?.collection && current?.collection && old.collection !== current.collection
        && !(old.literal !== undefined && old.literal === current.literal)) {
      differences.push({ category: "foreach list", before: old.collection, after: current.collection });
    }
    if (old?.macroList !== undefined && current?.macroList !== undefined && old.macroList !== current.macroList &&
        !(old.levelLocal || current.levelLocal)) {
      differences.push({ category: old.kind + " list", before: old.macroSource ?? old.code, after: current.macroSource ?? current.code });
    }
    if (old?.expression && current?.expression && old.expression !== current.expression &&
        numberKey(old.expression) !== numberKey(current.expression)
        && !differences.some(d => d.before.includes(old.expression) && d.after.includes(current.expression))) {
      differences.push({ category: "expression", before: old.expression, after: current.expression });
    }
    if (!differences.length && (old?.kind === "replace" && old.expression && !current ||
        current?.kind === "replace" && current.expression && !old && oldCommands.length)) {
      differences.push({ category: "expression", before: old?.code ?? "", after: current?.code ?? "" });
    }
    const narrowedClose = (old?.logClose === "" || old?.logClose === "_all") &&
      current?.logClose && current.logClose !== "_all";
    if ((oldCommands.length && !old && (current?.loadClear || current?.profile)) ||
        (old?.directory && !current) || narrowedClose) {
      differences.push({ category: callerContract, before: old?.code ?? "", after: current?.code ?? "" });
    }
    // Integer and fixed-width assignments can truncate even when the other side omits a type.
    // Keep the existing default-to-double and default/float edits quiet.
    const changedDefault = old?.identity && old.identity === current?.identity && (
      old.storageTarget && !current.storageType && old.storageType !== "float" ||
      current.storageTarget && !old.storageType && !/^(?:float|double)$/.test(current.storageType));
    if (changedDefault || old?.storageTarget && old.storageTarget === current?.storageTarget && old.storageType !== current.storageType) {
      const target = old.storageTarget || current.storageTarget;
      differences.push({ category: "storage type",
        before: (old.storageType ?? "default") + " " + target, after: (current.storageType ?? "default") + " " + target });
    }
    if (old && current) {
      match(old, current);
      // A changed filter already has a direct diagnostic. Keep the fit eligible.
      if (differences.length) old.boundary = current.boundary = false;
    }
    return differences.length ? [{ oldLine: old?.line, newLine: current?.line, differences }] : [];
  });
  // Moving a definition can change an otherwise identical command. Report each binding once.
  function checkReferences(old, current) {
    if (!old?.references || !current?.references) return;
    for (const [key, a] of old.references) {
      const b = current.references.get(key);
      const generated = key.startsWith("gen ");
      if (!current.references.has(key) || (generated ? Boolean(a) === Boolean(b) : a?.macroList === b?.macroList)) continue;
      if (!b && key === current.collection && changes.some(c => c.newLine === current.line &&
          c.differences.some(d => d.category === callerContract))) continue;
      const before = a?.macroSource ?? a?.code ?? "", after = b?.macroSource ?? b?.code ?? "";
      if (changes.some(c => c.oldLine === a?.line && c.newLine === b?.line &&
          c.differences.some(d => d.before === before && d.after === after ||
            (a?.levelLocal || b?.levelLocal) && d.category === "level list"))) continue;
      const category = generated ? "expression" : key.split(" ", 1)[0] + " list";
      changes.push({ oldLine: a?.line, newLine: b?.line, differences: [{ category, before, after }] });
    }
  }
  function usesFilteredRows(command, filter) {
    if (command.positional || command.variables?.some(p => p.text === "_N")) return true;
    if (command.kind !== "egen") return command.kind === "collapse" || command.terms["summary variables"];
    const test = filter.terms.sample?.length === 1 && filter.terms.sample[0];
    if (test === "keep " + command.terms.sample?.[0]) return false;
    const stat = /^(?:mean|median|min|max|count|total|pctile|sd|std) \( (.+) \)$/.exec(command.expression);
    if (!stat) return /^(?:rank|tag|group) \(/.test(command.expression) ||
      command.terms["variable options"]?.some(v => v.startsWith("group "));
    // These statistics already omit missing values of their single input.
    const x = stat[1];
    return !literalName.test(x) || ![`drop if ${x} == .`, `drop if ${x} >= .`, `drop if missing ( ${x} )`,
      `keep if ${x} != .`, `keep if ${x} < .`, `keep if ! missing ( ${x} )`].includes(test);
  }
  // Find a boundary before a fit that comes after it in the other version.
  // The furthest match covers intervening filters without comparing every pair.
  let sampleMove;
  function crossing(commands) {
    let data, sort, filter;
    for (const command of commands) {
      const other = matched.get(command);
      if (!other) continue;
      if (command.fit && other.fit && matched.has(command.fit)) {
        if (matched.get(command.fit) !== other.fit) {
          const use = c => ({ line: c.line, code: c.fit.code + " then " + c.code });
          return commands === oldCommands ? [use(command), use(other)] : [use(other), use(command)];
        }
        if (command.terms.prediction || command.kind === "gen") continue;
      }
      if (command.boundary && command.terms["sort order"]) {
        if (!sort || other.position > sort.other.position) sort = { command, other };
      } else if (command.boundary && (!data || other.position > data.other.position)) data = { command, other };
      if (command.boundary && /^(?:sample edit|duplicates|expand|fillin)$/.test(command.kind) &&
          (!filter || other.position > filter.other.position)) filter = { command, other };
      let boundary = command.terms.model && data && other.position < data.other.position ? data : command.positional && sort;
      const source = command.drawSource, peer = source && matched.get(source);
      if (peer?.position > other.position && (source.drawWeight || source.normalized !== other.drawSource?.normalized) &&
          matchKey(peer) === matchKey(source) && matchKey(command) === matchKey(other)) boundary = { command: source, other: peer };
      if (!boundary || other.position >= boundary.other.position) {
        if (sampleMove || !filter || other.position >= filter.other.position || !usesFilteredRows(command, filter.command)) continue;
        boundary = filter;
      }
      const first = { line: command.line, code: boundary.command.code + " then " + command.code };
      const second = { line: other.line, code: other.code + " then " + boundary.other.code };
      const category = command.terms.model ? "estimation order" : boundary === sort ? "sort order" : "sample order";
      const move = commands === oldCommands ? [first, second, category] : [second, first, category];
      if (boundary !== filter) return move;
      sampleMove = move; // Prefer an existing fit or sort diagnostic for the same move.
    }
  }
  const moved = crossing(oldCommands) ?? crossing(newCommands) ?? sampleMove;
  if (moved) {
    const [a, b, category = "estimation order"] = moved;
    changes.push({ oldLine: a.line, newLine: b.line, differences: [{ category, before: a.code, after: b.code }] });
  }
  if (oldCommands.length && newCommands.some(c => c.kind === "foreach")) {
    const previous = callerLists(oldCommands);
    for (const [list, line] of callerLists(newCommands, new Set(oldUnmatched.map(c => c.identity)))) {
      if (previous.has(list)) continue;
      const header = changes.find(change => change.newLine === line)?.differences.find(d => d.category === "foreach list");
      if (header) {
        header.after += " (an empty list skips all iterations)";
        continue;
      }
      const name = list.split(" ")[1];
      if (list.startsWith("global ") && !oldUnmatched.some(c =>
        c.kind === "forvalues" || c.code.startsWith("local " + name + " ") || c.code.startsWith(list + " "))) continue;
      changes.push({ newLine: line, differences: [{ category: callerContract, before: "",
        after: `foreach using ${list} (an empty list skips all iterations)` }] });
    }
  }
  for (const { settings, commands, start } of exportBlocks) {
    markExportSettings(settings, commands, start, matched, commands === oldCommands);
  }
  for (const old of oldCommands) {
    const current = matched.get(old);
    checkReferences(old, current);
    if (old.savedAll && current?.savedAll === old.savedAll && old.savedGenerated && current.savedGenerated) {
      const lost = [...old.savedGenerated].filter(([name,def]) => !current.savedGenerated.has(name) &&
        (!matched.has(def) || matched.get(def).position > current.position) &&
        !changes.some(row => row.oldLine === def.line));
      const gained = [...current.savedGenerated].filter(([name,def]) => !old.savedGenerated.has(name) &&
        (!matched.has(def) || matched.get(def).position > old.position) &&
        !changes.some(row => row.newLine === def.line));
      const pair = lost.length === 1 && gained.length === 1 && !matched.has(lost[0][1]) && !matched.has(gained[0][1]);
      const note = (a,b) => {
        const prior = a?.[1] ?? matched.get(b?.[1]), next = b?.[1] ?? matched.get(a?.[1]);
        let before = a ? a[1].code : "", after = b ? b[1].code : "";
        if (!a && prior) {
          before = old.code + " then " + prior.code;
          after += " then " + current.code;
        } else if (!b && next) {
          before += " then " + old.code;
          after = current.code + " then " + next.code;
        }
        changes.push({ oldLine: prior?.line, newLine: next?.line, differences: [{
          category: dataProjection, before, after,
        }] });
      };
      if (pair) note(lost[0],gained[0]);
      else {
        for (const a of lost) note(a,undefined);
        for (const b of gained) note(undefined,b);
      }
    }
    // Two unchanged summaries may trade places before the same r() consumer.
    const a = old.summary, b = current?.summary;
    if (a && b && matched.has(a) && matched.has(b) && matched.get(a) !== b) {
      const input = c => [c.summaryVars, c.terms.sample, c.terms.weights, c.terms["by group/order"]].flat().filter(Boolean).join(" ");
      const before = input(a), after = input(b);
      if (before !== after) changes.push({ oldLine: a.line, newLine: b.line,
        differences: [{ category: "summary variables", before, after }] });
      else {
        const aMode = a.terms["summary options"]?.join(" ") ?? "", bMode = b.terms["summary options"]?.join(" ") ?? "";
        if (aMode !== bMode) changes.push({ oldLine: a.line, newLine: b.line,
          differences: [{ category: "summary options", before: aMode, after: bMode }] });
      }
    }
    if (!current || !(old.settings || current.settings)) continue;
    for (const key of new Set([...(old.settings?.keys() ?? []), ...(current.settings?.keys() ?? [])])) {
      let a = old.settings?.get(key), b = current.settings?.get(key);
      if ((a?.text ?? "") === (b?.text ?? "")) continue;
      if (a?.write || b?.write) {
        // Changed expressions already have a diagnostic. Here the same writes moved.
        const left = matched.get(a?.write), right = matched.get(b?.write);
        if (!(a?.result || b?.result) || left?.sheetStart !== current.position || right?.sheetStart !== old.position ||
            left.cells.get(key)?.text !== a.text || right.cells.get(key)?.text !== b.text) continue;
      }
      const { category } = a ?? b;
      if (a?.label && a.label.name === b?.label?.name) {
        if (a.label.reported === b.label) continue;
        a.label.reported = b.label;
        a = a.label;
        b = b.label;
      }
      const before = a?.text ? a.name + " " + a.text : "", after = b?.text ? b.name + " " + b.text : "";
      changes.push({ oldLine: a?.line, newLine: b?.line, differences: [{ category, before, after }] });
    }
  }
  // Two otherwise equivalent exports can overwrite different results in the
  // opposite order. Literal workbooks and sheets only; unknown ranges stay unknown.
  const earlier = new Map();
  for (const command of oldCommands) {
    const write = command.exportWrite, other = matched.get(command);
    if (!write || !other?.exportWrite || matchKey(command) !== matchKey(other) ||
        JSON.stringify(write) !== JSON.stringify(other.exportWrite)) continue;
    const key = write.path, content = matchKey(command);
    const group = earlier.get(key) ?? { max: -1, candidates: [] };
    for (const first of group.max > other.position ? group.candidates : []) {
      const a = first.command.exportWrite;
      if (first.other.position <= other.position || first.content === content) continue;
      const overlap = a.format === "delimited" || write.format === "delimited" ? a.workbookReplace || write.workbookReplace :
        a.workbookReplace || write.workbookReplace || !/[`$]/.test(a.sheet + write.sheet) && a.sheet === write.sheet &&
          (a.sheetMode === "replace" || write.sheetMode === "replace" ||
            a.sheetMode === "modify" && write.sheetMode === "modify" && a.anchor === write.anchor);
      if (!overlap) continue;
      if (!changes.some(row => row.differences.some(d => d.category === "output order" &&
          d.before.includes(first.command.code) && d.before.includes(command.code)))) {
        changes.push({ oldLine: command.line, newLine: other.line, differences: [{
          category: "output order", before: first.command.code + " then " + command.code,
          after: other.code + " then " + first.other.code,
        }] });
      }
      break;
    }
    group.candidates.push({command,other,content});
    group.max = Math.max(group.max,other.position);
    earlier.set(key,group);
  }
  if (oldLine === 1 && newLine === 1 && before.startsWith("\uFEFF") !== after.startsWith("\uFEFF")) {
    const bom = text => text.startsWith("\uFEFF") ? "UTF-8 BOM" : "no BOM";
    changes.unshift({ oldLine, newLine, differences: [{ category: "source encoding", before: bom(before), after: bom(after) }] });
  }
  return [...changes, ...fileHandleChanges(oldCommands, newCommands)];
}

// Keep the outcome and the first difference in the short hook message.
function showTerm(term, other = "") {
  if (!term) return "(none)";
  if (term.length <= 160) return term;
  let common = 0;
  while (common < term.length && term[common] === other[common]) common++;
  if (common < 120) return term.slice(0, 157) + "...";
  const head = term.slice(0, 32).replace(/ \S*$/, "");
  const excerpt = term.slice(common - 60, common + 60).replace(/^\S{0,32} /, "");
  return head + " … " + excerpt + (common + 60 < term.length ? " …" : "");
}

// Only link a unique statement in the supplied edits. Matching text says nothing
// about the data in memory, macro values or whether the new file actually runs.
function possibleMoves(entries) {
  const moves = new Map();
  if (entries.length < 2 || !entries.some(e => e.findings.some(f => f.oldLine && !f.newLine))) return moves;
  const old = new Map(), current = new Map();
  const sharedLines = new Set();
  for (const entry of entries) {
    if (entry.before == null) continue;
    for (const [source, index] of [[entry.before, old], [entry.after, current]]) {
      let previousLine;
      for (const tokens of statements(source ?? "")) {
        // Findings identify a source line, not a statement within #delimit ;.
        const line = tokens[0].line;
        if (index === old && previousLine === line) sharedLines.add(entry.file + ":" + line);
        previousLine = line;
        const start = /^(qui|quietly)$/.test(tokens[0].text) ? 1 : 0;
        const key = JSON.stringify(tokens.slice(start).map(t => t.text));
        if (!index.has(key)) index.set(key, []);
        index.get(key).push({ file: entry.file, line });
      }
    }
  }
  for (const [key, sources] of old) {
    if (sources.length !== 1) continue;
    const [from] = sources;
    if (sharedLines.has(from.file + ":" + from.line)) continue;
    const to = current.get(key);
    if (to && to.every(t => t.file !== from.file)) moves.set(from.file + ":" + from.line, to);
  }
  return moves;
}

function usesDropCount({ before, after }) {
  for (const source of [before, after]) {
    if (!source?.includes("k_drop")) continue;
    for (const tokens of statements(source)) {
      const code = tokens.map(t => t.text.startsWith('"') ? '""' : t.text).join(" ");
      if (/^(?:(?:qui|quietly) )?return scalar k_drop = |(?:^| )r \( k_drop \)(?: |$)/.test(code)) return true;
    }
  }
  return false;
}

const primary = new Set(["sample", "model", "VCE", "weights", "fixed effects", "model options",
  "merge keys", "join keys", "collapse groups", "collapse statistic", "panel model", "estimation prefix",
  "reshape direction", "reshape stubs", "reshape i", "reshape j", "reshape suffix type",
  "quantile calculation", "contract", "append options", "joinby options"]);

function formatResultSummary(entries) {
  const moves = possibleMoves(entries);
  const destinations = new Set();
  let matched = 0;
  const groups = new Map();
  const categories = new Set();
  for (const { file, findings } of entries) {
    for (const { oldLine, newLine, differences } of findings) {
      const candidates = !newLine && moves.get(file + ":" + oldLine);
      if (candidates?.length === 1) {
        destinations.add(candidates[0].file);
        matched++;
        continue;
      }
      let row;
      for (const { category, before, after } of differences) {
        if (category === "missing-value handling" && differences.some(d => d.category === "sample" &&
            d.before.replaceAll(" ", "").includes(before.replaceAll(" ", "")) &&
            d.after.replaceAll(" ", "").includes(after.replaceAll(" ", "")))) continue;
        categories.add(category);
        // A new fit is different from adding a qualifier to an existing fit.
        // Share a row only when the displayed edits really are the same.
        const added = oldLine == null && newLine != null && !before;
        const key = JSON.stringify([file, category, before, after, added]);
        if (!groups.has(key)) {
          const where = added ? `added line ${newLine}` : oldLine && !newLine ? `before ${oldLine}`
            : `before ${oldLine ?? "–"}, after ${newLine ?? "–"}`;
          const value = added ? showTerm(after) : `${showTerm(before, after)} → ${showTerm(after, before)}`;
          const detail = category + " " + (oldLine && !newLine ? showTerm(before) : value);
          const rank = primary.has(category) ? 0 : category === dataProjection || category === callerContract ? 2 : 1;
          if (!row) row = { text: `- ${file} (${where}) ${detail}`, added, rank, category };
          else {
            row.text += " | " + detail;
            if (rank < row.rank) Object.assign(row, { rank, category });
          }
          groups.set(key, { row, category, more: [] });
        } else {
          groups.get(key).more.push(after ? newLine : oldLine);
        }
      }
      if (row && oldLine && !newLine) row.text += candidates
        ? " → multiple matches: " + candidates.slice(0, 3).map(t => t.file + ":" + t.line).join(", ")
        : " → unmatched";
    }
  }
  if (!groups.size && !matched) return "";
  const unique = new Set();
  for (const { row, category, more } of groups.values()) {
    unique.add(row);
    if (more.length) row.text += ` (${category} also on lines ${more.slice(0, 6).join(", ")}${more.length > 6 ? ", …" : ""})`;
  }
  const ordered = [...unique].sort((a, b) => a.rank - b.rank || Number(a.added) - Number(b.added));
  const rows = ordered.slice(0, 6).map(row => row.text);
  if (rows.length < ordered.length) {
    const counts = new Map();
    for (const { category } of ordered.slice(rows.length)) counts.set(category, (counts.get(category) ?? 0) + 1);
    rows.push("- Other edits by main category: " + [...counts].map(([name, n]) => name + " " + n).join(", "));
  }
  if (matched) {
    const files = destinations.size;
    rows.unshift(`${matched} command${matched === 1 ? "" : "s"} matched in ${files} destination file${files === 1 ? "" : "s"}. Check inputs and execution order.`);
  }
  if (categories.has(handleScope)) rows.push("Check the supplied caller for an open handle or the original r(110) here.");
  if (categories.has(dataProjection)) rows.push(entries.some(usesDropCount)
    ? "Check columns, order and r(k_drop) on return." : "Check downstream uses of the changed variables.");
  return ["Stata source changes to check", ...rows].join("\n");
}

function formatResultChanges(entries) {
  const resultRows = [];
  const scopeRows = [];
  const projectionRows = [];
  const callerRows = [];
  for (const { file, findings } of entries) {
    const projection = findings.some(row => row.differences.some(d => d.category === dataProjection));
    for (const { oldLine, newLine, differences } of findings) {
      const location = `- ${file} (before ${oldLine ?? "–"}, after ${newLine ?? "–"})`;
      const details = [];
      for (const { category, before, after } of differences) {
        const change = `${category} ${before || "(none)"} → ${after || "(none)"}`;
        if (category === dataProjection || (projection && category === "export columns")) projectionRows.push(`${location} ${change}`);
        else if (category === handleScope) scopeRows.push(`${location} ${change}`);
        else if (category === callerContract) callerRows.push(`${location} ${change}`);
        else details.push(change);
      }
      if (details.length) resultRows.push(`${location} ${details.join(" | ")}`);
    }
  }
  const sections = [];
  if (resultRows.length) sections.push(["Review these Stata edits against the requested results.", ...resultRows,
    "For a general repair, keep a bug fix that changes results only when the code establishes the intended replacement. For changed research or display values, cite the definition or consumer that specifies the replacement. Report the before-and-after results. For plausible alternatives or changes to research or presentation choices, restore the prior behavior. In the final reply under Points to confirm, give the proposed change, reason and expected effect in one line."].join("\n"));
  if (scopeRows.length) sections.push(["Check the scope of these Stata file-handle edits.", ...scopeRows,
    "Point to the supplied caller that keeps the original handle open across the call, or to the original entry's r(110) at this file open. A reproduced handle collision there supports the repair.",
    "If the collision requires a caller you created for the test, restore the original behavior and propose the change separately with its effect."].join("\n"));
  if (projectionRows.length) sections.push(["Check what the Stata target returns after these variable-list edits.", ...projectionRows,
    entries.some(usesDropCount) ? "Check the returned data, column order and r(k_drop) immediately when the target returns, before the supplied caller loads another file."
      : "Check downstream uses of the changed variables and column order.",
    "If the returned state is unverified or the intended projection is ambiguous, keep the original projection and give the proposed change, reason and expected effect in one line under Points to confirm. If the code establishes a single intended projection and the edit fixes a bug, report the evidence and the change in returned data."].join("\n"));
  if (callerRows.length) sections.push(["Check these Stata edits with the existing caller.", ...callerRows,
    "Prepare test-only setup in the verification run. Keep a caller change only when project evidence supports the requested repair. Otherwise restore it and propose the change with its effect."].join("\n"));
  return sections.join("\n\n");
}

module.exports = { findResultChanges, formatResultChanges, formatResultSummary, possibleMoves };

if (require.main === module) {
  if (process.argv.length !== 4) {
    process.stderr.write("Usage: node hooks/stata-result-changes.cjs <before.do> <after.do>\n");
    process.exitCode = 2;
  } else {
    const [, , before, after] = process.argv;
    try {
      const { readSource } = require("./stata-align.cjs");
      const original = readSource(before), proposed = readSource(after);
      if ([original, proposed].some(s => s.encoding === "latin1")) {
        console.error("Non-UTF-8 source is shown byte by byte. Check the original encoding for non-ASCII text.");
      }
      const findings = findResultChanges(original.text, proposed.text);
      const message = formatResultChanges([{ file: after, before: original.text, after: proposed.text, findings }]);
      process.stdout.write(`${message || "No tracked Stata result changes found."}\n`);
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 2;
    }
  }
}
