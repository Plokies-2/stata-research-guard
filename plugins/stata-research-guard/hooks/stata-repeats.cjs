"use strict";

// Finds text that a .do file writes more than once: a value computed again with the same expression,
// runs of identical commands, and macro values that repeat another macro or appear again as literals.
// It also lists loops that look up an item's group with if or a string match instead of looping over the group,
// patterns the general rules forbid (model arguments in globals, merge m:m,
// installation probes, if inside a variable-list global), a third nested loop,
// an if block nested inside another, models to review for .ster storage, a sample chosen inside use,
// macros named from a loop item, and saved models copied into matrices.
// Options repeated across estimation or output commands are left alone: they belong in each command.
// It reports locations only; whether to share one definition is the author's call.

const path = require("node:path");
const { statements, estimators, spellings, commandName, subcommandName } = require("./stata-statements.cjs");

const minGroupLength = 25;
const minCommandLength = 12;

// Keep adjacency in factor terms and macros, and preserve spaces inside strings.
function logicalLines(text) {
  return statements(String(text)).map(logicalLine);
}

function logicalLine(tokens) {
  let code = "";
  let endOffset = tokens[0].offset;
  for (const token of tokens) {
    if (token.offset > endOffset) code += " ";
    code += token.text;
    endOffset = token.offset + token.text.length;
  }
  return { line: tokens[0].line, end: tokens.at(-1).line, text: code };
}

// name(...) with balanced parentheses, e.g. subinstr(...), cond(...).
function parenGroups(text) {
  const groups = [];
  for (const match of text.matchAll(/[A-Za-z_]\w*\(/g)) {
    let depth = 0;
    for (let i = match.index + match[0].length - 1; i < text.length; i += 1) {
      if (text[i] === "(") depth += 1;
      if (text[i] === ")" && --depth === 0) {
        groups.push(text.slice(match.index, i + 1));
        break;
      }
    }
  }
  return groups;
}

function repeatedGroups(lines) {
  const seen = new Map();
  // Only commands that compute a value; options of estimation and output commands stay in place.
  const computes = /^(?:(?:local|global|scalar)\s+\w+\s*=|(?:gen|generate|replace|egen)\b)/;
  for (const { line, text } of lines.filter(({ text }) => computes.test(text.replace(/^\w+/, commandName)))) {
    for (const group of new Set(parenGroups(text))) {
      // Reusing a macro such as keep($event_coefficients) is the fix, not a repeat.
      if (group.replace(/\$\w+|`\w+'/g, "").length < minGroupLength) continue;
      if (!seen.has(group)) seen.set(group, []);
      seen.get(group).push(line);
    }
  }
  const repeated = [...seen].filter(([, at]) => at.length > 1).sort((a, b) => b[0].length - a[0].length);
  const kept = [];
  for (const [group, at] of repeated) {
    // An inner group repeated only inside a repeated outer group is the same finding.
    if (kept.some((outer) => outer.text.includes(group) && at.every((line) => outer.lines.includes(line)))) continue;
    kept.push({ kind: "repeated expression", text: group, lines: at });
  }
  return kept;
}

const sampleSummary = /^(?:su|sum|summ|summa|summar|summari|summariz|summarize)\s.*\bif\b.*\be\(sample\)/;

function readsFit(commands) {
  let summary = false;
  let tested = false;
  for (const text of commands) {
    const command = estimateCommand(text);
    if (summary && /^local\s+\w+\s*=\s*r\((?:N|mean|sd|Var|min|max|sum|sum_w|p\d+)\)$/.test(command)) continue;
    if (tested && /^(?:estadd scalar|local)\s+\w+\s*=\s*r\(p\)$/.test(command)) {
      tested = false;
      continue;
    }
    tested = /^(?:test|testparm|testnl)\s/.test(command);
    summary = sampleSummary.test(command);
    if (!tested && !summary && !/^(?:lincom\b|(?:di|display)\b.*\be\(\w+\))/.test(command)) return false;
  }
  return true;
}

function fitBefore(lines, start) {
  while (start > 0) {
    const previous = estimateCommand(lines[--start].text);
    if (isPostEstimation(previous) || /^(?:di|display)\b/.test(previous)) continue;
    if (/^tempvar\b|^gen(?:erate)?\s+.+?=\s*e\(sample\)$/.test(previous)) continue;
    if (estimation.test(previous) || estimateRestore.test(previous) || /^estimates\s+use\b/.test(previous)) return previous;
    break;
  }
}

// Two or more consecutive commands written again elsewhere in the same order.
function repeatedRuns(lines) {
  const runs = new Map();
  // Only compare runs with the same first command. Most pairs in a long file are unrelated.
  const starts = new Map();
  const same = (i, j) => lines[i].text === lines[j].text &&
    (lines[i].text.length >= minCommandLength || estimation.test(estimateCommand(lines[i].text)));
  for (const [index, { text }] of lines.entries()) {
    if (!starts.has(text)) starts.set(text, []);
    starts.get(text).push(index);
  }
  for (let i = 0; i < lines.length; i += 1) {
    for (const j of starts.get(lines[i].text)) {
      if (j <= i) continue;
      if (!same(i, j) || (i > 0 && same(i - 1, j - 1))) continue;
      let length = 1;
      while (i + length < j && j + length < lines.length && same(i + length, j + length)) length += 1;
      if (length < 2) continue;
      const commands = lines.slice(i, i + length).map(({ text }) => text);
      if (commands.every(text => isPostEstimation(text) || isBlockSetup(text))) continue;
      // Matching can start at the assignment, just after two different summaries or tests.
      if (i > 0 && /^(?:local|estadd scalar)\s/.test(estimateCommand(commands[0]))) {
        const a = estimateCommand(lines[i - 1].text);
        const b = estimateCommand(lines[j - 1].text);
        if (a !== b && readsFit([a, ...commands]) && readsFit([b, ...commands])) continue;
      }
      // Identical reporting commands can read different active estimates.
      if (readsFit(commands)) {
        const first = fitBefore(lines, i);
        const second = fitBefore(lines, j);
        if (first && second && first !== second) continue;
      }
      if (i > 0 && /^predict\b/.test(estimateCommand(commands[0]))) {
        const firstFit = estimateCommand(lines[i - 1].text);
        const secondFit = estimateCommand(lines[j - 1].text);
        if (firstFit !== secondFit && estimation.test(firstFit) && estimation.test(secondFit)) continue;
      }
      const signature = commands.join("\n");
      if (!runs.has(signature)) {
        const advisory = length === 2 && commands.every(text => /`\w+'/.test(text));
        runs.set(signature, { kind: "repeated commands", text: commands[0], signature, advisory, spans: [] });
      }
      const { spans } = runs.get(signature);
      for (const start of [i, j]) {
        if (!spans.some(([from]) => from === lines[start].line)) spans.push([lines[start].line, lines[start + length - 1].end]);
      }
    }
  }
  return [...runs.values()].map(run => {
    const spans = run.spans.sort(([a], [b]) => a - b);
    return { ...run, lines: spans.map(([from]) => from) };
  });
}

// Independent blocks can open the same loop, apply the same sample rule or load the same fit.
function isBlockSetup(text) {
  return /^(?:foreach|forvalues|forval|while)\b.*\{$|^preserve$|^if\s+"`\w+'"\s*==\s*"[^"]+"\s+keep if\b|^estimates\s+use\b/
    .test(estimateCommand(text));
}

function macroDefinitions(lines) {
  const definitions = [];
  for (const { line, text } of lines) {
    const match = text.replace(/^\w+/, commandName).match(/^(local|global)\s+(\w+)\s*(=)?\s*(.*)$/);
    if (!match || match[3] || /^:|[()]/.test(match[4])) continue;
    const value = match[4].replace(/^`?"/, "").replace(/"'?$/, "").trim();
    // Comparing only the literal fragments can turn distinct expansions into identical lists.
    const items = /[`'$"]/.test(value) ? [] : value.split(" ").filter(Boolean);
    definitions.push({ type: match[1], name: match[2], line, value, items });
  }
  return definitions;
}

// Keep model terms, factor groups and explicit options visible. Quoted paths and strings
// can still reuse a literal fragment; bare lists must match complete Stata arguments.
const quotedOrProtected = /"[^"]*"|(?:\b(?:absorb|a|vce|keep|drop|order|relocate)\s*|[.#])\((?:[^()"]|"[^"]*")*\)/g;

