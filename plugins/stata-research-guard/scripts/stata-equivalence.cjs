#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { prepareSource, normalizeRootAlias } = require("./stata-source-paths.cjs");

const { workbookDigest } = require("./stata-excel.cjs");

const usage = `Usage: node stata-equivalence.cjs --project DIR --entry master.do --target model.do < proposal.do
  --project DIR         Project root (default: current directory)
  --target FILE         Edited project-relative do-file (default: model.do)
  --entry FILE          Original project-relative entry point (default: target)
  --before FILE         Baseline (default: target in the project)
  --after FILE|-        Proposal (default: standard input)
  --include PATH        Required project-relative input file or directory, repeatable
  --arg VALUE           Relative path or literal entry argument, repeatable
  --root-alias PATH     Literal absolute project root to map to each copy, repeatable
  --max-seconds N       Total comparison time limit in seconds (default: 120)
  --max-input-mib N     Maximum input per side in MiB (default: 256)
  --expected-seconds N  Known duration of one entry run, used for the two-run preflight
  --repair              Require a failing baseline and a successful proposal
  --json                Write a JSON receipt to stdout

Pipe the proposed text into the command before editing. The verifier stages the
declared project files and the root profile.do if present. It reports the
preflight size to stderr before Stata starts. A known runtime that exceeds the
total allowance, or excess input, returns budget-exceeded without starting
Stata. Unknown run times are bounded
at execution. Each side has its own temporary project copy and Stata session.
Review the local code first. The source check covers visible paths and process
commands in do-files and is not a process sandbox. Project .ado, .mata and .dlg
files are installed packages and are copied to both sides unchanged.

Set STATA_EXE or STATA_PATH if required. Successful entry points are compared
on estimates, saved DTA contents, returned data and exports including PNG bytes
and the rendered contents of native Stata graphs. XLSX checks compare all
package parts without ZIP metadata. Live e(sample) uses row order when
available. Saved .ster files alone cannot verify sample membership.
Project logs are not compared. When the baseline fails, the receipt reports the
original entry return codes and generated filenames. Confirm their research
values separately. Exit 0 indicates equivalent or failure-cleared; exit 1 an
observed difference or persistent failure; exit 2 an unmeasured or over-budget run.`;

function parseOptions(args) {
  const options = { project: process.cwd(), target: "model.do", include: [], arg: [], rootAlias: [],
    maxSeconds: 120, maxInputMiB: 256, expectedSeconds: 0, stataLaunches: 0, rewrites: [] };
  const numbers = { "--max-seconds": "maxSeconds", "--max-input-mib": "maxInputMiB", "--expected-seconds": "expectedSeconds" };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--json" || flag === "--repair") {
      options[flag.slice(2)] = true;
      continue;
    }
    const value = args[++i];
    assert(value && !value.startsWith("--"), `Missing value for ${flag}`);
    if (flag === "--root-alias") options.rootAlias.push(normalizeRootAlias(value));
    else if (flag === "--include" || flag === "--arg") options[flag.slice(2)].push(value);
    else {
      assert(!seen.has(flag), `Duplicate option ${flag}`);
      seen.add(flag);
      if (Object.hasOwn(numbers, flag)) {
        const number = Number(value);
        assert(value.trim() && Number.isFinite(number) && number >= 0, `Invalid non-negative number for ${flag}`);
        if (flag === "--max-seconds") assert(Math.ceil(number * 1000) <= 0xffffffff, "Time limit exceeds the native process timeout range");
        options[numbers[flag]] = number;
      } else {
        assert(["--project", "--target", "--entry", "--before", "--after"].includes(flag), `Invalid option ${flag}. Use --help.`);
        options[flag.slice(2)] = value;
      }
    }
  }
  options.entry ??= options.target;
  options.before ??= options.target;
  options.after ??= "-";
  return options;
}

function relativeName(input) {
  const value = input.replaceAll("\\", "/");
  const parts = value.split("/");
  assert(parts.every(part => part && part !== "." && part !== ".." && !/[:<>"|?*$\x60\x00-\x1f]/.test(part) &&
    !/[. ]$/.test(part) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)),
  `Unsupported project-relative path ${input}`);
  return value;
}

