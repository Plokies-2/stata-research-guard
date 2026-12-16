"use strict";

const test = require("node:test");
const { buildCommandEvidence } = require("../../mcp/server.cjs");
const { discoverStataPath } = require("../../mcp/live-help.cjs");

// Only tests of edition-specific content need a reference installation.
// Resolve their topics together so each test file launches one Stata batch.
const topics = new Set();
const installed = new Map();
let setup;
async function load() {
  if (!discoverStataPath() || !topics.size) return;
  const response = await buildCommandEvidence({ request: "Read installed catalogs", selected_commands: [...topics],
    help_view: "catalog", include_paper_flow: false });
  for (const row of response.command_evidence) installed.set(row.command, row);
}

function installedTest(name, commands, run) {
  for (const topic of commands) topics.add(topic);
  test(name, async t => {
    setup ??= load();
    await setup;
    for (const command of commands) {
      const row = installed.get(command);
      if (!row || (row.help_status !== "available" && row.maintainer_reference) || row.command_help?.navigation_note) {
        return t.skip(`Needs the reviewed installation of ${command}`);
      }
    }
    await run(t);
  });
}

module.exports = { installedTest };
