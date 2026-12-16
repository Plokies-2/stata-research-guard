"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { discoverStataPath, findExecutable, stataRoot } = require("./live-help.cjs");

const run = promisify(execFile);
const sha = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const normalize = text => text.trim().replace(/\s+/g, " ").replace(/[–—]/g, "-").toLowerCase();
const heading = (page, title) => normalize(page.trimStart().split("\n", 1)[0]).startsWith(normalize(title) + " -");

// Use stdout, never a persistent copy. The selected lines are returned to
// the host. File names come from the local index, never from a model prompt.
async function readPages(tool, file, range) {
  const args = range ? ["-f", String(range[0]), "-l", String(range[1])]
    : ["-x", "0", "-y", "0", "-W", "1200", "-H", "100"];
  const { stdout } = await run(tool, ["-layout", "-enc", "UTF-8", "-eol", "unix", ...args, file, "-"],
    { windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024, encoding: "buffer" });
  const text = new TextDecoder("utf-8", { fatal: true }).decode(stdout).replaceAll("\r\n", "\n");
  if (!text.endsWith("\f")) throw new Error("Missing PDF page boundary. Use Poppler pdftotext.");
  return text.slice(0, -1).split("\f");
}

// A different release can move entries. Scan the running headers only and
// reject ambiguous or discontinuous matches instead of reusing page numbers.
function findEntries(headers, components) {
  return components.map(({ entry_title }) => {
    const pages = [];
    headers.forEach((page, index) => { if (heading(page, entry_title)) pages.push(index + 1); });
    if (!pages.length || pages.at(-1) - pages[0] + 1 !== pages.length) {
      throw new Error(`Cannot identify a single contiguous entry for ${entry_title} in this edition.`);
    }
    return { entry_title, physical_pdf_pages: [pages[0], pages.at(-1)] };
  });
}

// Offsets verified against the printed first page of every indexed entry.
// They only apply to the exact PDF hashes in expanded_command_guides.json.
const frontMatter = { "d.pdf": 7, "r.pdf": 11, "p.pdf": 16, "tables.pdf": 5,
  "g.pdf": 7, "rpt.pdf": 4, "st.pdf": 5, "ts.pdf": 6, "xt.pdf": 5 };

function cleanPage(page, manual, firstPage) {
  if (firstPage && frontMatter[manual]) {
    const number = firstPage - frontMatter[manual];
    page = page.replace(/\n {26,}(\d+)$/, (line, digits) => String(number) === digits ? "" : line);
  }
  // These fonts draw option-box corners and a math epsilon in the reviewed
  // volumes. In other PDFs an unknown character must stay visibly unresolved.
  if (manual) {
    page = page.replace(/^[ \x01-\x03]*[\x01-\x03][ \x01-\x03]*\n/gm, "")
      .replace(/[\x01-\x03]/g, " ");
    if (manual === "r.pdf") page = page.replaceAll("\x0f", "ϵ");
  }
  return page.replace(/[\x00-\x08\x0b-\x1f]/g, "�")
    .replace(/^[ \t]*[.>][ \t]+[^\n]+/gm, line => {
      // Only a macro delimiter or transpose is code. Keep apostrophes in labels.
      const example = line.replace(/[“”]/g, '"');
      return example.includes("‘") ? example.replaceAll("‘", "`").replaceAll("’", "'")
        : example.replace(/([)\]])’/g, "$1'");
    })
    .trim();
}

function renderEntries(pages, first, components, edition, reviewedManual) {
  const parts = [];
  for (const { entry_title, physical_pdf_pages: [start, end] } of components) {
    const body = [];
    for (let n = start; n <= end; n++) {
      const page = pages[n - first];
      if (!page || !heading(page, entry_title)) throw new Error(`Unexpected header on PDF page ${n} for ${entry_title}.`);
      // Preserve the title once and remove only repeated running headers.
      const raw = n === start ? page : page.trimStart().replace(/^[^\n]*\n?/, "");
      const text = cleanPage(raw.trimEnd(), reviewedManual, n === start ? n : null);
      if (!text) throw new Error(`Missing PDF text on page ${n}.`);
      body.push(text);
    }
    const label = components.length > 1 ? `===== ${edition} entry: ${entry_title} =====\n\n` : "";
    parts.push(label + body.join("\n\n"));
  }
  return parts.join("\n\n") + "\n";
}

