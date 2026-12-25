"use strict";

const { commandName, subcommandName } = require("../hooks/stata-statements.cjs");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const crypto = require("node:crypto");
const { lookupLiveStataHelp, packageHelpDir } = require("./live-help.cjs");
const { manualReader, manualSummary } = require("./local-manual.cjs");
const { deliverHelp } = require("./help-sections.cjs");

const PLUGIN_ROOT = path.resolve(__dirname, "..");
const DATA_ROOT = path.join(PLUGIN_ROOT, "data");
const REGISTRY_PATH = path.join(DATA_ROOT, "command_registry.json");
const COMMAND_HELP_GUIDES_PATH = path.join(DATA_ROOT, "command_help_guides.json");
const EXPANDED_COMMAND_GUIDES_PATH = path.join(DATA_ROOT, "expanded_command_guides.json");
const PAPER_PROFILES_PATH = path.join(DATA_ROOT, "paper_example_profiles.jsonl");
const PAPER_BLOCKS_PATH = path.join(DATA_ROOT, "high_quality_paper_blocks.jsonl");
const PAPER_OCCURRENCES_PATH = path.join(DATA_ROOT, "paper_usage_occurrences.jsonl");
const PAPER_EXECUTION_CONTEXTS_PATH = path.join(DATA_ROOT, "paper_execution_contexts.jsonl");
const GENERAL_RULES_PATH = path.join(
  PLUGIN_ROOT,
  "skills",
  "stata-replication-workflow",
  "references",
  "general-rules.md",
);
const GENERAL_RULES_SOURCE_PATH = "skills/stata-replication-workflow/references/general-rules.md";
const EXACT_HELP_TOPIC = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Navigation threshold for the combined response, never a text truncation limit.
const HELP_RESPONSE_CHARACTER_THRESHOLD = 48000;
// A method can begin with a digit (2sls). Only registered names below are resolved.
const STATA_COMMAND_WORDS = /^[A-Za-z][A-Za-z0-9_]*(?: [A-Za-z0-9][A-Za-z0-9_]*)+$/;
const LIVE_HELP_TOPIC_ALIASES = new Map([
  ["global", "macro"],
  ["local", "macro"],
  ["tempfile", "macro"],
  ["tempname", "macro"],
  ["postfile", "post"],
  ["postclose", "post"],
  ["postutil", "post"],
  ["mvdecode", "mvencode"],
  ["keep", "drop"],
  ["restore", "preserve"],
  ["cond", "f_cond"],
  ["floor", "f_floor"],
  ["inlist", "f_inlist"],
  ["inrange", "f_inrange"],
  ["missing", "f_missing"],
  ["twoway_line", "line"],
  ["twoway_scatter", "scatter"],
  ["confirm_file", "confirm"],
  ["confirm_variable", "confirm"],
  ["confirm_numeric_variable", "confirm"],
  ["confirm_string_variable", "confirm"],
  ["_rc", "capture"],
  ["ivregress_2sls", "ivregress"],
  ["ivregress_gmm", "ivregress"],
  ["ivregress_liml", "ivregress"],
  // Identity entries also admit the known spaced command spelling.
  ["estat_firststage", "estat_firststage"],
  ["estat_endogenous", "estat_endogenous"],
  ["estat_overid", "estat_overid"],
  ["estat_weakrobust", "estat_weakrobust"],
  ["estat_ic", "estat_ic"],
  ["estat_vif", "estat_vif"],
  ["estat_hettest", "estat_hettest"],
  ["estat_summarize", "estat_summarize"],
  ["estat_ovtest", "estat_ovtest"],
  ["estat_ptrends", "estat_ptrends"],
  ["estat_trendplots", "estat_trendplots"],
  ["estimates_save", "estimates_save"],
  ["estimates_use", "estimates_save"],
  ["estimates_esample", "estimates_save"],
  ["estimates_store", "estimates_store"],
  ["estimates_restore", "estimates_store"],
  ["estimates_query", "estimates_store"],
  ["estimates_dir", "estimates_store"],
  ["estimates_drop", "estimates_store"],
  ["estimates_clear", "estimates_store"],
  ["estimates_table", "estimates_table"],
  ["estimates_title", "estimates_title"],
  ["estimates_describe", "estimates_describe"],
  ["estimates_notes", "estimates_notes"],
  ["estimates_replay", "estimates_replay"],
  ["collect_create", "collect_create"],
  ["collect_set", "collect_set"],
  ["collect_dims", "collect_dims"],
  ["collect_levelsof", "collect_levelsof"],
  ["collect_stars", "collect_stars"],
  ["collect_preview", "collect_preview"],
  ["collect_get", "collect_get"],
  ["collect_recode", "collect_recode"],
  ["collect_notes", "collect_notes"],
  ["collect_export", "collect_export"],
  ["collect_layout", "collect_layout"],
  ["collect_label", "collect_label"],
  ["collect_label_dim", "collect_label"],
  ["collect_label_levels", "collect_label"],
  ["collect_label_save", "collect_label"],
  ["collect_label_use", "collect_label"],
  ["collect_label_drop", "collect_label"],
  ["collect_label_list", "collect_label"],
  ["collect_style_cell", "collect_style_cell"],
  ["collect_style_clear", "collect_style_clear"],
  ["collect_style_column", "collect_style_column"],
  ["collect_style_row", "collect_style_row"],
  ["collect_style_header", "collect_style_header"],
  ["collect_style_showbase", "collect_style_showbase"],
  ["collect_style_showempty", "collect_style_showempty"],
  ["collect_style_showomit", "collect_style_showomit"],
  ["frame_change", "frame_change"],
  ["frame_copy", "frame_copy"],
  ["frame_create", "frame_create"],
  ["frame_drop", "frame_drop"],
  ["frame_post", "frame_post"],
  ["frame_prefix", "frame_prefix"],
  ["frame_put", "frame_put"],
  ["frame_pwf", "frame_pwf"],
  ["frame_rename", "frame_rename"],
  ["frames_describe", "frames_describe"],
  ["frames_dir", "frames_dir"],
  ["frames_intro", "frames_intro"],
  ["frames_reset", "frames_reset"],
  ["frames_save", "frames_save"],
  ["frames_use", "frames_use"],
  ["by_option", "by_option"],
  ["graph_by", "graph_by"],
  ["graph_bar", "graph_bar"],
  ["graph_export", "graph_export"],
  ["graph_combine", "graph_combine"],
  ["graph_save", "graph_save"],
  ["tabulate_oneway", "tabulate_oneway"],
  ["tabulate_twoway", "tabulate_twoway"],
  ["twoway_area", "twoway_area"],
  ["twoway_bar", "twoway_bar"],
  ["rcap", "twoway_rcap"],
  ["twoway_connected", "twoway_connected"],
  ["twoway_lfit", "twoway_lfit"],
  ["twoway_rarea", "twoway_rarea"],
  ["twoway_rcap", "twoway_rcap"],
  ["xl", "mf_xl"],
  ["axis_label_options", "axis_label_options"],
  ["axis_scale_options", "axis_scale_options"],
  ["axis_title_options", "axis_title_options"],
  ["axis_choice_options", "axis_choice_options"],
  ["legend_options", "legend_options"],
  ["title_options", "title_options"],
  ["region_options", "region_options"],
  ["twoway_options", "twoway_options"],
  ["set_scheme", "set_scheme"],
  ["matrix_define", "matrix_define"],
  ["matrix_functions", "matrix_functions"],
  ["macro_lists", "macro_lists"],
  ["matrix_rownames", "matrix_rownames"],
]);

