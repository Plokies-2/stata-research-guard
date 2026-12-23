"use strict";

const assert = require("node:assert/strict");

const { commandName, spellings, statements } = require("../hooks/stata-statements.cjs");
const names = (...commands) => spellings(commands).join("|");
const modifiers = String.raw`(?:(?:${names("capture", "quietly", "noisily")})\s+)*`;
const statementStart = String.raw`(?:^|[;{}:])\s*${modifiers}`;
const commandStart = String.raw`${statementStart}(?:(?:if\s+\S[^;{}]*?\s+|else\s+)${modifiers})?`;
// Stata 18 also accepts sh, she and shel. Block the process even without a path.
const processes = names("shell", "winexec", "python", "javacall", "rm");
const processCommand = new RegExp(String.raw`${statementStart}!|${commandStart}(?:!(?=\s|$)|(?:${processes}|sh(?:e|el)?)\b)`, "i");
const usingCommands = [
  names("merge", "append", "joinby", "infile", "insheet", "outsheet", "outfile", "postfile",
    "esttab", "estout", "outreg2", "texsave", "putexcel", "log", "cmdlog"),
  String.raw`file\s+open|(?:${names("estimates")})\s+describe`,
].join("|");
const fileCommands = [
  String.raw`putexcel\s+set`, usingCommands,
  names("use", "saveold", "save", "cd", "chdir", "do", "run", "translate", "include", "copy",
    "erase", "mkdir", "rmdir", "dir", "type"),
  String.raw`(?:${names("graph")})\s+(?:use|save|export)`,
  String.raw`(?:${names("confirm")})\s+(?:new\s+)?file`,
  String.raw`(?:${names("estimates")})\s+(?:save|use)`,
  String.raw`(?:import|export)\s+\w+`,
  String.raw`(?:${names("global", "local")})\s+\w+(?:\s*=)?`,
].join("|");
const fileCommand = new RegExp(String.raw`${commandStart}(${fileCommands})(?:\s+|(?<==))`, "gi");
const requiresUsing = new RegExp(String.raw`^(?:${usingCommands})$`, "i");
const sourceTokens = /\x60"[^\r\n]*?"'|"(?:\x60=[^'\r\n]*'|[^"\r\n])*"|\$\{\w+\}|\/\/\/[^\r\n]*(?:\r\n|\r|\n|$)|\/\*[\s\S]*?\*\/|^[ \t]*(?:\*|\/\/)[^\r\n]*|\/\/(?=\s|$)[^\r\n]*/gm;

function* sourceLines(source) {
  const mask = token => /^[`"$]/.test(token) ? "@".repeat(token.length) : " ".repeat(token.length);
  // In semicolon mode a star comment may end halfway through a physical line.
  // Use the shared command boundaries and retain original offsets for relocation.
  if (/#\s*d\w*\s*;/i.test(source)) {
    for (const words of statements(source)) {
      const index = words[0].offset;
      let syntax = "";
      for (const { text, offset } of words) {
        syntax += " ".repeat(offset - index - syntax.length) + (/^[`"$]/.test(text) ? mask(text) : text);
      }
      yield { syntax, index };
    }
    return;
  }
  for (const { 0: syntax, index } of source.replace(sourceTokens, mask).matchAll(/[^\r\n]+/g)) yield { syntax, index };
}

function topLevel(syntax) {
  let depth = 0;
  return syntax.replace(/[()]|[^()]+/g, token => {
    if (token === "(" && depth++ === 0) return "@";
    if (token === ")") depth = Math.max(0, depth - 1);
    return depth || token === ")" ? " ".repeat(token.length) : token;
  });
}

