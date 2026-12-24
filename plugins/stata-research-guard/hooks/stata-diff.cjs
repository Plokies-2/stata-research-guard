"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { alignContinuations, sourceEncoding } = require("./stata-align.cjs");
const { findResultChanges, formatResultSummary } = require("./stata-result-changes.cjs");
const alignScript = path.join(__dirname, "stata-align.cjs");

// Without a plugin data folder (for example a manual install), keep turn state in the system temp folder.
function hookDataDir(...names) {
  for (const name of names) if (process.env[name]) return process.env[name];
  return path.join(os.tmpdir(), "stata-research-guard");
}

// Each changed .do file is remembered as one JSON line: its path, changed line count (null when unknown) and whether it was created.
function rememberChanges(turnFile, changes) {
  fs.mkdirSync(path.dirname(turnFile), { recursive: true });
  fs.appendFileSync(turnFile, changes.map((change) => JSON.stringify(change)).join("\n") + "\n", "utf8");
}

function rememberedChanges(turnFile) {
  return readOptionalFile(turnFile).split("\n").filter(Boolean).map((line) => {
    try {
      const change = JSON.parse(line);
      if (change && typeof change.file === "string") return change;
    } catch {}
    return { file: line, lines: null, created: false };
  });
}

// Compare each patch hunk with its context. Native apply_patch has no numeric hunk positions.
function patchEvidence(patch, file, cwd, unified = false, current = readOptionalFile(file)) {
  const currentLines = current.split(/\r?\n/);
  const hunks = [];
  let active = unified;
  let before = [];
  let after = [];
  let oldLine;
  let newLine;
  let searchFrom = 0;
  let delta = 0;
  const collect = () => {
    if (!active || (!before.length && !after.length)) return;
    const matchesAt = (index) => after.every((line, offset) => currentLines[index + offset] === line);
    let index;
    if (newLine !== undefined) {
      const position = newLine - (after.length ? 1 : 0);
      if (position >= 0 && matchesAt(position)) index = position;
    } else if (after.length) {
      const matches = currentLines.flatMap((line, i) =>
        i >= searchFrom && line === after[0] && matchesAt(i) ? [i] : []);
      if (matches.length === 1) {
        [index] = matches;
        newLine = index + 1;
        oldLine = newLine - delta;
      }
    }
    if (index !== undefined) searchFrom = index + after.length;
    delta += after.length - before.length;
    hunks.push({ before, after, oldLine, newLine, index });
  };
  for (const line of patch.split(/\r?\n/)) {
    const header = line.match(/^\*\*\* (?:Add|Update|Delete) File: (.+?)\s*$/);
    if (header || line.startsWith("@@") || line.startsWith("*** End Patch")) {
      collect();
      before = [];
      after = [];
      if (header) active = fileKey(path.resolve(cwd, header[1])) === fileKey(file);
      const positions = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      oldLine = positions ? Number(positions[1]) : undefined;
      newLine = positions ? Number(positions[2]) : undefined;
    } else if (active && !/^(?:---|\+\+\+)( |$)/.test(line)) {
      if (line[0] === " " || line[0] === "-") before.push(line.slice(1));
      if (line[0] === " " || line[0] === "+") after.push(line.slice(1));
    }
  }
  collect();
  if (!hunks.length) return { result: [] };
  if (hunks.every(({ index }) => index !== undefined)) {
    const original = currentLines.slice();
    for (const hunk of hunks.reverse()) original.splice(hunk.index, hunk.after.length, ...hunk.before);
    const beforeText = original.join("\n");
    return { beforeText, result: findResultChanges(beforeText, current) };
  }
  const result = hunks.flatMap(({ before, after, oldLine, newLine }) => findResultChanges(before.join("\n"), after.join("\n"), {
    oldLine,
    newLine,
  }).map((finding) => ({ ...finding,
    oldLine: oldLine === undefined ? undefined : finding.oldLine,
    newLine: newLine === undefined ? undefined : finding.newLine,
  })));
  return { result };
}