function literalInCommand(text, literal, standalone) {
  if (!text.includes(literal)) return null;
  let quotedRepeat = false;
  const bare = text.replace(quotedOrProtected, (part) => {
    if (part.startsWith('"') && part.includes(literal)) quotedRepeat = true;
    return "\0";
  });
  if (quotedRepeat) return { advisory: false };
  const command = estimateCommand(bare);
  if (estimation.test(command.match(eststoFit)?.[2] ?? command)) return null;
  // In a foreach list the command and loop name precede `in`. In a regular
  // varlist the first word is the command. Neither counts as a neighboring item.
  const list = command.replace(/^foreach\s+\w+\s+in\s+|^\S+\s+/, "").split(/,|\s+(?:if|in|using)\s+/)[0];
  const hits = [...bare.matchAll(standalone)];
  if (!hits.length) return null;
  const embedded = [...list.matchAll(standalone)].filter(match => {
    const before = list.slice(0, match.index).trimEnd().split(" ").at(-1);
    const after = list.slice(match.index + match[0].length).trimStart().split(" ")[0];
    return [before, after].some(item => /^[A-Za-z_]\w*$/.test(item));
  });
  return { advisory: embedded.length === hits.length };
}

function assignment(type, name) {
  const command = type === "local" ? "loc(?:a(?:l)?)?" : "gl(?:o(?:b(?:a(?:l)?)?)?)?";
  return new RegExp(String.raw`^(?:if\s+.+?\s+|else\s+)?(?:(?:cap\w*|qui\w*|noi\w*)\s+)*${command}\s+(?:\+\+|--)?${name}\b`, "i");
}

const expressionOperators = new Set(["+", "-", "*", "/", "&", "|", "==", "!=", "~=", ">", "<", ">=", "<="]);