function samePath(a, b) {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function plainPath(file) {
  const resolved = path.resolve(file);
  assert(samePath(resolved, fs.realpathSync(resolved)), `Link or reparse path refused: ${resolved}`);
  const metadata = fs.lstatSync(resolved);
  assert(!metadata.isSymbolicLink() && (metadata.isFile() || metadata.isDirectory()), `Unsupported file type: ${resolved}`);
  return metadata;
}

function privateInput(name) {
  return /(?:^|\/)(?:\.git|\.agents|\.codex|\.ssh|\.aws|\.env(?:\.[^/]+)?|\.netrc|_netrc|\.npmrc|auth\.json|credentials?(?:\.[^/]+)?|id_(?:rsa|dsa|ecdsa|ed25519)|[^/]+\.(?:pem|pfx|key))(?:\/|$)/i.test(name);
}

function collectInputs(project, names) {
  const files = new Map();
  function add(name, explicit = false) {
    if (privateInput(name)) {
      assert(!explicit, `Private configuration cannot be staged: ${name}`);
      return;
    }
    const file = path.join(project, name);
    if (plainPath(file).isDirectory()) {
      files.set(name, null);
      for (const child of fs.readdirSync(file)) add(relativeName(`${name}/${child}`));
    } else {
      files.set(name, file);
    }
  }
  for (const name of names) add(relativeName(name), true);
  return files;
}

function stataPath(file) {
  assert(!/["\x60$\r\n]/.test(file), `Unsupported value for Stata: ${file}`);
  return `"${file.replaceAll("\\", "/")}"`;
}

function findStata() {
  const override = process.env.STATA_EXE || process.env.STATA_PATH;
  if (override) return fs.existsSync(override) && fs.statSync(override).isFile() ? path.resolve(override) : null;
  const windows = process.platform === "win32";
  const names = windows ? ["StataMP-64.exe", "StataSE-64.exe", "StataBE-64.exe", "Stata-64.exe"] : ["stata-mp", "stata-se", "stata-be", "stata"];
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(dir => dir && path.isAbsolute(dir));
  if (windows || process.platform === "darwin") {
    const root = windows ? process.env.ProgramFiles || "C:\\Program Files" : "/Applications";
    if (fs.existsSync(root)) {
      const installs = fs.readdirSync(root).filter(name => /^Stata(?:Now|\s*\d+)?$/i.test(name));
      installs.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const name of installs) {
        dirs.push(path.join(root, name));
        if (!windows) {
          for (const edition of ["StataMP", "StataSE", "StataBE", "Stata"]) {
            dirs.push(path.join(root, name, `${edition}.app`, "Contents", "MacOS"));
          }
        }
      }
      if (!windows) names.push("StataMP", "StataSE", "StataBE", "Stata");
    }
  } else {
    dirs.push("/usr/local/stata", "/usr/local/bin", "/usr/bin");
    if (fs.existsSync("/usr/local")) {
      dirs.push(...fs.readdirSync("/usr/local").filter(name => /^stata\d+$/.test(name)).sort().reverse()
        .map(name => path.join("/usr/local", name)));
    }
  }
  return dirs.flatMap(dir => names.map(name => path.join(dir, name)))
    .find(file => fs.existsSync(file) && fs.statSync(file).isFile());
}

function sha(file) {
  const handle = fs.openSync(file, "r");
  const hash = createHash("sha256");
  const block = Buffer.allocUnsafe(65536);
  try {
    let size;
    while ((size = fs.readSync(handle, block, 0, block.length, null))) hash.update(block.subarray(0, size));
    return hash.digest("hex");
  } finally {
    fs.closeSync(handle);
  }
}

function inventory(dir, excluded) {
  const files = new Map();
  function walk(relative) {
    for (const item of fs.readdirSync(path.join(dir, relative))) {
      const name = relative ? `${relative}/${item}` : item;
      if (excluded.has(name)) continue;
      const file = path.join(dir, name);
      const metadata = plainPath(file);
      if (metadata.isDirectory()) walk(name);
      else if (!/\.(?:log|smcl)$/i.test(name)) files.set(name, { hash: sha(file), size: metadata.size, mtime: metadata.mtimeMs });
    }
  }
  walk("");
  return files;
}

// Retain all stored matrices and their stripes, including equation and base-level names.
function estimateProgram(probe) {
  return `program define ${probe}
args destination saved
tempname report result_matrix
local matrices : e(matrices)
local scalars : e(scalars)
local macros : e(macros)
local functions : e(functions)
file open \`report' using "\`destination'", write text
if "\`matrices'\`scalars'\`macros'\`functions'" == "" {
    file write \`report' "none" _n
}
else {
    file write \`report' "estimate" _n
    foreach key in cmd depvar vce vcetype clustvar wtype wexp {
        if \`: list key in macros' {
            file write \`report' "macro" _tab "\`key'" _tab (e(\`key')) _n
        }
    }
    if "\`saved'" == "" & strpos(" \`functions' ", " sample ") & _N > 0 {
        tempvar member
        quietly generate byte \`member' = e(sample)
        format \`member' %1.0f
        quietly outfile \`member' using "\`destination'.sample", noquote
        file write \`report' "sample" _n
    }
    foreach scalar of local scalars {
        file write \`report' "scalar" _tab "\`scalar'" _tab %24.17g (e(\`scalar')) _n
    }
    foreach m of local matrices {
        matrix \`result_matrix' = e(\`m')
        local rows : rowfullnames \`result_matrix', quoted
        local cols : colfullnames \`result_matrix', quoted
        local nr = rowsof(\`result_matrix')
        local nc = colsof(\`result_matrix')
        file write \`report' "matrix" _tab "\`m'" _tab \`"\`rows'"' _tab \`"\`cols'"' _tab "\`nr'" _tab "\`nc'" _n
        forvalues i = 1/\`nr' {
            forvalues j = 1/\`nc' {
                file write \`report' %24.17g (\`result_matrix'[\`i',\`j']) _n
            }
        }
    }
}
file close \`report'
end`;
}

function readNumber(string) {
  if (/^\.[a-z]?$/.test(string)) return string;
  assert(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(string), "Incomplete estimate value");
  const value = Number(string);
  assert(Number.isFinite(value), "Invalid estimate value");
  return value;
}

function readEstimate(file) {
  const lines = fs.readFileSync(file, "utf8").trimEnd().split(/\r?\n/);
  if (lines.length === 1 && lines[0] === "none") return null;
  assert(lines[0] === "estimate", "Missing stored estimate snapshot");
  const model = { macros: new Map(), scalars: new Map(), matrices: new Map() };
  for (let index = 1; index < lines.length;) {
    const fields = lines[index++].split("\t");
    const [kind, name, rows, cols, nr, nc] = fields;
    if (kind === "sample") {
      // Hash the ordered indicator vector. A one-column _datasignature can miss permutations.
      model.macros.set("sample", sha(file + ".sample"));
      continue;
    }
    if (kind === "macro") {
      assert(fields.length === 3 && name && !model.macros.has(name), "Invalid estimate macro");
      model.macros.set(name, rows);
      continue;
    }
    if (kind === "scalar") {
      assert(fields.length === 3 && name && !model.scalars.has(name), "Invalid stored scalar record");
      model.scalars.set(name, readNumber(rows.trim()));
      continue;
    }
    const rowCount = Number(nr);
    const colCount = Number(nc);
    const count = rowCount * colCount;
    assert(kind === "matrix" && fields.length === 6 && name && !model.matrices.has(name) &&
      Number.isSafeInteger(rowCount) && rowCount > 0 && Number.isSafeInteger(colCount) && colCount > 0 &&
      count <= lines.length - index, `Incomplete estimate matrix ${name ?? "record"}`);
    const values = lines.slice(index, index + count).map(line => readNumber(line.trim()));
    model.matrices.set(name, { rows, cols, rowCount, colCount, values });
    index += count;
  }
  return model;
}

function stageSide(scratch, inputs, options, side) {
  const project = path.join(scratch, side);
  const evidence = path.join(scratch, side + "-evidence");
  fs.mkdirSync(project);
  fs.mkdirSync(evidence);
  const prepared = options.prepared[side];
  for (const [name, file] of inputs) {
    const copy = path.join(project, name);
    if (!file) fs.mkdirSync(copy, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(copy), { recursive: true });
      if (prepared.has(name)) fs.writeFileSync(copy, prepared.get(name), { flag: "wx" });
      else fs.copyFileSync(file, copy);
    }
  }
  fs.mkdirSync(path.dirname(path.join(project, options.target)), { recursive: true });
  fs.writeFileSync(path.join(project, options.target), prepared.get(options.target), { flag: "wx" });
  return { project, evidence, original: inventory(project, new Set()), side };
}

function runStata(executable, state, id, source, options) {
  const { project, evidence } = state;
  const driver = id + ".do";
  const completion = path.join(evidence, "complete.txt");
  fs.writeFileSync(path.join(project, driver), `set more off\n${source}\ntempname done\nfile open \`done' using ${stataPath(completion)}, write text\nfile write \`done' "ok" _n\nfile close \`done'\n`, { flag: "wx" });
  const remaining = options.deadline - Date.now();
  if (remaining <= 0) throw Object.assign(new Error("Comparison time budget exceeded before starting Stata"), { code: "BUDGET_EXCEEDED" });
  options.stataLaunches++;
  const run = spawnSync(executable, [process.platform === "win32" ? "/e" : "-b", "do", driver], {
    cwd: project,
    env: { ...process.env, STATATMP: evidence, TMPDIR: evidence, TEMP: evidence, TMP: evidence },
    windowsHide: true,
    timeout: remaining,
    stdio: "ignore",
  });
  if (run.error?.code === "ETIMEDOUT") {
    throw Object.assign(new Error("Comparison time budget exceeded while running Stata"), { code: "BUDGET_EXCEEDED" });
  }
  if (run.error) throw run.error;
  assert(run.status === 0, `Stata launch exited with ${run.status ?? run.signal}`);
  if (!fs.existsSync(completion)) {
    const log = path.join(project, id + ".log");
    const code = fs.existsSync(log) && fs.readFileSync(log, "utf8").match(/^r\(\d+\);?\s*$/gm)?.at(-1)?.trim();
    throw new Error(`${state.side}: Stata did not complete the result snapshot${code ? " (" + code + ")" : ""}`);
  }
}

function followupChecks(before, after, probe) {
  // The second session can open both projects after capturing its own returned state.
  // Baseline-only and proposal-only files are accounted for by the final inventories.
  const data = [];
  const estimates = [];
  const graphs = [];
  if (before.data.cols) {
    data.push({ before: before.dataSnapshot, after: after.dataSnapshot, key: "returned data values or metadata differ" });
  }
  for (const name of before.exports.keys()) {
    if (/\.dta$/i.test(name)) {
      data.push({ name, before: path.join(before.project, name), after: path.join(after.project, name),
        key: `export ${name}: data values or metadata differ` });
    } else if (/\.ster$/i.test(name)) estimates.push(name);
    else if (/\.gph$/i.test(name)) graphs.push(name);
  }
  const commands = [];
  if (data.length) commands.push(`quietly do ${stataPath(path.join(__dirname, "stata-compare-data.do"))}`);
  for (const [index, pair] of data.entries()) {
    pair.stem = path.join(after.evidence, "pair-" + index);
    commands.push(`capture confirm file ${stataPath(pair.after)}\nif !_rc {\n    srg_compare_data ${stataPath(pair.before)} ${stataPath(pair.after)} ${stataPath(pair.stem)}\n}`);
  }
  if (estimates.length) commands.push("tempname saved_count_file");
  for (const [index, name] of estimates.entries()) {
    for (const state of [before, after]) {
      const saved = stataPath(path.join(state.project, name));
      const stem = path.join(state.evidence, `saved-${index}`);
      commands.push(`capture confirm file ${saved}
if !_rc {
    quietly estimates describe using ${saved}
    local saved_count = r(nestresults)
    file open \`saved_count_file' using ${stataPath(stem + "-count.txt")}, write text
    file write \`saved_count_file' "\`saved_count'" _n
    file close \`saved_count_file'
    local saved_stem ${stataPath(stem)}
    forvalues saved_position = 1/\`saved_count' {
        quietly estimates use ${saved}, number(\`saved_position')
        ${probe} "\`saved_stem'-\`saved_position'.txt" saved
    }
}`);
    }
  }
  if (graphs.length) commands.push("set graphics on");
  for (const [index, name] of graphs.entries()) {
    const proposal = stataPath(path.join(after.project, name));
    // Render both files in one session so live metadata cannot affect the comparison.
    const snapshots = [before, after].map(state => {
      const saved = stataPath(path.join(state.project, name));
      const rendered = stataPath(path.join(state.evidence, `graph-${index}.png`));
      return `    quietly graph use ${saved}\n    quietly graph export ${rendered}, width(1600)`;
    });
    commands.push(`capture confirm file ${proposal}\nif !_rc {\n${snapshots.join("\n")}\n}`);
  }
  return { data, estimates, graphs, source: commands.join("\n") };
}

function study(executable, state, options, before) {
  const { project, evidence, original, side } = state;
  const id = "_srg_" + randomUUID().replaceAll("-", "").slice(0, 18);
  const probe = id + "_p";
  const receipt = path.join(evidence, "entry.txt");
  const active = path.join(evidence, "active.txt");
  const stored = path.join(evidence, "stored.txt");
  state.dataSnapshot = path.join(evidence, "returned.dta");
  const repairOnly = options.repair || (before && before.rc !== 0);
  const checks = !repairOnly && before ? followupChecks(before, state, probe) : null;
  const snapshot = repairOnly ? "" : `if !\`entry_rc' {
${estimateProgram(probe)}
${probe} ${stataPath(active)}
if c(k) > 0 quietly save ${stataPath(state.dataSnapshot)}, emptyok
quietly estimates dir
local named "\`r(names)'"
file open \`result' using ${stataPath(stored)}, write text
file write \`result' "\`named'" _n
file close \`result'
local position = 0
foreach model of local named {
    local ++position
    quietly estimates restore \`model'
    ${probe} "${evidence.replaceAll("\\", "/")}/stored-\`position'.txt"
}
${checks?.source ?? ""}
}`;
  runStata(executable, state, id, `capture noisily do ${[options.entry, ...options.arg].map(stataPath).join(" ")}
local entry_rc = _rc
tempname result
file open \`result' using ${stataPath(receipt)}, write text
file write \`result' "\`entry_rc'" _tab %21.0f (c(N)) _tab %21.0f (c(k)) _n
if !\`entry_rc' {
    local returned : r(scalars)
    foreach name of local returned {
        file write \`result' "\`name'" _tab %24.17g (r(\`name')) _n
    }
}
file close \`result'
${snapshot}`, options);
  const [header, ...scalars] = fs.readFileSync(receipt, "utf8").trim().split(/\r?\n/);
  const [rc, rows, cols] = header.split("\t").map(Number);
  assert(Number.isInteger(rc) && Number.isSafeInteger(rows) && Number.isSafeInteger(cols), side + ": invalid entry receipt");
  const files = inventory(project, new Set([id + ".do", id + ".log", id + ".smcl"]));
  if (!samePath(options.entry, options.target)) {
    assert(files.get(options.entry)?.hash === original.get(options.entry).hash, "The supplied caller changed in the staged project");
  }
  const exports = new Map();
  const removed = [...original.keys()].filter(name => !files.has(name));
  for (const [name, file] of files) {
    const old = original.get(name);
    if (!old || file.hash !== old.hash || file.mtime !== old.mtime) exports.set(name, file.hash);
  }
  const result = { ...state, rc, exports, removed, data: { rows, cols }, models: new Map(), differences: [] };
  if (rc || repairOnly) return result;
  result.returned = new Map(scalars.map(line => {
    const [name, value] = line.split("\t");
    return [name, readNumber(value.trim())];
  }));
  const activeResult = readEstimate(active);
  if (activeResult) result.models.set("active", activeResult);
  const names = fs.readFileSync(stored, "utf8").trim().split(/\s+/).filter(Boolean);
  names.forEach((name, index) => {
    const model = readEstimate(path.join(evidence, `stored-${index + 1}.txt`));
    assert(model, `${side}: estimates store ${name} has no e() results`);
    result.models.set("memory:" + name, model);
  });
  if (checks) {
    if (before.data.rows !== rows || before.data.cols !== cols) result.differences.push("returned data values or metadata differ");
    for (const pair of checks.data) {
      if (pair.name ? !exports.has(pair.name) : result.differences.length > 0) continue;
      const code = fs.readFileSync(pair.stem + ".rc", "utf8").trim();
      if (sha(pair.stem + "-before.meta") !== sha(pair.stem + "-after.meta") || code === "9") result.differences.push(pair.key);
      else assert(code === "0", `Stata cf returned r(${code}) while comparing the data`);
    }
    for (const [index, name] of checks.graphs.entries()) {
      if (!exports.has(name)) continue;
      const file = `graph-${index}.png`;
      if (sha(path.join(before.evidence, file)) !== sha(path.join(evidence, file))) {
        result.differences.push(`export ${name}: graph content differs`);
      }
    }
    for (const [index, name] of checks.estimates.entries()) {
      const sides = [before, result];
      const counts = sides.map(sideResult => {
        if (!sideResult.exports.has(name)) return 0;
        const file = path.join(sideResult.evidence, `saved-${index}-count.txt`);
        const count = Number(fs.readFileSync(file, "utf8").trim());
        assert(Number.isSafeInteger(count) && count > 0, `${sideResult.side}: invalid saved estimate count for ${name}`);
        return count;
      });
      // Use the same keys on both sides so only unmatched positions differ when the counts change.
      const numbered = Math.max(...counts) > 1;
      for (const [sideIndex, sideResult] of sides.entries()) {
        for (let position = 1; position <= counts[sideIndex]; position++) {
          const modelName = numbered ? `${name}#${position}` : name;
          const model = readEstimate(path.join(sideResult.evidence, `saved-${index}-${position}.txt`));
          assert(model, `Saved estimate ${modelName} has no e() results`);
          sideResult.models.set("file:" + modelName, model);
        }
      }
    }
    for (const name of exports.keys()) {
      if (/\.ster$/i.test(name) && !before.exports.has(name)) result.models.set("file:" + name, null);
    }
  }
  return result;
}

function compare(before, after) {
  const differences = after.differences;
  for (const name of new Set([...before.exports.keys(), ...after.exports.keys()])) {
    const prior = before.exports.get(name);
    const next = after.exports.get(name);
    if (/\.ster$/i.test(name) || (/\.(?:dta|gph)$/i.test(name) && prior && next)) continue;
    if (prior && next && prior !== next && /\.xlsx$/i.test(name)) {
      try {
        if (workbookDigest(path.join(before.project, name)) === workbookDigest(path.join(after.project, name))) continue;
      } catch { /* Unsupported workbooks retain the byte difference. */ }
    }
    if (prior !== next) differences.push(`export ${name}: ${prior && next ? "bytes differ" : "file set differs"}`);
  }
  if (JSON.stringify(before.removed.sort()) !== JSON.stringify(after.removed.sort())) {
    differences.push("deleted file sets differ");
  }
  for (const name of new Set([...before.models.keys(), ...after.models.keys()])) {
    const old = before.models.get(name);
    const next = after.models.get(name);
    if (!old || !next) {
      differences.push(`estimate ${name}: estimate set differs`);
      continue;
    }
    for (const key of new Set([...old.macros.keys(), ...next.macros.keys()])) {
      if (old.macros.get(key) !== next.macros.get(key)) differences.push(`estimate ${name}: e(${key}) differs`);
    }
    for (const scalar of [...new Set([...old.scalars.keys(), ...next.scalars.keys()])].sort()) {
      const prior = old.scalars.get(scalar);
      const current = next.scalars.get(scalar);
      if (prior !== current) {
        differences.push(scalar === "N" && prior !== undefined && current !== undefined
          ? `estimate ${name}: N differs`
          : `estimate ${name}: e(${scalar}) differs (${prior ?? "absent"} → ${current ?? "absent"})`);
      }
    }
    for (const key of [...new Set([...old.matrices.keys(), ...next.matrices.keys()])].sort()) {
      const a = old.matrices.get(key);
      const b = next.matrices.get(key);
      // Scale by both standard errors without multiplying potentially huge variances.
      const standardError = i => Math.sqrt(Math.abs(a.values[i * (a.colCount + 1)]));
      const tolerance = index => key === "V"
        ? 1e-12 * standardError(Math.floor(index / a.colCount)) * standardError(index % a.colCount)
        : 0;
      const label = `estimate ${name}: e(${key})`;
      if (!a || !b) {
        differences.push(`${label} differs (${a ? "present" : "absent"} → ${b ? "present" : "absent"})`);
      } else if (a.rowCount !== b.rowCount || a.colCount !== b.colCount || a.rows !== b.rows || a.cols !== b.cols) {
        differences.push(`${label} names, order or dimensions differ`);
      } else if (a.values.some((value, index) => value !== b.values[index] &&
        (typeof value !== "number" || typeof b.values[index] !== "number" || !(Math.abs(value - b.values[index]) <= tolerance(index))))) {
        differences.push(`${label} values differ`);
      }
    }
  }
  // The caller may use r(), but the last diagnostic is not necessarily a requested result.
  const notes = [];
  if ([...before.models.keys(), ...after.models.keys()].some(name => name.startsWith("file:"))) {
    notes.push("Saved .ster files cannot verify e(sample) after estimates use. Live samples are compared by row position when available.");
  }
  for (const name of new Set([...before.returned.keys(), ...after.returned.keys()])) {
    const a = before.returned.get(name) ?? "absent";
    const b = after.returned.get(name) ?? "absent";
    if (a !== b) notes.push(`returned r(${name}): ${a} -> ${b}`);
  }
  const inspected = Object.fromEntries(Object.entries({ before, after }).map(([side, result]) =>
    [side, { exports: [...result.exports.keys()].filter(name => !/\.ster$/i.test(name)).sort(),
      estimates: [...result.models.keys()].sort(), deleted: result.removed,
      data: { rows: result.data.rows, columns: result.data.cols } }]));
  const hasEvidence = [before, after].some(result => result.exports.size || result.models.size ||
    result.removed.length || result.data.rows || result.data.cols);
  if (!hasEvidence && !differences.length) {
    return { status: "not-measured", inspected, ...(notes.length && { notes }), reason: "No exported files, file deletions, estimates or returned data were observed." };
  }
  return { status: differences.length ? "different" : "equivalent", inspected,
    ...(notes.length && { notes }), ...(differences.length ? { differences } : {}) };
}

function runComparison(executable, scratch, inputs, options) {
  const prior = stageSide(scratch, inputs, options, "before");
  const next = stageSide(scratch, inputs, options, "after");
  for (const [name, file] of inputs) {
    if (file && !options.prepared.before.has(name)) {
      const beforeHash = prior.original.get(name)?.hash ?? sha(path.join(prior.project, name));
      const afterHash = next.original.get(name)?.hash ?? sha(path.join(next.project, name));
      assert(beforeHash === afterHash, "An input changed between copies: " + name);
    }
  }
  // Start both entry points in a clean Stata session. clear all does not reset session
  // settings such as the ado-path, linesize and RNG state changed by the first caller.
  const before = study(executable, prior, options);
  const after = study(executable, next, options, before);
  if (!options.repair && before.rc === 0) {
    if (after.rc) return { status: "different", reason: `Original entry returned r(0) before and r(${after.rc}) after the edit.` };
    return compare(before, after);
  }
  const runs = Object.fromEntries(Object.entries({ before, after }).map(([side, run]) =>
    [side, { rc: run.rc, artifacts: [...run.exports.keys()].sort() }]));
  const result = { mode: "repair", runs };
  if (before.rc === 0) return { ...result, status: "failure-not-reproduced", reason: "The original entry returned r(0)." };
  if (after.rc !== 0) return { ...result, status: "still-fails", reason: before.rc === after.rc ?
    `Both entries returned r(${before.rc}).` : `The proposal returned r(${after.rc}) after the original returned r(${before.rc}).` };
  return { ...result, status: "failure-cleared", reason: "The original entry failed and the proposal completed. Check its outputs against project expectations." };
}

function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return 0;
  }
  let options, scratch, result, budget;
  const start = Date.now();
  try {
    options = parseOptions(args);
    options.deadline = start + Math.ceil(options.maxSeconds * 1000);
    options.project = path.resolve(options.project);
    assert(plainPath(options.project).isDirectory(), "Project root must be a directory");
    for (const key of ["target", "entry"]) {
      const name = options[key] = relativeName(options[key]);
      assert(/\.do$/i.test(name) && !privateInput(name), "Entry and target must be permitted do-files");
      assert(!/(?:^|\/)(?:sysprofile|profile)\.do$/i.test(name), "Stata startup files cannot be used as the entry or target");
    }
    for (const arg of options.arg) {
      assert(!/(?:^|[\s"=,(])(?:[A-Za-z]:|[\\/])|\.\.(?:[\\/]|$)/.test(arg), "Use a relative path or literal for --arg");
      stataPath(arg);
    }
    const profile = fs.readdirSync(options.project).find(name => samePath(name, "profile.do"));
    const inputs = collectInputs(options.project, [
      ...options.include.map(name => profile && samePath(name, profile) ? profile : name),
      ...(samePath(options.entry, options.target) ? [] : [options.entry]),
      ...(profile ? [profile] : []),
    ]);
    if (profile) assert(inputs.get(profile), "Root profile.do must be a regular file");
    let commonBytes = 0, fileCount = 0;
    for (const [name, file] of inputs) {
      if (samePath(name, options.target)) {
        assert(file, "The target cannot be an input directory");
        inputs.delete(name);
      } else if (file) {
        assert(name === profile || !/(?:^|\/)(?:sysprofile|profile)\.do$/i.test(name), "Stata startup files are not copied");
        commonBytes += fs.statSync(file).size;
        fileCount++;
      }
    }
    const sizes = {};
    for (const side of ["before", "after"]) {
      if (side === "after" && options.after === "-") continue;
      const file = options[side] = path.resolve(options.project, options[side]);
      const name = path.relative(options.project, file).split(path.sep).join("/");
      assert(!privateInput(name) && plainPath(file).isFile(), `--${side} must be a permitted file`);
      sizes[side] = fs.statSync(file).size;
    }
    assert(!samePath(options.after, path.join(options.project, options.target)),
      "Save the proposal separately from the original target before comparing");
    const cap = options.maxInputMiB * 1024 * 1024;
    options.snapshots = {};
    if (options.after === "-") {
      assert(!process.stdin.isTTY, "Pipe proposed do-file text into the command");
      sizes.after = 0;
      const parts = [], block = Buffer.allocUnsafe(64 * 1024);
      let n;
      while ((n = fs.readSync(0, block, 0, block.length, null))) {
        sizes.after += n;
        if (commonBytes + sizes.after <= cap) parts.push(Buffer.from(block.subarray(0, n)));
      }
      if (commonBytes + sizes.after <= cap) options.snapshots.after = Buffer.concat(parts);
    }
    const inputBytes = commonBytes + Math.max(sizes.before, sizes.after);
    budget = { filesPerSide: fileCount + 1, inputBytes, twoCopyBytes: 2 * commonBytes + sizes.before + sizes.after,
      maxInputMiB: options.maxInputMiB, maxSeconds: options.maxSeconds, expectedSecondsPerRun: options.expectedSeconds };
    process.stderr.write(`Preflight: ${inputBytes} input bytes per side (larger side), ${budget.twoCopyBytes} bytes across both copies; ${options.maxSeconds}s total.\n`);
    if (inputBytes > cap || options.expectedSeconds * 2000 > options.deadline - Date.now() || options.deadline <= Date.now()) {
      const error = new Error(inputBytes > cap ? "Input exceeds the configured size budget." : "The remaining time budget cannot fit the comparison.");
      error.code = "BUDGET_EXCEEDED";
      throw error;
    }
    options.snapshots.before = fs.readFileSync(options.before);
    options.snapshots.after ??= fs.readFileSync(options.after);
    const sources = new Map();
    for (const [name, file] of inputs) {
      // Installed packages (.ado, .mata, .dlg) are shared environment: both sides copy them unchanged.
      if (file && /\.do$/i.test(name)) sources.set(name, fs.readFileSync(file));
    }
    const temporary = fs.realpathSync(os.tmpdir());
    const relation = path.relative(options.project, temporary);
    assert(relation.startsWith(`..${path.sep}`) || relation === ".." || path.isAbsolute(relation),
      "OS temporary directory must be outside the project");
    scratch = fs.mkdtempSync(path.join(temporary, "stata-equivalence-"));
    options.prepared = {};
    for (const side of ["before", "after"]) {
      options.prepared[side] = new Map();
      const files = new Map(sources).set(options.target, options.snapshots[side]);
      for (const [name, bytes] of files) {
        const prepared = prepareSource(bytes, name, options.rootAlias, path.join(scratch, side));
        options.prepared[side].set(name, prepared.buffer);
        for (const edit of prepared.rewrites) options.rewrites.push({ side, ...edit });
      }
    }
    const executable = findStata();
    assert(executable, "Stata executable unavailable. Set STATA_EXE to its installed path.");
    result = runComparison(executable, scratch, inputs, options);
    if (Date.now() > options.deadline) {
      throw Object.assign(new Error("The total comparison time budget was exceeded."), { code: "BUDGET_EXCEEDED" });
    }
  } catch (error) {
    result = { status: error.code === "BUDGET_EXCEEDED" ? "budget-exceeded" : "not-measured", reason: error.message };
  } finally {
    if (scratch) {
      try {
        assert(samePath(fs.realpathSync(scratch), scratch), "Staging root was moved or replaced");
        fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 2 });
        if (result.mode === "repair") result.cleanup = { status: "removed" };
      } catch (error) {
        result.cleanup = { path: scratch, reason: error.message };
        if (result.status === "equivalent" || result.status === "failure-cleared") result.status = "not-measured";
      }
    }
  }
  if (budget) result.budget = budget;
  result.stataLaunches = options?.stataLaunches ?? 0;
  result.rewrites = options?.rewrites ?? [];
  result.logsCompared = false;
  if (args.includes("--json")) console.log(JSON.stringify(result));
  else {
    if (budget) console.log(`Input\t${budget.inputBytes} bytes\t${budget.filesPerSide} files per side; two copies ${budget.twoCopyBytes} bytes`);
    for (const edit of result.rewrites) console.log(`Root alias\t${edit.side} ${edit.file}:${edit.line}\t${edit.from} → ${edit.to}`);
    console.log(`Stata launches\t${result.stataLaunches}\nProject logs\tnot compared`);
    printTable(result);
  }
  if (["equivalent", "failure-cleared"].includes(result.status)) return 0;
  return ["not-measured", "budget-exceeded"].includes(result.status) ? 2 : 1;
}

