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
    assert.equal(res.fileCount, 11);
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
