#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { startsProcess } = require("./stata-source-paths.cjs");
const { logicalLines } = require("../hooks/stata-repeats.cjs");

const { commandName, spellings, subcommandName } = require("../hooks/stata-statements.cjs");
const modifier = new RegExp(String.raw`^(?:(${spellings(["capture", "quietly", "noisily"]).join("|")})(?:\s*:\s*|\s+)|(?:frames?\s+\w+|version\s+\d+(?:\.\d+)?)\s*:\s*)`, "i");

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
  for (const found of text.matchAll(/"[^"]*"|(?:^|\s)using(?=\s|")/gi)) {
    if (!found[0].startsWith('"')) return text.slice(found.index + found[0].length);
  }
  return null;
}

function unwrap(token) {
  return token?.startsWith('"') && token.endsWith('"') ? token.slice(1, -1) : token;
}

function expand(value, state) {
  if (value == null) return null;
  let expanded = "", offset = 0;
  for (const match of value.matchAll(/\x60c\(pwd\)'|\x60([a-z_]\w*)'|\$\{([a-z_]\w*)\}|\$([a-z_]\w*)/gi)) {
    const [token, local, wrapped, bare] = match;
    const stored = local ? state.locals.get(local) : wrapped || bare ? state.globals.get(wrapped ?? bare) : state.cwd;
    expanded += value.slice(offset, match.index);
    // One backslash quotes the macro, even if a previous macro supplied it.
    if (stored == null || /(?<!\\)\\$/.test(expanded)) return null;
    expanded += stored;
    offset = match.index + token.length;
  }
  expanded += value.slice(offset);
  return /["$\x60]/.test(expanded) ? null : expanded;
}

function sameFile(a, b) {
  if (!a || !b) return false;
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function filePath(token, state, extension = "") {
  let value = expand(unwrap(token), state)?.replaceAll("\\", "/");
  if (!value || /^(?:https?:|\/\/|~(?:[\\/]|$)|[a-z]:(?![/\\]))/i.test(value) || /[?*]/.test(value)) return null;
  if (!token.startsWith('"') && /[\s,]/.test(value)) return null;
  if (value.endsWith("/") && extension !== "") return null;
  if (process.platform !== "win32" && /^[a-z]:/i.test(value)) return null;
  if (!path.isAbsolute(value) && !state.cwd) return null;
  if (!path.basename(value).includes(".")) value += extension;
  // Stata chooses the suffix before Windows removes trailing dots and spaces.
  if (extension && process.platform === "win32") value = value.replace(/([^/. ])[. ]+$/, "$1");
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
    const { token, tail } = argument(location ?? delimited[3]);
    if (location === null && tail && !/^(?:,|(?:if|in)\b)/.test(tail)) return { write, token: null };
    return { write, token, extension: ".csv" };
  }
  const dataset = /^(saveold|save|use)\b(.*)$/i.exec(text);
  if (!dataset) return null;
  const write = dataset[1].toLowerCase() !== "use";
  return { write, token: argument(write ? dataset[2] : using(dataset[2]) ?? dataset[2]).token, extension: ".dta" };
}

function analyzeArtifacts(producer, caller) {
  const target = path.resolve(producer.file);
  const root = path.dirname(path.resolve(caller.file));
  const state = { root, cwd: root, globals: new Map(), locals: new Map() };
  const writes = [];
  const allWrites = [];
  const reads = [];
  const calls = [];
  const unresolved = [];

  function note(row, reason) {
    unresolved.push({ ...row, reason });
  }

  // Resolve at the read, before a later save can change the owner.
  function read(entry) {
    const last = allWrites.findLast(writer => sameFile(writer.path, entry.path));
    const matched = last?.file === producer.file ? [last] : [];
    const callerWriter = last?.file === caller.file ? last : undefined;
    const uncertain = unresolved.length > 0;
    const status = !entry.path || uncertain ? "unresolved" : last && last.format !== entry.format ? "format mismatch"
      : callerWriter ? "caller writer" : matched.length ? "literal writer" : "no supported producer writer";
    reads.push({ ...entry, uncertain, callerWriter, matched, status });
  }

  function scan(unit, scope, isCaller) {
    let inputRows = false;
    let uncertainScope = false;
    for (const { text: raw, line, end } of commands(unit.text)) {
      if (inputRows) {
        if (/^end$/i.test(raw)) inputRows = false;
        continue;
      }
      let unprefixed = raw, captured = false, prefix;
      while ((prefix = modifier.exec(unprefixed))) {
        if (commandName(prefix[1]?.toLowerCase()) === "capture") captured = true;
        unprefixed = unprefixed.slice(prefix[0].length);
      }
      const text = unprefixed.replace(/^\w+/, word => commandName(word.toLowerCase()));
      const row = { file: unit.file, line, end };
      if (/^[`$]|^(?:frames?|version)\s+[^:]+:/i.test(text)) {
        note(row, "dynamic command or unresolved prefix");
        continue;
      }
      if (!uncertainScope && /^exit\b/i.test(text)) {
        if (/^exit(?:\s+0+)?$/i.test(text)) break;
        if (captured && /^exit\s+\d+$/i.test(text)) continue;
        note(row, "exit status may prevent a later read");
        if (!captured) break;
      }
      if (captured && /^(?:saveold|save|export|cd|chdir)\b/i.test(text)) {
        note(row, "a captured write or directory change may have failed");
      }
      if (/\bfilewrite\s*\(/i.test(text.replace(/"[^"]*"/g, ""))) note(row, "untracked filewrite expression");
      if (/^input(?:\s|$)/i.test(text)) {
        inputRows = true;
        continue;
      }
      if (/^#delimit\b/i.test(text)) {
        note(row, "alternate command delimiter");
        break;
      }
      if (/^(?:if|else|forvalues|foreach|while|program)\b/i.test(text)) {
        uncertainScope = true;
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
      const changeDirectory = /^(?:cd|chdir)(?:\s+|(?="))(.+)$/i.exec(text);
      if (changeDirectory) {
        scope.cwd = filePath(argument(changeDirectory[1]).token, scope);
        if (!scope.cwd) note(row, "working directory");
        continue;
      }
      const nested = /^(do|run|include)(?:\s+|(?="))(.+)$/i.exec(text);
      if (nested) {
        const { token, tail } = argument(nested[2]);
        const destination = filePath(token, scope, ".do");
        if (isCaller && !/^include$/i.test(nested[1]) && sameFile(destination, target)) {
          calls.push(row);
          if (tail || captured) note(row, "arguments or capture on producer call");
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
        const format = access.extension === ".csv" ? "delimited text" : "Stata dataset";
        const entry = { ...row, format, token: access.token, path: filePath(access.token, scope, access.extension) };
        if (access.write) {
          if (!isCaller) writes.push(entry);
          allWrites.push(entry);
          if (!entry.path) note(row, "output path");
        } else if (isCaller && calls.length) {
          read(entry);
        } else if (!isCaller && !entry.path) note(row, "producer input path");
        continue;
      }
      const consumer = isCaller && calls.length;
      if (/^merge\b/i.test(text) || (consumer && /^(?:append|joinby)\b/i.test(text))) {
        let rest = using(text) ?? "";
        do {
          const { token, tail } = argument(rest);
          const entry = { ...row, token, format: "Stata dataset", path: filePath(token, scope, ".dta") };
          if (!entry.path) note(row, "unresolved using input");
          if (consumer) read(entry);
          rest = tail;
        } while (/^append\b/i.test(text) && rest && !rest.startsWith(","));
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
  return { root, calls, writes, unresolved, reads };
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
    if (reader.status === "format mismatch") {
      const writer = reader.callerWriter ?? reader.matched[0];
      lines.push(`  ${location(writer)} writes ${writer.format}. ${location(reader)} expects ${reader.format}.`);
      continue;
    }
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
    console.log("Recognizes save, saveold, use, merge, append, joinby and import/export delimited with literal paths and simple path macros.");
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