function printTable(result) {
  console.log("Check\tStatus\tEvidence");
  if (result.mode === "repair") {
    for (const [side, run] of Object.entries(result.runs)) {
      console.log(`${side}\tStata r(${run.rc})\t${run.artifacts.join(", ") || "No generated files"}`);
    }
  }
  if (result.inspected) {
    const { before, after } = result.inspected;
    const groups = [
      ["Estimates", "estimate ", "estimates"],
      ["Exports", "export ", "exports"],
      ["Deleted files", "deleted file ", "deleted"],
    ];
    for (const [label, prefix, key] of groups) {
      const changes = (result.differences || []).filter(item => item.startsWith(prefix));
      const files = [...new Set([...before[key], ...after[key]])];
      console.log(`${label}\t${changes.length ? "different" : files.length ? "same" : "none"}\t${changes.join("; ") || files.join(", ") || "—"}`);
    }
    const dataChange = result.differences?.includes("returned data values or metadata differ");
    const dimensions = data => `${data.rows} rows × ${data.columns} columns`;
    console.log(`Returned data\t${dataChange ? "different" : before.data.rows || before.data.columns ? "same" : "none"}\t${dimensions(before.data)} → ${dimensions(after.data)}`);
  }
  for (const note of result.notes ?? []) console.log("Check caller\t" + note);
  if (result.cleanup?.status === "removed") console.log("Cleanup\tremoved\tOS temporary copies");
  else if (result.cleanup) console.log(`Cleanup\tretained\t${result.cleanup.path} (${result.cleanup.reason})`);
  console.log(`Overall\t${result.status}\t${result.reason || ""}`);
}

process.exitCode = main(process.argv.slice(2));
