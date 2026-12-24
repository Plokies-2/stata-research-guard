#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { startsProcess } = require("./stata-source-paths.cjs");
const { logicalLines } = require("../hooks/stata-repeats.cjs");

const { commandName, spellings, subcommandName } = require("../hooks/stata-statements.cjs");
const modifiers = new RegExp(`^(?:(?:${spellings(["capture", "quietly", "noisily"]).join("|")})\\s+)+`, "i");

const usage = "Usage: node scripts/stata-artifacts.cjs <producer.do> <caller.do>";

function commands(source) {
  // The hook joins continued commands, but normally also collapses spaces in
  // quoted strings. Keep those spaces and comment-like characters in paths.
  const strings = [];
  const masked = source.replace(/"[^"\r\n]*"/g, text => `\0${strings.push(text) - 1}\0`);
  return logicalLines(masked).map(row => ({
    ...row,
    text: row.text.replace(/\0(\d+)\0/g, (_, index) => strings[Number(index)]),
  }));
}

function argument(text) {
  const found = /^\s*("[^"]*"|[^,\s"]+)(?=\s|,|$)/.exec(text);
  if (!found) return { token: null, tail: "" };
  return { token: found[1], tail: text.slice(found[0].length).trim() };
}

function using(text) {
  for (const found of text.matchAll(/"[^"]*"|(?:^|\s)using(?=\s)/gi)) {
    if (!found[0].startsWith('"')) return text.slice(found.index + found[0].length);
  }
  return null;
}

function unwrap(token) {
  return token?.startsWith('"') && token.endsWith('"') ? token.slice(1, -1) : token;
}

