"use strict";

// Aligns the /// continuation markers of each continued Stata command in one column, at most column 100.
// Only the spaces before a marker change; the code before it and the marker with its comment stay byte for byte.
// A file check reads all commands. Supply --lines to edit only the specified lines.
// node stata-align.cjs file.do [--lines 10-40,80-90] [--check]

const fs = require("node:fs");
const { isUtf8 } = require("node:buffer");
const { statements } = require("./stata-statements.cjs");

// The /// column never goes past this; longer lines are better split than padded.
const maxColumn = 100;

// For legacy encodings, map each byte to one code unit and change only ASCII padding.
const sourceEncoding = bytes => isUtf8(bytes) ? "utf8" : "latin1";

function readSource(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.includes(0)) throw new Error("Unsupported text encoding (NUL byte) in " + file);
  const encoding = sourceEncoding(bytes);
  return { text: bytes.toString(encoding), encoding };
}

// Use the same string and comment boundaries as the result and repeat checks.
function continuationBlocks(text) {
  const markers = new Map();
  statements(text, 1, markers);
  const blocks = [];
  let current = null;
  for (const [line, marker] of markers) {
    const index = line - 1;
    if (!current || current.first + current.markers.length !== index) {
      current = { first: index, markers: [] };
      blocks.push(current);
    }
    current.markers.push(marker);
  }
  return blocks;
}

// Ranges are physical lines. Unedited markers anchor the column of a partial edit.
function alignContinuations(text, ranges = null) {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const source = text.slice(bom.length);
  const pieces = source.split(/(\r\n?|\n)/);
  const lines = pieces.filter((_, i) => i % 2 === 0);
  const wanted = i => !ranges || ranges.some(([from, to]) => from <= i + 1 && i + 1 <= to);
  const changed = [];
  const review = [];
  for (const { first, markers } of continuationBlocks(source)) {
    const parts = markers.map((marker, offset) => {
      const index = first + offset;
      const line = lines[index];
      return { index, marker, code: line.slice(0, marker).replace(/[ \t]+$/, ""), tail: line.slice(marker) };
    });
    const edited = parts.filter(p => wanted(p.index));
    if (!edited.length) continue;
    const flag = reason => review.push({ from: first + 1, to: first + markers.length, reason });
    const tabs = parts[0].code.match(/^\t*/)[0];
    if (parts.some(({ index, code, marker }) => !code.startsWith(tabs) ||
        lines[index].slice(tabs.length, marker).includes("\t"))) {
      if (parts.length > 1) flag("mixed tabs prevent a stable column");
      continue;
    }
    const anchors = new Set(parts.filter(p => !wanted(p.index)).map(p => p.marker));
    if (anchors.size > 1) {
      flag("unchanged markers have different columns");
      continue;
    }
    // The marker starts one column after the separator. Never pad other lines to an overlong one.
    const limit = maxColumn - 1 - 7 * tabs.length;
    const fitting = edited.filter(p => p.code.length < limit);
    if (fitting.length !== edited.length) flag("split the long line to keep /// within column 100");
    if (parts.length < 2 || !fitting.length) continue;
    const column = anchors.size ? [...anchors][0] : Math.max(...fitting.map(p => p.code.length)) + 1;
    if (column > limit || fitting.some(p => p.code.length >= column)) {
      flag("the edited line does not fit the unchanged column");
      continue;
    }
    for (const { index, code, tail } of fitting) {
      const aligned = code + " ".repeat(column - code.length) + tail;
      if (aligned === lines[index]) continue;
      pieces[index * 2] = aligned;
      const last = changed.at(-1);
      if (last?.[1] === index) last[1] = index + 1;
      else changed.push([index + 1, index + 1]);
    }
  }
  return { text: bom + pieces.join(""), changed, review };
}

function parseRanges(value) {
  return value.split(",").map((part) => {
    if (!/^\d+(?:-\d+)?$/.test(part)) throw new Error(`bad --lines range: ${part}`);
    const [from, to = from] = part.split("-").map(Number);
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || from > to) throw new Error(`bad --lines range: ${part}`);
    return [from, to];
  });
}

module.exports = { alignContinuations, sourceEncoding, readSource };

if (require.main === module) {
  const args = process.argv.slice(2);
  const check = args.includes("--check") || !args.includes("--lines");
  const linesAt = args.indexOf("--lines");
  const ranges = linesAt >= 0 ? parseRanges(args[linesAt + 1]) : null;
  const files = args.filter((arg, index) => !arg.startsWith("--") && (linesAt < 0 || index !== linesAt + 1));
  if (!files.length || args.some(a => a.startsWith("--") && !["--check", "--lines"].includes(a))) {
    throw new Error("usage: node stata-align.cjs file.do [--lines 2-5,8] [--check]");
  }
  for (const file of files) {
    const { text: before, encoding } = readSource(file);
    const { text, changed, review } = alignContinuations(before, ranges);
    for (const { from, to, reason } of review) console.log(`${file} lines ${from}-${to}: ${reason}`);
    if (review.length || (check && changed.length)) process.exitCode = 1;
    for (const [from, to] of changed) console.log(`${file} lines ${from}-${to}: ${check ? "not aligned" : "aligned"}`);
    if (!check && changed.length) fs.writeFileSync(file, text, encoding);
  }
}
