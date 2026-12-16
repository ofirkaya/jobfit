// ─────────────────────────────────────────────────────────────
// Read the text out of a Word (.docx) file, with no extra package.
//
// A .docx file is a ZIP folder. The text is in word/document.xml
// (and the page header, where many CV designs put the name, is in
// word/header1.xml ...). We unzip those files with Node's own zlib
// and turn the XML into plain lines of text.
// ─────────────────────────────────────────────────────────────

import zlib from "node:zlib";

const MAX_UNZIPPED_BYTES = 20 * 1024 * 1024; // protects against "zip bombs"

/** List the files inside a ZIP: Map of name → { method, size, offset }. */
function readZipIndex(buf) {
  // The "end of central directory" record is at the end of the file.
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("not a zip");

  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16); // where the list of files starts
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("broken zip");
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    files.set(name, { method, compressedSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

/** Unzip one file from the ZIP and return it as text. */
function readZipFile(buf, entry) {
  const p = entry.localOffset;
  if (buf.readUInt32LE(p) !== 0x04034b50) throw new Error("broken zip");
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return data.toString("utf8"); // stored, not compressed
  if (entry.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED_BYTES }).toString("utf8");
  throw new Error("unsupported zip compression");
}

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Turn Word XML into plain text: one line per paragraph. */
export function wordXmlToText(xml) {
  // Text boxes are stored twice (a new and an old "fallback" copy). Keep only one.
  xml = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");

  let out = "";
  // Walk through: paragraph end → new line, tab → tab, line break → new line, <w:t> → its text.
  const TOKEN = /<\/w:p>|<w:tab\/>|<w:(?:br|cr)\b[^>]*\/>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;
  for (const m of xml.matchAll(TOKEN)) {
    if (m[0] === "</w:p>") out += "\n";
    else if (m[0] === "<w:tab/>") out += "\t";
    else if (m[1] === undefined) out += "\n";
    else out += decodeEntities(m[1]);
  }
  return out;
}

/** Clean up spacing: trim each line, at most one empty line in a row. */
export function tidyText(text) {
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Get the text of a .docx file.
 * @param {Buffer} buf  the file's bytes
 * @returns {string}
 */
export function docxToText(buf) {
  const files = readZipIndex(buf);
  const main = files.get("word/document.xml");
  if (!main) throw new Error("no word/document.xml");

  // Page headers first (CV designs often put the name and contacts there), then the body.
  const headers = [...files.keys()].filter((n) => /^word\/header\d*\.xml$/.test(n)).sort();
  const parts = headers.map((n) => wordXmlToText(readZipFile(buf, files.get(n))));
  parts.push(wordXmlToText(readZipFile(buf, main)));
  return tidyText(parts.join("\n"));
}
