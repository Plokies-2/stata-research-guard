"use strict";

// For protocol tests only. Actual Stata rendering and local PDFs have
// separate integration tests. No help text is stored in the fixtures.
const server = require("../../mcp/server.cjs");
const sources = {
  liveHelpLookup: async topic => ({
    status: "available", limitations: [],
    help: {
      command: topic, help_topics: [topic], content: "Local syntax for " + topic,
      source_kind: "live_installed_help", source_version: "test installation",
      source_files: [{ source_path: topic + ".sthlp", source_sha256: "0".repeat(64) }],
    },
  }),
  readManual: async guide => ({
    command: guide.command, expanded_documentation_status: "available",
    content: "Local manual for " + guide.components[0].entry_title,
  }),
};

module.exports = {
  buildCommandEvidence: (args, overrides) => server.buildCommandEvidence(args, { ...sources, ...overrides }),
  dispatch: message => server.dispatch(message, sources),
};
