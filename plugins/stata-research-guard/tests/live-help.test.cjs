"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const childProcess = require("node:child_process");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { lookupLiveStataHelp, expandHelpIncludes, smclForText, cleanHelpText, runStataBatch } = require("../mcp/live-help.cjs");

test("live help honors STATA_EXE ahead of STATA_PATH in a fresh process", () => {
  const file = require.resolve("../mcp/live-help.cjs");
  const actual = childProcess.execFileSync(process.execPath, ["-e",
    "process.stdout.write(require(process.argv[1]).discoverStataPath())", file], {
    encoding: "utf8", env: { ...process.env, STATA_EXE: process.execPath, STATA_PATH: "missing" },
  });
  assert.equal(actual, fs.realpathSync(process.execPath));
});

test("a bad STATA_EXE explains why STATA_PATH is ignored and how to use it", () => {
  const file = require.resolve("../mcp/live-help.cjs");
  const missing = path.join(__dirname, "missing-stata");
  const lookup = (STATA_EXE, STATA_PATH) => JSON.parse(childProcess.execFileSync(process.execPath, ["-e",
    "require(process.argv[1]).lookupLiveStataHelp('regress').then(x => console.log(JSON.stringify(x)))", file],
    { encoding: "utf8", env: { ...process.env, STATA_EXE, STATA_PATH } }));
  const conflict = lookup(missing, process.execPath);
  assert.equal(conflict.status, "unavailable");
  assert.match(conflict.limitations[0], /STATA_EXE.*STATA_PATH.*unset STATA_EXE/);
  assert.ok(!conflict.limitations[0].includes(missing));
  const fallback = lookup("", missing);
  assert.match(fallback.limitations[0], /STATA_PATH.*absolute path/);
  assert.doesNotMatch(fallback.limitations[0], /STATA_EXE/);
});