function readUtf8(file) {
  return new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
}

function readJson(file) {
  return JSON.parse(readUtf8(file));
}

function readJsonl(file) {
  return readUtf8(file).split(/\r?\n/).filter((line) => line.trim()).map((line, index) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      throw new Error(`${path.basename(file)}:${index + 1}: ${error.message}`);
    }
  });
}

function groupBy(rows, key) {
  const result = new Map();
  for (const row of rows) {
    const value = row?.[key];
    if (!result.has(value)) result.set(value, []);
    result.get(value).push(row);
  }
  return result;
}

// Each host sets STATA_GUARD_HOST so the server reports its matching plugin build.
function resolvePluginMetadataPath() {
  const host = process.env.STATA_GUARD_HOST;
  const candidates = host === "claude"
    ? [".claude-plugin/plugin.json", "plugin.json"]
    : host === "gemini" || host === "antigravity"
      ? ["plugin.json", ".codex-plugin/plugin.json"]
      : [".codex-plugin/plugin.json", "plugin.json"];
  const found = candidates.find((relative) => fs.existsSync(path.join(PLUGIN_ROOT, relative)));
  return path.join(PLUGIN_ROOT, found || candidates[0]);
}

const pluginMetadata = readJson(resolvePluginMetadataPath());
const registry = readJson(REGISTRY_PATH);
const commandsByName = new Map(registry.commands.map((row) => [row.command, row]));

const helpGuideIndex = readJson(COMMAND_HELP_GUIDES_PATH);
const helpGuidesByCommand = new Map(helpGuideIndex.guides.map((row) => [row.command, row]));
const helpSectionsByCommand = new Map(readJson(path.join(DATA_ROOT, "command_help_sections.json")).guides.map((row) => [row.command, row]));
const liveSectionsByTopic = new Map(readJson(path.join(DATA_ROOT, "live_help_sections.json")).guides.map((row) => [row.topic, row]));
const workflowNotes = readJson(path.join(DATA_ROOT, "command_workflow_notes.json"));

const expandedGuideIndex = readJson(EXPANDED_COMMAND_GUIDES_PATH);
const expandedGuidesByCommand = new Map(expandedGuideIndex.guides.map((row) => [row.command, row]));
const expandedSectionsByCommand = new Map(readJson(path.join(DATA_ROOT, "expanded_help_sections.json")).guides.map((row) => [row.command, row]));

const paperProfiles = readJsonl(PAPER_PROFILES_PATH);
const profilesById = new Map(paperProfiles.map((row) => [row.block_id, row]));
const profilesByCommand = groupBy(paperProfiles, "focus_command");
const paperFlows = new Map(Object.entries(readJson(path.join(DATA_ROOT, "paper_flows.json"))));
const paperLicensesByDoi = new Map(readJson(path.join(DATA_ROOT, "paper_source_licenses.json")).sources
  .map((source) => [source.repository_doi.toLowerCase(), source]));
let blocksById, occurrencesById, executionContextsByBlock;

function loadPaperDetails() {
  if (blocksById) return;
  const blocks = new Map(readJsonl(PAPER_BLOCKS_PATH).map((row) => [row.block_id, row]));
  const occurrences = new Map(readJsonl(PAPER_OCCURRENCES_PATH).map((row) => [row.occurrence_id, row]));
  const contexts = fs.existsSync(PAPER_EXECUTION_CONTEXTS_PATH) ? readJsonl(PAPER_EXECUTION_CONTEXTS_PATH) : [];
  blocksById = blocks;
  occurrencesById = occurrences;
  executionContextsByBlock = groupBy(contexts, "parent_block_id");
}

// This one stored run contains 510 nuisance-coefficient rows.  These exact,
// manually chosen source ranges retain the output header, focal coefficient,
// and endogenous-variable footer.  There is no automatic size truncation.
const CURATED_LOG_RANGES = new Map([
  [
    "ooe--isolated-fresh-run--manual-block-084--a8f9001897094243b29824cf764bbdf09651a5c6371d5274d992a7da43c0b082",
    [
      { source_span_id: "log-span-002", start: 473, end: 482 },
      { source_span_id: "log-span-002", start: 992, end: 994 },
    ],
  ],
]);

function mainRules(knownHash) {
  const content = readUtf8(GENERAL_RULES_PATH);
  const sha256 = sha256Text(content);
  return {
    source_path: GENERAL_RULES_SOURCE_PATH,
    sha256,
    ...(knownHash === sha256 ? { unchanged: true } : { content }),
  };
}

function compactCommandDictionary() {
  return registry.commands.map(({ command, family_id, stages, role }) => ({
    command,
    family_id,
    stages,
    role,
  }));
}

function selectedHelpTopic(command) {
  // Resolve only the command word. The normal topic validator still checks the
  // subcommand and supplies the canonical key for help, manuals and paper flows.
  if (typeof command === "string" && (EXACT_HELP_TOPIC.test(command) || STATA_COMMAND_WORDS.test(command))) {
    const words = command.split(" ");
    words[0] = commandName(words[0]);
    if (words.length > 1) words[1] = subcommandName(words[0], words[1]);
    const canonical = words.join(" ");
    if (canonical !== command) {
      const { resolved } = selectedHelpTopic(canonical);
      return { requested: command, resolved,
        normalization: { requested: command, resolved, reason: "stata_command_abbreviation" } };
    }
  }
  if (typeof command === "string" && EXACT_HELP_TOPIC.test(command)) {
    return { requested: command, resolved: command, normalization: null };
  }
  if (command === "xl()") {
    const resolved = "mf_xl";
    return { requested: command, resolved,
      normalization: { requested: command, resolved, reason: "mata_class_help_topic" } };
  }
  // Stata's function topics have the f_ prefix. An empty pair of parentheses
  // distinguishes a function such as missing() from a command or an argument.
  if (typeof command === "string" && /^[A-Za-z_]\w*\(\)$/.test(command)) {
    const resolved = "f_" + command.slice(0, -2);
    return { requested: command, resolved,
      normalization: { requested: command, resolved, reason: "function_help_topic" } };
  }
  if (typeof command === "string" && STATA_COMMAND_WORDS.test(command)) {
    const resolved = command.replaceAll(" ", "_");
    // Stata help uses "<estimator> postestimation" for the corresponding single topic.
    const postestimation = /^\w+ postestimation$/.test(command);
    if (commandsByName.has(resolved) || LIVE_HELP_TOPIC_ALIASES.has(resolved) || postestimation) {
      return {
        requested: command,
        resolved,
        normalization: {
          requested: command,
          resolved,
          reason: postestimation ? "postestimation_help_topic"
            : commandsByName.has(resolved) ? "registered_multiword_command" : "known_multiword_help_topic",
        },
      };
    }
  }
  throw new Error(`invalid_argument: invalid_help_topic: ${JSON.stringify(command)}`
    + "\nUse an exact help topic such as graph_export, matrix_rownames, or _ms_omit_info, without arguments or options. Known spaced command names are normalized explicitly; other names are not guessed.");
}

