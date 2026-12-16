"use strict";

// Optional, user-invoked download. The MCP server never imports this script.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { packageHelpDir } = require("../mcp/live-help.cjs");
const packages = require("../data/command_help_guides.json").guides.filter(g => g.reference_url);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function filesFor(commands) {
  const files = new Map();
  for (const command of commands) {
    const guide = packages.find(g => g.command === command);
    if (!guide) throw new Error(`No package help reference for ${command}.`);
    let url = guide.reference_url;
    // SSC lists HTTP file URLs. Pin the exact bytes for both SSC and GitHub.
    if (url.startsWith("https://ideas.repec.org/")) {
      url = `http://fmwww.bc.edu/repec/bocode/${command[0]}/${command}.${command === "outreg2" ? "hlp" : "sthlp"}`;
    }
    const names = [path.posix.basename(url), ...guide.help_topics.slice(1).map(t => t + ".sthlp"),
      ...(guide.reference_includes || [])];
    for (const [i, name] of names.entries()) {
      const hash = guide.source_hashes[i];
      if (!/^\w+\.(?:i?hlp|sthlp)$/.test(name) || !hash || (files.has(name) && files.get(name).hash !== hash)) {
        throw new Error(`Invalid or conflicting package help record for ${name}.`);
      }
      files.set(name, { url: new URL(name, url).href, hash });
    }
  }
  return files;
}

async function prepareFile(dir, name, { url, hash }) {
  const file = path.join(dir, name);
  if (fs.existsSync(file)) {
    if (fs.lstatSync(file).isFile() && digest(fs.readFileSync(file)) === hash) return "present";
    throw new Error("different local file, left unchanged");
  }
  let bytes;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const parts = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 1024 * 1024) throw new Error("unexpected file size");
        parts.push(chunk);
      }
      bytes = Buffer.concat(parts);
      break;
    } catch (error) {
      if (attempt) throw error;
    }
  }
  if (digest(bytes) !== hash) throw new Error("source differs from the reviewed version, nothing saved");
  fs.writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
  return "prepared";
}

async function main(commands) {
  if (!commands.length || commands.includes("--help")) {
    console.log("Usage: node scripts/prepare_package_help.cjs COMMAND ... | --all\n" +
      "Downloads only pinned package help from the authors or SSC to " + packageHelpDir() +
      ". Check the package terms before use.\n" + packages.map(g => g.command).join(" "));
    return;
  }
  const files = filesFor(commands.length === 1 && commands[0] === "--all" ? packages.map(g => g.command) : commands);
  const dir = packageHelpDir();
  if (!path.isAbsolute(dir)) throw new Error("STATA_HELP_DIR must be absolute.");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const relative = path.relative(fs.realpathSync(path.join(__dirname, "..")), fs.realpathSync(dir));
  if (!relative.startsWith(".." + path.sep) && !path.isAbsolute(relative)) throw new Error("Choose a directory outside the plugin.");
  for (const [name, source] of files) {
    try {
      console.log(name, await prepareFile(dir, name, source));
    } catch (error) {
      console.error(name, error.message);
      process.exitCode = 1;
    }
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { filesFor, prepareFile };
