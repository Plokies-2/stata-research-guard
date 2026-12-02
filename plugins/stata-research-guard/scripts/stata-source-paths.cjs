"use strict";

const assert = require("node:assert/strict");

const pathCommand = /\busing\s+|^\s*(?:(?:capture|cap|quietly|qui|noisily|noi)\s+)*(?:cd|do|run|include|use|saveold|save|copy|erase|mkdir|rmdir|dir|type|infile|insheet|graph\s+export|file\s+open|(?:import|export)\s+\w+)\b/i;
const macroAssignment = /^\s*(?:(?:capture|cap|quietly|qui|noisily|noi)\s+)*(?:global|local)\s+\w+(?:\s*=\s*|\s+)$/i;
const rootDeclaration = /^\s*(?:(?:capture|cap|quietly|qui|noisily|noi)\s+)*(?:cd\s+|(?:global|local)\s+root(?:\s*=\s*|\s+))$/i;
const processCommand = /(?:^|[;{}:])\s*(?:(?:capture|cap|quietly|qui|noisily|noi)\s+)*(?:!|(?:shell|winexec|python|javacall)\b)/i;
const quotedPath = /"(?:[A-Za-z]:[\\/]|\\|\/(?![/*])|~[\\/]|\.\.(?:[\\/]|(?=")))/;
const barePath = /(?:^|[\s=,(])(?:[A-Za-z]:[\\/]|\\|\/(?![/*])(?=\S)|~[\\/]|\.\.(?:[\\/]|(?=["'\s]|$)))/;
const pathStart = /^(?:[A-Za-z]:[\\/]|[\\/]|~[\\/]|\.\.(?:[\\/]|$))/;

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
  const parts = (encoding === "utf8" ? utf8 : buffer.toString("latin1")).split(/(\r\n|\n|\r)/);
  const rewrites = [];
  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i];
    if (/^\s*(?:\*|\/\/)/.test(line)) continue;
    const reject = (hint = "") => { throw new Error(`External path or process command in ${name}:${i / 2 + 1}; use a declared project root or a reviewed project-relative copy${hint}`); };
    if (processCommand.test(line)) reject();
    const isPathCommand = pathCommand.test(line);
    const edits = [];
    // Read quoted literals as units so spaces and punctuation stay inside the original argument.
    const tokens = /"([^"]*)"|(^|[\s=,(])((?:[A-Za-z]:[\\/]|\\|\/(?![/*])(?=\S)|~[\\/]|\.\.(?:[\\/]|(?=[\s,]|$)))[^\s,;{}"]*)/g;
    const checked = line.replace(tokens, (token, quoted, separator, bare, offset) => {
      const literal = quoted ?? bare;
      if (!pathStart.test(literal)) return token;
      const start = offset + (separator?.length || 0);
      const prefix = line.slice(0, start);
      if (bare !== undefined && !isPathCommand && !macroAssignment.test(prefix)) return token;
      const portable = literal.replaceAll("\\", "/");
      const windows = /^(?:[A-Za-z]:\/|\/\/)/.test(portable);
      const value = windows ? portable.toLowerCase() : portable;
      const root = roots.find(alias => {
        const prefix = windows ? alias.toLowerCase() : alias;
        return value === prefix || value.startsWith(prefix + "/");
      });
      if (!root) {
        const isRootDeclaration = rootDeclaration.test(prefix) && /^\s*;?\s*(?:\/\/.*)?$/.test(line.slice(offset + token.length));
        reject(isRootDeclaration ? rootAliasHint(literal) : "");
      }
      const suffix = portable.slice(root.length);
      if (suffix.split("/").some(part => part === ".." || /[:$\x60\x00-\x1f]/.test(part) ||
          (windows && (/[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))))) reject();
      const to = target + suffix;
      if (encoding !== "utf8" && /[^\x20-\x7e]/.test(to)) reject();
      edits.push({ start, end: offset + token.length, replacement: `"${to}"` });
      rewrites.push({ file: name, line: i / 2 + 1, from: literal, to });
      return (separator || "") + '"project-relative"';
    });
    if (quotedPath.test(checked) || (isPathCommand && barePath.test(checked))) reject();
    for (const edit of edits.reverse()) {
      parts[i] = parts[i].slice(0, edit.start) + edit.replacement + parts[i].slice(edit.end);
    }
  }
  return { buffer: rewrites.length ? Buffer.from(parts.join(""), encoding) : buffer, rewrites };
}

module.exports = { normalizeRootAlias, prepareSource };