function resultMessage(changes, cwd) {
  const seen = new Set();
  return formatResultSummary(changes.map(({ file, result = [] }) => ({ file: path.relative(cwd, file),
    findings: result.filter((finding) => {
      const key = JSON.stringify([fileKey(file), finding]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  })));
}

function lineRanges(lines) {
  const ranges = [];
  for (const line of lines) {
    const last = ranges.at(-1);
    if (last && last[1] + 1 === line) last[1] = line;
    else ranges.push([line, line]);
  }
  return ranges;
}

function showRanges(ranges) {
  return ranges.map(([a, b]) => a === b ? a : a + "-" + b).join(",");
}

// Inspect the successful edit, not the eventual reply. Only the author runs the aligner.
function postReview(changes, cwd, hookEventName = "PostToolUse") {
  const notes = [];
  for (const { file, beforeText, created } of changes) {
    if (!created && beforeText == null) continue;
    const before = beforeText ?? "";
    const source = readOptionalFile(file);
    if (!source || source === before) continue;
    const name = path.relative(cwd, file);
    const hunks = changedHunks(before, source);
    const changed = new Set(hunks.flatMap(h => h.added.map(i => i + 1)));
    if (!changed.size) continue;
    const ranges = lineRanges(changed);
    const alignment = alignContinuations(source, ranges);
    const messages = [];
    if (alignment.changed.length) {
      messages.push(`Align /// at lines ${showRanges(alignment.changed)}. Run node "${alignScript}" "${file}" --lines ${showRanges(ranges)}`);
    }
    for (const { from, to, reason } of alignment.review.slice(0, 2)) {
      messages.push(`Check /// at lines ${from}-${to}: ${reason}. Keep unedited lines intact.`);
    }

    if (messages.length) notes.push(name + "\n" + messages.join("\n"));
  }
  notes.push(resultMessage(changes, cwd));
  const additionalContext = notes.filter(Boolean).join("\n\n");
  return additionalContext ? { hookSpecificOutput: { hookEventName, additionalContext } } : {};
}

// Use unchanged lines to bound the edited hunks.
// Split widely separated edits at unchanged, unambiguous lines. This keeps
// the exact diff local to an edit even when the whole file has thousands of rows.
function uniqueLines(lines) {
  const index = new Map();
  lines.forEach((line, i) => index.set(line, index.has(line) ? -1 : i));
  return index;
}

// A line moved to the end must not split every intervening line from itself.
// Keep the longest ordered sequence of lines unique on both sides (patience diff).
function orderedAnchors(a, b) {
  const right = uniqueLines(b);
  const tails = [];
  for (const [line, i] of uniqueLines(a)) {
    const j = right.get(line);
    if (i < 0 || j === undefined || j < 0) continue;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (tails[mid].j < j) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = { i, j, previous: tails[lo - 1] };
  }
  const anchors = [];
  for (let node = tails.at(-1); node; node = node.previous) anchors.push(node);
  return anchors.reverse();
}

const diffCells = 4e6;
function changedHunks(before, after) {
  const lines = text => text ? text.replace(/\r?\n$/, "").split(/\r?\n/) : [];
  const a = lines(before);
  const b = lines(after);
  const hunks = [];
  let startA = 0;
  let startB = 0;
  if (a.length * b.length > diffCells) {
    for (const { i, j } of orderedAnchors(a, b)) {
      if (i > startA || j > startB) compareLines(a, b, startA, i, startB, j, hunks);
      startA = i + 1;
      startB = j + 1;
    }
  }
  compareLines(a, b, startA, a.length, startB, b.length, hunks);
  return hunks;
}

function compareLines(a, b, fromA, endA, fromB, endB, hunks) {
  while (fromA < endA && fromB < endB && a[fromA] === b[fromB]) {
    fromA++;
    fromB++;
  }
  while (endA > fromA && endB > fromB && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  if (fromA === endA && fromB === endB) return;
  const oldPart = a.slice(fromA, endA);
  const newPart = b.slice(fromB, endB);
  if (oldPart.length * newPart.length > diffCells) {
    // No reliable anchors in this region. Never mark every shifted line as new.
    const prior = new Set(oldPart);
    const added = newPart.flatMap((line, i) => prior.has(line) ? [] : [fromB + i]);
    hunks.push({ removed: [], added, delta: newPart.length - oldPart.length });
    return;
  }
  const width = newPart.length + 1;
  const common = new Uint16Array((oldPart.length + 1) * width);
  for (let i = oldPart.length - 1; i >= 0; i -= 1) {
    for (let j = newPart.length - 1; j >= 0; j -= 1) {
      common[i * width + j] = oldPart[i] === newPart[j] ? common[(i + 1) * width + j + 1] + 1
        : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    }
  }
  let hunk = null;
  let i = 0;
  let j = 0;
  while (i < oldPart.length || j < newPart.length) {
    if (i < oldPart.length && j < newPart.length && oldPart[i] === newPart[j]) {
      hunk = null;
      i += 1;
      j += 1;
      continue;
    }
    if (!hunk) {
      hunk = { removed: [], added: [] };
      hunks.push(hunk);
    }
    if (j === newPart.length || i < oldPart.length && common[(i + 1) * width + j] >= common[i * width + j + 1]) {
      hunk.removed.push(fromA + i++);
    } else {
      hunk.added.push(fromB + j++);
    }
  }
}

// Only snapshot targets named in this call. A neighboring file can belong to another session.
const snapshotFiles = 200;
const snapshotBytes = 2000000;
function snapshotDoFiles(cwd, command) {
  const snapshot = {};
  for (const file of namedDoFiles(cwd, command).filter(file => isMaintainedDo(file, cwd)).slice(0, snapshotFiles)) {
    try {
      if (fs.statSync(file).size <= snapshotBytes) snapshot[fileKey(file)] = readOptionalFile(file);
    } catch (error) {
      if (error.code === "ENOENT") snapshot[fileKey(file)] = null;
    }
  }
  return snapshot;
}

// Windows paths differ in case and slashes between tools; one key per file.
function fileKey(file) {
  const resolved = path.resolve(file);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

// The change a shell command made to one file, measured against the text saved before it ran.
// Without a saved text only patch or transcript evidence can establish a change.
function shellChange(file, snapshot) {
  const before = snapshot?.[fileKey(file)];
  if (before === undefined) return { file, lines: null, created: false };
  const after = readOptionalFile(file);
  if (before === after || before === null && !after && !fs.existsSync(file)) return null;
  const result = before === null ? [] : findResultChanges(before, after);
  return { file, created: before === null, beforeText: before, result };
}

// A tool input as text, with escaped newlines restored so patch lines can be read.
// Code Mode often passes the patch as a JavaScript string with \n escapes.
function inputText(input) {
  return (typeof input === "string" ? input : JSON.stringify(input ?? "")).replace(/\\n/g, "\n");
}

function shellCommand(input) {
  if (typeof input?.code === "string" || typeof input?.input === "string") input = input.code ?? input.input;
  const command = input?.command ?? input?.cmd;
  if (typeof command === "string") return command;
  const text = typeof input === "string" ? input : JSON.stringify(input ?? "");
  // A Code Mode callback can carry a shell command as a quoted JavaScript argument.
  const literals = [...text.matchAll(/\b(?:cmd|command)"?\s*:\s*("(?:\\.|[^"\\])*")/g)];
  const commands = literals.flatMap(([, literal]) => {
    try { return [JSON.parse(literal)]; } catch { return []; }
  });
  return commands.length ? commands.join("\n") : inputText(input);
}

function readOptionalFile(file) {
  if (!file) return "";
  try {
    const bytes = fs.readFileSync(file);
    return bytes.toString(sourceEncoding(bytes));
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) return "";
    throw error;
  }
}

// Read from the tail so an ordinary Stop never loads earlier turns in full.
function* recentLines(file) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    let end = fs.fstatSync(fd).size;
    const fragments = [];
    while (end > 0) {
      const size = Math.min(end, 32768);
      end -= size;
      const chunk = Buffer.alloc(size);
      if (fs.readSync(fd, chunk, 0, size, end) !== size) return;
      let right = size;
      for (let i = chunk.lastIndexOf(10); i >= 0; i = i ? chunk.lastIndexOf(10, i - 1) : -1) {
        fragments.push(chunk.subarray(i + 1, right));
        yield Buffer.concat(fragments.reverse()).toString("utf8");
        fragments.length = 0;
        right = i;
      }
      fragments.push(chunk.subarray(0, right));
    }
    yield Buffer.concat(fragments.reverse()).toString("utf8");
  } catch (error) {
    if (!["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function transcriptChanges(event) {
  if (typeof event.transcript_path !== "string") return [];
  const changes = [];
  // Code mode can record a completed FileChange even when no patch hook was emitted.
  for (const line of recentLines(event.transcript_path)) {
    if (!line.includes('"task_started"') && !line.includes('"FileChange"')) continue;

    let entry;
    try {
      entry = JSON.parse(line);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      continue; // The transcript may still be receiving its final line.
    }
    if (entry?.type !== "event_msg" || !entry.payload) continue;
    const { type, turn_id, item } = entry.payload;
    if (type === "task_started") return turn_id === event.turn_id ? changes.reverse() : [];
    if (type === "item_completed" && item?.type === "FileChange" && item.status === "completed") {
      for (const [file, change] of Object.entries(item.changes ?? {})) {
        if (/\.do$/i.test(file)) changes.push({ file, created: change?.type === "add",
          patch: change?.unified_diff ?? change?.unifiedDiff ?? change?.diff });
      }
    }
  }
  return [];
}

function transcriptEvidence(event, cwd) {
  const current = new Map();
  return transcriptChanges(event).reverse().map(change => {
    const file = path.resolve(cwd, change.file);
    if (!isMaintainedDo(file, cwd)) return null;
    const key = fileKey(file);
    const text = current.get(key);
    const evidence = typeof change.patch === "string" && !change.created && text !== null
      ? patchEvidence(change.patch, file, cwd, true, text) : { result: [] };
    current.set(key, evidence.beforeText ?? null);
    return { file, lines: null, created: change.created, ...evidence };
  }).filter(Boolean).reverse();
}

function shellSnapshots(file) {
  try {
    return JSON.parse(readOptionalFile(file) || "{}");
  } catch {
    return {};
  }
}

function successfulPatchFiles(response) {
  const content = Array.isArray(response) ? response : response?.content;
  const text = typeof response === "string" ? response
    : Array.isArray(content) ? content.map((part) => part?.text ?? "").join("\n")
    : "";
  const output = text.match(/^Success\. Updated the following files:\r?\n((?:[AMD] [^\r\n]+(?:\r?\n|$))+)/m);
  if (!output) return [];
  return [...output[1].matchAll(/^([AMD]) (.+\.do)[ \t]*\r?$/gim)].map((match) => ({ file: match[2], created: match[1].toUpperCase() === "A" }));
}

function isMaintainedDo(file, cwd) {
  const relative = path.relative(cwd, file);
  const outsideProject = relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
  const dirs = path.dirname(outsideProject ? file : relative).toLowerCase().split(/[\\/]/);
  if (dirs.some(dir => /^\..*-(?:check|verify)(?:-|$)/.test(dir))) return false;
  // Research code often lives under work/ or input/. A test's input beside
  // its task specification is a specimen and may deliberately contain errors.
  if (!/\.do$/i.test(file) || dirs.some(dir => ["tmp", "temp", "cache", ".cache", "build", "scratch", "fixtures", "__fixtures__"].includes(dir))) return false;
  return dirs.at(-1) !== "input" || !fs.existsSync(path.resolve(path.dirname(file), "..", "task.json"));
}

function handleCodex(event) {
  const dataDir = hookDataDir("PLUGIN_DATA", "CLAUDE_PLUGIN_DATA");
  const turnKey = createHash("sha256")
    .update(JSON.stringify([event.session_id, event.turn_id]))
    .digest("hex");
  const stateDir = path.join(dataDir, "stata-diff-turns");
  const turnFile = path.join(stateDir, turnKey);
  const cwd = event.cwd || process.cwd();
  const snapshotFile = `${turnFile}.snapshot`;

  // Keep each .do file's text from before the first shell command of the turn that could change it.
  if (event.hook_event_name === "PreToolUse") {
    let command = shellCommand(event.tool_input);
    // A patch body can mention other scripts, including in documentation.
    if (event.tool_name === "apply_patch" || command.includes("*** Begin Patch")) {
      const patch = event.tool_input?.patch ?? command;
      command = patch.replace(/\*\*\* Begin Patch[\s\S]*?\*\*\* End Patch/g, block =>
        [...block.matchAll(/^\*\*\* (?:Update File|Add File|Delete File|Move to): (.+\.do)[ \t]*$/gim)]
          .map(match => '"' + match[1] + '"').join("\n"));
    }
    if (!/\.do\b/i.test(command)) return {};
    const beforeCall = snapshotDoFiles(event.tool_cwd || cwd, command);
    if (!Object.keys(beforeCall).length && !fs.existsSync(snapshotFile)) return {};
    const saved = shellSnapshots(snapshotFile);
    const beforeTurn = { ...beforeCall, ...(saved.beforeTurn ?? saved) };
    // A read after a patch can be the first shell call mentioning the file.
    // Its text is already the proposal. Keep the earlier edit evidence.
    for (const change of rememberedChanges(turnFile).reverse()) {
      const key = fileKey(change.file);
      if (!Object.hasOwn(beforeCall, key) || Object.hasOwn(saved.beforeTurn ?? saved, key)) continue;
      if (change.created) beforeTurn[key] = null;
      else if (change.beforeText !== undefined) beforeTurn[key] = change.beforeText;
      else delete beforeTurn[key];
    }
    const callFiles = Object.keys(beforeCall);
    const callOverrides = Object.fromEntries(callFiles.filter((file) => beforeCall[file] !== beforeTurn[file]).map((file) => [file, beforeCall[file]]));
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(snapshotFile, JSON.stringify({ callFiles, callOverrides, beforeTurn }), "utf8");
    return {};
  }

  if (event.hook_event_name === "PostToolUse") {
    const hasPatch = /\bapply_patch\b/.test(JSON.stringify(event.tool_input ?? ""));
    const toolCwd = event.tool_cwd || cwd;
    let changes = [];
    if (event.tool_name === "apply_patch" || (hasPatch && ["Bash", "exec_command"].includes(event.tool_name))) {
      const files = successfulPatchFiles(event.tool_response);
      const input = event.tool_input?.command ?? event.tool_input?.patch ?? event.tool_input;
      const patch = typeof input === "string" && input.includes("\n") ? input : inputText(input);
      changes = files.map(change => {
        const file = path.resolve(toolCwd, change.file);
        const evidence = change.created || !isMaintainedDo(file, cwd) ? {} : patchEvidence(patch, file, toolCwd);
        return { file, created: change.created, ...evidence };
      });
    } else if (event.tool_name === "exec" && hasPatch) {
      // Stop recovers Code Mode edits even when this callback cannot see their transcript yet.
      const previous = rememberedChanges(turnFile);
      changes = transcriptEvidence(event, cwd).filter(change => !previous.some(old =>
        fileKey(old.file) === fileKey(change.file) && old.created === change.created &&
        old.beforeText === change.beforeText && JSON.stringify(old.result ?? []) === JSON.stringify(change.result)));
    } else if (["Bash", "PowerShell", "exec_command", "exec"].includes(event.tool_name)
        && /\.do\b/i.test(inputText(event.tool_input))) {
      const snapshots = shellSnapshots(snapshotFile);
      const callFiles = snapshots.callFiles ?? [];
      const beforeCall = { ...snapshots.beforeTurn, ...snapshots.callOverrides };
      const shell = callFiles.filter((file) => isMaintainedDo(file, cwd))
        .map((file) => shellChange(file, beforeCall)).filter(Boolean);
      return postReview(shell, cwd);
    }
    changes = changes.filter((change) => isMaintainedDo(change.file, cwd));
    if (changes.length === 0) return {};

    rememberChanges(turnFile, changes);
    return postReview(changes, cwd);
  }

  if (event.hook_event_name !== "Stop") return {};
  const remembered = rememberedChanges(turnFile);
  if (remembered.length) fs.rmSync(turnFile, { force: true });
  const snapshots = shellSnapshots(snapshotFile);
  const snapshot = snapshots.beforeTurn ?? snapshots;
  fs.rmSync(snapshotFile, { force: true });
  if (event.stop_hook_active) return {};
  const changes = [...remembered, ...transcriptEvidence(event, cwd)];
  // Include shell-only files. stopReview compares each final file with its turn baseline.
  for (const file of Object.keys(snapshot)) changes.push({ file });
  return stopReview(changes, cwd, snapshot);
}

// Only report remaining result risks. Use the full turn when possible, so a
// draft that was reverted or reported by two tools cannot raise a stale alarm.
function stopReview(changes, cwd, snapshot = {}) {
  const files = new Map();
  for (const change of changes) {
    const file = path.resolve(cwd, change.file);
    if (!isMaintainedDo(file, cwd)) continue;
    const key = fileKey(file);
    // An overwrite without a source cannot supply the baseline for a later edit.
    if (!Object.hasOwn(snapshot, key) && !change.created && change.beforeText === undefined && !change.result?.length) continue;
    if (!files.has(key)) files.set(key, { ...change, file, result: [] });
    files.get(key).result.push(...(change.result ?? []));
  }
  const final = [];
  for (const [key, change] of files) {
    const { file, created, beforeText } = change;
    const before = Object.hasOwn(snapshot, key) ? snapshot[key] : created ? null : beforeText;
    if (before === null) continue;
    else if (before === undefined) final.push(change);
    else {
      const after = readOptionalFile(file);
      if (after !== before) final.push({ file, result: findResultChanges(before, after) });
    }
  }
  const systemMessage = resultMessage(final, cwd);
  return systemMessage ? { systemMessage } : {};
}

// Some writers provide a selected fragment rather than the full original .do file.
function editEvidence(file, edits, original) {
  const after = readOptionalFile(file);
  if (typeof original === "string") return { beforeText: original, result: findResultChanges(original, after) };
  let before = after;
  for (const { oldText, newText } of [...edits].reverse()) {
    const i = newText ? before.indexOf(newText) : -1;
    if (i < 0 || before.lastIndexOf(newText) !== i) {
      return { result: edits.flatMap(({ oldText, newText }) => findResultChanges(oldText, newText)) };
    }
    before = before.slice(0, i) + oldText + before.slice(i + newText.length);
  }
  return { beforeText: before, result: findResultChanges(before, after) };
}

const claudeEditTools = ["Edit", "Write", "MultiEdit"];
const claudeShellTools = ["Bash", "PowerShell"];

// Shell commands report no changed paths, so compare .do modification times with the time the call started.
function doFilesModifiedSince(since, cwd, command) {
  return namedDoFiles(cwd, command).filter((file) => {
    try {
      return fs.statSync(file).mtimeMs >= since;
    } catch {
      return false;
    }
  });
}

// Resolve literals and one-directory wildcard targets, including those in an explicit shell directory.
function namedDoFiles(cwd, command) {
  const files = new Set();
  const read = /^(?:Get-Content|Get-Item|Get-ChildItem|Select-String|Select-Object|Measure-Object|Format-Table|Out-String|cat|head|tail|rg|grep|ls|wc)(?:\s|$)/i;
  // Keep quoted paths together. A directory switch affects only subsequent commands.
  const parts = String(command ?? "").match(/(?:"[^"\r\n]*"|'[^'\r\n]*'|[^"';&\r\n])+/g) ?? [];
  for (const part of parts) {
    let text = part.trim();
    const cd = text.match(/^(?:cd|Set-Location)\s+(?:(?:-LiteralPath|-Path|\/d)\s+)?("[^"]+"|'[^']+'|\S+)$/i);
    if (cd) {
      cwd = path.resolve(cwd, nativePath(unquote(cd[1])));
      continue;
    }
    if (!/\.do\b/i.test(text)) continue;
    const syntax = text.replace(/"[^"]*"|'[^']*'/g, m => " ".repeat(m.length));
    // A content reader sends text downstream, not a file to edit.
    if (/^(?:Get-Content|cat|head|tail|grep|wc)\s/i.test(syntax)) {
      const output = syntax.search(/[|>]/);
      if (output < 0 && !/[({]/.test(syntax)) continue;
      if (output >= 0) text = text.slice(output + 1).trim();
    }
    if (!/[<>{}()]/.test(syntax) && syntax.split("|").every(stage => read.test(stage.trim()))) continue;
    const listing = text.match(/^Get-ChildItem\s+(?:(?:-LiteralPath|-Path)\s+)?("[^"]+"|'[^']+'|[^\s|]+)\s+-Filter\s+/i);
    for (const match of text.matchAll(/"([^"\r\n]+\.do)"|'([^'\r\n]+\.do)'|([^\s"'<>|;&=(){},]+\.do)(?![\w.])/gi)) {
      const token = nativePath(match[1] ?? match[2] ?? match[3]);
      const base = listing && match.index === listing[0].length ? nativePath(unquote(listing[1])) : ".";
      const file = path.resolve(cwd, base, token);
      if (!/[*?]/.test(file)) {
        files.add(file);
        continue;
      }
      const directory = path.dirname(file);
      if (/[*?]/.test(directory)) continue;
      const pattern = path.basename(file).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
      const filter = new RegExp(`^${pattern}$`, "i");
      try {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
          if (entry.isFile() && filter.test(entry.name)) files.add(path.join(directory, entry.name));
        }
      } catch {}
    }
  }
  return [...files];
}

// Git Bash writes C:\Users as /c/Users; Node on Windows needs the drive letter.
function nativePath(token) {
  const drive = process.platform === "win32" && String(token).match(/^\/([A-Za-z])(?:\/(.*))?$/);
  return drive ? `${drive[1].toUpperCase()}:/${drive[2] ?? ""}` : token;
}

function unquote(token) {
  return token.replace(/^(["'])(.*)\1$/, "$2");
}

// Claude Code has no turn id: changes are remembered per session until the next Stop.
function handleClaude(event) {
  const dataDir = hookDataDir("CLAUDE_PLUGIN_DATA", "PLUGIN_DATA");
  const stateDir = path.join(dataDir, "stata-diff-turns");
  const turnFile = path.join(stateDir, createHash("sha256").update(event.session_id).digest("hex"));
  const cwd = event.cwd || process.cwd();
  const shellPrefix = path.basename(turnFile) + ".shell-";
  function shellStartFile() {
    const id = event.tool_use_id ?? event.tool_call_id ?? event.call_id;
    const key = JSON.stringify([event.tool_name, cwd, event.tool_input?.command, id ?? null]);
    return path.join(stateDir, shellPrefix + createHash("sha256").update(key).digest("hex"));
  }

  if (event.hook_event_name === "PreToolUse") {
    // Scanning the folder costs time on every shell call, so only commands that name a .do file are timed.
    if (!claudeShellTools.includes(event.tool_name) || !/\.do\b/i.test(String(event.tool_input?.command ?? ""))) return {};
    fs.mkdirSync(stateDir, { recursive: true });
    const command = event.tool_input.command;
    const startFile = shellStartFile();
    const snapshot = { since: Date.now(), files: snapshotDoFiles(cwd, command) };
    try {
      fs.writeFileSync(startFile, JSON.stringify(snapshot), { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      // Identical calls without distinct IDs cannot safely be paired until Stop.
      fs.writeFileSync(startFile + ".ambiguous", "");
    }
    return {};
  }

  // A failed shell command may already have written a do-file.
  if (["PostToolUse", "PostToolUseFailure"].includes(event.hook_event_name)) {
    let changes = [];
    if (claudeEditTools.includes(event.tool_name) && typeof event.tool_input?.file_path === "string") {
      const file = path.resolve(cwd, event.tool_input.file_path);
      const edits = event.tool_name === "MultiEdit" ? event.tool_input.edits : [event.tool_input];
      const pairs = (Array.isArray(edits) ? edits : [])
        .filter((edit) => typeof edit?.old_string === "string" && typeof edit?.new_string === "string")
        .map((edit) => ({ oldText: edit.old_string, newText: edit.new_string }));
      changes = [{ file, created: event.tool_name === "Write" && event.tool_response?.type === "create" }];
      if (!changes[0].created && isMaintainedDo(file, cwd)) {
        Object.assign(changes[0], editEvidence(file, pairs, event.tool_response?.originalFile));
      }
    } else if (claudeShellTools.includes(event.tool_name)) {
      const startFile = shellStartFile();
      if (fs.existsSync(startFile + ".ambiguous")) return {};
      let start = {};
      try {
        start = JSON.parse(readOptionalFile(startFile) || "{}");
      } catch {}
      if (!start.since) return {};
      fs.rmSync(startFile, { force: true });
      // Allow for coarse file-system timestamps.
      changes = doFilesModifiedSince(start.since - 2000, cwd, event.tool_input?.command)
        .map((file) => shellChange(file, start.files)).filter(Boolean);
    }
    changes = changes.filter((change) => isMaintainedDo(change.file, cwd));
    if (changes.length === 0) return {};

    rememberChanges(turnFile, changes);
    return postReview(changes, cwd, event.hook_event_name);
  }

  if (event.hook_event_name !== "Stop") return {};
  // Discard unmatched calls and ambiguity markers for this session only.
  if (fs.existsSync(stateDir)) {
    for (const name of fs.readdirSync(stateDir)) {
      if (name.startsWith(shellPrefix) && /^[a-f0-9]{64}(?:\.ambiguous)?$/.test(name.slice(shellPrefix.length))) {
        fs.rmSync(path.join(stateDir, name), { force: true });
      }
    }
  }
  const remembered = rememberedChanges(turnFile);
  if (remembered.length) fs.rmSync(turnFile, { force: true });
  if (event.stop_hook_active || remembered.length === 0) return {};
  return stopReview(remembered, cwd);
}

const antigravityEditTools = ["edit_file", "write_file", "mcp_agy-fast_fast_apply_edits"];

function antigravityEditChanges(name, args, cwd) {
  if (name === "edit_file") {
    if (typeof args?.Path !== "string") return [];
    const file = path.resolve(cwd, args.Path);
    if (typeof args.Target === "string" && typeof args.Replacement === "string") {
      return [{ file, created: false,
        ...(isMaintainedDo(file, cwd) ? editEvidence(file, [{ oldText: args.Target, newText: args.Replacement }]) : {}) }];
    }
    return [{ file, created: false }];
  }
  if (name === "write_file") {
    if (typeof args?.Path !== "string") return [];
    const file = path.resolve(cwd, args.Path);
    const created = !args.Overwrite && !args.Append;
    return [{ file, created }];
  }
  if (name === "mcp_agy-fast_fast_apply_edits") {
    if (args?.dryRun === true) return [];
    const baseCwd = typeof args?.cwd === "string" && args.cwd ? args.cwd : cwd;
    const changes = [];
    for (const edit of Array.isArray(args?.edits) ? args.edits : []) {
      if (typeof edit?.path !== "string") continue;
      const file = path.resolve(baseCwd, edit.path);
      if (Array.isArray(edit.hunks)) {
        const valid = edit.hunks.length > 0 && edit.hunks.every((h) => typeof h?.target === "string" && typeof h?.replacement === "string");
        if (!valid) {
          changes.push({ file, created: false });
          continue;
        }
        changes.push({
          file,
          created: false,
          ...(isMaintainedDo(file, cwd) ? editEvidence(file, edit.hunks.map((h) => ({
            oldText: h.target, newText: h.replacement,
          }))) : { result: [] }),
        });
      } else if (typeof edit.create === "string") {
        const created = !edit.overwrite;
        changes.push({ file, created });
      }
    }
    return changes;
  }
  return [];
}

function handleAntigravity(event) {
  const dataDir = hookDataDir("PLUGIN_DATA", "CLAUDE_PLUGIN_DATA");
  const stateDir = path.join(dataDir, "stata-diff-turns");
  const turnFile = path.join(stateDir, createHash("sha256").update(event.conversationId).digest("hex"));
  const cwd = event.cwd || (Array.isArray(event.workspacePaths) && event.workspacePaths[0]) || process.cwd();
  const hookName = event.hookEventName;
  const toolCall = event.toolCall ?? {};
  const toolName = toolCall.name;
  const toolArgs = toolCall.args ?? {};

  if (hookName === "PostToolUse") {
    if (event.error || !antigravityEditTools.includes(toolName)) return {};
    const changes = antigravityEditChanges(toolName, toolArgs, cwd)
      .filter(change => isMaintainedDo(change.file, cwd));
    if (changes.length === 0) return {};
    rememberChanges(turnFile, changes);
    const review = postReview(changes, cwd);
    const systemMessage = review.hookSpecificOutput?.additionalContext;
    return systemMessage ? { systemMessage } : {};
  }

  if (hookName !== "Stop") return {};
  const remembered = rememberedChanges(turnFile);
  if (remembered.length) fs.rmSync(turnFile, { force: true });
  if (event.continuationActive || remembered.length === 0) return {};
  if (event.terminationReason && event.terminationReason !== "NO_TOOL_CALL") return {};
  return stopReview(remembered, cwd);
}

// Antigravity events carry conversationId and hookEventName; Codex carries turn_id; Claude Code has session_id only.
function handle(event) {
  if (typeof event.conversationId === "string" && typeof event.hookEventName === "string") {
    return handleAntigravity(event);
  }
  if (typeof event.session_id !== "string") return {};
  return typeof event.turn_id === "string" ? handleCodex(event) : handleClaude(event);
}

const event = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(handle(event)) + "\n");