function* fileArguments(syntax, top) {
  for (const { 0: head, 1: name, index } of top.matchAll(fileCommand)) {
    const command = name.toLowerCase().replace(/\s+/g, " ").replace(/^\w+/, commandName);
    const start = index + head.length;
    const args = top.slice(start).split(/[,;{}]/, 1)[0];
    const macro = /^(?:local|global) /.test(command);
    const usingRequired = requiresUsing.test(command);
    const keyword = (usingRequired || /^(?:use$|(?:import|export) )/.test(command)) && /(?:^|\s)using\s+/i.exec(args);
    if ((usingRequired && !keyword) || (macro && args.startsWith(":"))) continue;
    const afterUsing = keyword ? keyword.index + keyword[0].length : 0;
    const fields = [...args.slice(afterUsing).matchAll(/\S+/g)];
    const files = command === "graph save" ? fields.slice(-1) :
      fields.slice(0, macro || command === "append" ? fields.length : command === "copy" || command === "translate" ? 2 : 1);
    for (const field of files) yield [start + afterUsing + field.index, field[0].length, command];
  }
  const fileCalls = /\b(saving|fileexists|fileread(?:error)?|filewrite)\s*\(\s*([^\s,;{}()]+)/dgi;
  for (const { 1: name, indices: [, , [start, end]], index } of syntax.matchAll(fileCalls)) {
    const option = /,[^;{}]*$/.test(top.slice(0, index));
    if (name.toLowerCase() === "saving" ? option && top[index] !== " " : !option) yield [start, end - start, ""];
  }
}

// Unrecognized syntax cannot authorize a rewrite. Keep only known text roles
// (quoted output, labels, regex patterns) and leave bare arithmetic operators alone.
const displayStart = new RegExp(String.raw`${commandStart}(?:${names("display")}|lab(?:el)?\s+(?:var(?:iable)?|def(?:ine)?)|file\s+write)\s`, "i");
const beforeColon = new RegExp(String.raw`${statementStart}(?:${names("local", "global")}|(?:${names("by", "bysort")})\b[^;:{}]*)\s+$`, "i");
const arithmetic = new RegExp(String.raw`${statementStart}(?:${names("generate", "local", "global", "scalar", "matrix")}|replace)\s+[^;{}]*=\s*[^;{}]*[\w)]\s+$`, "i");
function textRole(prefix) {
  const statement = prefix.slice(prefix.lastIndexOf(";") + 1);
  return displayStart.test(statement) ||
    /\b(?:u?strregex\w*|regex\w*|subinstr)\s*\((?:[^()]|\([^()]*\))*$/i.test(statement) ||
    /:\s*subinstr\s+(?:local|global)\s+\w+\s+[^;]*$/i.test(statement) ||
    /,[^;]*\b(?:[xy]?title|subtitle|note|caption|varlabels|label|prefix|erepeat)\s*\([^()]*$/i.test(statement) ||
    /,[^;]*\btitle\s*\(\s*saving\s*\(\s*$/i.test(statement);
}

function checkRemainingPaths(syntax, original, relocated, reject) {
  // Quoted spans are already masked, so comments and quoted separators are inert.
  for (const {0: token, index} of syntax.matchAll(/@+|[^\s,;{}()=@]+/g)) {
    if (relocated.has(index)) continue;
    const quoted = token[0] === "@";
    // A masked macro such as ${root} and its suffix form one relative token.
    if (!quoted && syntax[index - 1] === "@" && token.startsWith("/") && !token.includes("..")) continue;
    const literal = quoted ? original.slice(index, index + token.length).replace(/^(?:\x60)?"/, "").replace(/"'?$/, "") : token;
    const path = literal.replaceAll("\\", "/");
    if (!quoted && /^[A-Za-z]:$/.test(path) && beforeColon.test(syntax.slice(0, index))) continue;
    const driveRelative = /^[A-Za-z]:(?=\S|$)/.test(path) && !/^m:[1m]$/.test(path)
      && !(/^[a-z]:\w+$/.test(path) && !quoted && /^\s*do\s+\S+\s+/.test(syntax.slice(0, index)));
    if (!driveRelative && !/^(?:[A-Za-z]:\/|~?\/|[a-z][\w+.-]*:\/\/)/i.test(path) && !/(?:^|\/)\.\.[ .]*(?:\/|$)/.test(path)) continue;
    if (!quoted && (path === "/" || path === "/=")) continue;
    const prefix = syntax.slice(0, index);
    if (!quoted && /^\/\w+$/.test(literal) && arithmetic.test(prefix)) continue;
    if (textRole(prefix) && (quoted || /(?:prefix|erepeat|saving)\(\s*$/i.test(prefix))) continue;
    reject(index);
  }
}

function normalizeRootAlias(value) {
  const root = String(value).replaceAll("\\", "/").replace(/\/+$/, "");
  const drive = /^[A-Za-z]:\//.test(root);
  const unc = root.startsWith("//");
  const body = root.slice(drive ? 3 : unc ? 2 : 1);
  const parts = body.split("/");
  assert((drive || root.startsWith("/")) && body && (!unc || parts.length >= 2) &&
    parts.every(part => part && part !== "." && part !== ".." && !/["<>|:*?$\x60\x00-\x1f]/.test(part)),
  "A root alias must name an absolute project directory without traversal or macro expansion");
  return root;
}

function rootAliasHint(literal) {
  try {
    const root = normalizeRootAlias(literal);
    return `. If this directory is the project root, rerun with --root-alias "${root}"`;
  } catch {
    return "";
  }
}

function prepareSource(buffer, name, aliases = [], stagedRoot) {
  assert(!buffer.includes(0), `Unsupported text encoding: ${name}`);
  const roots = aliases.map(normalizeRootAlias).sort((a, b) => b.length - a.length);
  const target = roots.length ? normalizeRootAlias(stagedRoot) : "";
  const utf8 = buffer.toString("utf8");
  const encoding = Buffer.from(utf8).equals(buffer) ? "utf8" : "latin1";
  let source = encoding === "utf8" ? utf8 : buffer.toString("latin1");
  const lineAt = offset => source.slice(0, offset).split(/\r\n|\n|\r/).length;
  const edits = [];
  const reject = (offset, hint = "") => {
    throw new Error(`External path or process command in ${name}:${lineAt(offset)}; use a declared project root or a reviewed project-relative copy${hint}`);
  };
  for (const { syntax, index } of sourceLines(source)) {
    const top = topLevel(syntax);
    const process = processCommand.exec(top);
    if (process) reject(index + process.index);
    const relocated = new Set();
    for (const [position, length, command] of fileArguments(syntax, top)) {
      const start = index + position;
      const end = start + length;
      const literal = source.slice(start, end).replace(/^(?:\x60)?"/, "").replace(/"'?$/, "");
      if (source[start] === "/" && /^\/\w+$/.test(literal) && arithmetic.test(syntax.slice(0, position))) continue;
      const portable = literal.replaceAll("\\", "/");
      if (/(?:^|\/)\.\.[ .]*(?:\/|$)/.test(portable)) reject(start);
      const driveRelative = /^[A-Za-z]:(?=\S|$)/.test(portable) && !/^(?:global|local) /.test(command);
      if (!driveRelative && !/^(?:[A-Za-z]:\/|~?\/|[a-z][\w+.-]*:\/\/)/i.test(portable)) continue;
      const windows = /^(?:[A-Za-z]:\/|\/\/)/.test(portable);
      const value = (windows ? portable.toLowerCase() : portable) + "/";
      const root = roots.find(alias => value.startsWith((windows ? alias.toLowerCase() : alias) + "/"));
      if (!root) {
        const declaresRoot = /^(?:cd|(?:global|local) root(?:\s*=)?)$/.test(command) &&
          /^\s*;?\s*$/.test(syntax.slice(position + length));
        reject(start, declaresRoot ? rootAliasHint(literal) : "");
      }
      const suffix = portable.slice(root.length);
      if (suffix.split("/").some(part => /[:$\x60\x00-\x1f]/.test(part) ||
          (windows && (/[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))))) reject(start);
      const to = target + suffix;
      if (encoding !== "utf8" && /[^\x20-\x7e]/.test(to)) reject(start);
      relocated.add(position);
      edits.push({ start, end, file: name, line: lineAt(start), from: literal, to });
    }
    checkRemainingPaths(syntax, source.slice(index, index + syntax.length), relocated, pos => reject(index + pos));
  }
  const rewrites = edits.sort((a, b) => a.start - b.start).map(({ file, line, from, to }) => ({ file, line, from, to }));
  for (const { start, end, to } of edits.reverse()) {
    source = source.slice(0, start) + `"${to}"` + source.slice(end);
  }
  return { buffer: edits.length ? Buffer.from(source, encoding) : buffer, rewrites };
}

module.exports = { normalizeRootAlias, prepareSource, startsProcess: text => processCommand.test(text) };