function selectedCommandsFrom(args) {
  if (!Array.isArray(args.selected_commands) || args.selected_commands.length === 0) {
    throw new Error("invalid_argument: empty_command_selection: selected_commands must be a non-empty array of exact command topics");
  }
  const seen = new Set();
  const selectedCommands = [];
  const topicNormalizations = [];
  for (const command of args.selected_commands) {
    const topic = selectedHelpTopic(command);
    if (seen.has(topic.resolved)) {
      throw new Error(`invalid_argument: duplicate_selected_command: ${JSON.stringify(topic.resolved)}`);
    }
    seen.add(topic.resolved);
    selectedCommands.push(topic.resolved);
    if (topic.normalization) topicNormalizations.push(topic.normalization);
  }
  return { selectedCommands, topicNormalizations };
}

function selectedBlockIdsFrom(args) {
  if (!Array.isArray(args.selected_block_ids) || args.selected_block_ids.length === 0) {
    throw new Error("invalid_argument: empty_paper_block_selection: selected_block_ids must be a non-empty array of exact catalog IDs");
  }
  const seen = new Set();
  for (const blockId of args.selected_block_ids) {
    if (typeof blockId !== "string" || !profilesById.has(blockId)) {
      throw new Error(`invalid_argument: paper_block_not_in_catalog: ${JSON.stringify(blockId)}`);
    }
    if (seen.has(blockId)) {
      throw new Error(`invalid_argument: duplicate_paper_block_id: ${JSON.stringify(blockId)}`);
    }
    seen.add(blockId);
  }
  return [...args.selected_block_ids];
}

function optionalSelectedBlockIdsFrom(args) {
  if (!Object.prototype.hasOwnProperty.call(args, "selected_block_ids")) return [];
  if (Array.isArray(args.selected_block_ids) && args.selected_block_ids.length === 0) return [];
  return selectedBlockIdsFrom(args);
}

function optionalExpandedCommandsFrom(args, selectedCommands) {
  if (!Object.prototype.hasOwnProperty.call(args, "expanded_commands")) return [];
  if (!Array.isArray(args.expanded_commands)) {
    throw new Error("invalid_argument: invalid_expanded_command_selection: expanded_commands must be an array of exact selected command keys");
  }
  if (args.expanded_commands.length === 0) return [];
  const seen = new Set();
  const expandedCommands = [];
  for (const command of args.expanded_commands) {
    const topic = selectedHelpTopic(command);
    if (!commandsByName.has(topic.resolved)) {
      throw new Error(`invalid_argument: expanded_command_not_registered: ${JSON.stringify(topic.resolved)}`);
    }
    if (seen.has(topic.resolved)) {
      throw new Error(`invalid_argument: duplicate_expanded_command: ${JSON.stringify(topic.resolved)}`);
    }
    if (!selectedCommands.includes(topic.resolved)) {
      throw new Error(`invalid_argument: expanded_command_not_selected: ${JSON.stringify(topic.resolved)}`);
    }
    seen.add(topic.resolved);
    expandedCommands.push(topic.resolved);
  }
  return expandedCommands;
}

// Commands and their section keys share a spelling. Reject conflicting aliases.
function commandHelpMap(selection, field) {
  const result = Object.create(null);
  for (const [name, value] of Object.entries(selection)) {
    const key = selectedHelpTopic(name).resolved;
    if (Object.hasOwn(result, key)) throw new Error("duplicate " + field + " command: " + key);
    result[key] = value;
  }
  return result;
}