function expand(value, state) {
  if (value == null) return null;
  let unknown = false;
  const resolve = (map, key) => {
    const stored = map.get(key);
    if (stored != null) return stored;
    unknown = true;
    return "";
  };
  const expanded = value
    .replace(/\x60c\(pwd\)'/gi, () => state.cwd ?? (unknown = true, ""))
    .replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, (_, wrapped, bare) => resolve(state.globals, wrapped ?? bare))
    .replace(/\x60([A-Za-z_]\w*)'/g, (_, name) => resolve(state.locals, name));
  return unknown || /["$\x60]/.test(expanded) ? null : expanded;
}

function sameFile(a, b) {
  if (!a || !b) return false;
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function filePath(token, state, extension = "") {
  let value = expand(unwrap(token), state)?.replaceAll("\\", "/");
  if (!value || /^(?:https?:|\/\/|~[\\/]|[a-z]:(?![/\\]))/i.test(value) || /[?*]/.test(value)) return null;
  if (value.endsWith("/") && extension !== "") return null;
  if (process.platform !== "win32" && /^[a-z]:/i.test(value)) return null;
  if (!path.isAbsolute(value) && !state.cwd) return null;
  if (!path.extname(value)) {
    if (extension === null) return null;
    value += extension;
  }
  const resolved = path.resolve(state.cwd ?? state.root, value);
  const relative = path.relative(state.root, resolved);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
  return resolved;
}

function io(text) {
  const delimited = /^(import|export)\s+(\w+)\b(.*)$/i.exec(text);
  if (delimited && subcommandName(delimited[1], delimited[2].toLowerCase()) === "delimited") {
    const write = delimited[1].toLowerCase() === "export";
    const location = using(delimited[3]);
    const token = argument(location ?? (write ? "" : delimited[3])).token;
    return { write, token, extension: null };
  }
  const dataset = /^(save|use)\b(.*)$/i.exec(text);
  if (!dataset) return null;
  const write = dataset[1].toLowerCase() === "save";
  return { write, token: argument(write ? dataset[2] : using(dataset[2]) ?? dataset[2]).token, extension: ".dta" };
}

function analyzeArtifacts(producer, caller) {
  const target = path.resolve(producer.file);
  const root = path.dirname(path.resolve(caller.file));
  const state = { root, cwd: root, globals: new Map(), locals: new Map() };
  const writes = [];
  const callerWrites = [];
  const reads = [];
  const calls = [];
  const unresolved = [];

  function note(row, reason) {
    unresolved.push({ ...row, reason });
  }

  function scan(unit, scope, isCaller) {
    let inputRows = false;
    for (const { text: raw, line, end } of commands(unit.text)) {
      if (inputRows) {
        if (/^end$/i.test(raw)) inputRows = false;
        continue;
      }
      const unprefixed = raw.replace(modifiers, "");
      const text = unprefixed.replace(/^\w+/, word => commandName(word.toLowerCase()));
      const row = { file: unit.file, line, end };
      if (/^input(?:\s|$)/i.test(text)) {
        inputRows = true;
        continue;
      }
      if (/^#delimit\b/i.test(text)) {
        note(row, "alternate command delimiter");
        break;
      }
      if (/^(?:if|else|forvalues|foreach|while|program)\b/i.test(text)) {
        note(row, "conditional, loop or program scope");
        continue;
      }
      const macro = /^(global|local)\s+([A-Za-z_]\w*)\s*(.*)$/i.exec(text);
      if (macro) {
        const [, kind, name, value] = macro;
        const literal = argument(value);
        const map = kind.toLowerCase() === "global" ? scope.globals : scope.locals;
        map.set(name, literal.tail || /^\s*[:=]/.test(value) ? null : expand(unwrap(literal.token), scope));
        continue;
      }
      if (/^(?:global|local|macro\s+drop)\b/i.test(text)) {
        note(row, "untracked macro assignment or deletion");
        scope.locals.clear();
        scope.globals.clear();
        continue;
      }
      const changeDirectory = /^(?:cd|chdir)\s+(.+)$/i.exec(text);
      if (changeDirectory) {
        scope.cwd = filePath(argument(changeDirectory[1]).token, scope);
        if (!scope.cwd) note(row, "working directory");
        continue;
      }
      const nested = /^(do|run|include)\s+(.+)$/i.exec(text);
      if (nested) {
        const { token, tail } = argument(nested[2]);
        const destination = filePath(token, scope, ".do");
        if (isCaller && !/^include$/i.test(nested[1]) && sameFile(destination, target)) {
          calls.push(row);
          if (tail || raw !== unprefixed) note(row, "arguments or prefix on producer call");
          if (calls.length === 1) {
            const child = { ...scope, locals: new Map() };
            scan(producer, child, false);
            scope.cwd = child.cwd;
          } else note(row, "producer is invoked more than once");
        } else {
          note(row, destination ? "other script can change paths or write files" : "script path");
          scope.cwd = null;
        }
        continue;
      }
      const access = io(text);
      if (access) {
        const entry = { ...row, token: access.token, path: filePath(access.token, scope, access.extension) };
        if (access.write) {
          (isCaller ? callerWrites : writes).push(entry);
          if (!entry.path) note(row, "output path");
        } else if (isCaller && calls.length) {
          reads.push({ ...entry, uncertain: unresolved.length > 0, callerWriter: callerWrites.find(writer => sameFile(writer.path, entry.path)) });
        } else if (!isCaller && !entry.path) note(row, "producer input path");
        continue;
      }
      if (/^merge\b/i.test(text)) {
        if (!filePath(argument(using(text) ?? "").token, scope, ".dta")) note(row, "merge input path");
        continue;
      }
      // Only exempt known outputs with a resolved, non-data destination.
      const destination = using(text);
      if (startsProcess(text)) {
        note(row, "untracked file or execution command");
        continue;
      }
      if (destination !== null) {
        const output = filePath(argument(destination).token, scope);
        if (/^(?:cmd)?log\s+using\b/i.test(text) && /\.(?:log|smcl|txt)$/i.test(output)) continue;
        if (/^(?:esttab|estout)\b/i.test(text) && /\.(?:tex|rtf)$/i.test(output)) continue;
      }
      const graph = /^graph\s+export\s+(.+)$/i.exec(text);
      if (graph && /\.(?:pdf|png|svg|eps|jpg|jpeg|tif|tiff|emf)$/i.test(filePath(argument(graph[1]).token, scope))) continue;
      const saved = /^(graph|estimates)\s+save\s+(.+)$/i.exec(text);
      if (saved) {
        const extension = saved[1] === "graph" ? ".gph" : ".ster";
        const { token, tail } = argument(saved[2]);
        if ((!tail || tail.startsWith(",")) && filePath(token, scope, extension)?.toLowerCase().endsWith(extension)) continue;
      }
      if (/^(?:saveold|append|copy|erase|translate|file\s+open|postfile|outfile|infile|insheet|outsheet|export|import|graph\s+(?:export|save|use)|estimates\s+(?:save|use))\b/i.test(text)
          || destination !== null) {
        note(row, "untracked file or execution command");
      }
    }
  }

  scan(caller, state, true);
  return { root, calls, writes, unresolved, reads: reads.map(reader => {
    const matched = writes.filter(writer => sameFile(writer.path, reader.path));
    const status = !reader.path || reader.uncertain ? "unresolved"
      : reader.callerWriter ? "caller writer"
      : matched.length ? "literal writer" : "no supported producer writer";
    return { ...reader, matched, status };
  }) };
}

function formatArtifacts(result, producer) {
  const shown = name => path.relative(process.cwd(), path.resolve(name)) || ".";
  const location = row => `${shown(row.file)}:${row.line}${row.end === row.line ? "" : "-" + row.end}`;
  const label = row => row.path ? path.relative(result.root, row.path).split(path.sep).join("/") : row.token ?? "unknown";
  const lines = ["Static evidence from these two files. Paths start at the caller file's directory. No Stata execution."];
  for (const call of result.calls) lines.push(`Call\t${location(call)}\t${shown(producer.file)}`);
  for (const writer of result.writes) lines.push(`Writes\t${location(writer)}\t${label(writer)}`);
  if (!result.calls.length) lines.push("Unresolved\tNo direct call to the supplied producer was located.");
  for (const reader of result.reads) {
    lines.push(`Reads\t${location(reader)}\t${label(reader)}\t${reader.status}`);
    for (const writer of reader.matched) lines.push(`  Literal writer\t${location(writer)}\t${label(writer)}`);
    if (reader.callerWriter) lines.push(`  Caller write\t${location(reader.callerWriter)}\t${label(reader.callerWriter)}`);
    if (reader.status === "no supported producer writer") {
      lines.push(`  Check whether ${label(reader)} is an external input or comes from another producer. If project evidence identifies ${shown(producer.file)} as its owner, restore writing ${label(reader)} there. Redirecting ${location(reader)} to another output would not restore ${label(reader)}.`);
    }
  }
  for (const row of result.unresolved) lines.push(`Unresolved\t${location(row)}\t${row.reason}`);
  if (result.calls.length && !result.reads.length) lines.push("No supported reads after the producer call were found.");
  return lines.join("\n");
}

function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    console.log("Recognizes save/use and import/export delimited with literal paths and simple path macros.");
    console.log("Static, direct code evidence only. Dynamic commands and other producers are outside the comparison.");
    return 0;
  }
  if (args.length !== 2) {
    console.error(usage);
    return 2;
  }
  try {
    const [producer, caller] = args.map(file => ({ file, text: new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file)) }));
    console.log(formatArtifacts(analyzeArtifacts(producer, caller), producer));
    return 0;
  } catch (error) {
    console.error(`Cannot read supplied do-files: ${error.message}`);
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { analyzeArtifacts, formatArtifacts };
