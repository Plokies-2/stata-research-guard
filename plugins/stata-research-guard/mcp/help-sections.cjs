"use strict";

const crypto = require("node:crypto");

// A reading-volume trigger, never a text-cutting or semantic-quality threshold.
const HELP_CHARACTER_THRESHOLD = 24000;

// Match literal names only. In particular, set_column_width is not fmtid_set_column_width.
function findSections(rows, lines, query) {
  const name = query.toLowerCase().replace(/^[a-z_]\w*\./, "").replace(/\(\)$/, "");
  const escaped = name.replace(/[()]/g, "\\$&");
  const exact = new RegExp("(?<![a-z0-9_])" + escaped + "(?![a-z0-9_])", "i");
  const hits = [];
  for (const row of rows) {
    let best = null;
    for (let n = row.start; n <= row.end; n++) {
      const line = lines[n - 1].trim();
      const match = exact.exec(line);
      if (!match) continue;
      const before = line.slice(0, match.index);
      const after = line.slice(match.index + name.length);
      const definition = /^(?:[a-z_]\w*\.)?$/i.test(before) && /^(?:\(|\s+[a-z])/i.test(after);
      const score = (definition ? 4 : 0) + (after.startsWith("(") ? 2 : 0)
        - (/syntax/i.test(row.id) ? 1 : 0) - (/example/i.test(row.id) ? 3 : 0)
        - (row.id === "command" ? 2 : 0);
      if (!best || score > best.score) best = { row, line: n, score };
    }
    if (best) hits.push(best);
  }
  return hits.sort((a, b) => b.score - a.score || a.line - b.line);
}

// Only offer nearby IDs. Never treat a suggestion as a request for source text.
function nearbyIds(value, rows, lines) {
  if (value.length > 80) return [];
  const q = value.toLowerCase().replaceAll("_", "-");
  const matches = /^(?:\w+\.)?\w+(?:\(\))?$/.test(value) ? findSections(rows, lines, value) : [];
  const ids = matches.slice(0, 2).map(hit => hit.row.id);
  const words = q.split("-").filter(word => word.length >= 3);
  const specific = words.filter(word => !["options", "syntax", "examples", "results"].includes(word));
  const hints = specific.length ? specific : words;
  const ranked = [];
  for (const { id } of rows) {
    const key = id.toLowerCase().replaceAll("_", "-");
    const common = hints.filter(word => key.split("-").includes(word)).length;
    let costs = Array.from({ length: key.length + 1 }, (_, i) => i);
    for (const ch of q) {
      const next = [costs[0] + 1];
      for (let j = 0; j < key.length; j++) {
        next.push(Math.min(costs[j] + Number(ch !== key[j]), costs[j + 1] + 1, next[j] + 1));
      }
      costs = next;
    }
    const distance = costs[key.length];
    if (common || distance <= Math.min(3, Math.floor(q.length / 3))) {
      ranked.push({ id, score: distance - 2 * common });
    }
  }
  ranked.sort((a, b) => a.score - b.score);
  return [...new Set([...ids, ...ranked.map(item => item.id)])].slice(0, 3);
}

function guideCatalog(rows, lines, query) {
  if (query) {
    const hits = findSections(rows, lines, query);
    return {
      help_find: query, matching_sections: hits.length,
      section_catalog: hits.slice(0, 5).map(({ row, line }) => ({ ...row, match_line: line })),
      scope_note: hits.length
        ? "Navigation only. Up to five literal matches, definitions first. Select exact IDs for text. Check defaults and cross-references."
        : "No literal match or body delivered. Check spelling or request help_view catalog for all headings.",
    };
  }
  // Keep the ordinary catalog small. Names are examples, never an exhaustive index.
  let budget = Math.min(3, Math.floor(rows.length / 3));
  const shown = new Set();
  const catalog = rows.map(row => {
    if (!budget || !row.title || /example|syntax|reference|introduction|appendix|^command$/i.test(row.id)) return row;
    const names = new Set();
    for (let n = row.start; n <= row.end && names.size < 2; n++) {
      const match = /^\s*(?:[Bb]\.)?([a-z][a-z0-9_]{2,23})\(/.exec(lines[n - 1]);
      if (match && !shown.has(match[1]) && !row.title.toLowerCase().includes(match[1])
        && !row.read_when?.includes(match[1] + "(")) names.add(match[1]);
    }
    if (!names.size) return row;
    for (const name of names) shown.add(name);
    budget--;
    return { ...row, names: [...names] };
  });
  return { section_catalog: catalog,
    scope_note: "No body delivered. Names are examples. Use help_find or select IDs. Check defaults and warnings. Foundations included on selection." };
}

function deliverHelp(entry, navigation, requested, view, knownFoundation, query) {
  if (query) view = "catalog";
  const detail = navigation?.detail;
  if (!detail || view === "full" || requested?.every((id) => id === "whole-source" || navigation.sections.some((s) => s.id === id))) {
    return deliverSections(entry, navigation, requested, view, knownFoundation, query);
  }
  const groups = detail.section_groups;
  const expanded = requested?.flatMap((id) => {
    if (!Object.hasOwn(groups, id)) return [id];
    const foundation = navigation.required_sections_by_selection?.[id] || navigation.required_sections || [];
    return [id, ...foundation].flatMap((parent) => groups[parent] || [parent]);
  });
  const result = deliverSections(entry, { ...detail, content_sha256: navigation.content_sha256 },
    expanded && [...new Set(expanded)], view, knownFoundation, query);
  if (result.source_content_sha256 !== navigation.content_sha256) return result;
  if (!query && result.delivery === "catalog_only") result.section_groups = groups;
  if (result.requested_sections) result.requested_sections = requested;
  return result;
}

function deliverSections(entry, navigation, requested, view, knownFoundation, query) {
  const content = entry.content;
  if (typeof content !== "string") return entry;
  const characterCount = Array.from(content).length;
  if (view === "full" || (!requested && view !== "catalog" && characterCount <= HELP_CHARACTER_THRESHOLD)) {
    return { ...entry, delivery: "full_help", content_characters: characterCount };
  }
  const sourceHash = crypto.createHash("sha256").update(content).digest("hex");
  const lines = content.match(/[^\n]*\n|[^\n]+$/g) || [];
  const hasMap = navigation?.content_sha256 === sourceHash;
  // An explicit full-source selection remains valid after a map is added.
  const currentMap = hasMap && !(requested?.length === 1 && requested[0] === "whole-source");
  const sections = currentMap ? navigation.sections : [{
    id: "whole-source", title: "Complete source", start: 1, end: lines.length,
  }];
  const defaultRequired = currentMap ? (navigation.required_sections || []) : [];
  const requiredBySelection = currentMap && navigation.required_sections_by_selection;
  let required = defaultRequired;
  if (requested && requiredBySelection) {
    const requestedRequirements = new Set(requested.flatMap((id) => (
      Object.hasOwn(requiredBySelection, id) ? requiredBySelection[id] : defaultRequired
    )));
    required = sections.map((section) => section.id).filter((id) => requestedRequirements.has(id));
  }
  const catalog = sections.map((section) => ({ ...section,
    characters: Array.from(lines.slice(section.start - 1, section.end).join("")).length,
    required: required.includes(section.id),
  }));
  const metadata = {
    content_characters: characterCount, source_content_sha256: sourceHash,
    selection_threshold_characters: HELP_CHARACTER_THRESHOLD,
    required_sections: required,
    ...(!hasMap ? { navigation_note: "No current reviewed section map. The source remains intact as one selectable unit; no length-based cuts or silent full-body fallback." } : {}),
  };
  if (!requested || (navigation && !currentMap && !requested.every((id) => id === "whole-source"))) {
    const sectionCatalog = requiredBySelection ? catalog.map((section) => (
      Object.hasOwn(requiredBySelection, section.id)
        ? { ...section, required_sections: requiredBySelection[section.id] }
        : section
    )) : catalog;
    return { ...entry, ...metadata, content: null, delivery: "catalog_only",
      ...guideCatalog(sectionCatalog, lines, query),
    };
  }
  const invalidIds = requested.filter((id) => !sections.some((section) => section.id === id));
  if (invalidIds.length) {
    const suggestions = invalidIds.slice(0, 3).map(id => [id, nearbyIds(id, sections, lines)])
      .filter(([, ids]) => ids.length);
    throw new Error(`invalid exact help section selection: ${entry.command || "source"}`
      + `\nInvalid IDs: ${JSON.stringify(invalidIds)}`
      + (suggestions.length ? `\nSuggested IDs (verify before selecting): ${JSON.stringify(Object.fromEntries(suggestions))}` : "")
      + `\nValid IDs: ${JSON.stringify(sections.map((section) => section.id))}`
      + `\nTitles in the same order: ${JSON.stringify(sections.map((section) => section.title))}`
      + "\nNo help body was delivered. Retry with the exact IDs above in help_sections (Phase 2) or expanded_sections (Phase 3); another catalog call is unnecessary. No replacement was selected.");
  }
  const foundationHash = required.length ? crypto.createHash("sha256").update(JSON.stringify({
    source_sha256: sourceHash,
    sections: catalog.filter((section) => required.includes(section.id)),
  })).digest("hex") : null;
  const reuseFoundation = foundationHash !== null && knownFoundation === foundationHash;
  const selectedIds = new Set([...(reuseFoundation ? [] : required), ...requested]);
  const selected = catalog.filter((section) => selectedIds.has(section.id));
  return { ...entry, ...metadata, delivery: "selected_source_sections",
    requested_sections: requested, selected_sections: selected,
    ...(foundationHash ? { foundation_sha256: foundationHash } : {}),
    ...(reuseFoundation ? { foundation_unchanged: true,
      reused_foundation_sections: required.filter((id) => !requested.includes(id)) } : {}),
    content: selected.map((section) => lines.slice(section.start - 1, section.end).join(""))
      .join(sections.every((section) => requested.includes(section.id)) ? "" : "\n"),
    scope_note: (reuseFoundation
      ? "Explicitly requested original sections; unchanged foundation text acknowledged as still visible by the caller is not repeated. Omit known_help_foundations after context loss to retrieve it again. "
      : "Original sections plus common foundation sections. ")
      + "read_when is reading guidance, not automatic selection or a completeness judgment. Follow remaining material cross-references or request full help. Large sections are not truncated to fit the threshold.",
  };
}

module.exports = { HELP_CHARACTER_THRESHOLD, deliverHelp };
