import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { analyzePdfBytes, formatAnonymizedReceipt, parseTerms } from "./checker-core.mjs";
import { buildReceiptCardModel } from "./receipt-card.mjs";
import { buildDist } from "./build-dist.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readSample = (name) => new Uint8Array(fs.readFileSync(path.join(__dirname, "samples", name)));

const REDACTED = "Alex Rivera\ndemo@example.invalid\nDEMO-2026-0042";
const CONTROL = "SAMPLE";

test("parseTerms splits lines/commas and deduplicates case-insensitively", () => {
  assert.deepEqual(parseTerms("Alex Rivera, demo@example.invalid\nalex rivera；DEMO-2026-0042"), [
    "Alex Rivera",
    "demo@example.invalid",
    "DEMO-2026-0042",
  ]);
});

test("01-fake-blackbox.pdf flags LEAK_FOUND with 3/3 redacted hits and 1/1 visible SAMPLE hit", async () => {
  const report = await analyzePdfBytes(pdfjsLib, readSample("01-fake-blackbox.pdf"), {
    redactedTerms: REDACTED,
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(report.status, "LEAK_FOUND");
  assert.ok(report.byteSize > 90000, `Expected original byteSize > 90000, got ${report.byteSize}`);
  assert.equal(report.revisionCount, 1);
  assert.equal(report.hasIncrementalUpdates, false);
  assert.equal(report.redacted.found, 3);
  assert.equal(report.redacted.total, 3);
  assert.equal(report.control.found, 1);
  assert.ok(report.totalChars > 50);
  const receiptZh = formatAnonymizedReceipt(report, "zh");
  const receiptEn = formatAnonymizedReceipt(report, "en");
  assert.match(receiptZh, /94 KB/);
  assert.match(receiptEn, /94 KB/);
  assert.doesNotMatch(receiptZh, /Alex Rivera|demo@example|DEMO-2026-0042/);
  assert.doesNotMatch(receiptEn, /Alex Rivera|demo@example|DEMO-2026-0042/);
  assert.match(receiptZh, /3\/3/);
  assert.match(receiptEn, /HIGH RISK/);
});

test("02-vector-rewritten.pdf flags LEAK_FOUND even after file size drops nearly in half", async () => {
  const report = await analyzePdfBytes(pdfjsLib, readSample("02-vector-rewritten.pdf"), {
    redactedTerms: REDACTED,
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(report.status, "LEAK_FOUND");
  assert.equal(report.redacted.found, 3);
  assert.equal(report.control.found, 1);
});

test("03-raster-redacted.pdf flags INCONCLUSIVE_NO_TEXT because visible SAMPLE is missed too", async () => {
  const report = await analyzePdfBytes(pdfjsLib, readSample("03-raster-redacted.pdf"), {
    redactedTerms: REDACTED,
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(report.status, "INCONCLUSIVE_NO_TEXT");
  assert.equal(report.redacted.found, 0);
  assert.equal(report.control.found, 0);
  assert.equal(report.totalChars, 0);
  assert.match(formatAnonymizedReceipt(report, "zh"), /无法证明安全/);
  assert.match(formatAnonymizedReceipt(report, "en"), /INCONCLUSIVE/);
});

test("clean control case (term absent while SAMPLE is present) returns CLEAN_TEXT_LAYER", async () => {
  const report = await analyzePdfBytes(pdfjsLib, readSample("01-fake-blackbox.pdf"), {
    redactedTerms: "NON_EXISTENT_SECRET_99999",
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(report.status, "CLEAN_TEXT_LAYER");
  assert.equal(report.redacted.found, 0);
  assert.equal(report.control.found, 1);
});

test("NFKC normalization catches macOS CJK Kangxi radicals and letter-spaced Chinese text", async () => {
  const report = await analyzePdfBytes(pdfjsLib, readSample("01-fake-blackbox.pdf"), {
    redactedTerms: "陈明示例",
    controlTerms: "项目合作确认单, 签署人",
    disableFontFace: true,
  });
  assert.equal(report.status, "LEAK_FOUND");
  assert.equal(report.redacted.found, 1);
  assert.equal(report.control.found, 2);
});

test("index.html enforces zero-external-host CSP, self-contained vendor scripts, and Open Graph metadata", () => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /connect-src 'self'/);
  assert.match(html, /property="og:image" content="\.\/og-card\.png"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.doesNotMatch(html, /https?:\/\/cdn\.|unpkg\.com|cdnjs\./i);
  assert.ok(fs.existsSync(path.join(__dirname, "vendor/pdf.min.mjs")));
  assert.ok(fs.existsSync(path.join(__dirname, "vendor/pdf.worker.min.mjs")));
  const ogBuf = fs.readFileSync(path.join(__dirname, "og-card.png"));
  assert.equal(ogBuf.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.equal(ogBuf.readUInt32BE(16), 1200);
  assert.equal(ogBuf.readUInt32BE(20), 630);
});

test("buildReceiptCardModel produces anonymized bilingual card models with zero user PII", async () => {
  const report = await analyzePdfBytes(pdfjsLib, readSample("01-fake-blackbox.pdf"), {
    redactedTerms: REDACTED,
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  for (const lang of ["zh", "en"]) {
    const model = buildReceiptCardModel(report, lang);
    const serialized = JSON.stringify(model);
    assert.doesNotMatch(serialized, /Alex Rivera|demo@example|DEMO-2026-0042|01-fake-blackbox/);
    assert.match(serialized, /3 \/ 3/);
    assert.match(serialized, /1 \/ 1/);
    assert.match(serialized, /connect-src 'self'/);
  }
});

test("buildDist with --origin writes exact absolute HTTPS og:image, twitter:image, og:url, and canonical", () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-dist-origin-"));
  try {
    const res = buildDist({ origin: "https://pdf-redaction-check.pages.dev", outDir: tmpOut });
    assert.equal(res.fileCount, 14);
    const html = fs.readFileSync(path.join(tmpOut, "index.html"), "utf8");
    assert.match(html, /property="og:image" content="https:\/\/pdf-redaction-check\.pages\.dev\/og-card\.png"/);
    assert.match(html, /name="twitter:image" content="https:\/\/pdf-redaction-check\.pages\.dev\/og-card\.png"/);
    assert.match(html, /property="og:url" content="https:\/\/pdf-redaction-check\.pages\.dev\/"/);
    assert.match(html, /rel="canonical" href="https:\/\/pdf-redaction-check\.pages\.dev\/"/);
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

function encodeUtf16Be(str) {
  const out = new Uint8Array(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    out[i * 2] = c >> 8;
    out[i * 2 + 1] = c & 0xff;
  }
  return out;
}

function appendBytes(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

test("Layer 5 raw_bytes catches UTF-8 and UTF-16BE secrets in incremental %%EOF revisions even on an image-only PDF", async () => {
  const base = readSample("03-raster-redacted.pdf");
  const extra = appendBytes(
    Buffer.from("\n% Incremental revision residual: OLD-REV-SECRET-77\n% ", "utf8"),
    new Uint8Array([0xfe, 0xff]),
    encodeUtf16Be("机密报价单"),
    Buffer.from("\n%%EOF\n", "utf8")
  );
  const combined = appendBytes(base, extra);
  const report = await analyzePdfBytes(pdfjsLib, combined, {
    redactedTerms: "OLD-REV-SECRET-77\n机密报价单",
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(report.revisionCount, 2);
  assert.equal(report.hasIncrementalUpdates, true);
  assert.equal(report.status, "LEAK_FOUND");
  assert.equal(report.redacted.found, 2);
  assert.ok(report.redacted.results.every((r) => r.hits.some((h) => h.layer === "raw_bytes")));
  const receiptZh = formatAnonymizedReceipt(report, "zh");
  const receiptEn = formatAnonymizedReceipt(report, "en");
  assert.match(receiptZh, /增量修订警告.*2 个 %%EOF/);
  assert.match(receiptEn, /2 incremental %%EOF revisions/);
  assert.doesNotMatch(receiptZh, /OLD-REV-SECRET-77|机密报价单/);
  assert.doesNotMatch(receiptEn, /OLD-REV-SECRET-77|机密报价单/);
});

test("Clean multi-revision PDF still flags hasIncrementalUpdates warning in anonymized receipts", async () => {
  const base = readSample("01-fake-blackbox.pdf");
  const combined = appendBytes(base, Buffer.from("\n% second save without secret\n%%EOF\n", "utf8"));
  const report = await analyzePdfBytes(pdfjsLib, combined, {
    redactedTerms: "NON_EXISTENT_SECRET_99999",
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(report.status, "CLEAN_TEXT_LAYER");
  assert.equal(report.revisionCount, 2);
  assert.equal(report.hasIncrementalUpdates, true);
  assert.match(formatAnonymizedReceipt(report, "zh"), /%%EOF 修订 2 次/);
  assert.match(formatAnonymizedReceipt(report, "en"), /%%EOF revisions: 2/);
});

test("Layer 5 raw_bytes catches PDF hex-encoded UTF-16BE (<FEFF...>) CJK/surrogate and hex ASCII secrets with O(N) safety", async () => {
  const base = readSample("03-raster-redacted.pdf");
  const cjkHex = "FEFF" + Buffer.from(encodeUtf16Be("机密合同编号")).toString("hex").toUpperCase();
  const asciiHex = Buffer.from("HEX-RESIDUAL-901", "utf8").toString("hex").toUpperCase();
  // Include surrogate pair (🔒 Report) and an adversarial unclosed '<' flood to verify O(N) safety
  const surrogateHex = "FEFFD83DDD120020005200650070006F00720074";
  const unclosedFlood = Buffer.from("\n% " + "< ".repeat(100000) + "\n", "latin1");
  const extra = appendBytes(
    Buffer.from(`\n99 0 obj << /Title <${cjkHex}> /Subject <${asciiHex}> /Keywords <${surrogateHex}> >> endobj\n`, "latin1"),
    unclosedFlood,
    Buffer.from("%%EOF\n", "latin1")
  );
  const combined = appendBytes(base, extra);
  const t0 = Date.now();
  const report = await analyzePdfBytes(pdfjsLib, combined, {
    redactedTerms: "机密合同编号\nHEX-RESIDUAL-901\n🔒 Report",
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.ok(Date.now() - t0 < 3000, "Hex scan must stay linear O(N) on unclosed '<' floods");
  assert.equal(report.status, "LEAK_FOUND");
  assert.equal(report.redacted.found, 3);
  assert.ok(
    report.redacted.results.every((r) => r.hits.some((h) => h.layer === "raw_bytes" && h.detail.includes("raw-pdf-hex"))),
    "All 3 hex-encoded residual terms must be detected via raw-pdf-hex"
  );
  const receiptEn = formatAnonymizedReceipt(report, "en");
  assert.doesNotMatch(receiptEn, /机密合同编号|HEX-RESIDUAL-901|🔒 Report/);
});

test("Layer 5 streaming per-token hex matcher prevents cross-token FPs, CID tail starvation, >4096-char truncation, <<FEFF...>, Latin-1 hex, and Unicode UTF-16BE case misses", async () => {
  const sample01 = readSample("01-fake-blackbox.pdf");
  const sample03 = readSample("03-raster-redacted.pdf");

  // 1. Cross-token false positives MUST NOT trigger (unmodified /ID pair + adjacent CJK/ASCII fields)
  const idFp = await analyzePdfBytes(pdfjsLib, sample03, {
    redactedTerms: "cu)",
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(idFp.redacted.found, 0, "Unmodified 03-raster-redacted /ID pair must not fabricate cross-token match");

  const crossFieldPdf = appendBytes(
    sample01,
    Buffer.from(
      "\n70 0 obj << /FirstName <42657461> /Street <47616D6D61> /Author <FEFF5C0F738B> /Title <FEFF82B3534E62A5544A> >> endobj\n%%EOF\n",
      "latin1"
    )
  );
  const crossRes = await analyzePdfBytes(pdfjsLib, crossFieldPdf, {
    redactedTerms: "Beta Gamma\nBetaGamma\n王芳",
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(crossRes.status, "CLEAN_TEXT_LAYER", "Adjacent unrelated hex objects must not merge across token boundaries");
  assert.equal(crossRes.redacted.found, 0);

  // 2. 8,500 multi-glyph CID tokens before tail /Info <FEFF...> MUST still detect the tail secret
  const tailSecretHex = "FEFF" + Buffer.from(encodeUtf16Be("尾页机密客户名单")).toString("hex").toUpperCase();
  const cidStarvePdf = appendBytes(
    sample01,
    Buffer.from(`\n% ${"<00360037> ".repeat(8500)}\n99 0 obj << /Title <${tailSecretHex}> >> endobj\n%%EOF\n`, "latin1")
  );
  const cidRes = await analyzePdfBytes(pdfjsLib, cidStarvePdf, {
    redactedTerms: "尾页机密客户名单",
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(cidRes.status, "LEAK_FOUND", "8,500 earlier CID hex tokens must not blind tail /Info <FEFF...>");
  assert.equal(cidRes.redacted.found, 1);

  // 3. Long >4,800-char <FEFF...> hex string (head + tail secrets) + <<FEFF...> + Latin-1 Müller + raw UTF-16BE Unicode case folding
  const longText = "秘密前缀合同号9981 " + "普通条款内容填充".repeat(160) + " 秘密后缀签署人李四";
  const longHex = "FEFF" + Buffer.from(encodeUtf16Be(longText)).toString("hex").toUpperCase();
  const dblAngleHex = "FEFF" + Buffer.from(encodeUtf16Be("双尖括号机密")).toString("hex").toUpperCase();
  const extraEdge = appendBytes(
    Buffer.from(
      `\n98 0 obj << /V <${longHex}> /Author <4DFC6C6C6572> >> endobj\n% <<${dblAngleHex}>\n% `,
      "latin1"
    ),
    new Uint8Array([0xfe, 0xff]),
    encodeUtf16Be("éli-99"),
    Buffer.from("\n%%EOF\n", "latin1")
  );
  const edgeRes = await analyzePdfBytes(pdfjsLib, appendBytes(sample01, extraEdge), {
    redactedTerms: "秘密前缀合同号9981\n秘密后缀签署人李四\n双尖括号机密\nMüller\nÉLI-99",
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(edgeRes.status, "LEAK_FOUND");
  assert.equal(edgeRes.redacted.found, 5, `Expected 5/5 edge leaks, got ${edgeRes.redacted.found}/5: ${JSON.stringify(edgeRes.redacted.results)}`);

  // 4. German ß & Turkish İ in raw UTF-16BE + 65,536-char Latin-1 boundary/flush + 65,537 odd final nibble + empty <FEFF>
  const pad65528 = "41".repeat(32764); // 65,528 hex chars = 32,764 'A' bytes
  const reneExact65536 = `${pad65528}52656EE9`; // exact 65,536 hex chars ending in 'René' (0xE9) right before '>'
  const mullerStraddle = `${"41".repeat(32767)}4DFC6C6C6572`; // 'M' at 32767 | 'üller' at 32768+
  const reneMartinStraddle = `${"41".repeat(32764)}52656EE9204D617274696E`; // 'René' at 32764..32767 | ' Martin' at 32768+
  const oddNibble65537 = `${"41".repeat(32762)}5345435245543`; // 65,537 hex chars ending in 'SECRET0' (trailing '3' -> 0x30)
  const r2Extra = appendBytes(
    Buffer.from(
      `\n91 0 obj << /A <${reneExact65536}> /B <${mullerStraddle}> /C <${reneMartinStraddle}> /D <${oddNibble65537}> /E <FEFF> >> endobj\n% `,
      "latin1"
    ),
    new Uint8Array([0xfe, 0xff]),
    encodeUtf16Be("Berliner Straße | Weiß | İstanbul"),
    Buffer.from("\n%%EOF\n", "latin1")
  );
  const r2Res = await analyzePdfBytes(pdfjsLib, appendBytes(sample03, r2Extra), {
    redactedTerms: "René\nMüller\nRené Martin\nSECRET0\nBerliner Straße\nWeiß\nİstanbul",
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(r2Res.status, "LEAK_FOUND");
  assert.equal(r2Res.redacted.found, 7, `Expected 7/7 Round-2 boundary & Unicode leaks, got ${r2Res.redacted.found}/7: ${JSON.stringify(r2Res.redacted.results)}`);
});

test("Layer 5 handles Latin-1 whitespace-chunk straddles, valid-UTF-8 PDFDocEncoding pairs, U+0130 index drift, and Greek/German UTF-16BE canonical folds", async () => {
  const sample03 = readSample("03-raster-redacted.pdf");

  // 1. Latin-1 across >=128 spaces before boundary, intermediate 32 KiB space chunk, and intermediate NUL chunk
  const reneSpace200 = `${"41".repeat(32564)}52656EE9${"20".repeat(200)}4D617274696E`; // René + 200 spaces | Martin
  const aliceSpaceChunk = `${"41".repeat(32763)}416C696365${"20".repeat(32768)}4DFC6C6C6572`; // Alice | 32 KiB spaces | Müller
  const nulChunkLatin = `${"41".repeat(32764)}436C6175${"00".repeat(32768)}4672616EE76F6973`; // Clau | 32 KiB NULs | François

  // 2. Non-BOM Latin-1/PDFDocEncoding pairs that form valid 2-byte UTF-8 (0xDF 0xA0 -> Weiß\u00A0GmbH, 0xC9 0xA0 -> É\u00A0Dupont)
  const weissNbspHex = "576569DFA0476D6248";
  const dupontNbspHex = "455449454E4EC9A04475706F6E74"; // ETIENNÉ\u00A0Dupont

  // 3. U+0130 ('İ', UTF-8 0xC4 0xB0) repeated 120 times before a tail raw-utf8 leak (simulating a 5 MB compressed binary PDF)
  const dottedIStream = Buffer.concat(Array.from({ length: 120 }, () => Buffer.from([0xc4, 0xb0, 0x20])));

  // 4. Raw UTF-16BE canonical folds: Greek final sigma (Σ/σ/ς) & German capital sharp S (ß/ẞ)
  const u16Extra = appendBytes(
    new Uint8Array([0xfe, 0xff]),
    encodeUtf16Be("Παπαδόπουλος | Οδυσσέας | STRAẞE")
  );

  const combined = appendBytes(
    sample03,
    Buffer.from(
      `\n92 0 obj << /A <${reneSpace200}> /B <${aliceSpaceChunk}> /C <${nulChunkLatin}> /D <${weissNbspHex}> /E <${dupontNbspHex}> >> endobj\n% `,
      "latin1"
    ),
    u16Extra,
    Buffer.from("\n% binary-dotted-i-padding\n", "latin1"),
    dottedIStream,
    Buffer.from("\n99 0 obj << /Note (INCREMENTAL-UTF8-LEAK-2026) >> endobj\n%%EOF\n", "latin1")
  );

  const res = await analyzePdfBytes(pdfjsLib, combined, {
    redactedTerms: [
      "René Martin",
      "Alice Müller",
      "Clau François",
      "Weiß GmbH",
      "Etienné Dupont",
      "INCREMENTAL-UTF8-LEAK-2026",
      "ΠΑΠΑΔΌΠΟΥΛΟΣ",
      "ΟΔΥΣΣΈΑΣ",
      "Straße",
    ].join("\n"),
    controlTerms: CONTROL,
    disableFontFace: true,
  });

  assert.equal(res.status, "LEAK_FOUND");
  assert.equal(
    res.redacted.found,
    9,
    `Expected 9/9 Round-3 adversarial leaks, got ${res.redacted.found}/9: ${JSON.stringify(res.redacted.results)}`
  );
  // Ensure every snippet is non-empty and accurately contains context (no blank "…" from U+0130 offset drift)
  for (const r of res.redacted.results) {
    assert.ok(r.hits.length > 0 && r.hits[0].snippets[0].replace(/…/g, "").trim().length >= 4, `Empty snippet for ${r.term}`);
  }
});

test("Pure-English synthetic samples (samples/en/*.pdf) match all 3 verdicts with zero CJK characters", async () => {
  const s1 = await analyzePdfBytes(pdfjsLib, readSample("en/01-fake-blackbox.pdf"), {
    redactedTerms: REDACTED,
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(s1.status, "LEAK_FOUND");
  assert.equal(s1.redacted.found, 3);
  assert.equal(s1.control.found, 1);
  assert.ok(!/[\u4e00-\u9fff]/.test(JSON.stringify(s1.redacted.results)), "EN sample 01 must contain zero CJK");

  const s2 = await analyzePdfBytes(pdfjsLib, readSample("en/02-vector-rewritten.pdf"), {
    redactedTerms: REDACTED,
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(s2.status, "LEAK_FOUND");
  assert.equal(s2.redacted.found, 3);
  assert.equal(s2.control.found, 1);

  const s3 = await analyzePdfBytes(pdfjsLib, readSample("en/03-raster-redacted.pdf"), {
    redactedTerms: REDACTED,
    controlTerms: CONTROL,
    disableFontFace: true,
  });
  assert.equal(s3.status, "INCONCLUSIVE_NO_TEXT");
  assert.equal(s3.redacted.found, 0);
  assert.equal(s3.control.found, 0);
});
