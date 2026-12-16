"use strict";

const assert = require("node:assert/strict");

const modifiers = String.raw`(?:(?:capture|cap|quietly|qui|noisily|noi)\s+)*`;
const statementStart = String.raw`(?:^|[;{}:])\s*${modifiers}`;
const commandStart = String.raw`${statementStart}(?:(?:if\s+\S[^;{}]*?\s+|else\s+)${modifiers})?`;
const processCommand = new RegExp(String.raw`${statementStart}!|${commandStart}(?:!(?=\s|$)|(?:shell|winexec|python|javacall)\b)`, "i");
const usingCommands = String.raw`merge|append|joinby|infile|insheet|outsheet|outfile|postfile|esttab|estout|outreg2|texsave|putexcel|file\s+open|(?:cmd)?log|estimates\s+describe`;
const fileCommand = new RegExp(String.raw`${commandStart}(putexcel\s+set|${usingCommands}|use|saveold|save|cd|do|run|include|copy|erase|mkdir|rmdir|dir|type|graph\s+(?:use|save|export)|confirm\s+(?:new\s+)?file|estimates\s+(?:save|use)|(?:import|export)\s+\w+|(?:global|local)\s+\w+(?:\s*=)?)(?:\s+|(?<==))`, "gi");
const requiresUsing = new RegExp(String.raw`^(?:${usingCommands})$`, "i");
const sourceTokens = /\x60"[^\r\n]*?"'|"(?:\x60=[^'\r\n]*'|[^"\r\n])*"|\$\{\w+\}|\/\/\/[^\r\n]*(?:\r\n|\r|\n|$)|\/\*[\s\S]*?\*\/|^[ \t]*(?:\*|\/\/)[^\r\n]*|\/\/(?=\s|$)[^\r\n]*/gm;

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
    const command = name.toLowerCase().replace(/\s+/g, " ");
    const start = index + head.length;
    const args = top.slice(start).split(/[,;{}]/, 1)[0];
    const macro = /^(?:local|global) /.test(command);
    const usingRequired = requiresUsing.test(command);
    const keyword = (usingRequired || /^(?:use$|(?:import|export) )/.test(command)) && /(?:^|\s)using\s+/i.exec(args);
    if ((usingRequired && !keyword) || (macro && args.startsWith(":"))) continue;
    const afterUsing = keyword ? keyword.index + keyword[0].length : 0;
    const fields = [...args.slice(afterUsing).matchAll(/\S+/g)];
    const files = command === "graph save" ? fields.slice(-1) :
      fields.slice(0, macro || command === "append" ? fields.length : command === "copy" ? 2 : 1);
    for (const field of files) yield [start + afterUsing + field.index, field[0].length, command];
  }
  const fileCalls = /\b(saving|fileexists|fileread(?:error)?|filewrite)\s*\(\s*([^\s,;{}()]+)/dgi;
  for (const { 1: name, indices: [, , [start, end]], index } of syntax.matchAll(fileCalls)) {
    const option = /,[^;{}]*$/.test(top.slice(0, index));
    if (name.toLowerCase() === "saving" ? option && top[index] !== " " : !option) yield [start, end - start, ""];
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
  // Keep offsets for rewrites while hiding literals, comments, and continued line breaks.
  const masked = source.replace(sourceTokens, token => /^[`"$]/.test(token) ? "@".repeat(token.length) : " ".repeat(token.length));
  const lineAt = offset => source.slice(0, offset).split(/\r\n|\n|\r/).length;
  const edits = [];
  const reject = (offset, hint = "") => {
    throw new Error(`External path or process command in ${name}:${lineAt(offset)}; use a declared project root or a reviewed project-relative copy${hint}`);
  };
  for (const { 0: syntax, index } of masked.matchAll(/[^\r\n]+/g)) {
    const top = topLevel(syntax);
    const process = processCommand.exec(top);
    if (process) reject(index + process.index);
    for (const [position, length, command] of fileArguments(syntax, top)) {
      const start = index + position;
      const end = start + length;
      const literal = source.slice(start, end).replace(/^(?:\x60)?"/, "").replace(/"'?$/, "");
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
      edits.push({ start, end, file: name, line: lineAt(start), from: literal, to });
    }
  }
  const rewrites = edits.sort((a, b) => a.start - b.start).map(({ file, line, from, to }) => ({ file, line, from, to }));
  for (const { start, end, to } of edits.reverse()) {
    source = source.slice(0, start) + `"${to}"` + source.slice(end);
  }
  return { buffer: edits.length ? Buffer.from(source, encoding) : buffer, rewrites };
}

module.exports = { normalizeRootAlias, prepareSource };