function validateArguments(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("arguments must be an object");
  }
  if (typeof args.request !== "string" || !args.request.trim()) {
    throw new Error("request must be a non-empty string");
  }

  const hasCommands = Object.prototype.hasOwnProperty.call(args, "selected_commands");
  const hasBlocks = Object.prototype.hasOwnProperty.call(args, "selected_block_ids");
  const hasExpanded = Object.prototype.hasOwnProperty.call(args, "expanded");
  if (hasExpanded && args.expanded !== true) {
    throw new Error("invalid_argument: invalid_phase_arguments: expanded must be true when supplied");
  }
  const phase = hasExpanded ? "expanded_context" : hasCommands ? "selected_command_evidence" : "discovery";
  const allowed = phase === "discovery"
    ? new Set(["request", "known_rules_sha256"])
    : phase === "selected_command_evidence"
      ? new Set(["request", "selected_commands", "known_rules_sha256", "known_help_foundations", "help_find", "help_view", "help_sections", "refresh_live_help", "include_paper_catalog", "include_paper_flow", "deduplicate_help", "help_source", "execution_sources", "workflow_notes"])
      : new Set(["request", "selected_commands", "expanded", "expanded_commands", "selected_block_ids", "known_rules_sha256", "known_help_foundations", "help_find", "help_view", "expanded_sections", "deduplicate_help"]);
  const unexpected = Object.keys(args).filter((key) => !allowed.has(key));
  if (unexpected.length > 0) {
    throw new Error(`invalid_argument: invalid_phase_arguments: ${phase} does not allow ${unexpected.join(", ")}`
      + (unexpected.some((key) => key === "phase" || key === "commands")
        ? "\nUse request and selected_commands; the phase is inferred. For selected paper blocks or expanded documentation, also send expanded: true."
        : ""));
  }
  if (phase === "expanded_context" && !hasCommands) {
    throw new Error("invalid_argument: invalid_phase_arguments: expanded_context requires selected_commands");
  }
  if (hasBlocks && phase !== "expanded_context") {
    throw new Error("invalid_argument: invalid_phase_arguments: selected_block_ids requires expanded: true");
  }

  const selected = phase === "discovery"
    ? { selectedCommands: null, topicNormalizations: [] }
    : selectedCommandsFrom(args);
  const selectedCommands = selected.selectedCommands;
  const normalized = { ...args };
  if (args.known_rules_sha256 !== undefined && (typeof args.known_rules_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(args.known_rules_sha256))) {
    throw new Error("known_rules_sha256 must be the SHA-256 of complete rules still visible in this context");
  }
  if (args.help_view !== undefined && !["catalog", "full"].includes(args.help_view)) throw new Error("help_view must be catalog or full");
  if (args.help_source !== undefined && args.help_source !== "installed") throw new Error("help_source must be installed. Bundled help is no longer distributed. Omit help_source to read the local installation.");
  if (args.refresh_live_help !== undefined && typeof args.refresh_live_help !== "boolean") throw new Error("refresh_live_help must be boolean");
  if (args.include_paper_catalog !== undefined && ![false, true, "brief"].includes(args.include_paper_catalog)) {
    throw new Error('include_paper_catalog must be boolean or "brief"');
  }
  for (const option of ["include_paper_flow", "deduplicate_help"]) {
    if (args[option] !== undefined && typeof args[option] !== "boolean") throw new Error(`${option} must be boolean`);
  }
  for (const key of ["execution_sources", "workflow_notes"]) {
    if (args[key] === undefined) continue;
    const selections = args[key];
    if (!selections || typeof selections !== "object" || Array.isArray(selections) || !Object.keys(selections).length) {
      throw new Error(`${key} must map selected commands to nonempty selections`);
    }
    normalized[key] = commandHelpMap(selections, key);
    for (const [command, selection] of Object.entries(normalized[key])) {
      if (!selectedCommands.includes(command)) throw new Error(`${key} unavailable for selected command: ${command}`);
      if (key === "workflow_notes") {
        if (!Array.isArray(selection) || !selection.length || new Set(selection).size !== selection.length
            || !Object.hasOwn(workflowNotes, command)
            || selection.some((id) => typeof id !== "string" || !Object.hasOwn(workflowNotes[command], id))) {
          throw new Error(`invalid exact workflow note selection: ${command}`);
        }
        continue;
      }
      if (!selection || typeof selection !== "object" || Array.isArray(selection)
          || Object.keys(selection).some((field) => !["path", "line_spans", "expected_sha256"].includes(field))
          || typeof selection.path !== "string" || !path.isAbsolute(selection.path)
          || path.basename(selection.path).toLowerCase() !== `${command}.ado`.toLowerCase()) {
        throw new Error(`execution_sources requires an absolute ${command}.ado path`);
      }
      if (selection.expected_sha256 !== undefined && (typeof selection.expected_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(selection.expected_sha256))) {
        throw new Error("expected_sha256 must be a lowercase SHA-256");
      }
      if (selection.line_spans !== undefined && (!Array.isArray(selection.line_spans) || !selection.line_spans.length
          || selection.line_spans.some((span) => !span || typeof span !== "object" || Array.isArray(span)
            || Object.keys(span).some((field) => !["start", "end"].includes(field))
            || !Number.isInteger(span.start) || !Number.isInteger(span.end) || span.start < 1 || span.end < span.start))) {
        throw new Error("line_spans must contain exact positive start/end line ranges");
      }
    }
  }
  const selectedBlockIds = phase === "expanded_context" ? optionalSelectedBlockIdsFrom(args) : null;
  const expandedCommands = phase === "expanded_context" ? optionalExpandedCommandsFrom(args, selectedCommands) : null;
  if (args.known_help_foundations !== undefined) {
    const known = args.known_help_foundations;
    if (!known || typeof known !== "object" || Array.isArray(known) || !Object.keys(known).length) {
      throw new Error("known_help_foundations must map selected help commands to visible foundation SHA-256 values");
    }
    const availableCommands = phase === "expanded_context" ? expandedCommands : selectedCommands;
    normalized.known_help_foundations = commandHelpMap(known, "known_help_foundations");
    for (const [command, hash] of Object.entries(normalized.known_help_foundations)) {
      if (!availableCommands.includes(command) || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) {
        throw new Error(`invalid known_help_foundations entry: ${command}`);
      }
    }
  }
  const sectionRequest = args.help_sections !== undefined ? args.help_sections : args.expanded_sections;
  if (args.help_find !== undefined) {
    if (typeof args.help_find !== "string" || args.help_find.length > 80
      || !/^(?:[a-z_]\w*\.)?[a-z_]\w*(?:\(\)|\(\w+\))?$/i.test(args.help_find)) {
      throw new Error("help_find takes one literal option or method name, e.g. set_column_width()");
    }
    if (sectionRequest !== undefined || args.help_view === "full") {
      throw new Error("help_find is navigation only. Request sections or full help separately.");
    }
    if (phase === "expanded_context" && !expandedCommands.length) throw new Error("help_find needs expanded_commands");
    normalized.help_view = "catalog";
  }
  if (sectionRequest !== undefined) {
    if (!sectionRequest || typeof sectionRequest !== "object" || Array.isArray(sectionRequest) || Object.keys(sectionRequest).length === 0) {
      throw new Error("help sections must map selected command keys to nonempty exact section IDs");
    }
    if (args.help_view) throw new Error("help_view and section selections are separate requests");
    const availableCommands = phase === "expanded_context" ? expandedCommands : selectedCommands;
    const field = phase === "expanded_context" ? "expanded_sections" : "help_sections";
    normalized[field] = commandHelpMap(sectionRequest, field);
    for (const [command, ids] of Object.entries(normalized[field])) {
      if (!availableCommands.includes(command)) throw new Error(`help sections unavailable for selected command: ${command}`);
      if (!Array.isArray(ids) || ids.length === 0 || new Set(ids).size !== ids.length || ids.some((id) => typeof id !== "string" || !id)) {
        throw new Error(`invalid exact help section selection: ${command}`);
      }
    }
  }
  if (phase === "expanded_context" && expandedCommands.length === 0 && selectedBlockIds.length === 0) {
    throw new Error("invalid_argument: empty_expanded_context: supply expanded_commands, selected_block_ids, or both");
  }

  return {
    phase,
    selectedCommands,
    selectedBlockIds,
    expandedCommands,
    topicNormalizations: selected.topicNormalizations,
    args: normalized,
  };
}

