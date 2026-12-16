// Tests for uploading a CV file (Word reading and file-type checks).
// Run with: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { docxToText, wordXmlToText } from "../src/import/docx.js";
import { detectKind, importCvFile } from "../src/import/cvImport.js";

// Build a tiny ZIP file (like a real .docx) from { name: text }.
function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBuf = Buffer.from(name);
    const data = zlib.deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const para = (text) => `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

test("Word: paragraphs become lines, header comes first, entities are decoded", () => {
  const body = `<w:document><w:body>${para("SUMMARY")}${para("DevOps engineer &amp; builder")}<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t></w:r></w:p></w:body></w:document>`;
  const header = `<w:hdr>${para("Dana Levi")}</w:hdr>`;
  const text = docxToText(makeZip({ "word/document.xml": body, "word/header1.xml": header }));
  assert.equal(text, "Dana Levi\n\nSUMMARY\nDevOps engineer & builder\nA B\nC");
});

test("Word: text boxes are not copied twice", () => {
  const box = `<mc:AlternateContent><mc:Choice><w:txbxContent>${para("Skills")}</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>${para("Skills")}</w:txbxContent></mc:Fallback></mc:AlternateContent>`;
  assert.equal(wordXmlToText(box).trim(), "Skills");
});

test("file type is found from the bytes, not the name", () => {
  assert.equal(detectKind(Buffer.from("%PDF-1.7 ...")), "pdf");
  assert.equal(detectKind(makeZip({ "a.txt": "x" })), "docx");
  assert.equal(detectKind(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0])), "doc");
  assert.equal(detectKind(Buffer.from("hello")), "unknown");
});

test("upload: old .doc, unknown files and broken Word files get friendly errors", async () => {
  const b64 = (buf) => buf.toString("base64");
  await assert.rejects(importCvFile({ data: b64(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2])) }), /old Word file/);
  await assert.rejects(importCvFile({ data: b64(Buffer.from("just some text")) }), /PDF or a Word/);
  await assert.rejects(importCvFile({ data: b64(Buffer.from("PK broken")) }), /could not be read/);
  await assert.rejects(importCvFile({ data: "" }), /No file/);
});

test("upload: a real-looking Word CV returns its text without calling Claude", async () => {
  const lines = ["Dana Levi", "EXPERIENCE", "Web Developer, Studio Pixel (2023-2025)", "- Built 12 responsive websites with HTML, CSS and JavaScript."];
  const buf = makeZip({ "word/document.xml": `<w:document><w:body>${lines.map(para).join("")}</w:body></w:document>` });
  const out = await importCvFile({ fileName: "cv.docx", data: buf.toString("base64") });
  assert.equal(out.kind, "docx");
  assert.equal(out.usage, null); // free: no Claude call
  assert.equal(out.text, lines.join("\n"));
});