function workspace(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guard-live-help-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("help expansion retains repeated fragments, aliases, and Windows-1252 source text", (t) => {
  const directory = workspace(t);
  const root = path.join(directory, "topic.sthlp");
  fs.writeFileSync(root, "Before\nINCLUDE help fragment\nBetween\nINCLUDE help fragment\n.h linked\nAfter");
  fs.writeFileSync(path.join(directory, "fragment.ihlp"), "Original fragment");
  fs.writeFileSync(path.join(directory, "linked.hlp"), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
  const result = expandHelpIncludes(root);
  assert.equal(result.content, "Before\nOriginal fragment\nBetween\nOriginal fragment\ncafé\nAfter");
  assert.deepEqual(result.unresolved, []);
  assert.equal(result.sourceFiles.length, 3);
});

test("inclusive bounds survive text rendering without changing the original SMCL or source hash", (t) => {
  const directory = workspace(t);
  const root = path.join(directory, "topic.sthlp");
  const source = "a {ul:<} x {ul:<} b, z {ul:>} . and n {ul:<} y < n + 1; {ul:word} x > y";
  fs.writeFileSync(root, "INCLUDE help limits");
  fs.writeFileSync(path.join(directory, "limits.ihlp"), source);
  const expanded = expandHelpIncludes(root);
  assert.equal(smclForText(expanded.content), "a <= x <= b, z >= . and n <= y < n + 1; {ul:word} x > y");
  assert.equal(expanded.content, source);
  assert.equal(expanded.sourceFiles[1][1], require("node:crypto").createHash("sha256").update(source).digest("hex"));
});

test("cyclic and missing help references retain the original directive and report it", (t) => {
  const directory = workspace(t);
  const root = path.join(directory, "topic.sthlp");
  fs.writeFileSync(root, "Start\nINCLUDE help fragment\nINCLUDE help absent\nEnd");
  fs.writeFileSync(path.join(directory, "fragment.ihlp"), "Fragment\n.h topic");
  const result = expandHelpIncludes(root);
  assert.equal(result.content, "Start\nFragment\n.h topic\nINCLUDE help absent\nEnd");
  assert.deepEqual(result.unresolved, ["cyclic help alias: topic", "unresolved INCLUDE help: absent"]);
});

test("leftover SMCL is cleaned without rewriting examples, unrelated braces or help about SMCL", () => {
  const text = "Use {cmd one} or {opt al:pha[(str)]} in {group}.\r\n{p_end}\r\n. display \"{cmd text}\"";
  assert.equal(cleanHelpText("csdid", text), "Use one or alpha[(str)] in {group}.\r\n\r\n. display \"{cmd text}\"");
  assert.equal(cleanHelpText("smcl", text), text);
});

test("help expansion preserves a source chain longer than eight includes", (t) => {
  const directory = workspace(t);
  for (let index = 0; index < 12; index++) {
    fs.writeFileSync(path.join(directory, `part${index}.ihlp`), index === 11 ? "Last original section" : `INCLUDE help part${index + 1}`);
  }
  const result = expandHelpIncludes(path.join(directory, "part0.ihlp"));
  assert.equal(result.content, "Last original section");
  assert.deepEqual(result.unresolved, []);
});

test("help expansion searches supplied official roots recursively after source-local references", (t) => {
  const directory = workspace(t);
  const sourceDir = path.join(directory, "package", "r");
  const updates = path.join(directory, "ado", "updates");
  const base = path.join(directory, "ado", "base");
  for (const folder of [sourceDir, path.join(updates, "s"), path.join(base, "s"), path.join(base, "n")]) {
    fs.mkdirSync(folder, { recursive: true });
  }
  const root = path.join(sourceDir, "topic.sthlp");
  fs.writeFileSync(root, "Before\nINCLUDE help shared\nINCLUDE help shared\nINCLUDE help local\nINCLUDE help absent\nAfter");
  fs.writeFileSync(path.join(updates, "s", "shared.ihlp"), "Updated fragment\nINCLUDE help nested");
  fs.writeFileSync(path.join(base, "s", "shared.ihlp"), "Older fragment");
  fs.writeFileSync(path.join(base, "n", "nested.ihlp"), "Nested original fragment");
  fs.writeFileSync(path.join(sourceDir, "local.ihlp"), "Package fragment");
  fs.writeFileSync(path.join(updates, "local.ihlp"), "Official fragment");
  const result = expandHelpIncludes(root, [updates, base]);
  assert.equal(result.content, "Before\nUpdated fragment\nNested original fragment\nUpdated fragment\nNested original fragment\nPackage fragment\nINCLUDE help absent\nAfter");
  assert.deepEqual(result.unresolved, ["unresolved INCLUDE help: absent"]);
  assert.deepEqual(result.sourceFiles.map(([file]) => file), [
    root, path.join(updates, "s", "shared.ihlp"), path.join(base, "n", "nested.ihlp"), path.join(sourceDir, "local.ihlp"),
  ].map((file) => fs.realpathSync(file)));
});

test("failed and partial help retries recover; success is cached, refreshed, and concurrent calls are deduplicated", async (t) => {
  const directory = workspace(t);
  const executable = path.join(directory, "stata-test");
  fs.writeFileSync(executable, "");
  fs.chmodSync(executable, 0o755);
  const previousPath = process.env.STATA_PATH;
  process.env.STATA_PATH = executable;
  t.after(() => {
    if (previousPath === undefined) delete process.env.STATA_PATH;
    else process.env.STATA_PATH = previousPath;
  });
  const source = path.join(directory, "fixture.sthlp");
  fs.writeFileSync(source, "Original help body");
  const broken = path.join(directory, "broken.sthlp");
  fs.writeFileSync(broken, "Cannot translate");
  const translations = [];
  let missing = true;
  let launches = 0;
  let active = 0;
  let maximumActive = 0;
  t.mock.method(childProcess, "spawn", (_executable, args, options) => {
    assert.equal(options.windowsHide, true);
    launches++;
    active++;
    maximumActive = Math.max(maximumActive, active);
    const child = new EventEmitter();
    child.kill = () => { setImmediate(() => child.emit("close", null, "SIGKILL")); return true; };
    setImmediate(() => {
      const stage = path.basename(args[2], ".do");
      const script = fs.readFileSync(path.join(options.cwd, args[2]), "utf8");
      const status = [];
      if (stage === "locate") {
        const topics = script.match(/foreach topic in (.+) \{/)[1].split(" ");
        for (const topic of topics) {
          const file = topic === "guardbroken" ? broken : source;
          status.push(topic + "\t" + (missing || topic === "guardabsent" ? "NOT_FOUND" : file));
        }
      } else {
        for (const file of fs.readdirSync(options.cwd).filter((name) => name.endsWith(".sthlp"))) {
          const id = path.parse(file).name;
          assert.match(id, /^\d+$/);
          const content = fs.readFileSync(path.join(options.cwd, file), "utf8");
          const rc = content === "Cannot translate" ? 601 : 0;
          if (!rc) fs.writeFileSync(path.join(options.cwd, id + ".txt"), content);
          status.push(id + "\t" + rc);
        }
        translations.push(status.length);
      }
      fs.writeFileSync(path.join(options.cwd, stage + ".status"), status.join("\r\n") + "\r\n");
      setTimeout(() => fs.writeFileSync(path.join(options.cwd, stage + ".done"), ""), 5);
      active--;
      child.emit("close", 0, null);
    });
    return child;
  });
  assert.equal((await lookupLiveStataHelp("guardfixture")).status, "unavailable");
  assert.equal(launches, 1);
  missing = false;
  const [first, duplicate] = await Promise.all([
    lookupLiveStataHelp("guardfixture"), lookupLiveStataHelp("guardfixture"),
  ]);
  assert.deepEqual(first, duplicate);
  assert.equal(first.help.content, "Original help body");
  assert.equal(first.status, "available");
  assert.equal(launches, 3);
  await lookupLiveStataHelp("guardfixture");
  assert.equal(launches, 3);
  fs.writeFileSync(source, "Changed original body\nINCLUDE help missing_fragment");
  const partial = await lookupLiveStataHelp("guardfixture", { refresh: true });
  assert.equal(partial.status, "partial");
  assert.match(partial.help.content, /INCLUDE help missing_fragment/);
  assert.equal(launches, 5);
  const officialFragment = path.join(directory, "ado", "base", "m", "missing_fragment.ihlp");
  fs.mkdirSync(path.dirname(officialFragment), { recursive: true });
  fs.writeFileSync(officialFragment, "Recovered original fragment");
  const recovered = await lookupLiveStataHelp("guardfixture");
  assert.equal(recovered.status, "available");
  assert.equal(recovered.help.content, "Changed original body\nRecovered original fragment");
  assert.ok(recovered.help.source_files.some((file) => file.source_path === fs.realpathSync(officialFragment)));
  assert.equal(launches, 7);
  const together = await Promise.all(["guardotherone", "guardabsent", "guardbroken", "guardothertwo", "_guardfixture"]
    .map(topic => lookupLiveStataHelp(topic)));
  assert.equal(launches, 9);
  assert.equal(translations.at(-1), 2);
  assert.deepEqual(together.map(r => r.status), ["available", "unavailable", "unavailable", "available", "available"]);
  assert.match(together[1].limitations[0], /guardabsent was not found/);
  assert.match(together[2].limitations[0], /translate rc=601/);
  assert.equal(together[3].help.command, "guardothertwo");
  assert.equal(together[4].help.command, "_guardfixture");
  assert.equal(together[0].help.content_sha256, together[3].help.content_sha256);
  fs.writeFileSync(broken, "Recovered second topic");
  const retry = lookupLiveStataHelp("guardbroken");
  await Promise.resolve();
  const next = lookupLiveStataHelp("guardotherone", { refresh: true });
  assert.equal((await retry).help.content, "Recovered second topic");
  assert.equal((await next).status, "available");
  assert.equal(launches, 13);
  assert.equal(maximumActive, 1);

  // A missing topic can use a local text file. The same simultaneous request
  // restricted to Stata's own search path must remain a miss.
  const referenceDir = path.join(directory, "references");
  fs.mkdirSync(path.join(referenceDir, "g"), { recursive: true });
  const local = path.join(referenceDir, "g", "guardabsent.hlp");
  fs.writeFileSync(local, "Supplied locally");
  const [fallback, strict] = await Promise.all([
    lookupLiveStataHelp("guardabsent", { referenceDir }), lookupLiveStataHelp("guardabsent"),
  ]);
  assert.equal(fallback.help.source_kind, "local_package_help");
  assert.equal(fallback.help.content, "Supplied locally");
  assert.equal(strict.status, "unavailable");
  fs.writeFileSync(local, "New reference");
  assert.equal((await lookupLiveStataHelp("guardabsent", { referenceDir })).help.content, "New reference");
  fs.writeFileSync(local, Buffer.from([0, 1, 2]));
  const bad = await lookupLiveStataHelp("guardabsent", { referenceDir });
  assert.equal(bad.status, "unavailable");
  assert.match(bad.limitations[0], /text help/);
  fs.writeFileSync(path.join(referenceDir, "guardotherone.sthlp"), "Not installed");
  assert.equal((await lookupLiveStataHelp("guardotherone", { referenceDir })).help.source_kind, "live_installed_help");
});

test("optional preparation downloads only pinned package text, never commands or Stata includes", async t => {
  const { filesFor, prepareFile } = require("../scripts/prepare_package_help.cjs");
  const guides = require("../data/command_help_guides.json").guides;
  const files = filesFor(guides.filter(g => g.reference_url).map(g => g.command));
  assert.ok(files.has("ddml_install_ref_auth.ihlp") && files.has("gstats_transform.sthlp"));
  assert.ok(!files.has("displayopts_list.ihlp"));
  assert.throws(() => filesFor(["regress"]), /No package/);
  assert.throws(() => filesFor(["../external"]), /No package/);
  for (const [name, { url, hash }] of files) {
    assert.ok(url.endsWith("/" + name));
    assert.match(url, /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[a-f0-9]{40}\/|^http:\/\/fmwww\.bc\.edu\/repec\/bocode\//);
    assert.match(hash, /^[0-9a-f]{64}$/);
  }
  const dir = workspace(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("Reviewed text"));
  const file = path.join(dir, "item.sthlp");
  const fixture = { url: "https://example.invalid/item.sthlp", hash: require("node:crypto").createHash("sha256").update("Reviewed text").digest("hex") };
  await assert.rejects(prepareFile(dir, "item.sthlp", { ...fixture, hash: "0".repeat(64) }), /nothing saved/);
  assert.ok(!fs.existsSync(file));
  assert.equal(await prepareFile(dir, "item.sthlp", fixture), "prepared");
  assert.equal(await prepareFile(dir, "item.sthlp", fixture), "present");
  fs.writeFileSync(file, "My local version");
  await assert.rejects(prepareFile(dir, "item.sthlp", fixture), /left unchanged/);
  assert.equal(fs.readFileSync(file, "utf8"), "My local version");
  assert.equal(fetch.mock.callCount(), 2);
});

test("installed help resolves Stata aliases and preserves the selected command", async (t) => {
  const stata = process.env.STATA_PATH || "C:\\Program Files\\Stata18\\StataMP-64.exe";
  if (!fs.existsSync(stata)) return t.skip("Stata is unavailable");
  const { buildCommandEvidence } = require("../mcp/server.cjs");
  const result = await buildCommandEvidence({
    request: "Check weighted groups and cut points", selected_commands: ["xtile", "_pctile", "pctile"],
    help_source: "installed", help_view: "full", include_paper_flow: false,
  });
  const rows = result.command_evidence;
  assert.deepEqual(rows.map(row => row.command), ["xtile", "_pctile", "pctile"]);
  for (const row of rows) {
    assert.equal(row.help_status, "available", JSON.stringify(row.limitations));
    assert.equal(row.help_topic, "pctile");
    assert.deepEqual(row.command_help.help_topics, ["pctile"]);
    assert.match(row.command_help.content, /xtile[\s\S]*nquantiles/i);
    assert.equal(row.command_help.source_path, rows[2].command_help.source_path);
    assert.equal(row.command_help.content_sha256, rows[2].command_help.content_sha256);
  }
  const absent = await lookupLiveStataHelp("guard_topic_does_not_exist");
  assert.equal(absent.status, "unavailable");
  assert.equal(absent.help, null);
});

test("live help renders under TEMP paths containing braces and spaces", async (t) => {
  if (process.platform !== "win32") return t.skip("Windows Stata command-line regression");
  const stata = process.env.STATA_PATH || "C:\\Program Files\\Stata18\\StataMP-64.exe";
  if (!fs.existsSync(stata)) return t.skip("Stata 18 is unavailable");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "guard-{temp}-"));
  const previous = { TEMP: process.env.TEMP, TMP: process.env.TMP, STATA_PATH: process.env.STATA_PATH };
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  process.env.STATA_PATH = stata;
  for (const name of ["nested{temp}", "nested {temp}"]) {
    const temp = path.join(directory, name);
    fs.mkdirSync(temp);
    process.env.TEMP = temp;
    process.env.TMP = temp;
    const result = await lookupLiveStataHelp("anova", { refresh: true });
    assert.equal(result.status, "available", result.limitations.join("; "));
    assert.equal(result.help.source_kind, "live_installed_help");
    assert.match(result.help.content, /Analysis of variance and covariance/i);
  }
});

test("the batch runner allows event-loop progress and reports process failure and deadline expiry", async (t) => {
  const directory = workspace(t);
  const marker = path.join(directory, "complete.txt");
  const originalSpawn = childProcess.spawn;
  let behavior = "success";
  t.mock.method(childProcess, "spawn", (_executable, _args, options) => {
    assert.equal(options.windowsHide, true);
    const script = behavior === "success"
      ? "setTimeout(() => require('node:fs').writeFileSync(process.argv[1], 'done'), 150)"
      : behavior === "failure" ? "process.exit(7)" : "setTimeout(() => {}, 60000)";
    return originalSpawn(process.execPath, ["-e", script, marker], options);
  });
  let ticks = 0;
  const interval = setInterval(() => ticks++, 10);
  t.after(() => clearInterval(interval));
  await runStataBatch("unused", "unused", directory, marker, Date.now() + 5000);
  assert.ok(ticks > 0);
  assert.equal(fs.readFileSync(marker, "utf8"), "done");
  behavior = "failure";
  await assert.rejects(runStataBatch("unused", "unused", directory, marker, Date.now() + 5000), /code 7/);
  behavior = "timeout";
  await assert.rejects(runStataBatch("unused", "unused", directory, marker, Date.now() + 100), /55-second budget/);
});