function repeatedMacroValues(lines) {
  const findings = [];
  const definitions = macroDefinitions(lines);
  let commands, constructedPrefixes;
  const ref = (d) => (d.type === "global" ? `$${d.name}` : `\`${d.name}'`);
  for (const a of definitions) {
    const renamed = a.value.match(/^(\$\w+|`\w+')$/);
    if (renamed) {
      // Build these only for files with macro copies, once across all copies.
      commands ??= lines.map(({ text }) => estimateCommand(text));
      const assigns = assignment(a.type, a.name);
      if (commands.filter(command => assigns.test(command)).length !== 1) continue;
      // A copy can preserve the value that preceded a later assignment.
      const global = renamed[1].startsWith("$");
      const name = global ? renamed[1].slice(1) : renamed[1].slice(1, -1);
      const reassigns = assignment(global ? "global" : "local", name);
      const loop = new RegExp(`^(?:foreach|forval\\w*)\\s+${name}\\b`);
      if (commands.some((command, i) => lines[i].line > a.line &&
          (reassigns.test(command) || !global && loop.test(command)))) continue;
      constructedPrefixes ??= lines.flatMap(({ text }) =>
        Array.from(text.matchAll(/(?:`|\$\{?)(\w+)`\w+'/g), match => match[1]));
      if (!constructedPrefixes.some(prefix => a.name.startsWith(prefix))) {
        findings.push({ kind: "second name for a macro", text: `${ref(a)} takes its value from ${renamed[1]}`, lines: [a.line] });
      }
    }
    if (a.items.length < 2) continue;
    for (const b of definitions) {
      if (a === b || a.name === b.name || b.items.length < a.items.length) continue;
      const equal = a.items.length === b.items.length;
      if (equal && (b.line < a.line || a.value !== b.value)) continue;
      if (!equal && !a.items.every((item) => b.items.includes(item))) continue;
      // A formula can repeat a whole condition. Its separate operands do not form a variable list.
      if (!equal && b.items.some(item => expressionOperators.has(item)) &&
          !(" " + b.value + " ").includes(" " + a.value + " ")) continue;
      findings.push({ kind: equal ? "same macro value" : "macro value contained in another",
        ...(!equal && { advisory: true }),
        text: `${ref(a)} (${a.items.join(" ")}) ${equal ? "equals" : "is inside"} ${ref(b)}`, lines: [a.line, b.line] });
    }
    const literal = a.items.join(" ");
    const escaped = literal.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
    const standalone = new RegExp("(?:^| )" + escaped + "(?=$|[ ,])", "g");
    const elsewhere = lines.flatMap(({ line, text }) => {
      if (line === a.line || /^(local|global)\s/.test(text.replace(/^\w+/, commandName))) return [];
      const match = literalInCommand(text, literal, standalone);
      return match ? [{ line, ...match }] : [];
    });
    if (elsewhere.length) {
      for (const advisory of [false, true]) {
        const matches = elsewhere.filter(hit => hit.advisory === advisory);
        if (matches.length) findings.push({ kind: "literal repeats a macro", text: `${literal} also appears in ${ref(a)}`,
          advisory, lines: [a.line, ...matches.map(({ line }) => line)] });
      }
    }
  }
  return findings;
}

// Limit group hints to explicit decisions. String operations also parse names, dates and factor terms.
function membershipBranches(lines) {
  const member = /^if\s+(?:"`\w+'"\s*==\s*"\$\w+"|!?strmatch\(\s*"`\w+'"\s*,\s*"[^"]*[*?][^"]*"\s*\))/;
  return lines.filter(({ text }) => member.test(estimateCommand(text)))
    .map(({ line, text }) => ({ kind: "membership looked up with if", text, lines: [line] }));
}

// Patterns the general rules forbid outright, each recognizable from one command.
const forbidden = [
  [/\b(?:absorb|a|vce|relocate)\(\s*\$\w+/, "option uses a global: inline a fixed value; keep and identify a caller-configurable value", true],
  [/\bmerge\s+m:m\b/, "merge m:m: inspect the intended key and unit of observation. Use joinby only if all pairs within each key are intended"],
  [/^(?:(?:cap|capt|captu|captur|capture|qui\w*|noi\w*)\s+)*(?:which|findfile|confirm\s+command|ado\s+dir)\b/, "installation probe: do not test for packages"],
  [/^use\b.*\bif\b.*\busing\b/, "sample chosen inside use: use the file, then keep if and keep"],
  [/^(?:local|loc|global|gl)\s+[\w`']*`\w+'/, "macro named from a loop item: use the value in the loop, save fits by variable or post results with group keys"],
  [/^mat(?:r|ri|rix)?\s+[\w`']+\s*=\s*e\((?:b|V)\)/, "estimate matrix copied: preserve its stripe and keep the matrix if used for a calculation", true],];

// One finding per pattern, listing every line where it appears.
function forbiddenCommands(lines) {
  // A global can hold a quoted varlist. Elsewhere, examples in titles or labels
  // are not executable options or commands.
  const globals = lines.filter(({ text }) => /^global\s+\w+\s+.*\bif\b/.test(estimateCommand(text)));
  const syntax = lines.map(({ text }) => estimateCommand(text).replace(/`"[\s\S]*?"'|"[^"]*"/g, '""'));
  const findings = forbidden.flatMap(([pattern, kind, advisory]) => {
    const hits = lines.filter((_, index) => pattern.test(syntax[index]));
    return hits.length ? [{ kind, perCommand: true, ...(advisory && { advisory }), text: hits[0].text, lines: hits.map(({ line }) => line) }] : [];
  });
  if (globals.length) findings.push({ kind: "sample condition hidden in a variable-list global",
    perCommand: true, text: globals[0].text, lines: globals.map(({ line }) => line) });
  return findings;
}

// Stata blocks open with { at the end of a command and close with } on its own line.
// A fit in an inner loop can use a choice made in an outer loop. Keep each
// inner assignment local to this scan. A branch can be appropriate.
function blockFindings(lines) {
  const findings = [];
  const stack = [];
  for (const { line, text } of lines) {
    if (/^\}/.test(text)) stack.pop();

    const command = estimateCommand(text);
    const loop = stack.findLastIndex(block => block.kind === "loop");
    if (loop >= 0) {
      const conditional = stack.slice(loop + 1).some(block => block.kind === "if");
      checkFitChoices(command, line, stack[loop].choices, conditional, findings);
    }
    if (!/\{$/.test(text)) continue;
    const kind = /^(?:foreach|forvalues|forval|while)\b/.test(command) ? "loop" : /^(?:if|else)\b/.test(command) ? "if" : "other";
    if (kind === "loop" && stack.filter(block => block.kind === "loop").length === 2) {
      findings.push({ kind: "third nested loop", text, lines: [line] });
    }
    if (kind === "if" && stack.some(block => block.kind === "if")) findings.push({ kind: "if block nested inside another if block", text, lines: [line] });
    stack.push(kind === "loop" ? { kind, choices: new Map(stack[loop]?.choices) } : { kind });
  }
  return findings;
}

function checkFitChoices(command, line, choices, conditional, findings) {
  if (/^(?:else\s+)?if\s+/.test(command)) {
    const masked = command.replace(/`"[\s\S]*?"'|"[^"]*"/g, s => " ".repeat(s.length));
    const at = masked.search(/\sloc(?:a(?:l)?)?\s+\w+/);
    if (at < 0) return;
    command = command.slice(at + 1);
    conditional = true;
  }
  const local = command.match(/^loc(?:a(?:l)?)?\s+(\w+)(?:\s+(.+))?$/);
  if (local) {
    const [, name, rhs = ""] = local;
    const value = rhs.replace(/^"(.*)"$/, "$1");
    if (/[`$"']|^[:=]/.test(value)) return choices.delete(name);
    const alternatives = conditional ? choices.get(name) || [] : [];
    choices.set(name, [...alternatives, { line, value }]);
    return;
  }
  const fit = command.match(eststoFit)?.[2] ?? command;
  if (!estimation.test(fit)) return;
  const terms = fit.replace(/`"[\s\S]*?"'|"[^"]*"/g, '""');
  for (const [name, alternatives] of choices) {
    if (!terms.includes("`" + name + "'")) continue;
    const values = new Set(alternatives.map(item => item.value || "(empty)"));
    if (values.size < 2) continue;
    findings.push({ kind: "conditional fit terms", advisory: true,
      text: name + " selects " + [...values].join(" / "),
      lines: [...alternatives.map(item => item.line), line] });
  }
}

// A source review hint for fits linked to stored estimates or an explicit active-result consumer.
// Follow visible commands and literal names within a block. Runtime branches, macro expansions and
// arbitrary e-class commands can change the active result, so this does not establish what was saved.
const quietPrefixes = spellings(["capture", "quietly", "noisily"]).join("|");
const groupedPrefixes = spellings(["by", "bysort"]).join("|");
const estimatePrefix = new RegExp(String.raw`^(?:(?:${quietPrefixes})\s*:?\s+)+`);
const prefixes = String.raw`^(?:(?:${quietPrefixes}|xi)\s*:?\s+|(?:svy\b|mi\s+estimate\b|bootstrap\b|bs\b|(?:${groupedPrefixes})\s)[^:]*:\s*)*`;
const estimation = new RegExp(prefixes + String.raw`(?:${spellings(estimators).join("|")})(?=\s+[^\s,])`);
const eststoFit = /^eststo(?:\s+([^\s:,]+))?\s*:\s*(.+)$/;
const estimateStore = /^(?:estimates\s+store|eststo)(?:\s+([^\s,]+))?\s*(?=,|$)/;
const estimateRestore = /^estimates\s+restore\s+([^\s,]+)/;
const estimateSave = /^estimates\s+save\s+[^\s,]/;
const archiveSave = /^estimates\s+save\s+("[^"]+"|[^\s,]+)\s*(?:,\s*(.*))?$/;
function archiveCommand(command) {
  const save = command.match(archiveSave);
  // The save subcommand requires complete literal option names. Leave dynamic modes unresolved.
  if (!save || save[2] && !/[\x60$]/.test(save[2]) && !/^(?:append|replace)$/.test(save[2])) return null;
  return save;
}
const activeConsumer = /^(?:(?:coefplot|esttab|estout)\s+\.(?=\s|,|$)|coefplot(?=,|$))/;
const literalEstimateName = /^[A-Za-z_]\w*$/;

function estimateCommand(text) {
  const command = text.replace(estimatePrefix, "").replace(/^\w+/, commandName);
  return command.replace(/^(import|export|estimates)\s+(\w+)\b/, (_, head, word) =>
    head + " " + subcommandName(head, word));
}

// Distinct fits can share the same storage and result checks. A prefix fit runs the estimator.
function isPostEstimation(text) {
  const command = estimateCommand(text);
  return estimateSave.test(command) || estimateStore.test(command) ||
    sampleSummary.test(command) || /^(?:estadd\b|assert\b.*\be\(\w+\))/.test(command);
}

// Strip the prefix, estimator and IV method before reading the outcome.
function fitOutcome(command) {
  const fit = command.match(eststoFit)?.[2] ?? command;
  const prefix = fit.match(estimation)?.[0];
  if (!prefix) return;
  const rest = fit.slice(prefix.length);
  return prefix.endsWith("ivregress")
    ? rest.match(/^\s+(?:2sls|liml|gmm)\s+([^\s,]+)/)?.[1]
    : rest.match(/^\s+([^\s,]+)/)?.[1];
}

// Recognize a straight restore/save loop over explicit stored names before leaving this scope.
function markArchivedFits(lines, index, namedFits) {
  const loop = lines[index].text.match(/^foreach (\w+) in (\w+(?: \w+)*) \{$/);
  if (!loop) return;
  const item = "`" + loop[1] + "'";
  const restore = estimateCommand(lines[index + 1]?.text ?? "").match(estimateRestore)?.[1];
  const indirect = restore === "`" + item + "'";
  if (!indirect && restore !== item) return;
  let next = index + 2;
  if (/^estimates\s+title\s*:/.test(estimateCommand(lines[next]?.text ?? ""))) next++;
  const save = archiveCommand(estimateCommand(lines[next]?.text ?? ""));
  if (!save || !(save[1].includes(item) || /^append\b/.test(save[2]))) return;
  // Reporting after the save is harmless. Do not infer coverage across another write.
  while (/^(?:lincom|frame post)\s/.test(lines[next + 1]?.text ?? "")) next++;
  if (lines[next + 1]?.text !== "}") return;
  for (const name of loop[2].split(" ")) {
    const fit = namedFits.get(indirect ? "`" + name + "'" : name);
    if (fit) fit.saved = true;
  }
}

function estimateStorageHints(lines) {
  const keptFits = new Set();
  const archives = new Map();
  const namedFits = new Map();
  const temporary = new Set();
  let activeFit = null;
  for (const [index, model] of lines.entries()) {
    const command = estimateCommand(model.text);
    if (command.startsWith("tempname ")) {
      for (const id of command.split(" ").slice(1)) temporary.add("`" + id + "'");
    }
    if (/^(?:cd|chdir)\s/.test(command)) archives.clear();
    const local = command.match(/^local (\w+)\b/);
    if (local) {
      const id = "`" + local[1] + "'";
      temporary.delete(id);
      namedFits.delete(id);
    }
    if (namedFits.size && command.startsWith("foreach ")) markArchivedFits(lines, index, namedFits);
    const fit = command.match(eststoFit);
    const store = command.match(estimateStore);
    const restore = command.match(estimateRestore);
    if (/^\}|\{$|^(?:#delimit|if|else|program|end|do|run|include|frame|clear)\b/.test(command)) {
      activeFit = null;
      if (command !== "clear") archives.clear();
      namedFits.clear();
    } else if (estimation.test(fit?.[2] ?? command)) {
      activeFit = { model, saved: false, files: new Set() };
    } else if (fit || /^estimates\s+use\b|^ereturn\b|^margins\b.*,.*\bpost\b/.test(command)) {
      activeFit = null;
    } else if (restore) {
      activeFit = namedFits.get(restore[1]) ?? null;
    } else if (/^(?:estimates|eststo)\s+(?:clear|drop)\b/.test(command)) {
      namedFits.clear();
      continue;
    } else if (activeFit && estimateSave.test(command)) {
      const save = archiveCommand(command);
      if (!save) continue;
      if (/[\x60$]/.test(save[1])) {
        activeFit.saved = true;
      } else {
        // A later replace removes every fit in this archive, but not independent copies.
        const file = save[1].replace(/^"|"$/g, "").replace(/\.ster$/, "");
        if (!archives.has(file)) archives.set(file, new Set());
        const owners = archives.get(file);
        if (save[2] === "replace") {
          for (const prior of owners) {
            prior.files.delete(file);
            if (!prior.files.size && !prior.saved) keptFits.add(prior);
          }
          owners.clear();
        }
        owners.add(activeFit);
        activeFit.files.add(file);
      }
    }
    const table = /^etable(?:\s*,|$)/.test(command) && !/\b(?:estimates|margins)\s*\(/.test(command);
    if ((!fit && !store && !table && !activeConsumer.test(command)) || command === "eststo dir") continue;
    // A name may have been reassigned after loading an external fit. Forget its previous owner.
    const name = fit?.[1] ?? store?.[1];
    if (name && (literalEstimateName.test(name) || temporary.has(name))) {
      if (activeFit) namedFits.set(name, activeFit);
      else namedFits.delete(name);
    }
    if (activeFit) keptFits.add(activeFit);
  }
  const unsaved = [...keptFits].filter(({ saved, files }) => !saved && !files.size).map(({ model }) => model);
  return unsaved.length ? [{ kind: "estimate storage advisory (check .ster coverage for linked results)",
    advisory: true, text: unsaved[0].text, lines: unsaved.map(({ line }) => line) }] : [];
}

// changed: physical line numbers edited in this turn, or null to report every finding.
function findRepeats(text, changed = null) {
  return findingsForLines(logicalLines(text), changed);
}

function findingsForLines(lines, changed) {
  const findings = [...repeatedGroups(lines), ...repeatedRuns(lines), ...repeatedMacroValues(lines),
    ...membershipBranches(lines), ...forbiddenCommands(lines), ...blockFindings(lines), ...estimateStorageHints(lines)];
  if (!changed) return findings;
  const endOf = new Map();
  for (const { line, end } of lines) endOf.set(line, Math.max(endOf.get(line) ?? line, end));
  const touched = (from, to) => [...changed].some((line) => line >= from && line <= to);
  return findings.filter((finding) => (finding.spans ?? finding.lines.map((line) => [line, endOf.get(line) ?? line]))
    .some(([from, to]) => touched(from, to)));
}

// Physical lines of the file whose text matches a line added in this turn. Braces and blank lines match too much to count.
function changedLineNumbers(text, added) {
  const wanted = new Set(added.map((line) => line.trim()).filter((line) => /[A-Za-z0-9]/.test(line)));
  const changed = new Set();
  String(text).split(/\r\n?|\n/).forEach((line, index) => {
    if (wanted.has(line.trim())) changed.add(index + 1);
  });
  return changed;
}

function formatFinding(file, finding) {
  const where = finding.spans
    ? finding.spans.map(([from, to]) => `${from}-${to}`).join(" and ")
    : finding.lines.join(", ");
  const text = finding.text.length > 120 ? `${finding.text.slice(0, 117)}...` : finding.text;
  const advisory = finding.advisory && !finding.kind.includes("advisory") ? " (advisory)" : "";
  return `${path.basename(file)} lines ${where}: ${finding.kind}${advisory}: ${text}`;
}

// Restrict expansion to a literal outer loop and a complete set of fixed definitions.
function groupSites(list, loops, groups) {
  // Do not infer a family when any part comes from an unknown caller.
  if (/^`\w+'(?:\s+`\w+')*$/.test(list)) {
    const matches = list.split(/\s+/).map(ref => groups.get("local " + ref.slice(1, -1)));
    if (matches.every(Boolean)) return matches.flatMap(group => group.sites);
    return;
  }
  const indexed = list.match(/^`(\w*)`(\w+)'(\w*)'$/);
  if (!indexed) return;
  const [, prefix, item, suffix] = indexed;
  const outer = loops.findLast(loop => loop?.item === item);
  if (!outer?.values) return;
  const matches = outer.values.map(value => groups.get("local " + prefix + value + suffix));
  if (matches.every(Boolean)) return matches.flatMap(group => group.sites);
}

const programStart = /^pr(?:og(?:ram)?)?\s+(?!drop\b|list\b|dir\b)/;

// Direct estimates can carry the residual df, p-value or a blank test field. Preserve
// custom computations and the meaning of a long results dataset.
function collectTableRows(cmd, line, rows, previous) {
  const post = cmd.match(/^((?:frame )?post \S+) (.+)$/);
  if (!post) return;
  const values = post[2].replace(/`"[\s\S]*?"'|"[^"]*"/g, '""');
  const at = values.search(/\(_b\[|\(r\(estimate\)\)/);
  if (at < 0) return;
  const fields = values.slice(at);
  const coefficients = /^(?:\(_b\[([\w.#]+)\]\) \(_se\[\1\]\) )+\(e\(N\)\)(?: \(e\(df_r\)\))?$/;
  const interval = /^\(r\(estimate\)\) \(r\(se\)\) \(r\(lb\)\) \(r\(ub\)\)(?: \((?:r\(p\)|\.)\))? \(e\(N\)\)(?: \(e\(N_clust\)\))?$/;
  // A contrast or transformation needs its own covariance and scale.
  const single = /^lincom\s+[\w.#]+(?:,\s*level\(\d+(?:\.\d+)?\))?$/;
  if (!coefficients.test(fields) && !(interval.test(fields) && single.test(previous))) return;
  const key = post[1] + " " + fields;
  if (!rows.has(key)) rows.set(key, []);
  rows.get(key).push(line);
}

// New research code has different defaults from an existing caller's log or program.
// Use the command that consumes the loop item to distinguish outcomes from files or controls.
function reviewFindings(text, changed = null) {
  const commands = logicalLines(text);
  return { commands, writing: writingForLines(commands), repeats: findingsForLines(commands, changed) };
}

function writingFindings(text) {
  return writingForLines(logicalLines(text));
}

function writingForLines(lines) {
  const groups = new Map();
  const paths = new Map();
  const fixedFolders = [];
  const loops = [];
  const quiet = [];
  const tableRows = new Map();
  const findings = [];
  const varlist = /^[A-Za-z_?*][\w*?]*(?:-[A-Za-z_]\w*)?(?:\s+[A-Za-z_?*][\w*?]*(?:-[A-Za-z_]\w*)?)*$/;
  const range = /[-*?]/;
  let program = false;
  for (const [index, { line, text }] of lines.entries()) {
    const cmd = estimateCommand(text);
    if (programStart.test(cmd)) program = true;
    if (program) {
      if (cmd === "end") program = false;
      continue;
    }
    if (/^(?:(?:cap(?:ture)?|noi(?:sily)?)\s+)*qui(?:e(?:t(?:l(?:y)?)?)?)?\b/.test(text)) quiet.push(line);
    if (/^(?:frame )?post /.test(cmd)) {
      collectTableRows(cmd, line, tableRows, estimateCommand(lines[index - 1]?.text ?? ""));
    }
    if (cmd.startsWith("}")) loops.pop();
    const def = cmd.match(/^(local|global|unab)\s+(\w+)\s*(.*)$/);
    if (def) {
      const [, scope, name, rhs] = def;
      const value = rhs.replace(/^:\s*/, "").replace(/^"(.*)"$/, "$1").trim();
      const key = (scope === "global" ? "global " : "local ") + name;
      groups.delete(key);
      // A global can contain both a wildcard and another, already named group.
      const names = scope === "global" && /[*?]/.test(value) ? value.replace(/\$\w+/g, "group") : value;
      if (varlist.test(names) && (/\s/.test(value) || range.test(value))) {
        groups.set(key, { sites: [line], value });
      } else if (scope === "unab") {
        const sites = groupSites(value, loops, groups);
        if (sites) groups.set(key, { sites: [...sites, line], value });
      }
      if (scope === "local") {
        paths.delete(name);
        if (/^"[^"`$]+"$/.test(rhs)) paths.set(name, line);
      }
    }
    if (/^(?:use|save|import|export|graph (?:export|save)|estimates (?:save|use)|merge|append|putexcel)\b/.test(cmd)) {
      // Only a quoted, relative file operand. A slash in an option, URL or expression is not a folder.
      const file = /^(?:use|save|(?:import|export) (?:excel|delimited)|graph (?:save|export)|estimates (?:save|use)|putexcel set|merge|append) (?:[^",]*?\busing )?"([^"]+)"/.exec(cmd);
      if (file && /^(?:\.{1,2}[\\/])*[\p{L}\p{N}_-][^`$:\\/]*[\\/]/u.test(file[1])) fixedFolders.push(line);
      for (const [, name] of cmd.matchAll(/`(\w+)'[\\/]/g)) {
        if (!paths.has(name)) continue;
        findings.push({ kind: "project path in local", lines: [paths.get(name), line],
          text: "For a fixed project folder use one path global at the top. Keep temporary or caller paths local." });
        paths.delete(name);
      }
    }
    if (cmd.endsWith("{")) {
      const loop = cmd.match(/^foreach\s+(\w+)\s+(?:of\s+(\w+)|in)\s+(.+?)\s*\{$/);
      loops.push(null);
      if (!loop) continue;
      const [, item, word, list] = loop;
      const type = subcommandName("foreach", word);
      if (word && !["local", "global", "varlist"].includes(type)) continue;
      const group = groups.get(type + " " + list);
      const members = group && !range.test(group.value) ? group.value.split(/\s+/) : undefined;
      if (type === "global" && group && range.test(group.value)) {
        findings.push({ kind: "unexpanded variable range", lines: [...group.sites, line],
          text: "Load the data, then use foreach " + item + " of varlist $" + list + " to expand ranges and wildcards." });
      }
      if (type === "global" || (type === "varlist" && /^\$\w+$/.test(list))) continue;
      // "of local" takes a macro name. The name can itself come from an outer loop.
      const refs = type === "local" ? "`" + list + "'" : list;
      const sites = group?.sites ?? groupSites(refs, loops, groups);
      const fixed = !type || type === "varlist";
      if (sites || (fixed && varlist.test(list) && (/\s/.test(list) || range.test(list)))) {
        const values = !type && /^\w+(?:\s+\w+)+$/.test(list) ? list.split(/\s+/) : undefined;
        loops[loops.length - 1] = { item, ref: "`" + item + "'", line, sites, values, members: members ?? values };
      }
      continue;
    }
    const fitted = fitOutcome(cmd);
    const y = fitted ?? cmd.match(/^(?:su(?:m(?:marize)?)?|tab(?:ulate)?)\s+([^\s,]+)/)?.[1];
    if (!y) continue;
    for (const loop of loops) {
      if (!loop || loop.seen) continue;
      if (y !== loop.ref) {
        // A fixed outcome group can supply just the stem in a family such as end_`measure'_score.
        if (!fitted || !loop.members || loop.members.length < 2 || !loop.members.every(item => /^[A-Za-z_]\w*$/.test(item))) continue;
        const [prefix, suffix, extra] = y.split(loop.ref);
        if (suffix == null || extra != null || !/^(?:[A-Za-z_]\w*_)?$/.test(prefix) || !/^(?:_\w+)?$/.test(suffix)) continue;
      }
      loop.seen = true;
      findings.push({ kind: "outcome list", lines: [...(loop.sites ?? []), loop.line, line],
        text: "Define fixed outcomes once in a content-named global at the top. Use of global for names or of varlist $group for ranges." });
    }
  }
  for (const sites of tableRows.values()) {
    if (sites.length < 3) continue;
    findings.push({ kind: "coefficient rows", lines: sites,
      text: "Several rows copy the same statistic columns. Can etable and coefplot read the saved estimates directly? For a custom report, consider one pass over the saved fits. Keep sample-dependent results and distinct contrasts at their fits." });
  }
  if (fixedFolders.length) findings.push({ kind: "literal project folder", lines: fixedFolders,
    text: "For a fixed folder, reuse its path global or define one at the top. Preserve paths required by the caller." });
  if (quiet.length) findings.push({ kind: "quiet prefix", lines: quiet,
    text: "Keep new analysis visible. Omit qui/quietly on new commands, including replay. Preserve an existing log or explicit user request for silence." });
  return findings;
}

// Only literal command forms and resolved fixed lists belong on the automatic path.
// The optional repetition review is never run by this check.
function sourceChecks(source) {
  const tokens = statements(source);
  const commands = tokens.map(logicalLine);
  const findings = writingForLines(commands).filter(f =>
    f.kind === "outcome list" || f.kind === "unexpanded variable range" ||
    f.kind === "project path in local" || f.kind === "literal project folder");
  const temporary = new Set();
  const blocks = [];
  const prefix = new RegExp("^(?:" + quietPrefixes + ")$");
  for (const row of tokens) {
    const line = row[0].line;
    function flag(kind, text) {
      findings.push({ kind, text, lines: [line] });
    }
    let i = 0;
    while (i < row.length && prefix.test(row[i].text)) {
      if (row[i].text.startsWith("qui")) {
        flag("quiet prefix", "Keep new analysis visible. Preserve existing qui/quietly.");
      }
      i++;
      if (row[i]?.text === ":") i++;
    }
    if (i === row.length) continue;
    const head = commandName(row[i].text);
    const args = row.slice(i + 1).map(t => t.text);
    const command = logicalLine(row.slice(i)).text.replace(/^\w+/, commandName);
    if (head === "}") blocks.pop();
    if (row.at(-1).text === "{") {
      const loop = /^(?:foreach|forv(?:a(?:l(?:u(?:e(?:s)?)?)?)?)?|while)$/.test(head);
      blocks.push(loop);
      if (loop && blocks.filter(Boolean).length > 2) {
        flag("third loop", "Keep at most two loop levels. Show distinct specifications separately.");
      }
    }
    if (/^merge\s+m:m\b/.test(command)) {
      flag("merge m:m", "merge m:m: inspect the intended keys and unit. Do not substitute another merge automatically.");
    }
    if (/^(?:which|findfile|ado\s+dir|confirm\s+command)\b/.test(command)) {
      flag("installation probe", "Keep package checks outside analysis code.");
    }
    if (head === "use" && args.includes("if") && args.indexOf("if") < args.indexOf("using")) {
      flag("sample inside use", "Load the data, then show the sample restriction separately.");
    }
    if (head === "duplicates" && args[0] === "drop" && args.includes(",") && args.slice(args.indexOf(",")+1).includes("force")) {
      flag("forced deduplication", "Inspect duplicate keys before choosing records.");
    }
    if (/^(?:gl|global)\s+\w+\s+"?[\w$ ]+\s+if\s+\w+\s*(?:[=<>]|!=|~=)/.test(command)) {
      flag("condition in global", "Keep the sample restriction visible on the command, separate from the variable list.");
    }
    if (head === "tempfile") {
      for (const name of args) if (/^\w+$/.test(name)) temporary.add("`" + name + "'");
    } else if (head === "local" || head === "loc") {
      temporary.delete("`" + args[0] + "'");
    } else if (/^(?:use|save|append|merge|joinby|export|import|postfile)$/.test(head)) {
      for (const arg of args) {
        if (arg === ",") break;
        if (temporary.has(arg)) flag("tempfile " + arg, 'Quote temporary paths like "' + arg + '".');
      }
    }
  }
  return { commands, findings };
}

module.exports = { sourceChecks, changedLineNumbers, findRepeats, reviewFindings, writingFindings, formatFinding, logicalLine, logicalLines };

if (require.main === module) {
  const { readSource } = require("./stata-align.cjs");
  const args = process.argv.slice(2);
  const checksOnly = args.includes("--checks-only");
  const writing = args.includes("--writing") && !checksOnly;
  for (const file of args.filter(arg => arg !== "--writing" && arg !== "--checks-only")) {
    const { text: source } = readSource(file);
    const findings = checksOnly ? sourceChecks(source).findings : findRepeats(source);
    if (writing) findings.push(...writingFindings(source));
    for (const finding of findings) console.log(formatFinding(file, finding));
  }
}