function liveNavigation(help, status, args, command) {
  const topic = help.help_topics?.[0];
  const reviewed = liveSectionsByTopic.get(topic);
  const reference = helpGuidesByCommand.get(help.command);
  if (!reviewed && !reference) return null;
  // Never apply even a visually identical map to incomplete or altered input.
  if (status !== "available" || !["live_installed_help", "local_package_help"].includes(help.source_kind)
      || !help.source_files?.length || sha256Text(help.content) !== help.content_sha256) return {};
  const normalized = help.content.replaceAll("\r\n", "\n").trimEnd();
  if (reference && reference.help_topics.length === help.help_topics?.length
      && reference.help_topics.every((t, i) => help.help_topics[i] === t)
      && reference.content_sha256 === sha256Text(normalized + "\n")) {
    const hashes = [...new Set(help.source_files.map(f => f.source_sha256))];
    const map = helpSectionsByCommand.get(help.command);
    if (map?.content_sha256 === reference.content_sha256 && hashes.length === reference.source_hashes.length
        && reference.source_hashes.every((sha, i) => sha === hashes[i])) {
      return { ...map, content_sha256: help.content_sha256 };
    }
  }
  // A group of complete help files has its own reliable boundaries even if
  // the package has changed. Never reuse older intra-file line numbers.
  if (help.topic_ranges) {
    return { content_sha256: help.content_sha256, sections: help.topic_ranges,
      required_sections: help.command === "gstats" ? ["gstats"] : [] };
  }
  if (!reviewed || help.help_topics.length !== 1) return {};
  const sources = Object.entries(reviewed.source_files);
  if (sha256Text(normalized.replaceAll("\n", "\r\n")) !== reviewed.content_sha256
      || help.source_files.length !== sources.length || !sources.every(([name, sha], index) => {
        const file = help.source_files[index];
        return path.basename(file.source_path) === name && file.source_sha256 === sha;
      })) return {};
  const map = reviewed.reference_content_sha256 ? helpSectionsByCommand.get(reviewed.reference_command || topic) : reviewed;
  if (reviewed.reference_content_sha256 && map?.content_sha256 !== reviewed.reference_content_sha256) return {};
  if (reviewed.reviewed_starts) {
    // This exact installed edition was also reviewed against the original
    // focused catalog. Keep older installed IDs for callers already using them.
    const preferred = helpSectionsByCommand.get(topic);
    const requested = args.help_sections?.[command];
    const accepts = nav => requested?.every(id => nav.sections.some(s => s.id === id) || nav.detail?.sections.some(s => s.id === id));
    if (args.help_source === "installed" ? !requested || accepts(map) : !accepts(preferred) && accepts(map)) {
      return { ...map, content_sha256: help.content_sha256 };
    }
    const fine = preferred.detail || preferred;
    const positions = new Map(fine.sections.map((s, i) => [s.start, reviewed.reviewed_starts[i]]));
    positions.set(fine.sections.at(-1).end + 1, map.sections.at(-1).end + 1);
    const align = nav => ({ ...nav, sections: nav.sections.map(s =>
      ({ ...s, start: positions.get(s.start), end: positions.get(s.end + 1) - 1 })) });
    return { ...align(preferred), content_sha256: help.content_sha256,
      ...(preferred.detail && { detail: align(fine) }) };
  }
  return { ...map, content_sha256: help.content_sha256 };
}

function paperStepText([, command, fragment]) {
  if (!fragment) return command;
  const gap = fragment.startsWith(",") ? " …" : " … ";
  return command + gap + fragment;
}

function paperCatalog(mode, profiles = []) {
  if (!mode) return { paper_example_catalog_omitted: true };
  if (mode === "brief") {
    return { paper_example_catalog: profiles.map(({ block_id, variant_label }) => ({ block_id, variant_label })) };
  }
  return { paper_example_catalog: profiles };
}

// collect style and gstats each document a family across multiple files.
// Keep the installed order and never present a missing component as complete.
function combineTopics(command, topics, results) {
  const parts = results.filter(row => row.help).map(row => row.help);
  const limitations = [...new Set(results.flatMap(row => row.limitations || []))];
  if (!parts.length) return { status: "unavailable", help: null, limitations };
  const ranges = [];
  const index = helpSectionsByCommand.get(command);
  let line = 1;
  const content = parts.map((part, i) => {
    const topic = part.help_topics[0];
    const body = `===== Help topic: ${topic} =====\n\n${part.content.replaceAll("\r\n", "\n").trim()}\n`;
    const start = line;
    line += body.split("\n").length - (i === parts.length - 1 ? 1 : 0);
    const section = index.sections[topics.indexOf(topic)];
    ranges.push({ ...(section || { id: topic, title: topic }), start, end: line - 1 });
    return body;
  }).join("\n");
  const files = new Map(parts.flatMap(h => h.source_files).map(f => [f.source_path, f]));
  const missing = topics.filter((_, i) => !results[i].help);
  if (missing.length) limitations.push("Missing installed topics: " + missing.join(", "));
  return {
    status: results.every(row => row.status === "available") ? "available" : "partial",
    limitations,
    help: {
      command, help_topics: parts.flatMap(p => p.help_topics), topic_ranges: ranges, content, content_sha256: sha256Text(content),
      source_kind: parts.some(p => p.source_kind === "local_package_help") ? "local_package_help" : "live_installed_help",
      source_version: [...new Set(parts.map(p => p.source_version))].join(", "),
      authority: [...new Set(parts.map(p => p.authority))].join(", "),
      source_files: [...files.values()], source_version_markers: parts.flatMap(p => p.source_version_markers || []),
      retrieved_at: parts[0].retrieved_at,
    },
  };
}

async function commandEvidence(command, liveHelpLookup, args) {
  const name = LIVE_HELP_TOPIC_ALIASES.get(command) || command;
  const guide = helpGuidesByCommand.get(name);
  const topics = guide?.help_topics || [name];
  const lookup = { refresh: args.refresh_live_help === true };
  if (guide?.reference_url && !args.help_source) lookup.referenceDir = packageHelpDir();
  const results = await Promise.all(topics.map(t => liveHelpLookup(t, lookup)));
  const source = topics.length === 1 ? results[0] : combineTopics(command, topics, results);
  const { status, help } = source;
  const limitations = [...(source.limitations || [])];
  if (!help && guide?.reference_url && !args.help_source) limitations.push("No package installed by Guard. Check the maintainer reference or supply a local copy via STATA_HELP_DIR.");
  if (help && ["areg", "xtreg"].includes(command)) limitations.push("Verify StataNow-only options against the running edition.");
  if (help && command === "collect_style") limitations.push("This group covers the 19 indexed topics. Ask for later topics such as collect_style_smcl and collect_style_txt by their exact names.");
  const entry = help && { ...help, command: name, limitations };
  return {
    command,
    help_topic: topics.length === 1 ? help?.help_topics?.[0] || topics[0] : command,
    ...(!commandsByName.has(command) ? { registry_status: "outside_dictionary" } : {}),
    help_status: status,
    command_help: entry ? deliverHelp(entry, liveNavigation(entry, status, args, command),
      args.help_sections?.[command], args.help_view, args.known_help_foundations?.[command], args.help_find) : null,
    limitations,
    ...((!entry || entry.source_kind === "local_package_help") && guide?.reference_url ? { maintainer_reference: guide.reference_url } : {}),
    expanded_documentation: expandedDocumentationSummary(command),
    ...paperCatalog(args.include_paper_catalog, profilesByCommand.get(command)),
  };
}

