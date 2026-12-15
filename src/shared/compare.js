// ─────────────────────────────────────────────────────────────
// "What changed": compares your ORIGINAL CV with the TAILORED CV.
//
// CV text copied from a PDF often comes out in a mixed-up order, so a
// normal line-by-line diff would mark almost everything as changed.
// Instead, each tailored line is checked against the WHOLE original:
//   - "same":    the line appears word for word in the original
//   - "changed": reworded; words that appear NOWHERE in the original are marked
//   - numbers that are not in the original are marked separately (most important!)
// On the original side, lines whose words mostly disappeared are marked "removed".
//
// SHARED file: used by the browser (from /shared/compare.js) and by the tests.
// ─────────────────────────────────────────────────────────────

// Small common words are never marked as "new" (they carry no facts).
const STOP_WORDS = new Set(`a an the and or but of to in on at by for with from into onto over under as is are was were be been being
this that these those it its their there them they his her he she we our us you your i my me not no so than then
also while using use used across through via per within without about after before during up down out more most
such other each both all any some can will would should may might has have had do does did make made`.split(/\s+/));

// Words and numbers, e.g. "CI/CD", "TypeScript", "5,000", "70%", "Node.js"
const TOKEN = /[\p{L}\p{N}][\p{L}\p{N}+#.,%/&'’-]*[\p{L}\p{N}+#%]|[\p{L}\p{N}]/gu;

const hasDigit = (t) => /\d/.test(t);

/** Normalized form used for comparing words ("Engineers," → "engineer"). */
function wordKey(token) {
  let w = token.toLowerCase().replace(/[’']s$/, "").replace(/[.,]+$/, "");
  if (hasDigit(w)) return w.replace(/,/g, ""); // "5,000" and "5000" are the same number
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1); // simple plural
  return w;
}

/** Text for "does this whole line appear in the original?" checks. */
function flat(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/^\s*[-•*]\s+/gm, "") // bullet signs
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function contentKeys(text) {
  return (String(text).match(TOKEN) || []).map(wordKey).filter((k) => k && !STOP_WORDS.has(k));
}

/**
 * Compare the original CV text with the tailored CV text.
 * @returns {{ left, right, stats }}
 *   right: one item per tailored line: { status: "same"|"changed"|"blank", parts: [{ text, kind: "same"|"new"|"number" }] }
 *   left:  one item per original line: { text, removed }
 *   stats: { changedLines, newWords, newNumbers: [..], removedLines }
 */
export function compareCv(originalText, tailoredText) {
  const original = String(originalText || "");
  const tailored = String(tailoredText || "");

  const originalFlat = flat(original);
  const originalKeys = new Set((original.match(TOKEN) || []).map(wordKey));
  const tailoredKeys = new Set((tailored.match(TOKEN) || []).map(wordKey));

  const newNumbers = new Set();
  let newWords = 0;
  let changedLines = 0;

  // ── Right side: the tailored CV ──
  const right = tailored.split("\n").map((line) => {
    if (!line.trim()) return { status: "blank", parts: [] };

    const lineFlat = flat(line);
    if (lineFlat.length > 2 && originalFlat.includes(lineFlat)) {
      return { status: "same", parts: [{ text: line, kind: "same" }] };
    }

    // Reworded line: walk through it and mark words that are not in the original.
    changedLines++;
    const parts = [];
    let last = 0;
    for (const m of line.matchAll(TOKEN)) {
      if (m.index > last) parts.push({ text: line.slice(last, m.index), kind: "same" });
      const key = wordKey(m[0]);
      let kind = "same";
      if (!originalKeys.has(key)) {
        if (hasDigit(key)) { kind = "number"; newNumbers.add(m[0]); }
        else if (!STOP_WORDS.has(key)) { kind = "new"; newWords++; }
      }
      // join neighbours of the same kind, so highlights are not chopped up
      const prev = parts[parts.length - 1];
      if (prev && prev.kind === kind && kind !== "same") prev.text += m[0];
      else parts.push({ text: m[0], kind });
      last = m.index + m[0].length;
    }
    if (last < line.length) parts.push({ text: line.slice(last), kind: "same" });
    return { status: "changed", parts };
  });

  // ── Left side: the original CV ──
  let removedLines = 0;
  const left = original.split("\n").map((line) => {
    const keys = contentKeys(line);
    if (keys.length < 2) return { text: line, removed: false };
    const kept = keys.filter((k) => tailoredKeys.has(k)).length;
    const removed = kept / keys.length < 0.5;
    if (removed) removedLines++;
    return { text: line, removed };
  });

  return { left, right, stats: { changedLines, newWords, newNumbers: [...newNumbers], removedLines } };
}
