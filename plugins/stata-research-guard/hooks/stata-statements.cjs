"use strict";

// Keep literal spelling, offsets and physical lines. Consumers can inspect a command
// without expanding a macro or mistaking a quoted example for executable code.
const tokens = /\/\*|(?<!\S)\/\/[^\r\n]*|`"[\s\S]*?"'|"[^"\r\n]*"|`[^'\r\n]+'|\$\{[^}\r\n]+\}|\$[A-Za-z_]\w*|\r?\n|[A-Za-z_]\w*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|(?<!\w)\.[a-z]?(?!\w)|==|!=|~=|<=|>=|&&|\|\||\S/gm;

function blockCommentEnd(text, start) {
  const delimiters = /\/\*|\*\//g;
  delimiters.lastIndex = start;
  let depth = 1;
  let match;
  while ((match = delimiters.exec(text))) {
    depth += match[0] === "/*" ? 1 : -1;
    if (depth === 0) return delimiters.lastIndex;
  }
  return text.length;
}

// A star suppresses a logical command. Quoted markers do not continue it,
// and a block inside it can span several physical lines or semicolons.
function starCommentEnd(text, start, semicolon) {
  const scanner = new RegExp(tokens);
  scanner.lastIndex = start;
  let continued = false, match;
  while ((match = scanner.exec(text))) {
    const raw = match[0];
    if (raw === "/*") scanner.lastIndex = blockCommentEnd(text, scanner.lastIndex);
    else if (raw.startsWith("//")) continued = raw.startsWith("///");
    else if (raw.endsWith("\n")) {
      if (!semicolon && !continued) return match.index;
      continued = false;
    } else if (semicolon && raw === ";") return match.index;
  }
  return text.length;
}

function statements(text, firstLine = 1, markers, comments) {
  // Stata also executes CR-only files. Keep every source offset unchanged.
  text = text.replace(/\r(?!\n)/g, "\n");
  const commands = [];
  let command = [];
  let line = firstLine;
  let continued = false;
  let semicolon = false;
  const finish = () => {
    if (command.length) commands.push(command);
    command = [];
  };
  const scanner = new RegExp(tokens);
  let match;
  while ((match = scanner.exec(text))) {
    const raw = match[0];
    if (raw === "/*" || (raw === "*" && !command.length)) {
      // A star comment lasts through the current command delimiter.
      const end = raw === "/*" ? blockCommentEnd(text, scanner.lastIndex)
        : starCommentEnd(text, scanner.lastIndex, semicolon);
      scanner.lastIndex = end;
      const comment = text.slice(match.index, scanner.lastIndex);
      if (comments) comments.push({ line, text: comment.trimEnd() });
      line += (comment.match(/\n/g) || []).length;
    } else if (raw.startsWith("//")) {
      continued = raw.startsWith("///");
      if (comments && (!continued || raw.slice(3).trim())) comments.push({ line, text: raw.trimEnd() });
      if (continued && markers && !semicolon) markers.set(line, match.index - text.lastIndexOf("\n", match.index - 1) - 1);
    } else if (match[0].endsWith("\n")) {
      if (command[0]?.text === "#" && command[1] && "delimit".startsWith(command[1].text.toLowerCase())) {
        semicolon = command[2]?.text === ";";
        command = [];
      } else if (!semicolon && !continued) finish();
      continued = false;
      line += 1;
    } else if (raw === ";" && semicolon && command[0]?.text !== "#") {
      finish();
    } else {
      command.push({ text: raw, line, offset: match.index });
      line += (raw.match(/\n/g) || []).length;
    }
  }
  finish();
  return commands;
}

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

// In "if exp command", the command starts where an operand follows another operand.
function inlineCommand(command, start, allowMacro = false) {
  const { level } = syntax(command);
  return command.findIndex(({ text, offset }, i) => i >= start + 2 && !level[i] && (/^[A-Za-z_]/.test(text)
    || allowMacro && /^[`$](?!")/.test(text))
    && /[\w)\]}"'.]$/.test(command[i - 1].text) && offset > command[i - 1].offset + command[i - 1].text.length);
}

const estimators = ("regress areg reghdfe xtreg ivreg2 ivregress ivreghdfe xtivreg glm stcox heckman " +
  "logit logistic probit mlogit ologit oprobit tobit poisson nbreg ppmlhdfe qreg xtlogit xtprobit xtpoisson " +
  "didregress xtdidregress csdid jwdid sdid rdrobust").split(" ");

// Stata 18 unabcmd, plus verified forwarding commands (see tests/stata-aliases.md).
// Only consult this map at a command position, never on names in a varlist.
const aliases = new Map();
for (const [full, minimum] of Object.entries({
  regress: 3, logit: 4, probit: 4, mlogit: 4, ologit: 3, oprobit: 3, tobit: 3,
  generate: 1, summarize: 2, merge: 3, use: 1, save: 2, local: 3, global: 2,
  forvalues: 4, capture: 3, quietly: 3, noisily: 1, bysort: 3, estimates: 3,
  tempfile: 7, run: 2, input: 3, program: 2, display: 2, macro: 2, ereturn: 4,
  assert: 2, matrix: 3, while: 2, sort: 2, append: 2, scalar: 3, which: 4, confirm: 4,
  count: 3, return: 3, tabulate: 2, list: 1, set: 2, rename: 3, encode: 2, decode: 3, label: 2, format: 4, exit: 2,
})) {
  for (let i = minimum; i < full.length; i++) aliases.set(full.slice(0, i), full);
}
aliases.set("xtpois", "xtpoisson");
aliases.set("didreg", "didregress");
aliases.set("xtdidreg", "xtdidregress");
aliases.set("bs", "bootstrap");
aliases.set("gr", "graph");
aliases.set("tw", "twoway");
aliases.set("two", "twoway");
aliases.set("sc", "scatter");
const commandName = word => aliases.get(word) ?? word;
const spellings = names => [...names, ...[...aliases.keys()].filter(word => names.includes(commandName(word)))];

// Resolve only the grammar slot after the command (after "of" for foreach).
// These minima differ from standalone commands, e.g. gl cannot introduce a loop list.
const subcommands = {
  foreach: { local: 3, global: 3, varlist: 3, numlist: 3, newlist: 3 },
  import: { delimited: 5, excel: 3 },
  export: { delimited: 5, excel: 3 },
  estimates: { store: 3, restore: 3, replay: 1 },
  set: { level: 1, obs: 2 }, fvset: { base: 1, design: 1 },
  "fvset base": { first: 1, last: 1, frequent: 4, none: 1 },
  "fvset design": { asbalanced: 5, asobserved: 5 },
  label: { define: 2, values: 3, variable: 3 },
};
function subcommandName(command, word) {
  const kind = commandName(command);
  if (!Object.hasOwn(subcommands, kind) || typeof word !== "string") return word;
  for (const [full, min] of Object.entries(subcommands[kind])) {
    if (word.length >= min && full.startsWith(word)) return full;
  }
  return word;
}

// reghdfe treats bare absorb variables as categorical in both source and e(absvars).
function absorbedTerms(command, text) {
  return command === "reghdfe" ? text.replace(/(^|[\s#])i\s*\.\s*(?=[A-Za-z_]\w*(?:[\s#]|$))/g, "$1") : text;
}

module.exports = { statements, syntax, inlineCommand, estimators, spellings, commandName, subcommandName, absorbedTerms };
