"use strict";

const fs = require("node:fs");

// A text comparison of selected Stata syntax. Macros are kept as written, without expansion.
const { statements, estimators } = require("./stata-statements.cjs");
const prefixes = /^(?:cap(?:t(?:u(?:r(?:e)?)?)?)?|qui(?:e(?:t(?:l(?:y)?)?)?)?|noi(?:s(?:i(?:l(?:y)?)?)?)?|xi)$/i;
const commandAliases = new Map([["chdir", "cd"], ["run", "do"], ["g", "gen"], ["ge", "gen"], ["generate", "gen"]]);
const missingValue = /^\.[a-z]?$/;
const comparator = /^(?:==|!=|~=|<=|>=|<|>)$/;
const rewrite = /^(?:gen(?:erate)?|replace|egen|recode)$/;
const literalName = /^[A-Za-z_]\w*$/;
const localHandle = /^`[A-Za-z_]\w*'$/;
const handleScope = "file-handle scope";
const dataProjection = "data projection";
const callerContract = "caller contract";
const show = (pieces) => pieces.map(({ text }) => text).join(" ");

function syntax(pieces) {
  const ends = new Map();
  const open = [];
  const level = [];
  for (const [i, { text }] of pieces.entries()) {
    level.push(open.length);
    if (text === "(" || text === "[") open.push(i);
    if ((text === ")" || text === "]") && open.length) ends.set(open.pop(), i);
  }
  return { ends, level };
}

function startsWeight(pieces, i) {
  return pieces[i].text === "[" && /^(?:[afipw]|[afip]?w(?:eight)?)$/i.test(pieces[i + 1]?.text)
    && pieces[i + 2]?.text === "=";
}

function sampleTerms(pieces, level) {
  const terms = [];
  for (let i = 1; i < pieces.length; i += 1) {
    if (level[i] !== 0 || !/^(?:if|in)$/.test(pieces[i].text)) continue;
    // `if` can be followed by a function call; only top-level markers end its expression.
    let end = i + 1;
    // Observation subscripts such as year[_n-1] belong to the condition.
    while (end < pieces.length && (level[end] || !/^(?:if|in|,|using)$/.test(pieces[end].text)
        && !startsWeight(pieces, end))) end += 1;
    terms.push(show(pieces.slice(i, end)));
    i = end - 1;
  }
  return terms;
}

function resultTerms(command) {
  let start = 0, group, store;
  while (start < command.length) {
    const prefix = command[start].text;
    if (prefixes.test(prefix)) {
      start += 1;
      if (command[start]?.text === ":") start += 1;
      continue;
    }
    if (!/^(?:eststo|by|bys|byso|bysor|bysort)$/.test(prefix)) break;
    const colon = command.findIndex(({ text }, i) => i > start && text === ":");
    if (colon < 0) break;
    const body = show(command.slice(start + 1, colon));
    if (prefix === "eststo") store = body;
    else if (prefix === "by" && / , sort$/.test(body)) group = "bysort " + body.replace(/ , sort$/, "");
    else group = (prefix === "by" ? "by " : "bysort ") + body;
    start = colon + 1;
  }
  const pieces = command.slice(start);
  if (!pieces.length) return null;
  const verb = pieces[0].text.toLowerCase();
  const kind = /^(?:reg|regr|regre|regres)$/.test(verb) ? "regress" : commandAliases.get(verb) ?? verb;
  pieces[0] = { ...pieces[0], text: kind };
  const { ends, level } = syntax(pieces);
  const comma = pieces.findIndex(({ text }, i) => text === "," && level[i] === 0);
  const argumentsEnd = comma < 0 ? pieces.length : comma;
  const args = pieces.slice(0, argumentsEnd);
  const terms = {};
  const keepDrop = /^(?:keep|drop)$/.test(kind);

  // Keep model arguments separate from sample, weight and option diagnostics.
  const end = args.findIndex(({ text }, i) => i > 0 && !level[i]
    && (/^(?:if|in)$/.test(text) || startsWeight(args, i)));
  const body = args.slice(1, end < 0 ? args.length : end);
  let identity, expression, macroList;
  if (estimators.includes(kind) && body.length) {
    terms.model = [kind + " " + show(body)];
    identity = store ? "eststo " + store : "outcome " + body[kind === "ivregress" || body[0].text === "(" ? 1 : 0]?.text;
  }
  if (kind === "merge" && body.length) {
    const using = body.findIndex(({ text }) => text === "using");
    terms["merge keys"] = [show(body.slice(0, using < 0 ? body.length : using))];
  }
  if (/^(?:local|global)$/.test(kind) && args.length > 2 && comma < 0 && literalName.test(args[1].text)
      && !/^(?:title|subtitle|label|labels|note|caption|format|path|file|output)$/i.test(args[1].text)) {
    // Compare literal names and factor terms only. Do not expand macros or evaluate assignments.
    const value = show(args.slice(2)).replace(/^"([^"]*)"$/, "$1").trim()
      .replace(/\s*([.#])\s*/g, "$1").replace(/\s+/g, " ");
    if (value.split(" ").every(word => /^[A-Za-z_]\w*(?:(?:\.|##?)[A-Za-z_]\w*)*$/.test(word))) {
      identity = kind + " " + args[1].text;
      macroList = value;
    }
  }
  if (/^(?:gen|replace|egen)$/.test(kind)) {
    const equals = body.findIndex(p => p.text === "=");
    if (equals > 0) {
      identity = kind + " " + body[equals - 1].text;
      expression = show(body.slice(equals + 1));
    }
  }
  if (group) terms["by group/order"] = [group];

  if (keepDrop && comma < 0 && args.length > 1 && args.slice(1).every(({ text }) =>
    literalName.test(text) && !/^(?:_all|if|in)$/i.test(text))) {
    terms[dataProjection] = [show(args)];
  }

  if (kind === "collapse") {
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
        outcomes.push(`(${statistic}) ${target.join("")}`);
      }
    }
    if (outcomes.length) terms["collapse statistic"] = outcomes;
  }

  const summaries = [];
  if (kind === "egen") {
    const equals = args.findIndex(({ text }, i) => text === "=" && level[i] === 0);
    if (equals >= 0 && /^(?:mean|median|min|max|count|total|pctile|sd|rowmean|rowmedian|rowtotal)$/.test(pieces[equals + 1]?.text)
        && ends.has(equals + 2)) summaries.push(show(pieces.slice(equals + 1, ends.get(equals + 2) + 1)));
  }
  for (let i = 0; i < pieces.length - 3; i += 1) {
    if (pieces[i].text === "r" && pieces[i + 1].text === "(" && pieces[i + 3].text === ")"
        && /^(?:mean|p\d+|min|max|sd|sum|n|var)$/i.test(pieces[i + 2].text)) {
      summaries.push(`r(${pieces[i + 2].text})`);
    }
  }

  if (!/^(?:foreach|forvalues|forval|while|if|else|local|global|macro|input|program|display|di)$/.test(kind)) {
    const sample = sampleTerms(args, level);
    // In a parenthesized twoway plot, qualifiers are inside the plot's argument list.
    if (kind === "twoway" || kind === "graph" && args[1]?.text === "twoway") {
      for (const [from, to] of ends) {
        if (from >= argumentsEnd || level[from] !== 0 || pieces[from].text !== "(") continue;
        const plot = pieces.slice(from + 1, to);
        const plotLevel = level.slice(from + 1, to).map((depth) => depth - 1);
        const plotComma = plot.findIndex(({ text }, i) => text === "," && plotLevel[i] === 0);
        sample.push(...sampleTerms(plot.slice(0, plotComma < 0 ? plot.length : plotComma), plotLevel));
      }
    }
    if (sample.length) terms.sample = keepDrop ? sample.map((s) => `${kind} ${s}`) : sample;
  }

  const missing = [];
  if (kind === "mvdecode" || kind === "mvencode") {
    missing.push(show(pieces));
  } else {
    for (let i = 1; i < pieces.length; i += 1) {
      const piece = pieces[i].text;
      if (/^(?:missing|mi)$/.test(piece) && pieces[i + 1]?.text === "(" && ends.has(i + 1)) {
        const negated = /^(?:!|~)$/.test(pieces[i - 1]?.text);
        missing.push(`${negated ? "!" : ""}missing ${show(pieces.slice(i + 1, ends.get(i + 1) + 1))}`);
      }
      if (missingValue.test(piece)) {
        if (comparator.test(pieces[i - 1]?.text)) missing.push(show(pieces.slice(Math.max(0, i - 2), i + 1)));
        if (comparator.test(pieces[i + 1]?.text)) missing.push(show(pieces.slice(i, i + 3)));
      }
    }
    if (rewrite.test(kind) && args.some(({ text }) => missingValue.test(text))) missing.push(show(args));
  }
  const weights = [];
  const vce = [];
  for (let i = 1; i < pieces.length; i += 1) {
    if (level[i] !== 0) continue;
    const { text } = pieces[i];
    if (startsWeight(pieces, i) && ends.has(i)) weights.push(show(pieces.slice(i, ends.get(i) + 1)));
    if (i <= argumentsEnd) continue;
    if (kind === "tabstat" && /^(?:stat|stats|statistics)$/.test(text) && ends.has(i + 1)) {
      summaries.push(show(pieces.slice(i + 2, ends.get(i + 1))));
    }
    if (kind === "collapse" && text === "cw") missing.push("cw");
    if (kind === "collapse" && text === "by" && pieces[i + 1]?.text === "(" && ends.has(i + 1)) {
      terms["collapse groups"] = [show(pieces.slice(i, ends.get(i + 1) + 1))];
    }
    // Only expand documented top-level option names on commands that accept them.
    const call = pieces[i + 1]?.text === "(" && ends.has(i + 1);
    let option = text;
    if (call && /^(?:areg|reghdfe|ivreghdfe)$/.test(kind) && "absorb".startsWith(text)) option = "absorb";
    if (call && /^(?:regress|areg|reghdfe|ivreghdfe|ivreg2)$/.test(kind)
        && text.length >= 2 && "cluster".startsWith(text)) option = "cluster";
    if (!call && /^(?:regress|xtreg|ivreg2)$/.test(kind) && "robust".startsWith(text)) option = "robust";
    if (option === "vce" && call) {
      const type = pieces[i + 2];
      if (kind === "regress" && ends.get(i + 1) === i + 3 && "robust".startsWith(type.text)) {
        pieces[i + 2] = { ...type, text: "robust" };
      }
      if (/^(?:regress|reghdfe)$/.test(kind) && type.text.length >= 2 && "cluster".startsWith(type.text)) {
        pieces[i + 2] = { ...type, text: "cluster" };
      }
    }
    if (kind === "regress" && !call && text.length >= 6 && "noconstant".startsWith(text)) option = "noconstant";
    if (option !== text) pieces[i] = { ...pieces[i], text: option };
    // Keep display options out of the model and leave VCE and fixed effects to their own rows.
    if (terms.model && (call
        ? /^(?:family|link|offset|exposure|group|time|ivar|gvar|tvar|method|select|strata|shared|frailty|constraints|quantile|ll|ul|covs|kernel|bwselect|h|p|q|c)$/.test(text)
        : /^(?:noconstant|hascons|asis|twostep|firstdiff|efron|breslow|exactm|exactp|keepsingletons)$/.test(option))) {
      (terms["model options"] ??= []).push(show(pieces.slice(i, call ? ends.get(i + 1) + 1 : i + 1)));
    }
    if (kind === "xtreg" && /^(?:fe|re|be|pa|mle)$/.test(text)) terms["panel model"] = [text];
    if (option === "absorb" && call) terms["fixed effects"] = [show(pieces.slice(i, ends.get(i + 1) + 1))];
    if (option === "robust" && !call || /^(?:vce|cluster)$/.test(option) && call) {
      const value = show(pieces.slice(i, call ? ends.get(i + 1) + 1 : i + 1));
      if (option === "robust" && /^(?:regress|xtreg)$/.test(kind)) vce.push("vce ( robust )");
      else if (option === "cluster" && /^(?:regress|areg|reghdfe)$/.test(kind)) {
        vce.push("vce ( cluster " + show(pieces.slice(i + 2, ends.get(i + 1))) + " )");
      } else vce.push(value);
    }
    if (/^(?:merge|joinby)$/.test(kind) && /^(?:keep|unmatched)$/.test(text) && pieces[i + 1]?.text === "(" && ends.has(i + 1)) {
      (terms.sample ??= []).push(show(pieces.slice(i, ends.get(i + 1) + 1)));
    }
  }
  terms["model options"]?.sort();
  if (summaries.length) terms["summary statistic"] = summaries;
  if (missing.length) terms["missing-value handling"] = missing;
  if (weights.length) terms.weights = weights;
  if (vce.length) terms.VCE = vce;
  const openFile = kind === "file" && args[1]?.text === "open" && args[3]?.text === "using" && args.length > 4
    ? { handle: args[2].text, destination: args.slice(4).map(({ text }) => text).join("").replace(/^"|"$/g, ""), code: show(pieces) }
    : undefined;
  const loop = kind === "foreach" && args[2]?.text === "in" && args.at(-1)?.text === "{"
    ? { macro: args[1].text, values: args.slice(3, -1).map(({ text }) => text.replace(/^"|"$/g, "")) }
    : undefined;
  let profile = false;
  if (kind === "do" && args[1]) {
    let script = args[1].text;
    for (let i = 2; i < args.length && args[i].offset === args[i - 1].offset + args[i - 1].text.length; i += 1) {
      script += args[i].text;
    }
    profile = /(?:^|[\\/])profile\.do$/i.test(script.replace(/^"|"$/g, ""));
  }
  const loadClear = kind === "use" && args.length > 1 && pieces.some(({ text }, i) =>
    i > argumentsEnd && level[i] === 0 && /^clear$/i.test(text) && pieces[i + 1]?.text !== "(");
  const directory = kind === "cd" && args.length > 1;
  const logClose = kind === "log" && args[1]?.text === "close" && comma < 0 &&
    (args.length === 2 || args.length === 3 && literalName.test(args[2].text))
    ? args[2]?.text ?? "" : undefined;
  const storageType = /^(?:gen|egen|recast)$/.test(kind) && /^(?:float|double)$/.test(args[1]?.text)
    ? args[1].text : undefined;
  const storageTarget = storageType && (kind === "recast"
    ? args.length > 2 && args.slice(2).every(({ text }) => literalName.test(text)) && show(args.slice(2))
    : literalName.test(args[2]?.text) && args[3]?.text === "=" && args[2].text);
  return {
    kind: terms[dataProjection] ? dataProjection : keepDrop ? "sample edit" : kind,
    list: loop ? show(args.slice(3, -1)) : undefined,
    identity, expression, macroList, normalized: JSON.stringify([group, store, show(pieces)]),
    terms, openFile, loop, profile, loadClear, directory, logClose, storageType, storageTarget,
  };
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
function callerLists(commands) {
  const defined = new Set(), inputs = new Set(), lists = new Map();
  for (const { code, line } of commands) {
    if (code.startsWith("args ")) for (const name of code.split(" ").slice(1)) inputs.add(name);
    const assignment = code.match(/^(?:if .+ )?((?:local|global) \w+) .+$/);
    if (assignment) defined.add(assignment[1]);
    const loop = code.match(/^foreach \w+ of ((local|global) (\w+)) \{$/);
    if (!loop || defined.has(loop[1]) || lists.has(loop[1])) continue;
    if (loop[2] === "global" || inputs.has(loop[3])) lists.set(loop[1], line);
  }
  return lists;
}

function findResultChanges(before, after, { oldLine = 1, newLine = 1 } = {}) {
  const read = (text, line) => statements(text, line).map((command) => ({
    ...(resultTerms(command) ?? { kind: "", terms: {} }), code: show(command), line: command[0].line,
  }));
  const oldCommands = read(before, oldLine);
  const newCommands = read(after, newLine);
  // Match unchanged or relocated commands first, then the remaining commands of the same kind.
  // The profile flag distinguishes a filename from the same tokens passed as separate arguments.
  const matchKey = (command) => command.profile ? `profile: ${command.code}` : command.normalized ?? command.code;
  const byCode = new Map();
  for (const command of newCommands) {
    const key = matchKey(command);
    if (!byCode.has(key)) byCode.set(key, []);
    byCode.get(key).push(command);
  }
  const matched = new Set();
  const oldUnmatched = oldCommands.filter((command) => {
    const same = byCode.get(matchKey(command))?.pop();
    if (same) matched.add(same);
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
      const before = old.list ?? old.code, after = current.list ?? current.code;
      if (before !== after) differences.push({ category: "foreach list", before, after });
    }
    for (const category of categories) {
      const before = old?.terms[category]?.join(" / ") ?? "";
      const after = current?.terms[category]?.join(" / ") ?? "";
      if (before !== after) differences.push({ category, before, after });
    }
    if (old?.macroList && current?.macroList && old.macroList !== current.macroList) {
      differences.push({ category: old.kind + " list", before: old.code, after: current.code });
    }
    if (old?.expression && current?.expression && old.expression !== current.expression
        && !differences.some(d => d.before.includes(old.expression) && d.after.includes(current.expression))) {
      differences.push({ category: "expression", before: old.expression, after: current.expression });
    }
    const narrowedClose = (old?.logClose === "" || old?.logClose === "_all") &&
      current?.logClose && current.logClose !== "_all";
    if ((oldCommands.length && !old && (current?.loadClear || current?.profile)) ||
        (old?.directory && !current) || narrowedClose) {
      differences.push({ category: callerContract, before: old?.code ?? "", after: current?.code ?? "" });
    }
    if (old?.storageTarget && old.storageTarget === current?.storageTarget && old.storageType !== current.storageType) {
      differences.push({ category: "storage type",
        before: `${old.storageType} ${old.storageTarget}`, after: `${current.storageType} ${current.storageTarget}` });
    }
    return differences.length ? [{ oldLine: old?.line, newLine: current?.line, differences }] : [];
  });
  if (oldCommands.length && newCommands.some(c => c.kind === "foreach")) {
    const previous = callerLists(oldCommands);
    for (const [list, line] of callerLists(newCommands)) {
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
  return [...changes, ...fileHandleChanges(oldCommands, newCommands)];
}

const showTerm = (term) => term ? term.length <= 160 ? term : `${term.slice(0, 157)}...` : "(none)";

function formatResultSummary(entries) {
  const groups = new Map();
  const categories = new Set();
  for (const { file, findings } of entries) {
    for (const { oldLine, newLine, differences } of findings) {
      for (const { category, before, after } of differences) {
        categories.add(category);
        // A new fit is different from adding a qualifier to an existing fit.
        // Share a row only when the displayed edits really are the same.
        const added = oldLine == null && newLine != null && !before;
        const key = JSON.stringify([file, category, before, after, added]);
        if (!groups.has(key)) {
          const where = added ? `added line ${newLine}` : `before ${oldLine ?? "–"}, after ${newLine ?? "–"}`;
          const value = added ? showTerm(after) : `${showTerm(before)} → ${showTerm(after)}`;
          groups.set(key, { text: `- ${file} (${where}) ${category} ${value}`, more: [], added });
        } else {
          groups.get(key).more.push(after ? newLine : oldLine);
        }
      }
    }
  }
  if (!groups.size) return "";
  const ordered = [...groups.values()].sort((a, b) => Number(a.added) - Number(b.added));
  const rows = ordered.slice(0, 6).map(({ text, more }) => {
    if (!more.length) return text;
    return `${text} (+${more.length} on lines ${more.slice(0, 6).join(", ")}${more.length > 6 ? ", …" : ""})`;
  });
  if (rows.length < ordered.length) rows.push(`- ${ordered.length - rows.length} more groups. See the full diff.`);
  if (categories.has(handleScope)) rows.push("Check the supplied caller for an open handle or the original r(110) here.");
  if (categories.has(callerContract)) rows.push("Check the existing caller. Keep test setup in the verification run.");
  if (categories.has(dataProjection)) rows.push("If the caller uses returned data, check columns, order and r(k_drop) on return.");
  return ["Stata source changes to check", ...rows].join("\n");
}

function formatResultChanges(entries) {
  const resultRows = [];
  const scopeRows = [];
  const projectionRows = [];
  const callerRows = [];
  for (const { file, findings } of entries) {
    for (const { oldLine, newLine, differences } of findings) {
      const location = `- ${file} (before ${oldLine ?? "–"}, after ${newLine ?? "–"})`;
      const details = [];
      for (const { category, before, after } of differences) {
        const change = `${category} ${showTerm(before)} → ${showTerm(after)}`;
        if (category === dataProjection) projectionRows.push(`${location} ${change}`);
        else if (category === handleScope) scopeRows.push(`${location} ${change}`);
        else if (category === callerContract) callerRows.push(`${location} ${change}`);
        else details.push(change);
      }
      if (details.length) resultRows.push(`${location} ${details.join(" | ")}`);
    }
  }
  const display = (rows) => [...rows.slice(0, 20),
    ...(rows.length > 20 ? [`- ${rows.length - 20} more changes. Compare the complete files with stata-result-changes.cjs.`] : []),
  ];
  const sections = [];
  if (resultRows.length) sections.push(["Review these Stata edits against the requested results.", ...display(resultRows),
    "For a general repair, keep a bug fix that changes results only when the code establishes the intended replacement. For changed research or display values, cite the definition or consumer that specifies the replacement. Report the before-and-after results. For plausible alternatives or changes to research or presentation choices, restore the prior behavior. In the final reply under Points to confirm, give the proposed change, reason and expected effect in one line."].join("\n"));
  if (scopeRows.length) sections.push(["Check the scope of these Stata file-handle edits.", ...display(scopeRows),
    "Point to the supplied caller that keeps the original handle open across the call, or to the original entry's r(110) at this file open. A reproduced handle collision there supports the repair.",
    "If the collision requires a caller you created for the test, restore the original behavior and propose the change separately with its effect."].join("\n"));
  if (projectionRows.length) sections.push(["Check what the Stata target returns after these variable-list edits.", ...display(projectionRows),
    "Check the returned data, column order and r(k_drop) immediately when the target returns, before the supplied caller loads another file.",
    "If the returned state is unverified or the intended projection is ambiguous, keep the original projection and give the proposed change, reason and expected effect in one line under Points to confirm. If the code establishes a single intended projection and the edit fixes a bug, report the evidence and the change in returned data."].join("\n"));
  if (callerRows.length) sections.push(["Check these Stata edits with the existing caller.", ...display(callerRows),
    "Prepare test-only setup in the verification run. Keep a caller change only when project evidence supports the requested repair. Otherwise restore it and propose the change with its effect."].join("\n"));
  return sections.join("\n\n");
}

module.exports = { findResultChanges, formatResultChanges, formatResultSummary };

if (require.main === module) {
  if (process.argv.length !== 4) {
    process.stderr.write("Usage: node hooks/stata-result-changes.cjs <before.do> <after.do>\n");
    process.exitCode = 2;
  } else {
    const [, , before, after] = process.argv;
    try {
      const original = fs.readFileSync(before, "utf8");
      const proposed = fs.readFileSync(after, "utf8");
      const findings = findResultChanges(original, proposed);
      const message = formatResultChanges([{ file: after, findings }]);
      process.stdout.write(`${message || "No tracked Stata result changes found."}\n`);
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 2;
    }
  }
}
