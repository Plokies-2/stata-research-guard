"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const childProcess = require("node:child_process");

const TIMEOUT_MS = 55000;
const cache = new Map();
const inFlight = new Map();
const pending = new Map();
let queue = Promise.resolve();

function packageHelpDir() {
  return process.env.STATA_HELP_DIR || path.join(os.homedir(), ".stata-research-guard", "help");
}

function decodeHelp(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252", { fatal: true }).decode(bytes);
  }
}

// An explicit path selects one installation. Do not silently fall through to
// a different version or pick an executable from the research directory.
function findExecutable(configured, names, defaults = []) {
  const candidates = configured ? [configured] : (process.env.PATH || "").split(path.delimiter)
    .filter(dir => path.isAbsolute(dir) && path.resolve(dir) !== process.cwd())
    .flatMap(dir => names.map(name => path.join(dir, name))).concat(defaults);
  const file = candidates.find((candidate) => {
    if (!path.isAbsolute(candidate)) return false;
    try {
      fs.accessSync(candidate, process.platform === "win32" ? fs.constants.F_OK : fs.constants.X_OK);
      return fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
  return file ? fs.realpathSync(file) : null;
}

function configuredStata() {
  return process.env.STATA_EXE || process.env.STATA_PATH;
}

function discoverStataPath() {
  if (process.platform === "win32") {
    const names = ["StataMP-64.exe", "StataSE-64.exe", "StataBE-64.exe", "Stata-64.exe"];
    const base = process.env.ProgramFiles || "C:\\Program Files";
    return findExecutable(configuredStata(), names, ["Stata19", "Stata18", "StataNow", "Stata", "Stata17"]
      .flatMap(dir => names.map(name => path.join(base, dir, name))));
  }
  if (process.platform === "darwin") {
    const names = ["StataMP", "StataSE", "StataBE", "Stata"];
    return findExecutable(configuredStata(), names, names.map(name =>
      `/Applications/Stata/${name}.app/Contents/MacOS/${name}`));
  }
  return findExecutable(configuredStata(), ["stata-mp", "stata-se", "stata-be", "stata"]);
}

function stataRoot(stata) {
  const bin = path.dirname(stata);
  return process.platform === "darwin" && path.basename(bin) === "MacOS"
    ? path.resolve(bin, "../../..") : bin;
}

function timeoutError() {
  return new Error("Live Stata help exceeded its 55-second budget, including queue wait.");
}

// Wait for close after terminating an expired process. The caller has its own
// deadline; keeping this promise pending until close prevents overlapping jobs.
function runStataBatch(stata, doFile, cwd, marker, deadline) {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(timeoutError());
    let child;
    let expired = false;
    let completed = false;
    let timer;
    let poll;
    const finish = (error) => {
      if (completed) return;
      completed = true;
      clearTimeout(timer);
      clearTimeout(poll);
      if (error) reject(error);
      else resolve();
    };
    try {
      // The working directory already identifies the workspace. Keep its braces
      // out of Stata's command-line parser by passing the script relative to it.
      const script = path.isAbsolute(doFile) ? path.relative(cwd, doFile) : doFile;
      child = childProcess.spawn(stata, process.platform === "win32"
        ? ["/e", "do", script]
        : ["-b", "do", script], { cwd, windowsHide: true, stdio: "ignore" });
    } catch (error) {
      finish(error);
      return;
    }
    timer = setTimeout(() => {
      expired = true;
      try {
        child.kill("SIGKILL");
      } catch (error) {
        finish(error);
      }
    }, remaining);
    child.once("error", (error) => finish(error));
    child.once("close", (code, signal) => {
      if (expired) return finish(timeoutError());
      if (code !== 0) return finish(new Error(`Live Stata help process exited with code ${code}, signal ${signal || "none"}.`));
      const waitForMarker = () => {
        if (completed) return;
        if (Date.now() >= deadline) return finish(timeoutError());
        if (fs.existsSync(marker)) return finish();
        poll = setTimeout(waitForMarker, Math.min(100, deadline - Date.now()));
      };
      // Some Windows Stata launchers return before their output marker arrives.
      clearTimeout(timer);
      waitForMarker();
    });
  });
}

// Use relative file names in the isolated workspace. A user's TEMP directory may
// contain characters Stata would otherwise parse as part of a macro or option.
async function runHelpStep(stata, workspace, deadline, step, commands) {
  const doFile = path.join(workspace, step + ".do");
  const status = step + ".status";
  const done = step + ".done";
  fs.writeFileSync(doFile, [
    // Use the installed Stata version for help lookup.
    "set more off",
    'file open guard_status using "' + status + '", write text replace',
    ...commands,
    "file close guard_status",
    // The Windows launcher can return before Stata finishes writing the status.
    'file open guard_done using "' + done + '", write text replace',
    "file close guard_done",
    "exit, clear",
  ].join("\n"), "utf8");
  await runStataBatch(stata, doFile, workspace, path.join(workspace, done), deadline);
  const rows = new Map();
  for (const line of decodeHelp(fs.readFileSync(path.join(workspace, status))).split(/\r?\n/)) {
    const separator = line.indexOf("\t");
    if (separator > 0) rows.set(line.slice(0, separator), line.slice(separator + 1).trim());
  }
  return rows;
}

function locateInstalledHelp(stata, topics, workspace, deadline) {
  return runHelpStep(stata, workspace, deadline, "locate", [
    'file write guard_status "@version" _tab (c(stata_version)) _n',
    'file write guard_status "@root" _tab (c(sysdir_stata)) _n',
    "foreach topic in " + topics.join(" ") + " {",
    // Retain Stata's installation-specific alias and ado-path precedence.
    "    local help_file `topic'",
    "    capture find_hlp_file `topic'",
    "    if !_rc local help_file `r(result)'",
    "    capture findfile `help_file'.sthlp",
    "    local lookup_rc = _rc",
    "    if `lookup_rc' {",
    "        capture findfile `help_file'.hlp",
    "        local lookup_rc = _rc",
    "    }",
    "    if `lookup_rc' file write guard_status \"`topic'\" _tab \"NOT_FOUND\" _n",
    "    else file write guard_status \"`topic'\" _tab `\"`r(fn)'\"' _n",
    "}",
  ]);
}

function includeCandidates(sourceFile, name, alias, searchRoots) {
  const sourceDir = path.dirname(sourceFile);
  const parentDir = path.dirname(sourceDir);
  const files = /\.(?:sthlp|hlp|ihlp)$/i.test(name)
    ? [name]
    : alias ? [`${name}.sthlp`, `${name}.hlp`] : [`${name}.ihlp`];
  const local = files.flatMap((file) => [
    path.join(sourceDir, file),
    path.join(sourceDir, file[0].toLowerCase(), file),
    path.join(parentDir, file),
    path.join(parentDir, file[0].toLowerCase(), file),
  ]);
  return local.concat(searchRoots.flatMap((root) => files.flatMap((file) => [
    path.join(root, file),
    path.join(root, file[0].toLowerCase(), file),
  ])));
}

function expandHelpIncludes(sourceFile, searchRoots = [], stack = new Set()) {
  const resolved = fs.realpathSync(sourceFile);
  stack.add(resolved);
  const output = [];
  const unresolved = [];
  const sourceFiles = new Map();
  const bytes = fs.readFileSync(resolved);
  if (bytes.includes(0)) throw new Error("Expected a Stata text help file.");
  sourceFiles.set(resolved, crypto.createHash("sha256").update(bytes).digest("hex"));
  const source = decodeHelp(bytes);
  try {
    for (const line of source.split(/\r?\n/)) {
      const include = line.match(/^\s*INCLUDE\s+help\s+([A-Za-z0-9_.-]+)\s*$/i);
      const alias = line.match(/^\s*\.h\s+([A-Za-z0-9_.-]+)\s*$/i);
      const name = include?.[1] || alias?.[1];
      if (!name) {
        if (/^\s*(?:INCLUDE\s+help|\.h)\s+/i.test(line)) unresolved.push("Unrecognized local help reference");
        output.push(line);
        continue;
      }
      const candidate = includeCandidates(resolved, name, !!alias, searchRoots).find((file) => fs.existsSync(file));
      const target = candidate ? fs.realpathSync(candidate) : null;
      if (!target || stack.has(target)) {
        output.push(line);
        unresolved.push(`${target ? "cyclic" : "unresolved"} ${alias ? "help alias" : "INCLUDE help"}: ${name}`);
        continue;
      }
      const expanded = expandHelpIncludes(target, searchRoots, stack);
      output.push(expanded.content);
      unresolved.push(...expanded.unresolved);
      for (const entry of expanded.sourceFiles) sourceFiles.set(...entry);
    }
  } finally {
    stack.delete(resolved);
  }
  return { content: output.join("\n"), unresolved: [...new Set(unresolved)], sourceFiles: [...sourceFiles],
    markers: source.split(/\r?\n/).filter(line => /^\s*(?:\{\*\s*)?\*!\s/.test(line)) };
}

// smcl2txt drops underlining. On an isolated inequality sign it denotes equality.
function smclForText(source) {
  return source.replaceAll("{ul:<}", "<=").replaceAll("{ul:>}", ">=");
}

// A few maintainer files contain plain-text SMCL directives which smcl2txt
// leaves visible. Keep example output, literal braces and line positions.
function cleanHelpText(topic, text) {
  if (!["csdid", "fcollapse", "greshape", "gquantiles", "estout"].includes(topic)) return text;
  return text.replace(/^[^\r\n]+/gm, line => {
    if (/^\s*[.>]\s/.test(line)) return line;
    return line.replace(/\{cmd (\w+)\}/g, "$1")
      .replace(/\{opt (\w+):?(\w*(?:\[\(str\)\]|\(\d+\))?)\}/g, "$1$2")
      .replace(/\{help (\w+##\w+):([^{}]+)\}/g, "$2 (help $1)")
      .replace(/^\s*\{p_end\}\s*$/, "");
  });
}

function unavailable(message) {
  return { status: "unavailable", help: null, limitations: [message] };
}

function helpResult(officialRoot, version, topic, sourceFile, rendered, reference) {
  const limitations = [...rendered.unresolved];
  if (reference) limitations.push("Local package reference only. Check the installed version before relying on its syntax.");
  const relative = path.relative(officialRoot, sourceFile).replaceAll("\\", "/");
  return {
    status: rendered.unresolved.length ? "partial" : "available",
    help: {
      command: topic,
      authority: reference ? "user-supplied package reference" : /^(?:base|updates)\//i.test(relative)
        ? "StataCorp official help from selected Stata installation"
        : "installed package help from selected Stata ado-path",
      source_kind: reference ? "local_package_help" : "live_installed_help",
      source_version: reference ? "local reference file" : version ? `Stata ${version} ado-path` : "selected Stata installation snapshot",
      source_version_markers: rendered.markers,
      source_path: sourceFile,
      source_files: rendered.sourceFiles.map(([source_path, source_sha256]) => ({ source_path, source_sha256 })),
      content_sha256: crypto.createHash("sha256").update(rendered.content, "utf8").digest("hex"),
      retrieved_at: new Date().toISOString(),
      help_topics: [path.parse(sourceFile).name],
      limitations,
      content: rendered.content,
    },
    limitations,
  };
}

// An optional directory of lawfully obtained help files is not an ado-path.
// Do not install or run package code, or replace a local hit with a newer file.
function packageReference(dir, topic) {
  if (!dir || !path.isAbsolute(dir)) return null;
  for (const ext of [".sthlp", ".hlp"]) {
    for (const folder of [dir, path.join(dir, topic[0].toLowerCase())]) {
      const file = path.join(folder, topic + ext);
      if (fs.existsSync(file) && fs.lstatSync(file).isFile()) return file;
    }
  }
  return null;
}

async function loadHelp(stata, topics, deadline, referenceDirs) {
  if (Date.now() >= deadline) throw timeoutError();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "stata-guard-help-"));
  const results = new Map();
  try {
    const locations = await locateInstalledHelp(stata, topics, workspace, deadline);
    const ado = path.join(locations.get("@root") || stataRoot(stata), "ado");
    const roots = [path.join(ado, "updates"), path.join(ado, "base")];
    const sources = new Map();
    const references = new Set();
    for (const topic of topics) {
      let source = locations.get(topic);
      if (source === "NOT_FOUND" && referenceDirs.has(topic)) {
        const reference = packageReference(referenceDirs.get(topic), topic);
        if (reference) {
          source = reference;
          locations.set(topic, source);
          references.add(topic);
        }
      }
      if (!source) {
        results.set(topic, unavailable("Live Stata help lookup returned an incomplete result."));
      } else if (source === "NOT_FOUND" || !path.isAbsolute(source) || !/\.(?:sthlp|hlp)$/i.test(source) || !fs.existsSync(source)) {
        results.set(topic, unavailable(`help ${topic} was not found on the active Stata ado-path.`));
      } else if (!sources.has(source)) {
        // Aliases can resolve to one source. Stage it once under a safe numeric name.
        try {
          const id = String(sources.size + 1);
          const expanded = expandHelpIncludes(source, roots);
          fs.writeFileSync(path.join(workspace, id + ".sthlp"), smclForText(expanded.content), "utf8");
          sources.set(source, { id, expanded });
        } catch (error) {
          results.set(topic, unavailable(error.message));
        }
      }
    }
    if (!sources.size) return results;
    const status = await runHelpStep(stata, workspace, deadline, "render", [
      `forvalues i = 1/${sources.size} {`,
      "    capture noisily translate \"`i'.sthlp\" \"`i'.txt\", translator(smcl2txt) replace header(off) logo(off) cmdnumber(off) lmargin(0) linesize(255) pagelines(0)",
      "    local translate_rc = _rc",
      "    file write guard_status \"`i'\" _tab \"`translate_rc'\" _n",
      "}",
    ]);
    for (const topic of topics) {
      if (results.has(topic)) continue;
      const source = locations.get(topic);
      const { id, expanded } = sources.get(source);
      const rc = status.get(id);
      const file = path.join(workspace, id + ".txt");
      if (rc !== "0" || !fs.existsSync(file)) {
        results.set(topic, unavailable(`Live Stata help rendering failed: translate rc=${rc ?? "missing"}.`));
        continue;
      }
      try {
        const raw = decodeHelp(fs.readFileSync(file)).trim();
        const content = cleanHelpText(path.parse(source).name, raw).trim();
        if (!content) throw new Error("The installed help renderer returned empty text.");
        const result = helpResult(ado, locations.get("@version"), topic, source, { ...expanded, content }, references.has(topic));
        if (content !== raw) result.help.extraction_note = "Residual SMCL formatting normalized. Source file unchanged.";
        results.set(topic, result);
      } catch (error) {
        results.set(topic, unavailable(error.message));
      }
    }
    return results;
  } finally {
    try {
      fs.rmSync(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Stata can briefly retain its own batch-log handle on Windows.
    }
  }
}

// Collect only requests made together. No batching delay for a single topic.
// Jobs retain the original deadline and stay serialized through process close.
function enqueueHelp(stata, topic, deadline, referenceDir) {
  let batch = pending.get(stata);
  // Simultaneous strict and reference-enabled calls must keep their own result.
  if (batch && batch.topics.includes(topic)) batch = null;
  if (!batch) {
    const topics = [];
    const references = new Map();
    queueMicrotask(() => pending.delete(stata));
    const job = queue.then(() => loadHelp(stata, topics, deadline, references));
    queue = job.catch(() => {});
    batch = { topics, job, references };
    pending.set(stata, batch);
  }
  batch.topics.push(topic);
  if (referenceDir) batch.references.set(topic, referenceDir);
  return batch.job.then((results) => results.get(topic));
}

let batchStata;
async function lookupLiveStataHelp(command, { refresh = false, referenceDir } = {}) {
  const deadline = Date.now() + TIMEOUT_MS;
  if (typeof command !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(command)) {
    throw new Error(`ABORT invalid_help_topic: ${JSON.stringify(command)}`);
  }
  // Resolve PATH once for the topics issued together, including a failed lookup.
  if (!batchStata || batchStata.config !== configuredStata()) {
    batchStata = { config: configuredStata(), executable: discoverStataPath() };
    queueMicrotask(() => { batchStata = undefined; });
  }
  const stata = batchStata.executable;
  if (!stata && process.env.STATA_EXE) {
    return unavailable("Stata not found. STATA_EXE takes precedence over STATA_PATH. Correct the absolute path or unset STATA_EXE.");
  }
  if (!stata) return unavailable("Stata not found. Set STATA_PATH to the absolute path of your Stata executable.");
  const key = `${stata}\0${command}\0${referenceDir || ""}`;
  if (refresh) cache.delete(key);
  if (inFlight.has(key)) return inFlight.get(key);
  const snapshot = cache.get(key);
  if (snapshot) {
    try {
      if (snapshot.help.source_files.every(f =>
        crypto.createHash("sha256").update(fs.readFileSync(f.source_path)).digest("hex") === f.source_sha256)) return snapshot;
    } catch {
      // A removed or replaced file requires a new ado-path lookup.
    }
    cache.delete(key);
  }
  let timer;
  const expired = new Promise((resolve) => {
    timer = setTimeout(() => resolve(unavailable(timeoutError().message)), Math.max(0, deadline - Date.now()));
  });
  const job = enqueueHelp(stata, command, deadline, referenceDir).catch((error) => unavailable(error.message)).then((result) => {
    if (Date.now() < deadline && result.status === "available") cache.set(key, result);
    return result;
  });
  const response = Promise.race([job, expired]).finally(() => clearTimeout(timer));
  inFlight.set(key, response);
  // Keep the key occupied until the actual process has closed, even if its
  // caller deadline already returned. Repeated requests must not overlap it.
  job.finally(() => { if (inFlight.get(key) === response) inFlight.delete(key); }).catch(() => {});
  return response;
}

module.exports = { lookupLiveStataHelp, expandHelpIncludes, smclForText, runStataBatch,
  discoverStataPath, findExecutable, stataRoot, packageHelpDir, cleanHelpText };