function executionSource(selection) {
  try {
    const bytes = fs.readFileSync(selection.path);
    const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const lines = content.match(/[^\n]*\n|[^\n]+$/g) || [];
    const result = {
      source_path: selection.path,
      source_sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
      source_kind: "caller_selected_ado_source",
      line_count: lines.length,
      scope_note: "Caller-selected file, not proof of the file loaded by estimation. Read exact source with maintainer help; source hashes do not judge option semantics or results.",
    };
    if (selection.expected_sha256 !== undefined) {
      result.expected_sha256 = selection.expected_sha256;
      result.matches_expected_sha256 = result.source_sha256 === selection.expected_sha256;
    }
    if (selection.line_spans) {
      if (selection.line_spans.some((span) => span.end > lines.length)) throw new Error("Selected line span exceeds the ADO source");
      result.excerpts = selection.line_spans.map((span) => ({ ...span, content: lines.slice(span.start - 1, span.end).join("") }));
    }
    return result;
  } catch (error) {
    return { source_path: selection.path, unavailable: true, limitations: [error.message] };
  }
}

function expandedDocumentationSummary(command) {
  const guide = expandedGuidesByCommand.get(command);
  if (guide) return { ...manualSummary(guide), status: "on_request" };
  if (helpGuidesByCommand.get(command)?.supplement) {
    return { status: "supplemental", source_kind: "author summary sheet",
      limitations: ["This author supplement does not replace authoritative syntax help."] };
  }
  return { status: "unavailable", limitations: ["No separate manual entry indexed. Use this topic's installed help."] };
}

function manualNavigation(entry) {
  const guide = expandedGuidesByCommand.get(entry.command);
  return guide?.source_sha256 === entry.source_sha256
    ? expandedSectionsByCommand.get(entry.command) : {};
}

async function expandedDocumentation(command, args, readManual) {
  const guide = expandedGuidesByCommand.get(command);
  const supplement = helpGuidesByCommand.get(command)?.supplement;
  if (supplement) {
    const content = readUtf8(path.join(DATA_ROOT, supplement.content_file));
    if (sha256Text(content) !== supplement.content_sha256) throw new Error("Author supplement hash mismatch.");
    return deliverHelp({ command, ...expandedDocumentationSummary(command), ...withPaperLicense(supplement),
      expanded_documentation_status: "supplemental", content }, null, args.expanded_sections?.[command],
      args.help_view, undefined, args.help_find);
  }
  if (!guide) return { command, ...expandedDocumentationSummary(command), expanded_documentation_status: "unavailable", content: null };
  const entry = await readManual(guide);
  return deliverHelp(entry, manualNavigation(entry), args.expanded_sections?.[command], args.help_view, args.known_help_foundations?.[command], args.help_find);
}

