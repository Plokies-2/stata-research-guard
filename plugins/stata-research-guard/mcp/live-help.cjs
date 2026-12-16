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

function readHelpText(file) {
  const bytes = fs.readFileSync(file);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252", { fatal: true }).decode(bytes);
  }
}

function discoverStataPath() {
  const candidates = process.env.STATA_PATH ? [process.env.STATA_PATH] : [];
  if (process.platform === "win32") {
    for (const name of ["StataMP-64.exe", "StataSE-64.exe", "StataBE-64.exe", "Stata-64.exe"]) {
      candidates.push(path.join("C:\\Program Files\\Stata18", name));
    }
  } else {
    for (const name of ["stata-mp", "stata-se", "stata"]) {
      for (const directory of (process.env.PATH || "").split(path.delimiter)) {
        if (directory) candidates.push(path.join(directory, name));
      }
    }
  }
  return candidates.map((candidate) => path.resolve(candidate)).find((candidate) => {
    try {
      fs.accessSync(candidate, process.platform === "win32" ? fs.constants.F_OK : fs.constants.X_OK);
      return fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  }) || null;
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
    "version 18",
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
  for (const line of readHelpText(path.join(workspace, status)).split(/\r?\n/)) {
    const separator = line.indexOf("\t");
    if (separator > 0) rows.set(line.slice(0, separator), line.slice(separator + 1).trim());
  }
  return rows;
}

function locateInstalledHelp(stata, topics, workspace, deadline) {
  return runHelpStep(stata, workspace, deadline, "locate", [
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
  sourceFiles.set(resolved, crypto.createHash("sha256").update(fs.readFileSync(resolved)).digest("hex"));
  try {
    for (const line of readHelpText(resolved).split(/\r?\n/)) {
      const include = line.match(/^\s*INCLUDE\s+help\s+([A-Za-z0-9_.-]+)\s*$/i);
      const alias = line.match(/^\s*\.h\s+([A-Za-z0-9_.-]+)\s*$/i);
      const name = include?.[1] || alias?.[1];
      if (!name) {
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
  return { content: output.join("\n"), unresolved: [...new Set(unresolved)], sourceFiles: [...sourceFiles] };
}

// smcl2txt drops underlining. On an isolated inequality sign it denotes equality.
function smclForText(source) {
  return source.replaceAll("{ul:<}", "<=").replaceAll("{ul:>}", ">=");
}

function unavailable(message) {
  return { status: "unavailable", help: null, limitations: [message] };
}

function helpResult(stata, topic, sourceFile, rendered) {
  const limitations = [
    "This exact-topic fallback is a snapshot from the selected Stata installation, not a bundled registry entry. Refresh after changing the installation or ado-path.",
    "No bundled PDF expansion or paper example catalog is attached for an out-of-dictionary topic.",
    ...rendered.unresolved,
  ];
  const officialRoot = path.resolve(path.dirname(stata), "ado");
  const relative = path.relative(officialRoot, sourceFile).replaceAll("\\", "/");
  return {
    status: rendered.unresolved.length ? "partial" : "available",
    help: {
      command: topic,
      authority: /^(?:base|updates)\//i.test(relative)
        ? "StataCorp official help from selected Stata installation"
        : "installed package help from selected Stata ado-path",
      source_kind: "live_installed_help",
      source_version: "selected Stata installation snapshot",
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

async function loadHelp(stata, topics, deadline) {
  if (Date.now() >= deadline) throw timeoutError();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "stata-guard-help-"));
  const results = new Map();
  try {
    const locations = await locateInstalledHelp(stata, topics, workspace, deadline);
    const ado = path.join(path.dirname(stata), "ado");
    const roots = [path.join(ado, "updates"), path.join(ado, "base")];
    const sources = new Map();
    for (const topic of topics) {
      const source = locations.get(topic);
      if (!source) {
        results.set(topic, unavailable("Live Stata help lookup returned an incomplete result."));
      } else if (source === "NOT_FOUND" || !fs.existsSync(source)) {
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
        const content = readHelpText(file).trim();
        results.set(topic, helpResult(stata, topic, source, { ...expanded, content }));
      } catch (error) {
        results.set(topic, unavailable(error.message));
      }
    }
    return results;
  } finally {
    try {
      fs.rmSync(workspace, { recursive: true, force: true });
    } catch {
      // Stata can briefly retain its own batch-log handle on Windows.
    }
  }
}

// Collect only requests made together. No batching delay for a single topic.
// Jobs retain the original deadline and stay serialized through process close.
function enqueueHelp(stata, topic, deadline) {
  let batch = pending.get(stata);
  if (!batch) {
    const topics = [];
    queueMicrotask(() => pending.delete(stata));
    const job = queue.then(() => loadHelp(stata, topics, deadline));
    queue = job.catch(() => {});
    batch = { topics, job };
    pending.set(stata, batch);
  }
  batch.topics.push(topic);
  return batch.job.then((results) => results.get(topic));
}

async function lookupLiveStataHelp(command, { refresh = false } = {}) {
  const deadline = Date.now() + TIMEOUT_MS;
  if (typeof command !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(command)) {
    throw new Error(`ABORT invalid_help_topic: ${JSON.stringify(command)}`);
  }
  const stata = discoverStataPath();
  if (!stata) return unavailable("No Stata executable was found through STATA_PATH or the supported Stata installation paths.");
  const key = `${stata}\0${command}`;
  if (refresh) cache.delete(key);
  if (inFlight.has(key)) return inFlight.get(key);
  if (cache.has(key)) return cache.get(key);
  let timer;
  const expired = new Promise((resolve) => {
    timer = setTimeout(() => resolve(unavailable(timeoutError().message)), Math.max(0, deadline - Date.now()));
  });
  const job = enqueueHelp(stata, command, deadline).catch((error) => unavailable(error.message)).then((result) => {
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

module.exports = { lookupLiveStataHelp, expandHelpIncludes, smclForText, runStataBatch };