function manualSummary(guide) {
  return {
    command: guide.command, authority: "StataCorp", source_kind: "installed Stata PDF manual",
    manual: guide.manual, entries: guide.components.map(part => part.entry_title),
    source_relation_to_help: "Separate manual entry. Verify release-specific features against the active Stata installation.",
  };
}

// Memoize only within one request so an update never inherits old page
// numbers, and several commands in the same manual share one file hash.
function manualReader() {
  const stata = discoverStataPath();
  const docs = process.env.STATA_DOCS || (stata && path.join(stataRoot(stata), "docs"));
  const tool = findExecutable(process.env.STATA_PDFTOTEXT, [process.platform === "win32" ? "pdftotext.exe" : "pdftotext"],
    process.platform === "darwin" ? ["/opt/homebrew/bin/pdftotext", "/usr/local/bin/pdftotext"] : []);
  const manuals = new Map();
  let queue = Promise.resolve();

  async function read(guide) {
    const entry = manualSummary(guide);
    try {
      if (!docs || !path.isAbsolute(docs)) throw new Error("Set STATA_PATH or set STATA_DOCS to your installed Stata docs directory.");
      const file = path.join(docs, guide.manual);
      entry.source_path = file;
      if (!fs.existsSync(file)) throw new Error(`Missing ${guide.manual}. Check STATA_DOCS for this installation.`);
      if (!tool) throw new Error("Poppler pdftotext not found. Set STATA_PDFTOTEXT or open the entry in the installed PDF.");
      if (!manuals.has(file)) {
        const stat = fs.statSync(file);
        manuals.set(file, { stat, hash: sha(fs.readFileSync(file)), entries: new Map() });
      }
      const book = manuals.get(file);
      const reviewed = book.hash === guide.source_sha256;
      entry.source_sha256 = book.hash;
      entry.source_version = reviewed ? "Stata 18" : "Installed edition (different PDF from the Stata 18 reference)";
      if (!reviewed) book.headers ??= await readPages(tool, file);
      const components = reviewed ? guide.components : findEntries(book.headers, guide.components);
      const key = JSON.stringify(components);
      if (!book.entries.has(key)) {
        const first = Math.min(...components.map(c => c.physical_pdf_pages[0]));
        const last = Math.max(...components.map(c => c.physical_pdf_pages[1]));
        const pages = await readPages(tool, file, [first, last]);
        if (pages.length !== last - first + 1) throw new Error("Incomplete PDF page range.");
        const content = renderEntries(pages, first, components, reviewed ? "Stata 18" : "Stata", reviewed && guide.manual);
        const after = fs.statSync(file);
        if (book.stat.mtimeMs !== after.mtimeMs || book.stat.size !== after.size) throw new Error("PDF changed during extraction. Retry.");
        book.entries.set(key, content);
      }
      const content = book.entries.get(key);
      const content_sha256 = sha(content);
      const limitations = [];
      if (content.includes("�")) limitations.push("Some PDF glyphs could not be decoded. Check the printed page.");
      if (!reviewed || content_sha256 !== guide.content_sha256) limitations.push("The edition or layout differs. Reviewed line ranges are disabled.");
      if (["areg", "xtreg"].includes(guide.command)) limitations.push("Check StataNow-only options against the running edition.");
      return { ...entry, expanded_documentation_status: "available", components, content, content_sha256,
        extraction_note: "Layout text. Repeated headers removed and command prompt quotes normalized. Check formulas and complex tables in the PDF.",
        limitations };
    } catch (error) {
      const reason = error.cmd ? "Local PDF extraction failed. Check Poppler pdftotext and the installed manual." : error.message;
      return { ...entry, expanded_documentation_status: "unavailable", content: null, limitations: [reason] };
    }
  }
  return guide => (queue = queue.then(() => read(guide)));
}

module.exports = { manualReader, manualSummary, findEntries, renderEntries };