function sha256Text(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function selectRawLogRange(span, selection) {
  const lines = String(span.text || "").split(/\r?\n/);
  const offsetStart = selection.start - span.start;
  const offsetEnd = selection.end - span.start;
  if (offsetStart < 0 || offsetEnd >= lines.length || offsetEnd < offsetStart) {
    throw new Error(`curated log range falls outside ${selection.source_span_id}`);
  }
  const text = lines.slice(offsetStart, offsetEnd + 1).join("\n");
  return {
    span_id: `${span.span_id}-${selection.start}-${selection.end}`,
    role: span.role,
    unit: span.unit,
    start: selection.start,
    end: selection.end,
    text,
    text_sha256: sha256Text(text),
    source_span_id: span.span_id,
    source_span_sha256: span.text_sha256,
  };
}

function projectedLogSpans(context) {
  const selections = CURATED_LOG_RANGES.get(context.evidence_id);
  if (!selections) return context.log_spans || [];
  const selectedSourceIds = new Set(selections.map((row) => row.source_span_id));
  const retained = (context.log_spans || []).filter((span) => !selectedSourceIds.has(span.span_id));
  const curated = selections.map((selection) => {
    const source = (context.log_spans || []).find((span) => span.span_id === selection.source_span_id);
    if (!source) throw new Error(`curated log source span not found: ${selection.source_span_id}`);
    return selectRawLogRange(source, selection);
  });
  return [...retained, ...curated];
}

function projectedExecutionContext(context) {
  return {
    evidence_id: context.evidence_id,
    evidence_origin: context.evidence_origin,
    source_archive_provenance: context.source_archive_provenance,
    log_provenance: context.log_provenance,
    log_spans: projectedLogSpans(context),
    artifacts: context.artifacts || [],
  };
}

function withPaperLicense(provenance) {
  const source = paperLicensesByDoi.get((provenance.repository_doi || "").toLowerCase());
  if (!source) throw new Error("Missing source license for the selected paper material.");
  const noticeFiles = [...source.notice_files];
  const thirdParty = source.third_party_notice;
  const usesThirdParty = thirdParty && (provenance.original_path || "").includes(thirdParty.source_path_contains);
  if (usesThirdParty) noticeFiles.push(thirdParty.notice_file);
  return {
    ...provenance,
    paper_authors: source.paper_authors,
    repository_url: source.repository_url,
    code_license: source.code_license,
    license_url: source.license_url,
    attribution_notice: "THIRD_PARTY_NOTICES.md",
    license_notices: noticeFiles.map((relative) => ({ path: relative, content: readUtf8(path.join(PLUGIN_ROOT, relative)) })),
    ...(usesThirdParty ? { third_party_notice: thirdParty.note } : {}),
  };
}

function sourceProvenanceForBlock(block) {
  if (Array.isArray(block.source_provenance) && block.source_provenance.length > 0) {
    return block.source_provenance.map(withPaperLicense);
  }
  return block.target_occurrence_ids.map((occurrenceId) => {
    const occurrence = occurrencesById.get(occurrenceId);
    const provenance = occurrence?.provenance || {};
    return withPaperLicense({
      occurrence_id: occurrenceId,
      title: provenance.title || null,
      article_doi: provenance.article_doi || null,
      article_url: provenance.article_url || null,
      repository_doi: provenance.repository_doi || null,
      repository_url: provenance.repository_url || null,
      version: provenance.version || null,
      original_path: provenance.original_path || provenance.project_path || block.source_path,
    });
  });
}

function paperCard(blockId) {
  loadPaperDetails();
  const block = blocksById.get(blockId);
  if (!block) {
    throw new Error(`invalid_argument: paper_block_not_in_catalog: ${JSON.stringify(blockId)}`);
  }
  const readingNote = profilesById.get(blockId)?.guard_reading_note;
  return {
    block_id: block.block_id,
    focus_command: block.focus_command,
    source_provenance: sourceProvenanceForBlock(block),
    source_path: block.source_path,
    source_file_sha256: block.source_file_sha256,
    source_line_span: { start: block.block_span_start, end: block.block_span_end },
    paper_code: block.block_code,
    ...(readingNote ? { guard_reading_note: readingNote } : {}),
    paper_code_sha256: block.block_code_sha256,
    target_spans: block.target_spans,
    paper_log_contexts: (executionContextsByBlock.get(blockId) || []).map(projectedExecutionContext),
  };
}

// References only earlier bodies in this response, never a prior call or cache.
// Compare the delivered text, not source hashes: different selected sections
// can belong to the same source without containing the same text.
function deduplicateHelp(result, rowsKey, helpKey) {
  const seen = new Map();
  for (const [index, row] of result[rowsKey].entries()) {
    const help = row[helpKey];
    if (typeof help?.content !== "string" || !help.content) continue;
    const reference = seen.get(help.content);
    if (reference) {
      row[helpKey] = { ...help, content: null, content_ref: reference };
    } else {
      seen.set(help.content, `#/${rowsKey}/${index}/${helpKey}/content`);
    }
  }
}

function finishHelpDelivery(result, rowsKey, helpKey, args) {
  const rows = result[rowsKey];
  const originals = rows.map((row) => row[helpKey]);
  if (args.deduplicate_help === true) deduplicateHelp(result, rowsKey, helpKey);
  if (args.help_view === "full" || args.help_view === "catalog") return;
  // Rules arrive once per session, so they do not count against help delivery.
  const payload = { ...result, main_rules: undefined };
  // Filtering only removes fields. Recount the transmitted text only for a potential deferral.
  if (Array.from(JSON.stringify(payload)).length <= HELP_RESPONSE_CHARACTER_THRESHOLD) return;
  const responseCharacters = Array.from(JSON.stringify(withoutProvenance(payload))).length;
  if (responseCharacters <= HELP_RESPONSE_CHARACTER_THRESHOLD) return;

  const selections = args.help_sections || args.expanded_sections || {};
  const deferred = rows.filter((row, index) => originals[index]?.delivery === "full_help"
    && typeof originals[index].content === "string" && !selections[row.command]);
  if (!deferred.length) return;
  // Restore the original bodies before rebuilding same-response content_ref links.
  rows.forEach((row, index) => { row[helpKey] = originals[index]; });
  for (const row of deferred) {
    const help = row[helpKey];
    const navigation = helpKey === "command_help" ? liveNavigation(help, row.help_status, args, row.command) : manualNavigation(help);
    row[helpKey] = deliverHelp(help, navigation, undefined, "catalog");
  }
  if (args.deduplicate_help === true) deduplicateHelp(result, rowsKey, helpKey);
  result.response_navigation = {
    reason: "combined_response_size",
    threshold_characters: HELP_RESPONSE_CHARACTER_THRESHOLD,
    response_characters_before: responseCharacters,
    deferred_commands: deferred.map((row) => row.command),
    note: `No body delivered for deferred commands. Retry only those needed using ${rowsKey === "command_evidence" ? "help_sections" : "expanded_sections"} with exact catalog IDs. Use whole-source where it is the sole ID. Full applies to the entire batch.`,
  };
}

async function buildCommandEvidence(input, options = {}) {
  const {
    args,
    phase,
    selectedCommands,
    selectedBlockIds,
    expandedCommands,
    topicNormalizations,
  } = validateArguments(input);
  const liveHelpLookup = options.liveHelpLookup || lookupLiveStataHelp;
  const knownRulesSha256 = options.forceRules ? undefined : args.known_rules_sha256;

  if (phase === "discovery") {
    return {
      phase: "discovery",
      main_rules: mainRules(knownRulesSha256),
      command_dictionary: compactCommandDictionary(),
    };
  }

  if (phase === "selected_command_evidence") {
    const result = {
      phase: "selected_command_evidence",
      main_rules: mainRules(knownRulesSha256),
      selected_commands: selectedCommands,
      command_evidence: await Promise.all(selectedCommands.map(command => commandEvidence(command, liveHelpLookup, args))),
    };
    for (const evidence of result.command_evidence) {
      const command = evidence.command;
      if (args.execution_sources?.[command]) evidence.execution_source = executionSource(args.execution_sources[command]);
      if (args.workflow_notes?.[command]) evidence.workflow_notes = args.workflow_notes[command].map((id) => ({
        id, record_type: "authoring_guidance", source_path: "data/command_workflow_notes.json", ...workflowNotes[command][id],
      }));
    }
    if (topicNormalizations.length > 0) result.topic_normalizations = topicNormalizations;
    finishHelpDelivery(result, "command_evidence", "command_help", args);
    // A paper example must never displace the help body requested by the caller.
    if (args.include_paper_flow !== false) {
      for (const row of result.command_evidence) {
        const flow = paperFlows.get(row.command);
        if (flow) {
          loadPaperDetails();
          const sources = sourceProvenanceForBlock(blocksById.get(flow.block_id));
          row.paper_flow = {
            block_id: flow.block_id,
            steps: flow.steps.map(paperStepText).join(" → "),
            credits: sources.map(s => ({ authors: s.paper_authors, doi: s.repository_doi,
              license: s.code_license, terms: s.license_url, notices: s.attribution_notice })),
          };
        }
      }
    }
    return result;
  }

  for (const blockId of selectedBlockIds) {
    const profile = profilesById.get(blockId);
    if (!selectedCommands.includes(profile.focus_command)) {
      throw new Error(
        `invalid_argument: paper_block_not_selected_command: ${blockId} belongs to ${profile.focus_command}`,
      );
    }
  }
  const readManual = options.readManual || (expandedCommands.length ? manualReader() : null);
  const result = {
    phase: "expanded_context",
    main_rules: mainRules(knownRulesSha256),
    selected_commands: selectedCommands,
    expanded_commands: expandedCommands,
    selected_block_ids: selectedBlockIds,
    expanded_command_evidence: await Promise.all(expandedCommands.map(async (command) => ({
      command,
      expanded_documentation: await expandedDocumentation(command, args, readManual),
    }))),
    paper_usage_cards: selectedBlockIds.map(paperCard),
  };
  if (topicNormalizations.length > 0) result.topic_normalizations = topicNormalizations;
  finishHelpDelivery(result, "expanded_command_evidence", "expanded_documentation", args);
  return result;
}

// Per-phase shapes document the call; the server enforces them at runtime.
// Clients such as Claude Code require one top-level object schema, so the
// tool advertises their union of properties.
const hashSchema = { type: "string", pattern: "^[a-f0-9]{64}$" };
const names = { type: "array", items: { type: "string", minLength: 1 } };
const selections = {
  type: "object", minProperties: 1,
  additionalProperties: { ...names, minItems: 1, uniqueItems: true },
};
const rules = {
  include_rules: { type: "boolean", description: "Resend rules after context loss." },
  known_rules_sha256: { ...hashSchema, description: "Hash of complete rules still visible in this context." },
};
const request = { type: "string", minLength: 1 };
const help = {
  request,
  selected_commands: { ...names, minItems: 1, description: "Exact topics or functions like inrange()." },
  ...rules,
  known_help_foundations: {
    type: "object", minProperties: 1, additionalProperties: hashSchema,
    description: "Command to foundation_sha256 for still visible text.",
  },
  help_find: { type: "string", maxLength: 80, description: "One option or method, e.g. set_column_width(). IDs only." },
  help_view: { type: "string", enum: ["catalog", "full"], description: "Omit for auto. Full returns all sources. Separate from section IDs." },
};
const deduplicate_help = { type: "boolean", description: "Reuse identical bodies via content_ref." };
const closedObject = { type: "object", additionalProperties: false };
const line = { type: "integer", minimum: 1 };
const PHASE_INPUT_SCHEMAS = [
  { ...closedObject, title: "Phase 1 compact command index", required: ["request"], properties: { request, ...rules } },
  {
    ...closedObject, title: "Phase 2 installed help for exact topics", required: ["request", "selected_commands"],
    properties: {
      ...help,
      help_sections: { ...selections, description: "Command to exact IDs from its catalog." },
      refresh_live_help: { type: "boolean" },
      help_source: { type: "string", enum: ["installed"], description: "Restrict to the Stata ado-path. Omit to allow prepared local references when a package is missing." },
      execution_sources: {
        type: "object", minProperties: 1, description: "Command to caller-confirmed ADO source.",
        additionalProperties: {
          ...closedObject, required: ["path"],
          properties: {
            path: { type: "string", minLength: 1, description: "Absolute <command>.ado path." },
            expected_sha256: hashSchema,
            line_spans: {
              type: "array", minItems: 1,
              items: { ...closedObject, required: ["start", "end"], properties: { start: line, end: line } },
            },
          },
        },
      },
      workflow_notes: { ...selections, description: "Command to exact workflow note IDs." },
      include_paper_catalog: {
        anyOf: [{ type: "boolean" }, { type: "string", enum: ["brief"] }],
        description: "Brief lists block IDs and labels. True adds details.",
      },
      include_paper_flow: { type: "boolean", description: "Default true. False skips the paper example." },
      deduplicate_help,
    },
  },
  {
    ...closedObject, title: "Phase 3 combined expanded documentation and paper context",
    required: ["request", "selected_commands", "expanded"],
    anyOf: [{ required: ["expanded_commands"] }, { required: ["selected_block_ids"] }],
    properties: {
      ...help, expanded: { type: "boolean", const: true },
      expanded_sections: { ...selections, description: "Command to exact expanded catalog IDs." },
      expanded_commands: { ...names, description: "Selected commands needing manuals." },
      selected_block_ids: { ...names, description: "Exact paper_flow block IDs." },
      deduplicate_help,
    },
  },
];

function advertisedInputSchema(phases) {
  const properties = {};
  for (const phase of phases) {
    for (const [key, schema] of Object.entries(phase.properties)) properties[key] ??= schema;
  }
  return { type: "object", additionalProperties: false, required: ["request"], properties };
}

const TOOL_DEFINITIONS = [
  {
    name: "get_stata_command_evidence",
    description: "Read installed Stata help or local manual entries. Discovery needs only request. For syntax use selected_commands and include_paper_flow: false. Batch with deduplicate_help: true. Locate options via help_find, then request sections. Read main_rules separately.",
    inputSchema: advertisedInputSchema(PHASE_INPUT_SCHEMAS),
  },
];

// Provenance stays in the bundled data and THIRD_PARTY_NOTICES.md; the model
// receives only what it reads or cites.
const PROVENANCE_KEYS = new Set([
  "record_type", "source_files", "source_sha256", "content_file", "content_sha256", "source_content_sha256",
  "renderer", "renderer_options", "source_url", "source_path", "source_file_sha256", "paper_code_sha256",
  "text_sha256", "source_span_sha256", "source_archive_provenance", "log_provenance", "occurrence_id",
  "article_url", "version",
  "topic_ranges",
]);

function withoutProvenance(value) {
  if (Array.isArray(value)) return value.map(withoutProvenance);
  if (!value || typeof value !== "object") return value;
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    // Caller-selected ADO metadata is the point of execution_sources.
    if (key === "execution_source") result[key] = child;
    else if (!PROVENANCE_KEYS.has(key)) result[key] = withoutProvenance(child);
  }
  return result;
}

function textResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(withoutProvenance(value)) }] };
}

// One server process serves one session, so the complete rules are sent once.
// include_rules resends them after the caller lost its context.
let deliveredRulesSha256 = null;

async function evidenceForSession(rawArgs, sources) {
  const { include_rules: includeRules, ...args } = rawArgs;
  if (includeRules !== undefined && typeof includeRules !== "boolean") throw new Error("include_rules must be a boolean");
  const reuse = !includeRules && deliveredRulesSha256 && args.known_rules_sha256 === undefined;
  if (reuse) args.known_rules_sha256 = deliveredRulesSha256;
  const result = await buildCommandEvidence(args, { ...sources, forceRules: includeRules });
  if (typeof result.main_rules?.content === "string") deliveredRulesSha256 = result.main_rules.sha256;
  // A host may share one server across conversations, so a caller without the rules can ask again.
  else if (reuse) result.main_rules.note = "Sent earlier in this session. If they are not in your context, call again with include_rules: true.";
  return result;
}

function errorResult(message) {
  return { isError: true, content: [{ type: "text", text: String(message) }] };
}

async function dispatch(message, sources) {
  if (!message || typeof message !== "object") return null;
  if (message.id === undefined || message.id === null) return null;
  if (message.method === "ping") return { jsonrpc: "2.0", id: message.id, result: {} };
  if (message.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "stataResearchGuard", version: pluginMetadata.version },
      },
    };
  }
  if (message.method === "tools/list") {
    return { jsonrpc: "2.0", id: message.id, result: { tools: TOOL_DEFINITIONS } };
  }
  if (message.method === "tools/call") {
    const name = message.params?.name;
    if (name !== "get_stata_command_evidence") {
      return { jsonrpc: "2.0", id: message.id, result: errorResult(`unknown tool: ${name}`) };
    }
    try {
      return { jsonrpc: "2.0", id: message.id, result: textResult(await evidenceForSession(message.params?.arguments || {}, sources)) };
    } catch (error) {
      return { jsonrpc: "2.0", id: message.id, result: errorResult(error.message) };
    }
  }
  return { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `method not found: ${message.method}` } };
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function main() {
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.on("line", async (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch (error) {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: error.message } });
      return;
    }
    const response = await dispatch(message);
    if (response) send(response);
  });
}

if (require.main === module) main();

module.exports = {
  PHASE_INPUT_SCHEMAS,
  TOOL_DEFINITIONS,
  buildCommandEvidence,
  dispatch,
  lookupLiveStataHelp,
};
